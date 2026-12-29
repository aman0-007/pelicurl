window.StorageService = {
    getDefaultProfiles() {
        return {
            activeProfile: 'Development',
            profiles: {
                'Development': {
                    'base_url': 'https://jsonplaceholder.typicode.com',
                    'api_key': 'dev_sec_98127391',
                    'userId': '1',
                    'authorName': 'Leanne Graham'
                },
                'Staging': {
                    'base_url': 'https://jsonplaceholder.typicode.com',
                    'api_key': 'staging_sec_55482310',
                    'userId': '1',
                    'authorName': 'Leanne Graham'
                },
                'Production': {
                    'base_url': 'https://jsonplaceholder.typicode.com',
                    'api_key': 'prod_live_token_7781',
                    'userId': '1',
                    'authorName': 'Leanne Graham'
                }
            }
        };
    },
    getProfilesData() {
        const stored = localStorage.getItem('apiEnvProfiles');
        if (stored) {
            try {
                const parsed = JSON.parse(stored);
                if (parsed && parsed.profiles && Object.keys(parsed.profiles).length > 0) {
                    if (!parsed.activeProfile || !parsed.profiles[parsed.activeProfile]) {
                        parsed.activeProfile = Object.keys(parsed.profiles)[0];
                    }
                    return parsed;
                }
            } catch (e) {}
        }
        // Seamless migration from legacy flat apiEnv
        const oldEnv = localStorage.getItem('apiEnv');
        if (oldEnv) {
            try {
                const parsedOld = JSON.parse(oldEnv);
                if (parsedOld && typeof parsedOld === 'object' && Object.keys(parsedOld).length > 0) {
                    const migrated = this.getDefaultProfiles();
                    migrated.profiles['Development'] = parsedOld;
                    this.setProfilesData(migrated);
                    return migrated;
                }
            } catch (e) {}
        }
        const defaults = this.getDefaultProfiles();
        this.setProfilesData(defaults);
        return defaults;
    },
    setProfilesData(data) {
        this.write('apiEnvProfiles', data);
        window.dispatchEvent(new Event('envChanged'));
    },
    // Secret variables: values masked in the UI and left out of backups unless asked.
    // Stored as { secrets: { [profile]: [keys] } } next to the profiles.
    getSecretKeys(profile = null) {
        const data = this.getProfilesData();
        return (data.secrets || {})[profile || data.activeProfile] || [];
    },
    isSecret(key, profile = null) {
        return this.getSecretKeys(profile).includes(key);
    },
    getActiveProfileName() {
        return this.getProfilesData().activeProfile || 'Development';
    },
    setActiveProfile(name) {
        const data = this.getProfilesData();
        if (data.profiles[name]) {
            data.activeProfile = name;
            this.setProfilesData(data);
            window.dispatchEvent(new CustomEvent('profileChanged', { detail: { profile: name } }));
        }
    },
    getActiveEnv() {
        const data = this.getProfilesData();
        return (data.profiles && data.profiles[data.activeProfile]) || {};
    },
    // Merge variables into the active environment profile
    updateActiveEnv(vars) {
        const data = this.getProfilesData();
        data.profiles[data.activeProfile] = { ...(data.profiles[data.activeProfile] || {}), ...vars };
        this.setProfilesData(data);
    },
    get(key) {
        try {
            const list = JSON.parse(localStorage.getItem(key) || '[]');
            return Array.isArray(list) ? list : [];
        } catch (e) { return []; }
    },
    set(key, val, options) {
        return this.write(key, val, options);
    },
    // Returns false (and says so) when the browser's storage is full, instead of failing silently
    write(key, val, { quiet = false } = {}) {
        try {
            localStorage.setItem(key, JSON.stringify(val));
            return true;
        } catch (e) {
            console.warn(`Could not store ${key}:`, e);
            if (!quiet) Toast.show('Not saved: browser storage is full. Delete large saved requests or workflows first.', 'error');
            return false;
        }
    },
    // A copy of a request without file contents, which would quickly fill the browser's storage
    withoutFiles(state) {
        return {
            ...state,
            binaryFile: state.binaryFile ? { ...state.binaryFile, base64: '' } : null,
            rawFormData: (state.rawFormData || []).map(f => (f.type === 'file' ? { ...f, value: '', filename: '' } : f))
        };
    },
    generateId() { return '_' + Math.random().toString(36).substr(2, 9); },
    // Fill in {{variables}}, from the active environment unless other values are given
    applyEnv(str, vars = this.getActiveEnv()) {
        if (!str || typeof str !== 'string') return str;
        return str.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (match, key) => Object.hasOwn(vars, key) && vars[key] != null ? vars[key] : match);
    },
    // Substitute variables in every string of an object (keys too); file contents are left alone
    applyEnvDeep(value) {
        if (typeof value === 'string') return this.applyEnv(value);
        if (Array.isArray(value)) return value.map(v => this.applyEnvDeep(v));
        if (value && typeof value === 'object') {
            return Object.fromEntries(Object.entries(value).map(([k, v]) =>
                [this.applyEnv(k), (k === 'base64' || (k === 'value' && value.type === 'file')) ? v : this.applyEnvDeep(v)]));
        }
        return value;
    },
    // Names of {{variables}} used in the given strings that the active environment doesn't define
    findUndefinedVars(strings) {
        const env = this.getActiveEnv();
        const missing = new Set();
        for (const str of strings) {
            if (typeof str !== 'string' || !str.includes('{{')) continue;
            for (const m of str.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)) {
                if (!Object.hasOwn(env, m[1])) missing.add(m[1]);
            }
        }
        return [...missing];
    },
    getDefaultChains() {
        return [
            {
                id: 'chain_json_placeholder',
                name: 'JSONPlaceholder User & Post Chain',
                description: 'Fetches active user details, extracts user ID and author name, publishes a post with dynamic templating, and queries posts.',
                auth: {
                    type: 'none',
                    token: '',
                    prefix: 'Bearer',
                    user: '',
                    pass: '',
                    keyName: '',
                    keyValue: '',
                    keyAddTo: 'header'
                },
                steps: [
                    {
                        id: 'step_fetch_user',
                        name: 'Fetch Active User',
                        enabled: true,
                        method: 'GET',
                        url: 'https://jsonplaceholder.typicode.com/users/1',
                        headers: {},
                        authType: 'inherit',
                        bodyFormat: 'none',
                        body: '',
                        params: {},
                        extracts: [
                            { id: 'ext_1', target: 'body_json', sourcePath: 'id', variableName: 'userId', saveToEnv: true },
                            { id: 'ext_2', target: 'body_json', sourcePath: 'name', variableName: 'authorName', saveToEnv: true }
                        ],
                        assertions: [
                            { id: 'ass_1', type: 'status_equals', value: '200' },
                            { id: 'ass_2', type: 'json_path_exists', path: 'id', value: 'id' }
                        ]
                    },
                    {
                        id: 'step_create_post',
                        name: 'Create Chained Post',
                        enabled: true,
                        method: 'POST',
                        url: 'https://jsonplaceholder.typicode.com/posts',
                        headers: { 'Content-Type': 'application/json' },
                        authType: 'inherit',
                        bodyFormat: 'json',
                        body: '{\n  "userId": {{userId}},\n  "title": "Post published by {{authorName}}",\n  "body": "Automated pipeline test run by a Pelicurl workflow."\n}',
                        params: {},
                        extracts: [
                            { id: 'ext_3', target: 'body_json', sourcePath: 'id', variableName: 'newPostId', saveToEnv: true }
                        ],
                        assertions: [
                            { id: 'ass_3', type: 'status_equals', value: '201' },
                            { id: 'ass_4', type: 'body_contains', value: 'Post published by' }
                        ]
                    },
                    {
                        id: 'step_query_posts',
                        name: 'Verify User Posts',
                        enabled: true,
                        method: 'GET',
                        url: 'https://jsonplaceholder.typicode.com/posts?userId={{userId}}',
                        headers: {},
                        authType: 'inherit',
                        bodyFormat: 'none',
                        body: '',
                        params: {},
                        extracts: [],
                        assertions: [
                            { id: 'ass_5', type: 'status_equals', value: '200' },
                            { id: 'ass_6', type: 'json_path_exists', path: '[0].id', value: '[0].id' }
                        ]
                    }
                ]
            }
        ];
    },
    getChains() {
        try {
            const parsed = JSON.parse(localStorage.getItem('apiChains'));
            if (Array.isArray(parsed) && parsed.length > 0) return parsed.filter(Boolean);
        } catch (e) {}
        const defaults = this.getDefaultChains();
        this.saveChains(defaults);
        return defaults;
    },
    restoreDefaultWorkflow() {
        const sample = this.getDefaultChains()[0];
        this.saveChains([sample, ...this.getChains().filter(c => c.id !== sample.id)]);
    },
    saveChains(chains) {
        return this.write('apiChains', chains);
    },
    getChain(id) {
        const chains = this.getChains();
        return chains.find(c => c.id === id) || chains[0];
    },
    saveChain(updatedChain) {
        const chains = this.getChains();
        const idx = chains.findIndex(c => c.id === updatedChain.id);
        if (idx !== -1) {
            chains[idx] = updatedChain;
        } else {
            chains.push(updatedChain);
        }
        this.saveChains(chains);
        return updatedChain;
    },
    deleteChain(id) {
        const chains = this.getChains().filter(c => c.id !== id);
        this.saveChains(chains.length ? chains : this.getDefaultChains());
    }
};

window.encodeBasicAuth = (user, pass) => {
    // btoa() only accepts Latin-1; encode as UTF-8 first so non-ASCII credentials don't throw
    const bytes = new TextEncoder().encode(`${user}:${pass}`);
    let bin = '';
    bytes.forEach(b => { bin += String.fromCharCode(b); });
    return btoa(bin);
};

// JSON.parse rounds numbers above 2^53, so ids like 12345678901234567890 would be shown, copied
// and sent wrongly. These helpers work on the text itself and keep every digit.
window.JsonText = {
    BIG: '\uE000', // marks a number that is kept as text (a private-use character, never in real data)
    TOKENS: /"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\],:]|[^\s{}[\],:"]+/g,

    // Re-indent JSON without changing any value. Throws if the text isn't valid JSON.
    format(text, indent = 2) {
        JSON.parse(text);
        const tokens = text.match(this.TOKENS) || [];
        const out = [];
        let depth = 0;
        const newline = () => `\n${' '.repeat(depth * indent)}`;
        for (let i = 0; i < tokens.length; i++) {
            const t = tokens[i];
            if (t === '{' || t === '[') {
                if (tokens[i + 1] === '}' || tokens[i + 1] === ']') { out.push(t, tokens[++i]); continue; }
                depth++;
                out.push(t, newline());
            } else if (t === '}' || t === ']') {
                depth--;
                out.push(newline(), t);
            } else if (t === ',') out.push(t, newline());
            else if (t === ':') out.push(': ');
            else out.push(t);
        }
        return out.join('');
    },

    isRounded(token) {
        return /^-?\d{16,}$/.test(token) && String(Number(token)) !== token;
    },

    hasBigNumbers(text) {
        return /\d{16}/.test(text) && (text.match(this.TOKENS) || []).some(t => this.isRounded(t));
    },

    // Like JSON.parse, but numbers that would be rounded become strings (after `mark`)
    parse(text, mark = '') {
        if (!/\d{16}/.test(text)) return JSON.parse(text);
        JSON.parse(text);
        return JSON.parse(text.replace(this.TOKENS, t => (this.isRounded(t) ? `"${mark}${t}"` : t)));
    }
};

window.FormatterService = {
    escapeXML(value) {
        return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    },
    jsonToXML(value, depth = 1) {
        const pad = '  '.repeat(depth);
        const element = (tag, v) => {
            if (v === null || v === undefined || v === '') return `${pad}<${tag}/>\n`;
            if (typeof v === 'object') return `${pad}<${tag}>\n${this.jsonToXML(v, depth + 1)}${pad}</${tag}>\n`;
            return `${pad}<${tag}>${this.escapeXML(v)}</${tag}>\n`;
        };
        if (typeof value !== 'object' || value === null) return element('item', value);
        if (Array.isArray(value)) return value.map(v => element('item', v)).join('');
        return Object.entries(value).map(([key, v]) => {
            let tag = key.replace(/[^\w.-]/g, '_') || 'item';
            if (!/^[A-Za-z_]/.test(tag)) tag = `_${tag}`; // a name can't start with a digit, dot or dash
            return Array.isArray(v) ? v.map(item => element(tag, item)).join('') : element(tag, v);
        }).join('');
    },
    jsonToCSV(value) {
        const rows = Array.isArray(value) ? value : [value];
        if (!rows.length) return '';
        const isRecord = (row) => row !== null && typeof row === 'object' && !Array.isArray(row);
        const cell = (v) => {
            if (v === null || v === undefined) return '';
            return `"${(typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/"/g, '""')}"`;
        };
        if (!rows.some(isRecord)) return ['"value"', ...rows.map(cell)].join('\n');
        // Rows may have different keys: use every key, in the order they first appear
        const keys = [...new Set(rows.filter(isRecord).flatMap(row => Object.keys(row)))];
        return [keys.map(cell).join(','), ...rows.map(row => keys.map(k => cell(isRecord(row) ? row[k] : undefined)).join(','))].join('\n');
    },
    // `text` is the response exactly as it arrived; without it, `data` is turned back into JSON
    formatOutput(data, fmt, text = null) {
        if (data == null) return 'No data';
        if (typeof data === 'object' && data._isBinary) {
            return `${data.preview}\n\nBase64 Data URI: ${data.dataUri.slice(0, 100)}... (${data.sizeBytes} bytes total)`;
        }
        if (typeof data !== 'object') {
            const str = String(data);
            if (fmt !== 'json' && fmt !== 'auto') return str;
            try { return JsonText.format(str); } catch (e) { return str; }
        }
        const source = text ?? JSON.stringify(data);
        if (fmt === 'text') return text ?? JSON.stringify(data, null, 2);
        if (fmt === 'xml') return `<root>\n${this.jsonToXML(JsonText.parse(source))}</root>`;
        if (fmt === 'csv') return this.jsonToCSV(JsonText.parse(source));
        return JsonText.format(source);
    }
};

window.ApiService = {
    TOKEN_KEY: 'proxyToken',

    // Set a header, replacing one that differs only in upper/lower case
    setHeader(headers, name, value) {
        const existing = Object.keys(headers).find(k => k.toLowerCase() === name.toLowerCase());
        if (existing) delete headers[existing];
        headers[name] = value;
    },
    hasHeader(headers, name) {
        return Object.keys(headers).some(k => k.toLowerCase() === name.toLowerCase());
    },

    // Enabled rows as [key, value] pairs. Rows can repeat a key (?tag=a&tag=b), a plain object can't.
    pairs(rows, fallback = {}) {
        return Array.isArray(rows)
            ? rows.filter(r => r.enabled !== false && r.key).map(r => [r.key, r.value ?? ''])
            : Object.entries(fallback || {});
    },

    // Query string for [key, value] pairs. keepVars leaves {{variables}} readable instead of encoding them.
    encodePairs(pairs, { keepVars = false } = {}) {
        const query = new URLSearchParams(pairs.map(([k, v]) => [k, String(v ?? '')])).toString();
        return keepVars ? query.replace(/%7B%7B([\w.+-]+?)%7D%7D/g, (m, name) => `{{${name.replace(/\+/g, '')}}}`) : query;
    },

    // Add a query string to a URL that may already have one, or a #fragment (which is never sent)
    appendQuery(url, query) {
        if (!query) return url;
        const base = url.split('#')[0];
        const joiner = !base.includes('?') ? '?' : (/[?&]$/.test(base) ? '' : '&');
        return base + joiner + query;
    },

    CONTENT_TYPES: { json: 'application/json', xml: 'application/xml', text: 'text/plain', urlencoded: 'application/x-www-form-urlencoded' },

    // The response body as text, exactly as received where possible
    bodyText(result) {
        const { data, text } = result;
        if (typeof text === 'string') return text;
        if (data && typeof data === 'object') return data._isBinary ? data.preview : JSON.stringify(data);
        return String(data ?? '');
    },

    // `signal` lets the caller cancel; the proxy then aborts the upstream request too.
    // `vars` are the values for {{variables}}: the active environment, unless a workflow passes its own.
    async execute(state, { signal, vars = StorageService.getActiveEnv() } = {}) {
        const fill = (v) => StorageService.applyEnv(v == null ? '' : String(v), vars);
        const method = String(state.method || 'GET').toUpperCase();

        let targetUrl = fill(state.url).trim();
        if (!targetUrl) throw new Error('URL is required');
        if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(targetUrl)) targetUrl = `http://${targetUrl}`;

        const headers = {};
        Object.entries(state.headers || {}).forEach(([k, v]) => { headers[fill(k)] = fill(v); });
        const query = this.pairs(state.rawParams, state.params).map(([k, v]) => [fill(k), fill(v)]);

        // Handle Auth Types
        if (state.authType === 'bearer' && state.authToken) {
            const prefix = state.authPrefix ? fill(state.authPrefix).trim() : 'Bearer';
            const token = fill(state.authToken).trim();
            this.setHeader(headers, 'Authorization', prefix ? `${prefix} ${token}` : token);
        } else if (state.authType === 'basic' && (state.authUser || state.authPass)) {
            this.setHeader(headers, 'Authorization', 'Basic ' + encodeBasicAuth(fill(state.authUser), fill(state.authPass)));
        } else if (state.authType === 'apikey' && state.apiKeyName) {
            const keyName = fill(state.apiKeyName).trim();
            const keyVal = fill(state.apiKeyValue).trim();
            if (state.apiKeyAddTo === 'query') query.push([keyName, keyVal]);
            else this.setHeader(headers, keyName, keyVal);
        }

        const payload = {
            targetUrl: this.appendQuery(targetUrl, this.encodePairs(query)),
            method,
            headers,
            followRedirects: state.followRedirects !== false
        };
        const timeoutSec = Number(state.timeoutSec);
        if (timeoutSec > 0) payload.timeoutMs = timeoutSec * 1000;

        // Handle Body Formats
        const bodyFormat = state.bodyFormat || 'none';
        const defaultContentType = (type) => { if (!this.hasHeader(headers, 'Content-Type')) headers['Content-Type'] = type; };
        if (method === 'GET' || method === 'HEAD' || bodyFormat === 'none') {
            // No body
        } else if (bodyFormat === 'form-data') {
            payload.isMultipart = true;
            payload.multipartFields = (state.rawFormData || []).filter(f => f.enabled !== false && f.key).map(f => {
                if (f.type !== 'file') return { key: fill(f.key), type: 'text', value: fill(f.value) };
                // History and restored tabs don't keep file contents. (An empty file has a name but no contents.)
                if (!f.value && !f.filename) throw new Error(`Choose a file for the form field "${f.key}"`);
                return {
                    key: fill(f.key),
                    type: 'file',
                    filename: f.filename || 'file.bin',
                    contentType: f.contentType || 'application/octet-stream',
                    value: f.value // base64 string
                };
            });
        } else if (bodyFormat === 'urlencoded') {
            payload.body = Array.isArray(state.rawUrlencoded)
                ? this.encodePairs(this.pairs(state.rawUrlencoded).map(([k, v]) => [fill(k), fill(v)]))
                // Raw "a=1&b=2" string (used by workflow steps); also accept one pair per line
                : fill(state.body).split('\n').map(l => l.trim()).filter(Boolean).join('&');
            defaultContentType(this.CONTENT_TYPES.urlencoded);
        } else if (bodyFormat === 'binary') {
            if (!state.binaryFile) throw new Error('Choose a file to send as the request body');
            if (state.binaryFile.base64) {
                payload.isBinary = true;
                payload.binaryBody = state.binaryFile.base64;
                payload.binaryContentType = state.binaryFile.type || 'application/octet-stream';
                defaultContentType(payload.binaryContentType);
            }
        } else {
            payload.body = fill(state.body);
            // An empty body has no type; announcing JSON and sending nothing makes many servers answer 400
            if (payload.body) defaultContentType(this.CONTENT_TYPES[bodyFormat] || 'text/plain');
        }

        return this.sendToProxy(payload, signal);
    },

    async sendToProxy(payload, signal) {
        const proxyHeaders = { 'Content-Type': 'application/json' };
        const token = localStorage.getItem(this.TOKEN_KEY);
        if (token) proxyHeaders['X-Proxy-Token'] = token;

        const res = await fetch('/api/proxy', {
            method: 'POST',
            headers: proxyHeaders,
            body: JSON.stringify(payload),
            signal
        });

        let result;
        try {
            result = await res.json();
        } catch (e) {
            throw new Error(`Proxy returned an invalid response (HTTP ${res.status})`);
        }

        // The server was started with PROXY_TOKEN: ask for it once, remember it, retry
        if (res.status === 401 && result?.code === 'token_required') {
            localStorage.removeItem(this.TOKEN_KEY);
            const entered = await Dialog.prompt(
                token ? 'Wrong access token. Enter the PROXY_TOKEN this server was started with' : 'This proxy needs an access token (PROXY_TOKEN)',
                '', 'Access token');
            if (!entered) throw new Error('Proxy access token required');
            localStorage.setItem(this.TOKEN_KEY, entered);
            return this.sendToProxy(payload, signal);
        }

        if (result && result.error && result.status === undefined) {
            throw new Error(result.details ? `${result.error}: ${result.details}` : result.error);
        }
        return result;
    }
};

// Backup / restore of everything kept in this browser, and single-workflow files.
// Restoring merges: items with the same id are replaced, everything else is kept.
window.BackupService = {
    FORMAT: 'pelicurl',
    OLD_FORMATS: ['api-client-pro'], // the app's earlier name: files made then still work
    VERSION: 1,

    wrap(type, body) {
        return { format: this.FORMAT, version: this.VERSION, type, exportedAt: new Date().toISOString(), ...body };
    },

    createBackup({ includeSecrets = false } = {}) {
        const environments = JSON.parse(JSON.stringify(StorageService.getProfilesData()));
        if (!includeSecrets) {
            Object.entries(environments.secrets || {}).forEach(([profile, keys]) => {
                const vars = environments.profiles[profile];
                if (vars) keys.forEach(k => { if (k in vars) vars[k] = ''; });
            });
        }
        environments.secretsIncluded = includeSecrets;
        return this.wrap('backup', {
            data: {
                environments,
                workflows: StorageService.getChains(),
                collections: StorageService.get('apiCollections'),
                history: StorageService.get('apiHistory')
            }
        });
    },

    isOurs(file) {
        return !!file && (file.format === this.FORMAT || this.OLD_FORMATS.includes(file.format));
    },

    createWorkflowExport(chain) {
        return this.wrap('workflow', { workflow: chain });
    },

    isWorkflow(w) {
        return w && typeof w === 'object' && typeof w.name === 'string' && Array.isArray(w.steps);
    },

    // Every workflow and step needs an id of its own; files edited by hand may lack or repeat them
    cleanWorkflow(workflow) {
        const copy = JSON.parse(JSON.stringify(workflow));
        const newId = (prefix) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        const ids = new Set();
        copy.id = copy.id ? String(copy.id) : newId('chain');
        copy.steps = copy.steps.filter(s => s && typeof s === 'object').map(s => {
            const id = s.id && !ids.has(String(s.id)) ? String(s.id) : newId('step');
            ids.add(id);
            return { ...s, id };
        });
        return copy;
    },

    // Workflow files are always added as a new workflow (never overwrite one you have)
    importWorkflow(workflow) {
        const copy = this.cleanWorkflow(workflow);
        const chains = StorageService.getChains();
        if (chains.some(c => c.id === copy.id)) copy.id = `chain_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        if (chains.some(c => c.name === copy.name)) copy.name = `${copy.name} (imported)`;
        StorageService.saveChains([...chains, copy]);
        return copy;
    },

    mergeById(current, incoming) {
        const byId = new Map(current.map((item, i) => [item.id ?? `__${i}`, item]));
        incoming.forEach((item, i) => byId.set(item.id ?? `__in${i}`, item));
        return [...byId.values()];
    },

    // Returns a summary of what was restored; throws on files it doesn't understand
    restore(file) {
        if (!file || typeof file !== 'object') throw new Error('Not a valid file');
        if (file.type === 'workflow' || (!file.format && this.isWorkflow(file))) {
            const wf = file.workflow || file;
            if (!this.isWorkflow(wf)) throw new Error('This workflow file is incomplete');
            return { kind: 'workflow', workflow: this.importWorkflow(wf) };
        }
        if (!this.isOurs(file) || file.type !== 'backup' || !file.data) {
            throw new Error('Not a Pelicurl backup or workflow file');
        }
        const { environments, workflows, collections, history } = file.data;
        const isRequest = (item) => item && typeof item === 'object' && typeof item.url === 'string';
        const summary = { kind: 'backup', environments: 0, workflows: 0, collections: 0, history: 0 };

        if (environments?.profiles && typeof environments.profiles === 'object') {
            const current = StorageService.getProfilesData();
            current.secrets = current.secrets || {};
            Object.entries(environments.profiles).forEach(([name, vars]) => {
                if (!vars || typeof vars !== 'object') return;
                const secretKeys = (environments.secrets || {})[name] || [];
                const incoming = { ...vars };
                // Secrets were blanked in the backup: keep the values already here
                if (environments.secretsIncluded === false) {
                    secretKeys.forEach(k => { if (incoming[k] === '' && current.profiles[name]?.[k] !== undefined) delete incoming[k]; });
                }
                current.profiles[name] = { ...(current.profiles[name] || {}), ...incoming };
                if (secretKeys.length) current.secrets[name] = [...new Set([...(current.secrets[name] || []), ...secretKeys])];
                summary.environments++;
            });
            StorageService.setProfilesData(current);
        }
        if (Array.isArray(workflows)) {
            const valid = workflows.filter(w => this.isWorkflow(w)).map(w => this.cleanWorkflow(w));
            StorageService.saveChains(this.mergeById(StorageService.getChains(), valid));
            summary.workflows = valid.length;
        }
        if (Array.isArray(collections)) {
            const valid = collections.filter(isRequest);
            StorageService.set('apiCollections', this.mergeById(StorageService.get('apiCollections'), valid));
            summary.collections = valid.length;
        }
        if (Array.isArray(history)) {
            const seen = new Set();
            const valid = history.filter(isRequest);
            const merged = [...valid, ...StorageService.get('apiHistory')]
                .filter(h => {
                    const key = `${h.timestamp}|${h.method}|${h.url}`;
                    return seen.has(key) ? false : seen.add(key);
                })
                .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
                .slice(0, 50);
            StorageService.set('apiHistory', merged);
            summary.history = valid.length;
        }
        return summary;
    }
};

window.ChainService = {
    resolvePath(obj, path) {
        if (!path || obj === null || obj === undefined) return obj;
        // Strip leading $ or $. or $[ if provided
        // ("$ref" or "$id" is a key that merely starts with one)
        const cleanPath = String(path).trim().replace(/^\$(?=[.[]|$)\.?/, '');
        if (!cleanPath) return obj;

        const parts = [];
        // Split into keys: name, .name, [0], ['any key'] (quoted keys may contain dots)
        for (const m of cleanPath.matchAll(/\[\s*(?:'([^']*)'|"([^"]*)"|([^\]]*?))\s*\]|([^.[\]]+)/g)) {
            parts.push(m[1] ?? m[2] ?? m[3] ?? m[4]);
        }
        let current = obj;
        for (let i = 0; i < parts.length; i++) {
            const part = parts[i];
            if (current === null || current === undefined) return undefined;

            if (current[part] !== undefined) {
                current = current[part];
            } else if (Array.isArray(current)) {
                // If current is an array and part is not a numeric index, check first element as fallback
                if (current[0] && current[0][part] !== undefined) {
                    current = current[0][part];
                } else {
                    return undefined;
                }
            } else {
                return undefined;
            }
        }
        return current;
    },

    // Workflow auth uses short keys; steps / the request editor use the long ones
    AUTH_FIELDS: { token: 'authToken', prefix: 'authPrefix', user: 'authUser', pass: 'authPass', keyName: 'apiKeyName', keyValue: 'apiKeyValue', keyAddTo: 'apiKeyAddTo' },

    // The auth a step actually uses, in request-editor field names
    resolveAuth(step, workflowAuth) {
        const inherit = !step.authType || step.authType === 'inherit';
        const src = inherit ? (workflowAuth || {}) : step;
        const auth = { authType: (inherit ? src.type : step.authType) || 'none' };
        for (const [short, long] of Object.entries(this.AUTH_FIELDS)) {
            auth[long] = (inherit ? src[short] : src[long]) || '';
        }
        auth.authPrefix = auth.authPrefix || 'Bearer';
        auth.apiKeyAddTo = auth.apiKeyAddTo || 'header';
        return auth;
    },

    // The response as data to pick values from. Large numbers stay exact, as text.
    responseJSON(response) {
        if (response.data?._isBinary) return response.data;
        try { return JsonText.parse(ApiService.bodyText(response)); } catch (e) { return response.data; }
    },

    async executeStep(step, runtimeContext = {}, workflowAuth = null) {
        const startTime = Date.now();
        const logs = [];
        const scriptVars = {};
        const unset = new Set(); // variables that scripts removed
        const applyVarChanges = (changes, target) => Object.entries(changes || {}).forEach(([k, v]) => {
            if (v === null) { unset.add(k); delete target[k]; } else { unset.delete(k); target[k] = v; }
        });

        // Pre-request script: sees the step before variables are filled in, can set env/workflow variables
        // and change the request. Its changes apply to this request.
        let template = { method: step.method || 'GET', url: step.url || '', headers: { ...(step.headers || {}) }, params: { ...(step.params || {}) }, body: step.body || '' };
        if (ScriptRunner.hasCode(step.preScript)) {
            const pre = await ScriptRunner.run(step.preScript, { env: StorageService.getActiveEnv(), vars: { ...runtimeContext }, request: template });
            logs.push(...pre.logs.map(l => ({ ...l, phase: 'pre' })));
            ScriptRunner.applyEnvChanges(pre.envChanges);
            applyVarChanges(pre.varChanges, scriptVars);
            if (pre.error) {
                return { passed: false, duration: Date.now() - startTime, error: `Pre-request script error: ${pre.error}`, status: 0, statusText: 'Script error', headers: {}, data: null, extracted: scriptVars, unset: [...unset], assertions: [], logs };
            }
            if (pre.request) template = { ...template, ...pre.request };
        }

        const runtime = { ...runtimeContext, ...scriptVars };
        unset.forEach(k => delete runtime[k]);
        const context = { ...StorageService.getActiveEnv(), ...runtime };
        const sub = (v) => StorageService.applyEnv(v == null ? '' : String(v), context);

        const requestState = {
            ...this.resolveAuth(step, workflowAuth),
            method: template.method,
            url: template.url,
            headers: template.headers,
            params: template.params,
            bodyFormat: step.bodyFormat || 'none',
            body: template.body,
            rawFormData: step.rawFormData,
            binaryFile: step.binaryFile,
            followRedirects: step.followRedirects,
            timeoutSec: step.timeoutSec
        };

        let response;
        const requestStart = Date.now(); // scripts don't count towards the response time
        try {
            response = await ApiService.execute(requestState, { vars: context });
        } catch (err) {
            return {
                passed: false,
                duration: Date.now() - startTime,
                error: err.message || 'Request failed',
                status: 0,
                statusText: 'Network Error',
                headers: {},
                data: null,
                extracted: scriptVars,
                unset: [...unset],
                assertions: [],
                logs
            };
        }

        const duration = Date.now() - requestStart;
        const json = this.responseJSON(response);
        const bodyText = ApiService.bodyText(response);
        // Text checks shouldn't depend on how the server spaces its JSON
        const compactText = response.data && typeof response.data === 'object' ? JSON.stringify(response.data) : bodyText;
        const findHeader = (name) => {
            const target = String(name || '').trim().toLowerCase();
            const hit = Object.entries(response.headers || {}).find(([k]) => k.toLowerCase() === target);
            return hit ? hit[1] : undefined;
        };

        // Extractions
        const extracted = { ...scriptVars };
        const envUpdates = {};
        for (const ext of step.extracts || []) {
            if (!ext.variableName) continue;
            const val = ext.target === 'status' ? response.status
                : ext.target === 'header' ? findHeader(ext.sourcePath)
                : this.resolvePath(json, ext.sourcePath);
            if (val === undefined || val === null) continue;
            const strVal = typeof val === 'object' ? JSON.stringify(val) : String(val);
            extracted[ext.variableName] = strVal;
            if (ext.saveToEnv) envUpdates[ext.variableName] = strVal;
        }
        if (Object.keys(envUpdates).length) StorageService.updateActiveEnv(envUpdates);

        // Assertions (none = any 2xx/3xx passes)
        const assertionResults = (step.assertions || []).map(a => {
            const expected = sub(a.value);
            const path = a.path || a.value || '';
            switch (a.type) {
                case 'status_equals': {
                    const passed = String(response.status) === expected;
                    return { type: a.type, passed, message: passed ? `Status is ${response.status}` : `Expected status ${expected}, got ${response.status}` };
                }
                case 'response_time_lt': {
                    const limit = Number(expected) || 2000;
                    const passed = duration < limit;
                    return { type: a.type, passed, message: passed ? `${duration}ms < ${limit}ms` : `${duration}ms exceeded ${limit}ms` };
                }
                case 'body_contains': {
                    const passed = bodyText.includes(expected) || compactText.includes(expected);
                    return { type: a.type, passed, message: passed ? `Body contains "${expected}"` : `Body does not contain "${expected}"` };
                }
                case 'json_path_exists': {
                    const v = this.resolvePath(json, path);
                    const passed = v !== undefined && v !== null;
                    return { type: a.type, passed, message: passed ? `"${path}" found` : `"${path}" not found` };
                }
                case 'json_path_equals': {
                    const v = this.resolvePath(json, a.path);
                    const actual = v == null ? '' : (typeof v === 'object' ? JSON.stringify(v) : String(v));
                    const passed = actual === expected;
                    return { type: a.type, passed, message: passed ? `"${a.path}" is "${expected}"` : `"${a.path}" is "${actual}", expected "${expected}"` };
                }
                default:
                    return { type: a.type, passed: false, message: `Unknown assertion type "${a.type}"` };
            }
        });

        // Test script: its api.test() results count as assertions
        if (ScriptRunner.hasCode(step.testScript)) {
            const test = await ScriptRunner.run(step.testScript, {
                env: StorageService.getActiveEnv(),
                vars: { ...runtime, ...extracted },
                response: { status: response.status, statusText: response.statusText, headers: response.headers || {}, body: bodyText, time: duration }
            });
            logs.push(...test.logs.map(l => ({ ...l, phase: 'test' })));
            ScriptRunner.applyEnvChanges(test.envChanges);
            applyVarChanges(test.varChanges, extracted);
            test.tests.forEach(t => assertionResults.push({ type: 'script', passed: t.passed, message: t.passed ? t.name : `${t.name}: ${t.error}` }));
            if (test.error) assertionResults.push({ type: 'script', passed: false, message: `Test script error: ${test.error}` });
        }

        const passed = assertionResults.length
            ? assertionResults.every(r => r.passed)
            : response.status >= 200 && response.status < 400;

        return {
            passed,
            duration,
            error: response.error || null,
            status: response.status,
            statusText: response.statusText,
            headers: response.headers,
            data: response.data,
            text: response.text,
            extracted,
            unset: [...unset].filter(k => !(k in extracted)),
            assertions: assertionResults,
            logs
        };
    },

    // Wait, checking for a stop request every 100ms. Resolves false if stopped.
    async wait(ms, isCancelled) {
        const end = Date.now() + ms;
        while (Date.now() < end) {
            if (isCancelled()) return false;
            await new Promise(r => setTimeout(r, Math.min(100, end - Date.now())));
        }
        return !isCancelled();
    },

    // Runs a step honouring its "wait before" and "retries" options
    async executeStepWithOptions(step, runtimeContext, workflowAuth, isCancelled, onRetry) {
        const delayMs = Math.max(0, Number(step.delayMs) || 0);
        const retries = Math.min(10, Math.max(0, Number(step.retries) || 0));
        const retryDelayMs = Math.max(0, Number(step.retryDelayMs ?? 1000) || 0);
        if (delayMs && !(await this.wait(delayMs, isCancelled))) return null;
        let result;
        for (let attempt = 0; attempt <= retries; attempt++) {
            if (attempt > 0) {
                onRetry?.(attempt, retries);
                if (!(await this.wait(retryDelayMs, isCancelled))) return null;
            }
            result = await this.executeStep(step, runtimeContext, workflowAuth);
            result.attempts = attempt + 1;
            if (result.passed) break;
        }
        return result;
    },

    // options.startStepId: skip enabled steps before it (variables from options.initialContext stand in for them)
    async runChain(chain, onStepProgress, isCancelled = () => false, options = {}) {
        const runtimeContext = { ...(options.initialContext || {}) };
        const results = [];
        let chainPassed = true;
        const startTime = Date.now();

        let steps = (chain.steps || []).filter(s => s.enabled !== false);
        if (options.startStepId) {
            const from = steps.findIndex(s => s.id === options.startStepId);
            if (from > 0) steps = steps.slice(from);
        }

        const workflowAuth = chain.auth || { type: 'none' };

        let cancelled = false;
        for (let i = 0; i < steps.length; i++) {
            if (isCancelled()) {
                cancelled = true;
                break;
            }

            const step = steps[i];
            if (onStepProgress) {
                onStepProgress({
                    stepIndex: i,
                    stepId: step.id,
                    status: 'running',
                    runtimeContext: { ...runtimeContext }
                });
            }

            const stepResult = await this.executeStepWithOptions(step, runtimeContext, workflowAuth, isCancelled, (attempt, max) => {
                onStepProgress?.({ stepIndex: i, stepId: step.id, status: 'retrying', attempt, maxRetries: max, runtimeContext: { ...runtimeContext } });
            });
            if (!stepResult) { cancelled = true; break; }

            // Merge newly extracted variables into runtime context
            if (stepResult.extracted) {
                Object.assign(runtimeContext, stepResult.extracted);
            }
            (stepResult.unset || []).forEach(k => delete runtimeContext[k]);

            results.push({
                stepId: step.id,
                stepName: step.name,
                result: stepResult
            });

            if (onStepProgress) {
                onStepProgress({
                    stepIndex: i,
                    stepId: step.id,
                    status: stepResult.passed ? 'passed' : 'failed',
                    result: stepResult,
                    runtimeContext: { ...runtimeContext }
                });
            }

            if (!stepResult.passed) {
                chainPassed = false;
                // Halt sequential execution on failure
                break;
            }
        }

        return {
            passed: chainPassed && !cancelled,
            cancelled,
            totalDuration: Date.now() - startTime,
            results,
            runtimeContext,
            stepCount: steps.length,
            startedAt: startTime
        };
    }
};
