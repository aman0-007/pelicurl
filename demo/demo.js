// The demo on GitHub Pages. It is the real app with one change: a page without a server cannot
// pass requests on, so https://shop.example is answered right here, and any other address is
// asked straight from the visitor's browser. Loaded after the app's core and before app.js.
(() => {
    const SHOP = 'https://shop.example';
    const TOKEN = 'demo-7f3a91';

    // ------------------------------------------------------------------
    // The sample API
    // ------------------------------------------------------------------
    const books = [
        { id: 1, title: 'The Left Hand of Darkness', author: 'Ursula K. Le Guin', price: 11.5, inStock: true },
        { id: 2, title: 'Invisible Cities', author: 'Italo Calvino', price: 9.75, inStock: true },
        { id: 3, title: 'Kindred', author: 'Octavia E. Butler', price: 10.2, inStock: false },
        { id: 4, title: 'The Summer Book', author: 'Tove Jansson', price: 8.9, inStock: true }
    ];

    const header = (headers, name) => Object.entries(headers || {}).find(([k]) => k.toLowerCase() === name)?.[1];

    const shop = (url, { method = 'GET', headers, body }) => {
        const path = url.pathname.replace(/\/+$/, '') || '/';
        const readJson = () => { try { return JSON.parse(body); } catch { return null; } };

        if (path === '/' && method === 'GET') {
            return [200, { name: 'Sample bookshop', try: ['GET /books?q=le', 'GET /books/1', 'POST /login', 'POST /orders', 'ANY /echo'] }];
        }
        if (path === '/echo') return [200, { method, url: url.href, headers: headers || {}, body: body ?? null }];
        if (path === '/login' && method === 'POST') {
            const user = readJson()?.user;
            return user ? [200, { token: TOKEN, user: { id: 42, name: String(user) } }] : [400, { error: 'Send a JSON body like {"user": "ada"}' }];
        }
        if (path === '/books' && method === 'GET') {
            const q = (url.searchParams.get('q') || '').toLowerCase();
            const found = books.filter(b => `${b.title} ${b.author}`.toLowerCase().includes(q));
            return [200, { total: found.length, books: found }];
        }
        const id = /^\/books\/(\d+)$/.exec(path)?.[1];
        if (id && method === 'GET') {
            const book = books.find(b => b.id === Number(id));
            return book ? [200, book] : [404, { error: `There is no book ${id}` }];
        }
        if (path === '/orders' && method === 'POST') {
            if (header(headers, 'authorization') !== `Bearer ${TOKEN}`) return [401, { error: 'Log in first: POST /login gives you a token' }];
            const { bookId, quantity = 1 } = readJson() || {};
            const book = books.find(b => b.id === Number(bookId));
            if (!book) return [400, { error: 'Send a JSON body like {"bookId": 1, "quantity": 2}' }];
            if (!book.inStock) return [409, { error: `"${book.title}" is sold out` }];
            return [201, { orderId: 981, book: book.title, quantity, total: Number((book.price * quantity).toFixed(2)), status: 'paid' }];
        }
        return [404, { error: `There is no ${method} ${path}. Send GET ${SHOP} to see what there is` }];
    };

    const REASONS = { 200: 'OK', 201: 'Created', 400: 'Bad Request', 401: 'Unauthorized', 404: 'Not Found', 409: 'Conflict' };

    // Long enough to see the app working
    const pause = (ms, signal) => new Promise((resolve, reject) => {
        const stop = () => { clearTimeout(timer); reject(new DOMException('Aborted', 'AbortError')); };
        const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
        if (signal?.aborted) stop();
        else signal?.addEventListener('abort', stop, { once: true });
    });

    const answer = async (url, payload, signal) => {
        await pause(300 + Math.random() * 250, signal);
        const [status, data] = shop(url, payload);
        const text = JSON.stringify(data);
        return {
            status, statusText: REASONS[status], url: url.href, redirected: false, data, text,
            sizeBytes: new TextEncoder().encode(text).length,
            headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-demo': 'answered inside this page' }
        };
    };

    // ------------------------------------------------------------------
    // Everything else, from the browser
    // ------------------------------------------------------------------
    const fromBase64 = (text) => Uint8Array.from(atob(text || ''), c => c.charCodeAt(0));

    const buildBody = (payload) => {
        if (['GET', 'HEAD'].includes(payload.method)) return undefined;
        if (payload.isMultipart) {
            const form = new FormData();
            (payload.multipartFields || []).forEach(f => {
                if (f.type === 'file') form.append(f.key, new Blob([fromBase64(f.value)], { type: f.contentType || '' }), f.filename || 'file.bin');
                else form.append(f.key, f.value ?? '');
            });
            return form;
        }
        if (payload.isBinary) return fromBase64(payload.binaryBody);
        return payload.body || undefined;
    };

    const askDirectly = async (url, payload, signal) => {
        const giveUp = AbortSignal.timeout(payload.timeoutMs || 30000);
        const headers = new Headers();
        Object.entries(payload.headers || {}).forEach(([k, v]) => {
            if (payload.isMultipart && k.toLowerCase() === 'content-type') return; // the browser adds the boundary
            headers.set(k, v);
        });
        let res, buffer;
        try {
            res = await fetch(url, {
                method: payload.method, headers, body: buildBody(payload), credentials: 'omit',
                redirect: payload.followRedirects === false ? 'manual' : 'follow',
                signal: signal ? AbortSignal.any([signal, giveUp]) : giveUp
            });
            if (res.type === 'opaqueredirect') throw new TypeError('hidden redirect');
            buffer = await res.arrayBuffer();
        } catch (err) {
            if (signal?.aborted) throw err;
            if (giveUp.aborted) throw new Error('Request timed out');
            throw new Error(`The demo could not read an answer from ${url.host}. It asks from inside your browser, which most APIs do not allow. Pelicurl on your own computer has no such limit. Here, try ${SHOP}/books`);
        }

        const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
        const common = { status: res.status, statusText: res.statusText, url: res.url, redirected: res.redirected, headers: Object.fromEntries(res.headers), sizeBytes: buffer.byteLength };
        if (buffer.byteLength && /^(image|audio|video|font)\/|^application\/(pdf|zip|gzip|octet-stream)$/.test(type)) {
            let binary = '';
            new Uint8Array(buffer).forEach(b => { binary += String.fromCharCode(b); });
            return { ...common, data: { _isBinary: true, mimeType: type, sizeBytes: buffer.byteLength, dataUri: `data:${type};base64,${btoa(binary)}`, preview: `[Binary Data: ${type}, ${buffer.byteLength} bytes]` } };
        }
        const text = new TextDecoder().decode(buffer);
        try {
            const data = JSON.parse(text);
            if (data && typeof data === 'object') return { ...common, data, text };
        } catch { /* not JSON */ }
        return { ...common, data: text };
    };

    ApiService.sendToProxy = async (payload, signal) => {
        let url;
        try { url = new URL(payload.targetUrl); } catch { throw new Error(`Invalid URL: "${payload.targetUrl}" is not a valid URL`); }
        return url.hostname === new URL(SHOP).hostname ? answer(url, payload, signal) : askDirectly(url, payload, signal);
    };

    // ------------------------------------------------------------------
    // Something to press on the first visit
    // ------------------------------------------------------------------
    StorageService.getDefaultProfiles = () => ({
        activeProfile: 'Development',
        profiles: { Development: { base: SHOP, user: 'ada' }, Production: { base: SHOP, user: 'grace' } }
    });

    StorageService.getDefaultChains = () => [{
        id: 'demo_buy_a_book',
        name: 'Buy a book',
        steps: [
            {
                id: 'demo_login', name: 'Log in', enabled: true, method: 'POST', url: '{{base}}/login', headers: {}, bodyFormat: 'json', body: '{\n  "user": "{{user}}"\n}',
                extracts: [{ id: 'e1', target: 'body_json', sourcePath: '$.token', variableName: 'token' }],
                assertions: [{ id: 'a1', type: 'status_equals', value: '200' }]
            },
            {
                id: 'demo_find', name: 'Find books', enabled: true, method: 'GET', url: '{{base}}/books?q=le', headers: {},
                extracts: [{ id: 'e2', target: 'body_json', sourcePath: '$.books[0].id', variableName: 'bookId' }],
                assertions: [{ id: 'a2', type: 'status_equals', value: '200' }]
            },
            {
                id: 'demo_order', name: 'Place order', enabled: true, method: 'POST', url: '{{base}}/orders', headers: { Authorization: 'Bearer {{token}}' }, bodyFormat: 'json', body: '{\n  "bookId": {{bookId}},\n  "quantity": 2\n}',
                extracts: [{ id: 'e3', target: 'body_json', sourcePath: '$.orderId', variableName: 'orderId' }],
                assertions: [{ id: 'a3', type: 'status_equals', value: '201' }]
            }
        ]
    }];

    if (localStorage.getItem('apiTabs') === null) {
        const request = (extra) => ({ ...Importers.blankRequest(), ...extra });
        const find = request({
            method: 'GET', url: '{{base}}/books', params: { q: 'le' }, rawParams: [{ key: 'q', value: 'le', enabled: true }],
            testScript: "api.test('finds a book', () => {\n  api.expect(api.response.status).toBe(200);\n  api.expect(api.response.json().books.length).toBeGreaterThan(0);\n});"
        });
        const login = request({ method: 'POST', url: '{{base}}/login', bodyFormat: 'json', body: '{\n  "user": "{{user}}"\n}' });
        StorageService.set('apiTabs', { activeTabId: 'demo_1', tabs: [{ id: 'demo_1', collectionId: 'demo_find', state: find }, { id: 'demo_2', collectionId: 'demo_login', state: login }] });
        if (!StorageService.get('apiCollections').length) {
            StorageService.set('apiCollections', [{ ...find, id: 'demo_find', name: 'Find books', folder: 'Bookshop' }, { ...login, id: 'demo_login', name: 'Log in', folder: 'Bookshop' }]);
        }
    }
})();
