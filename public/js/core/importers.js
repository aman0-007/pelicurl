// Import requests from a cURL command or an OpenAPI / Swagger spec (JSON or YAML).
// Both produce plain request objects in the same shape the editor saves.

(() => {
    const makeId = (prefix = 'req') => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    // A request with every field the editor expects
    const blankRequest = (overrides = {}) => ({
        url: '',
        method: 'GET',
        params: {},
        rawParams: [],
        headers: {},
        rawHeaders: [],
        bodyFormat: 'none',
        body: '',
        rawFormData: [],
        rawUrlencoded: [],
        binaryFile: null,
        authType: 'none',
        authToken: '',
        authPrefix: 'Bearer',
        apiKeyName: '',
        apiKeyValue: '',
        apiKeyAddTo: 'header',
        authUser: '',
        authPass: '',
        followRedirects: true,
        timeoutSec: null,
        preScript: '',
        testScript: '',
        timestamp: Date.now(),
        ...overrides
    });

    const rowsToObject = (rows) => Object.fromEntries(rows.filter(r => r.enabled !== false && r.key).map(r => [r.key, r.value]));

    // ------------------------------------------------------------------
    // cURL
    // ------------------------------------------------------------------

    // Shell-style tokenizer: quotes, escapes, $'…' strings and line continuations
    const tokenize = (input) => {
        // "Copy as cURL (cmd)" in browsers escapes quotes and line ends with ^
        const unescaped = /\^["\r\n]/.test(input) ? input.replace(/\^\r?\n/g, ' ').replace(/\^([\s\S])/g, '$1') : input;
        const s = unescaped.replace(/\\\r?\n/g, ' ');
        const tokens = [];
        let i = 0;
        while (i < s.length) {
            while (i < s.length && /\s/.test(s[i])) i++;
            if (i >= s.length) break;
            let token = '';
            while (i < s.length && !/\s/.test(s[i])) {
                const c = s[i];
                if (c === "'") {
                    const end = s.indexOf("'", i + 1);
                    token += s.slice(i + 1, end === -1 ? s.length : end);
                    i = end === -1 ? s.length : end + 1;
                } else if (c === '$' && s[i + 1] === "'") {
                    i += 2;
                    while (i < s.length && s[i] !== "'") {
                        if (s[i] === '\\' && i + 1 < s.length) {
                            // Browsers write characters such as ! as \u0021
                            const code = /^\\(?:u([0-9a-f]{1,4})|x([0-9a-f]{1,2}))/i.exec(s.slice(i, i + 6));
                            if (code) {
                                token += String.fromCharCode(parseInt(code[1] || code[2], 16));
                                i += code[0].length;
                                continue;
                            }
                            const n = s[i + 1];
                            token += { n: '\n', t: '\t', r: '\r', "'": "'", '\\': '\\' }[n] ?? n;
                            i += 2;
                        } else token += s[i++];
                    }
                    i++;
                } else if (c === '"') {
                    i++;
                    while (i < s.length && s[i] !== '"') {
                        if (s[i] === '\\' && i + 1 < s.length && '"\\$`'.includes(s[i + 1])) { token += s[i + 1]; i += 2; } else token += s[i++];
                    }
                    i++;
                } else if (c === '\\' && i + 1 < s.length) {
                    token += s[i + 1];
                    i += 2;
                } else {
                    token += c;
                    i++;
                }
            }
            tokens.push(token);
        }
        return tokens;
    };

    const decode = (v) => { try { return decodeURIComponent(v.replace(/\+/g, ' ')); } catch { return v; } };
    // "a=1&b=x%20y" as rows. Values are decoded, because they are encoded again when sent.
    const queryToRows = (query) => query.split('&').filter(Boolean).map(pair => {
        const [k, ...rest] = pair.split('=');
        return { key: decode(k), value: decode(rest.join('=')), enabled: true };
    });

    const looksLikeCurl = (text) => /^\s*curl(\.exe)?\s/i.test(text || '');

    // Every curl option that is followed by a value, so the value is never mistaken for the URL
    const SHORT_WITH_VALUE = 'XHdFuAbemoxwTcrKDUEyYzCtPQ';
    const LONG_WITH_VALUE = new Set(`request header data data-raw data-binary data-ascii data-urlencode json form form-string user
        user-agent cookie referer url max-time connect-timeout output write-out retry retry-delay retry-max-time proxy proxy-user
        proxy-header preproxy noproxy socks4 socks4a socks5 socks5-hostname cert cert-type key key-type pass cacert capath ciphers
        tls13-ciphers curves pinnedpubkey crlfile upload-file cookie-jar config range dump-header limit-rate max-redirs max-filesize
        resolve connect-to interface dns-servers oauth2-bearer aws-sigv4 url-query unix-socket abstract-unix-socket local-port
        keepalive-time speed-limit speed-time trace trace-ascii stderr tls-max proto proto-redir proto-default time-cond continue-at
        output-dir request-target variable`.split(/\s+/).map(name => `--${name}`));

    const parseCurl = (command) => {
        // "-sSLXPOST" is -s -S -L -X POST: split bundled short options, up to the first one that takes a value
        const tokens = [];
        let isValue = false;
        tokenize(command.trim()).forEach(tok => {
            if (isValue || !/^-[^-]./.test(tok)) {
                isValue = !isValue && (LONG_WITH_VALUE.has(tok) || (/^-[^-]$/.test(tok) && SHORT_WITH_VALUE.includes(tok[1])));
                tokens.push(tok);
                return;
            }
            for (let i = 1; i < tok.length; i++) {
                tokens.push(`-${tok[i]}`);
                if (!SHORT_WITH_VALUE.includes(tok[i])) continue;
                if (i + 1 < tok.length) tokens.push(tok.slice(i + 1));
                else isValue = true;
                break;
            }
        });
        if (!tokens.length || !/^curl(\.exe)?$/i.test(tokens[0])) throw new Error('Not a cURL command');

        let method = null;
        let url = '';
        const headers = [];
        const dataParts = [];
        const formParts = [];
        const urlencodedParts = [];
        const extraQuery = [];
        let user = null;
        let forceGet = false;
        let followRedirects = false;
        let timeoutSec = null;

        for (let i = 1; i < tokens.length; i++) {
            let tok = tokens[i];
            let value = null;
            // --flag=value
            const eq = tok.startsWith('--') ? tok.indexOf('=') : -1;
            if (eq > 0 && LONG_WITH_VALUE.has(tok.slice(0, eq))) {
                value = tok.slice(eq + 1);
                tok = tok.slice(0, eq);
            } else if (LONG_WITH_VALUE.has(tok) || (/^-[^-]$/.test(tok) && SHORT_WITH_VALUE.includes(tok[1]))) {
                value = tokens[++i] ?? '';
            }

            switch (tok) {
                case '-X': case '--request': method = value.toUpperCase(); break;
                case '-H': case '--header': {
                    const idx = value.indexOf(':');
                    if (idx > 0) headers.push({ key: value.slice(0, idx).trim(), value: value.slice(idx + 1).trim(), enabled: true });
                    break;
                }
                case '-d': case '--data': case '--data-raw': case '--data-binary': case '--data-ascii':
                    dataParts.push(value.startsWith('@') && tok !== '--data-raw' ? '' : value);
                    break;
                case '--json':
                    dataParts.push(value.startsWith('@') ? '' : value);
                    [['Content-Type', 'application/json'], ['Accept', 'application/json']].forEach(([key, v]) => {
                        if (!headers.some(h => h.key.toLowerCase() === key.toLowerCase())) headers.push({ key, value: v, enabled: true });
                    });
                    break;
                case '--oauth2-bearer': headers.push({ key: 'Authorization', value: `Bearer ${value}`, enabled: true }); break;
                case '--url-query': extraQuery.push(value.replace(/^\+/, '')); break;
                case '--data-urlencode': {
                    const idx = value.indexOf('=');
                    urlencodedParts.push(idx >= 0 ? { key: value.slice(0, idx), value: value.slice(idx + 1), enabled: true } : { key: value, value: '', enabled: true });
                    break;
                }
                case '-F': case '--form': case '--form-string': {
                    const idx = value.indexOf('=');
                    const key = idx >= 0 ? value.slice(0, idx) : value;
                    const val = idx >= 0 ? value.slice(idx + 1) : '';
                    if (val.startsWith('@') && tok !== '--form-string') {
                        formParts.push({ key, type: 'file', value: '', filename: val.slice(1).split(';')[0], contentType: '', enabled: true });
                    } else {
                        formParts.push({ key, type: 'text', value: val, enabled: true });
                    }
                    break;
                }
                case '-u': case '--user': user = value; break;
                case '-A': case '--user-agent': headers.push({ key: 'User-Agent', value, enabled: true }); break;
                case '-b': case '--cookie': headers.push({ key: 'Cookie', value, enabled: true }); break;
                case '-e': case '--referer': headers.push({ key: 'Referer', value, enabled: true }); break;
                case '--url': url = value; break;
                case '-m': case '--max-time': timeoutSec = Math.ceil(Number(value)) || null; break;
                case '-G': case '--get': forceGet = true; break;
                case '-I': case '--head': method = 'HEAD'; break;
                case '-L': case '--location': followRedirects = true; break;
                default:
                    if (!tok.startsWith('-') && !url) url = tok;
                    // other flags (-s, -k, --compressed, -v…) don't affect the request
            }
        }
        if (!url) throw new Error('No URL found in the cURL command');
        if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && !url.startsWith('{{')) url = `http://${url}`;

        // Split the query string into editable params
        let rawParams = [];
        const qIndex = url.indexOf('?');
        if (qIndex >= 0) {
            const query = url.slice(qIndex + 1).split('#')[0];
            url = url.slice(0, qIndex);
            rawParams = queryToRows(query);
        }
        extraQuery.forEach(q => rawParams.push(...queryToRows(q)));

        const request = blankRequest({ followRedirects, timeoutSec });
        const contentTypeRow = headers.find(h => h.key.toLowerCase() === 'content-type');
        const contentType = contentTypeRow ? contentTypeRow.value.toLowerCase() : '';
        const data = dataParts.join('&');

        if (forceGet && (data || urlencodedParts.length)) {
            // -G sends the data as query parameters
            rawParams.push(...queryToRows(data), ...urlencodedParts);
        } else if (formParts.length) {
            request.bodyFormat = 'form-data';
            request.rawFormData = formParts;
        } else if (urlencodedParts.length || (data && (contentType.includes('x-www-form-urlencoded')
            // curl -d with no Content-Type sends form-encoded data
            || (!contentType && /^[^=&\s{[<]+=[^&]*(&[^=&\s]+=[^&]*)*$/.test(data.trim()))))) {
            request.bodyFormat = 'urlencoded';
            request.rawUrlencoded = [...queryToRows(data), ...urlencodedParts];
        } else if (data) {
            const trimmed = data.trim();
            const isJson = contentType.includes('json') || ((trimmed.startsWith('{') || trimmed.startsWith('[')) && (() => { try { JSON.parse(trimmed); return true; } catch { return false; } })());
            request.bodyFormat = isJson ? 'json' : (contentType.includes('xml') || trimmed.startsWith('<') ? 'xml' : 'text');
            request.body = isJson ? (() => { try { return JsonText.format(trimmed); } catch { return data; } })() : data;
            if (!contentTypeRow && !isJson) headers.push({ key: 'Content-Type', value: 'application/x-www-form-urlencoded', enabled: true });
        }

        // Authorization header → auth tab
        const authIndex = headers.findIndex(h => h.key.toLowerCase() === 'authorization');
        if (authIndex >= 0) {
            const val = headers[authIndex].value;
            const bearer = val.match(/^(Bearer|Token)\s+(.+)$/i);
            const basic = val.match(/^Basic\s+(.+)$/i);
            if (bearer) {
                Object.assign(request, { authType: 'bearer', authPrefix: bearer[1], authToken: bearer[2] });
                headers.splice(authIndex, 1);
            } else if (basic) {
                try {
                    const decoded = new TextDecoder().decode(Uint8Array.from(atob(basic[1]), c => c.charCodeAt(0)));
                    const idx = decoded.indexOf(':');
                    Object.assign(request, { authType: 'basic', authUser: decoded.slice(0, idx), authPass: decoded.slice(idx + 1) });
                    headers.splice(authIndex, 1);
                } catch { /* leave the header as-is */ }
            }
        }
        if (user !== null) {
            const idx = user.indexOf(':');
            Object.assign(request, { authType: 'basic', authUser: idx >= 0 ? user.slice(0, idx) : user, authPass: idx >= 0 ? user.slice(idx + 1) : '' });
        }

        const hasBody = !forceGet && (data || formParts.length || urlencodedParts.length);
        request.method = method || (hasBody ? 'POST' : 'GET');
        request.url = url;
        request.rawParams = rawParams;
        request.params = rowsToObject(rawParams);
        request.rawHeaders = headers;
        request.headers = rowsToObject(headers);
        return request;
    };

    // ------------------------------------------------------------------
    // YAML (the block-style subset OpenAPI files use: maps, lists, scalars,
    // quoted strings, | and > blocks, inline [] / {} on one line, comments)
    // ------------------------------------------------------------------
    const parseYAML = (text) => {
        const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').replace(/\t/g, '  ').split('\n');
        let pos = 0;

        const stripComment = (line) => {
            let inS = false, inD = false;
            for (let i = 0; i < line.length; i++) {
                const c = line[i];
                // A quote only opens a string at the start of a value: in "Don't" it is an apostrophe
                const opens = i === 0 || /[\s[{,]/.test(line[i - 1]);
                if ((c === '\\' && inD) || (c === "'" && inS && line[i + 1] === "'")) i++; // \" and '' don't end a string
                else if (c === "'" && !inD && (inS || opens)) inS = !inS;
                else if (c === '"' && !inS && (inD || opens)) inD = !inD;
                else if (c === '#' && !inS && !inD && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
            }
            return line;
        };
        const indentOf = (line) => line.match(/^ */)[0].length;
        const isBlank = (line) => stripComment(line).trim() === '' ;
        const skipBlank = () => { while (pos < lines.length && (isBlank(lines[pos]) || /^(---|\.\.\.)\s*$/.test(lines[pos]))) pos++; };

        // Split "a, b, [c, d]" at top-level commas
        const splitFlow = (s) => {
            const out = [];
            let depth = 0, cur = '', q = null;
            for (const c of s) {
                if (q) { cur += c; if (c === q) q = null; continue; }
                if (c === '"' || c === "'") { q = c; cur += c; continue; }
                if (c === '[' || c === '{') depth++;
                if (c === ']' || c === '}') depth--;
                if (c === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
                cur += c;
            }
            if (cur.trim()) out.push(cur);
            return out;
        };

        const scalar = (raw) => {
            const s = raw.trim();
            if (s === '' || s === '~' || s === 'null' || s === 'Null' || s === 'NULL') return null;
            if (s.startsWith('"')) {
                try { return JSON.parse(s); } catch { return s.slice(1, -1); }
            }
            if (s.startsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
            if (s.startsWith('[') && s.endsWith(']')) return splitFlow(s.slice(1, -1)).map(scalar);
            if (s.startsWith('{') && s.endsWith('}')) {
                const obj = {};
                splitFlow(s.slice(1, -1)).forEach(part => {
                    const idx = findColon(part);
                    if (idx > 0) obj[scalar(part.slice(0, idx))] = scalar(part.slice(idx + 1));
                });
                return obj;
            }
            if (/^(true|True|TRUE)$/.test(s)) return true;
            if (/^(false|False|FALSE)$/.test(s)) return false;
            if (/^[-+]?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(s) && !/^0\d/.test(s)) return Number(s);
            return s;
        };

        // Position of the "key: value" colon outside quotes, or -1
        const findColon = (s) => {
            let q = null;
            for (let i = 0; i < s.length; i++) {
                const c = s[i];
                if (q) { if (c === q) q = null; continue; }
                if ((c === '"' || c === "'") && (i === 0 || s[i - 1] === ' ' || s[i - 1] === '-')) { q = c; continue; }
                if (c === ':' && (i === s.length - 1 || s[i + 1] === ' ')) return i;
            }
            return -1;
        };

        const blockScalar = (indicator, parentIndent) => {
            const folded = indicator.startsWith('>');
            const keep = indicator.includes('+');
            const strip = indicator.includes('-');
            const out = [];
            let blockIndent = null;
            while (pos < lines.length) {
                const line = lines[pos];
                if (line.trim() === '') { out.push(''); pos++; continue; }
                const ind = indentOf(line);
                if (ind <= parentIndent) break;
                if (blockIndent === null) blockIndent = ind;
                if (ind < blockIndent) break;
                out.push(line.slice(blockIndent));
                pos++;
            }
            while (!keep && out.length && out[out.length - 1] === '') out.pop();
            let text = folded ? out.reduce((acc, l, i) => acc + (i === 0 ? l : (l === '' || out[i - 1] === '' ? '\n' + l : ' ' + l)), '') : out.join('\n');
            if (!strip) text += '\n';
            return text;
        };

        // Value after "key:" or "- ": inline scalar, block scalar, or nested block
        const valueAfter = (rest, indent) => {
            const r = stripComment(rest).trim();
            if (r === '') {
                skipBlank();
                if (pos < lines.length) {
                    const ind = indentOf(lines[pos]);
                    const t = lines[pos].trim();
                    if (ind > indent || (ind === indent && t.startsWith('- '))) return parseBlock(ind);
                }
                return null;
            }
            if (/^[|>][-+]?\d*$/.test(r)) return blockScalar(r, indent);
            if (r.startsWith('&') || r.startsWith('*')) throw new Error('YAML anchors/aliases are not supported; use the JSON version of the spec');
            return scalar(continued(r, indent));
        };

        // Quoted strings, inline lists and plain text may go on over the next, more indented lines
        const isOpen = (value) => {
            if (value[0] === '"') return !/^"(?:[^"\\]|\\.)*"/.test(value);
            if (value[0] === "'") return !/^'(?:[^']|'')*'(?!')/.test(value);
            if (value[0] !== '[' && value[0] !== '{') return false;
            let depth = 0, q = null;
            for (const c of value) {
                if (q) { if (c === q) q = null; continue; }
                if (c === '"' || c === "'") q = c;
                else if (c === '[' || c === '{') depth++;
                else if (c === ']' || c === '}') depth--;
            }
            return depth > 0;
        };
        const continued = (first, indent) => {
            const wrapped = /^["'[{]/.test(first);
            let value = first;
            while (pos < lines.length && (wrapped ? isOpen(value) : true)) {
                const line = lines[pos];
                if (line.trim() === '') {
                    // A blank line inside a value is a line break; after it, the value may have ended
                    let next = pos;
                    while (next < lines.length && lines[next].trim() === '') next++;
                    if (next >= lines.length || (!wrapped && indentOf(lines[next]) <= indent)) break;
                    pos = next;
                    continue;
                }
                if (!wrapped && indentOf(line) <= indent) break;
                const quoted = value[0] === '"' || value[0] === "'";
                value += ` ${(quoted ? line : stripComment(line)).trim()}`;
                pos++;
            }
            return wrapped && value[0] !== '[' && value[0] !== '{' ? value.replace(/^("(?:[^"\\]|\\.)*"|'(?:[^']|'')*')\s+#.*$/, '$1') : value;
        };

        const parseBlock = (indent) => {
            skipBlank();
            const first = lines[pos];
            if (first === undefined) return null;
            if (first.trim().startsWith('- ') || first.trim() === '-') {
                const arr = [];
                while (pos < lines.length) {
                    skipBlank();
                    if (pos >= lines.length) break;
                    const line = lines[pos];
                    const ind = indentOf(line);
                    const t = line.trim();
                    if (ind !== indent || !(t.startsWith('- ') || t === '-')) break;
                    const rest = t.slice(1).trim();
                    const itemIndent = ind + (t.length - rest.length); // "-   key" may have extra spaces
                    if (rest && /^- /.test(rest)) {
                        // "- - a" is a list in a list
                        lines[pos] = ' '.repeat(itemIndent) + rest;
                        arr.push(parseBlock(itemIndent));
                    } else if (rest && findColon(stripComment(rest)) > 0 && !/^[{[]/.test(rest)) {
                        // "- key: value" starts a map; continue the map at the item's indentation
                        lines[pos] = ' '.repeat(itemIndent) + rest;
                        arr.push(parseBlock(itemIndent));
                    } else {
                        pos++;
                        arr.push(valueAfter(rest, ind));
                    }
                }
                return arr;
            }
            const obj = {};
            while (pos < lines.length) {
                skipBlank();
                if (pos >= lines.length) break;
                const line = lines[pos];
                const ind = indentOf(line);
                if (ind !== indent) {
                    if (ind > indent) throw new Error(`Unexpected indentation on line ${pos + 1}`);
                    break;
                }
                const t = stripComment(line).trim();
                if (t.startsWith('- ')) break;
                const idx = findColon(t);
                if (idx <= 0) throw new Error(`Could not read line ${pos + 1}: "${line.trim().slice(0, 40)}"`);
                const key = scalar(t.slice(0, idx));
                pos++;
                obj[key] = valueAfter(t.slice(idx + 1), ind);
            }
            return obj;
        };

        skipBlank();
        if (pos >= lines.length) return null;
        const firstLine = stripComment(lines[pos]).trim();
        if (firstLine.startsWith('{') || firstLine.startsWith('[')) return JSON.parse(text);
        const doc = parseBlock(indentOf(lines[pos]));
        skipBlank();
        // Better to say so than to import half a file
        if (pos < lines.length) throw new Error(`Could not read line ${pos + 1}: "${lines[pos].trim().slice(0, 40)}"`);
        return doc;
    };

    // ------------------------------------------------------------------
    // OpenAPI 3 / Swagger 2
    // ------------------------------------------------------------------
    const parseSpecText = (text) => {
        const trimmed = text.trim();
        if (/^[{[]/.test(trimmed)) return JSON.parse(trimmed);
        return parseYAML(text);
    };

    const isSpec = (doc) => doc && typeof doc === 'object' && (typeof doc.openapi === 'string' || String(doc.swagger || '').startsWith('2')) && doc.paths;

    const openApiToRequests = (spec) => {
        if (!isSpec(spec)) throw new Error('Not an OpenAPI 3 or Swagger 2 document');
        const isV2 = !!spec.swagger;
        const title = spec.info?.title || 'Imported API';

        const resolveRef = (obj, seen = new Set()) => {
            if (!obj || typeof obj !== 'object' || !obj.$ref) return obj;
            if (seen.has(obj.$ref) || !obj.$ref.startsWith('#/')) return {};
            seen.add(obj.$ref);
            const target = obj.$ref.slice(2).split('/').reduce((o, k) => o?.[k.replace(/~1/g, '/').replace(/~0/g, '~')], spec);
            return resolveRef(target, seen) || {};
        };

        // Example value from a schema (examples first, then types)
        const sample = (schemaIn, depth = 0, seen = new Set()) => {
            const schema = resolveRef(schemaIn);
            if (!schema || depth > 6) return null;
            if (schemaIn?.$ref) { if (seen.has(schemaIn.$ref)) return {}; seen = new Set(seen).add(schemaIn.$ref); }
            if (schema.example !== undefined) return schema.example;
            if (schema.default !== undefined) return schema.default;
            if (Array.isArray(schema.enum) && schema.enum.length) return schema.enum[0];
            const combo = schema.allOf || schema.oneOf || schema.anyOf;
            if (combo) {
                if (schema.allOf) {
                    const parts = schema.allOf.map(s => sample(s, depth + 1, seen)).filter(v => v != null);
                    // allOf around a single simple type (often just to add a description) is that type
                    if (parts.length && parts.every(v => typeof v !== 'object' || Array.isArray(v)) && !schema.properties) return parts[0];
                    const own = schema.properties ? sample({ type: 'object', properties: schema.properties }, depth + 1, seen) : {};
                    return Object.assign({}, ...parts.filter(v => typeof v === 'object'), own);
                }
                return sample(combo[0], depth + 1, seen);
            }
            const type = Array.isArray(schema.type) ? schema.type[0] : schema.type;
            if (type === 'object' || schema.properties) {
                return Object.fromEntries(Object.entries(schema.properties || {}).map(([k, v]) => [k, sample(v, depth + 1, seen)]));
            }
            if (type === 'array') return [sample(schema.items, depth + 1, seen)];
            if (type === 'integer' || type === 'number') return 0;
            if (type === 'boolean') return true;
            if (type === 'string') {
                return { 'date-time': new Date(0).toISOString(), date: '1970-01-01', email: 'user@example.com', uuid: '00000000-0000-0000-0000-000000000000', uri: 'https://example.com' }[schema.format] || 'string';
            }
            return null;
        };

        let baseUrl = '{{base_url}}';
        if (isV2) {
            if (spec.host) baseUrl = `${(spec.schemes || ['https'])[0]}://${spec.host}${spec.basePath && spec.basePath !== '/' ? spec.basePath : ''}`;
        } else if (spec.servers?.[0]?.url) {
            const server = spec.servers[0];
            let u = server.url.replace(/\{(\w+)\}/g, (m, name) => server.variables?.[name]?.default ?? `{{${name}}}`);
            if (/^https?:\/\//.test(u)) baseUrl = u.replace(/\/$/, '');
            else if (u.startsWith('/') && u !== '/') baseUrl = `{{base_url}}${u.replace(/\/$/, '')}`;
        }

        const requests = [];
        const methods = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];
        Object.entries(spec.paths || {}).forEach(([path, pathItemIn]) => {
            const pathItem = resolveRef(pathItemIn) || {};
            methods.forEach(m => {
                const op = pathItem[m];
                if (!op) return;
                // An operation's parameter replaces the path's parameter of the same name and place
                const byKey = new Map();
                [...(pathItem.parameters || []), ...(op.parameters || [])].map(p => resolveRef(p)).filter(p => p?.name || p?.in === 'body')
                    .forEach(p => byKey.set(`${p.in}:${p.name}`, p));
                const params = [...byKey.values()];
                const exampleOf = (p) => {
                    const schema = resolveRef(p.schema);
                    const v = p.example ?? resolveRef(Object.values(p.examples || {})[0])?.value ?? schema?.example ?? schema?.default ?? p.default ?? (schema?.enum || p.enum || [])[0];
                    return v === undefined || v === null ? '' : (typeof v === 'object' ? (Array.isArray(v) ? v.join(',') : JSON.stringify(v)) : String(v));
                };
                const rawParams = params.filter(p => p.in === 'query').map(p => ({ key: p.name, value: exampleOf(p), enabled: !!p.required }));
                const rawHeaders = params.filter(p => p.in === 'header').map(p => ({ key: p.name, value: exampleOf(p), enabled: true }));
                const url = baseUrl + path.replace(/\{([^}]+)\}/g, (match, name) => `{{${name}}}`);

                const request = blankRequest({ method: m.toUpperCase(), url, rawParams, rawHeaders });
                request.params = rowsToObject(rawParams);
                request.headers = rowsToObject(rawHeaders);

                // Body
                let bodySchema = null, mediaType = null, mediaExample;
                if (isV2) {
                    const bodyParam = params.find(p => p.in === 'body');
                    const formParams = params.filter(p => p.in === 'formData');
                    if (bodyParam) { bodySchema = bodyParam.schema; mediaType = (op.consumes || spec.consumes || ['application/json'])[0]; }
                    else if (formParams.length) {
                        const multipart = formParams.some(p => p.type === 'file') || (op.consumes || []).includes('multipart/form-data');
                        if (multipart) {
                            request.bodyFormat = 'form-data';
                            request.rawFormData = formParams.map(p => p.type === 'file'
                                ? { key: p.name, type: 'file', value: '', filename: '', contentType: '', enabled: true }
                                : { key: p.name, type: 'text', value: exampleOf(p), enabled: true });
                        } else {
                            request.bodyFormat = 'urlencoded';
                            request.rawUrlencoded = formParams.map(p => ({ key: p.name, value: exampleOf(p), enabled: true }));
                        }
                    }
                } else if (op.requestBody) {
                    const content = resolveRef(op.requestBody).content || {};
                    mediaType = Object.keys(content).find(t => t.includes('json')) || Object.keys(content)[0];
                    const media = content[mediaType] || {};
                    bodySchema = media.schema;
                    mediaExample = media.example ?? resolveRef(Object.values(media.examples || {})[0])?.value;
                }
                if (mediaType && request.bodyFormat === 'none') {
                    const value = mediaExample !== undefined ? mediaExample : sample(bodySchema);
                    if (mediaType.includes('json')) {
                        request.bodyFormat = 'json';
                        request.body = JSON.stringify(value ?? {}, null, 2);
                    } else if (mediaType.includes('x-www-form-urlencoded') || mediaType.includes('multipart')) {
                        const props = resolveRef(bodySchema)?.properties || {};
                        const rows = Object.entries(props).map(([k, v]) => ({ key: k, value: (() => { const s = sample(v); return s == null || typeof s === 'object' ? '' : String(s); })(), enabled: true }));
                        if (mediaType.includes('multipart')) {
                            request.bodyFormat = 'form-data';
                            const isFile = (name) => {
                                const schema = resolveRef(props[name]) || {};
                                const item = schema.type === 'array' ? resolveRef(schema.items) || {} : schema;
                                return item.format === 'binary' || !!item.contentMediaType;
                            };
                            request.rawFormData = rows.map(r => (isFile(r.key)
                                ? { ...r, type: 'file', value: '', filename: '', contentType: '' }
                                : { ...r, type: 'text' }));
                        } else {
                            request.bodyFormat = 'urlencoded';
                            request.rawUrlencoded = rows;
                        }
                    } else if (mediaType.includes('xml')) {
                        request.bodyFormat = 'xml';
                        request.body = typeof value === 'string' ? value : '';
                    } else {
                        request.bodyFormat = 'text';
                        request.body = typeof value === 'string' ? value : (value == null ? '' : JSON.stringify(value, null, 2));
                    }
                }

                request.id = makeId('req');
                request.name = op.summary || op.operationId || `${m.toUpperCase()} ${path}`;
                const tag = op.tags?.[0];
                request.folder = tag ? `${title} / ${tag}` : title;
                requests.push(request);
            });
        });
        if (!requests.length) throw new Error('The spec has no operations to import');
        return { title, requests };
    };

    window.Importers = { blankRequest, looksLikeCurl, parseCurl, parseYAML, parseSpecText, isSpec, openApiToRequests, makeId };
})();
