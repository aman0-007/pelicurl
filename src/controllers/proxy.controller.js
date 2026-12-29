const DEFAULT_TIMEOUT_MS = Number(process.env.PROXY_TIMEOUT_MS) || 30000;
const MIN_TIMEOUT_MS = 1000;
const MAX_TIMEOUT_MS = 5 * 60 * 1000;

const BINARY_TYPES = /^(image|audio|video|font)\/|^application\/(pdf|zip|gzip|octet-stream)$/;
const TEXT_TYPES = /^text\/|[/+](json|xml|yaml|javascript|ecmascript|x-www-form-urlencoded|graphql|x-ndjson)$/;

// fetch works these out from the body and connection itself, and refuses requests that set them.
// Commands copied from other tools often include them.
const MANAGED_HEADERS = new Set(['content-length', 'transfer-encoding', 'expect', 'keep-alive', 'upgrade']);

// Throws a message fit for the user when a header can't be sent
const buildHeaders = (given) => {
    const headers = new Headers();
    for (const [name, raw] of Object.entries(given || {})) {
        const key = name.trim().toLowerCase();
        if (raw === undefined || raw === null || MANAGED_HEADERS.has(key)) continue;
        const value = String(raw).trim();
        // Only these two can be asked for; copied commands also carry "Upgrade" and the like
        if (key === 'connection' && !/^(close|keep-alive)$/i.test(value)) continue;
        try {
            // Headers travel as bytes. Like curl, send anything beyond plain ASCII as UTF-8
            headers.set(name.trim(), Buffer.from(value, 'utf8').toString('latin1'));
        } catch {
            throw new Error(`The header "${name}" has a character that headers can't contain`);
        }
    }
    // Ask only for encodings fetch can unpack, or the body would arrive as unreadable bytes
    const accepted = headers.get('accept-encoding');
    if (accepted) {
        const usable = accepted.split(',').map(e => e.trim()).filter(e => e && !/^(zstd|compress|dcb|dcz)\b|^\*/i.test(e));
        headers.set('accept-encoding', usable.join(', ') || 'identity');
    }
    return headers;
};

// fetch refuses "http://user:pass@host", so the login moves to where it belongs
const moveLogin = (url, headers) => {
    if (!url.username && !url.password) return;
    const decode = (text) => { try { return decodeURIComponent(text); } catch { return text; } };
    if (!headers.has('authorization')) {
        headers.set('authorization', `Basic ${Buffer.from(`${decode(url.username)}:${decode(url.password)}`).toString('base64')}`);
    }
    url.username = '';
    url.password = '';
};

const buildBody = ({ method, isMultipart, multipartFields, isBinary, binaryBody, binaryContentType, body }, headers) => {
    if (method === 'GET' || method === 'HEAD') return undefined;

    if (isMultipart && Array.isArray(multipartFields)) {
        const formData = new FormData();
        for (const field of multipartFields) {
            if (!field || !field.key) continue;
            if (field.type === 'file') {
                const blob = new Blob([Buffer.from(field.value || '', 'base64')], { type: field.contentType || 'application/octet-stream' });
                formData.append(field.key, blob, field.filename || 'file.bin');
            } else {
                formData.append(field.key, field.value != null ? String(field.value) : '');
            }
        }
        // fetch sets the multipart boundary itself
        headers.delete('content-type');
        return formData;
    }
    if (isBinary && binaryBody) {
        if (!headers.has('content-type')) headers.set('content-type', binaryContentType || 'application/octet-stream');
        return Buffer.from(binaryBody, 'base64');
    }
    if (body !== undefined && body !== null && body !== '') {
        return typeof body === 'string' ? body : JSON.stringify(body);
    }
    return undefined;
};

const readHeaders = (headers) => {
    const out = {};
    headers.forEach((value, key) => {
        if (key !== 'set-cookie') out[key] = value;
    });
    // Multiple Set-Cookie headers can't be comma-joined (cookie dates contain commas)
    const cookies = headers.getSetCookie();
    if (cookies.length) out['set-cookie'] = cookies.length === 1 ? cookies[0] : cookies;
    return out;
};

const decodeText = (buffer, contentType) => {
    const charset = /charset\s*=\s*"?([^\s;"]+)/i.exec(contentType)?.[1];
    try {
        return new TextDecoder(charset || 'utf-8').decode(buffer);
    } catch { // a charset nobody knows
        return new TextDecoder().decode(buffer);
    }
};

// Types that are neither clearly text nor clearly binary are judged by their bytes
const looksBinary = (buffer) => {
    if (buffer.includes(0)) return true;
    try {
        new TextDecoder('utf-8', { fatal: true }).decode(buffer);
        return false;
    } catch {
        return true;
    }
};

const readBody = async (response) => {
    const contentType = response.headers.get('content-type') || '';
    const mimeType = contentType.split(/[;,]/)[0].trim().toLowerCase();
    const buffer = Buffer.from(await response.arrayBuffer());
    const sizeBytes = buffer.length;
    if (!sizeBytes) return { data: '', sizeBytes };

    if (BINARY_TYPES.test(mimeType) || (!TEXT_TYPES.test(mimeType) && !/charset=/i.test(contentType) && looksBinary(buffer))) {
        const type = mimeType || 'application/octet-stream';
        return {
            sizeBytes,
            data: {
                _isBinary: true,
                mimeType: type,
                sizeBytes,
                dataUri: `data:${type};base64,${buffer.toString('base64')}`,
                preview: `[Binary Data: ${type}, ${sizeBytes} bytes]`
            }
        };
    }

    const text = decodeText(buffer, contentType);
    try {
        const parsed = JSON.parse(text);
        // `text` keeps what parsing loses: large numbers, number formatting, spacing.
        // A lone null, number or string stays text, so it can't be mistaken for an empty body.
        if (parsed && typeof parsed === 'object') return { data: parsed, text, sizeBytes };
    } catch { /* not JSON */ }
    return { data: text, sizeBytes };
};

// "fetch failed" says nothing useful; the reason is in the cause. Trying several addresses
// (localhost is both ::1 and 127.0.0.1) wraps the reasons once more, with an empty message.
const describeError = (error) => {
    const cause = error.cause;
    if (cause?.message === 'bad port') return 'This port is reserved for another kind of service, and fetch refuses to use it';
    return cause?.message || cause?.errors?.map(e => e.message).join('; ') || cause?.code || error.message;
};

export const handleProxyRequest = async (req, res) => {
    const {
        targetUrl,
        method = 'GET',
        headers = {},
        followRedirects = true,
        timeoutMs
    } = req.body || {};

    let url;
    try {
        url = new URL(targetUrl);
    } catch {
        return res.status(400).json({ error: 'Invalid URL', details: targetUrl ? `"${targetUrl}" is not a valid URL` : 'targetUrl is required' });
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return res.status(400).json({ error: 'Invalid URL', details: 'Only http:// and https:// URLs are supported' });
    }

    let fetchHeaders;
    try {
        fetchHeaders = buildHeaders(headers);
        moveLogin(url, fetchHeaders);
    } catch (error) {
        return res.status(400).json({ error: 'Invalid header', details: error.message });
    }

    const timeout = Math.min(MAX_TIMEOUT_MS, Math.max(MIN_TIMEOUT_MS, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));

    // Abort the upstream request if the browser cancels / disconnects
    const clientGone = new AbortController();
    res.on('close', () => {
        if (!res.writableFinished) clientGone.abort();
    });

    try {
        const upperMethod = String(method).toUpperCase();
        const targetResponse = await fetch(url, {
            method: upperMethod,
            headers: fetchHeaders,
            body: buildBody({ ...req.body, method: upperMethod }, fetchHeaders),
            redirect: followRedirects === false ? 'manual' : 'follow',
            signal: AbortSignal.any([AbortSignal.timeout(timeout), clientGone.signal])
        });

        const body = await readBody(targetResponse);

        // Always reply 200: the real status lives in the payload. Mirroring it broke
        // 204/304 responses (Express strips their body, so the client JSON parse failed).
        res.status(200).json({
            status: targetResponse.status,
            statusText: targetResponse.statusText,
            headers: readHeaders(targetResponse.headers),
            url: targetResponse.url || url.href,
            redirected: targetResponse.redirected,
            ...body
        });
    } catch (error) {
        if (clientGone.signal.aborted) return; // nobody is listening any more

        if (error.name === 'TimeoutError') {
            return res.status(504).json({
                error: 'Request timed out',
                details: `No response within ${Math.round(timeout / 1000)}s`
            });
        }
        // Network errors: DNS failure, connection refused, TLS problems…
        res.status(502).json({
            error: 'Failed to proxy request',
            details: describeError(error)
        });
    }
};
