// The browser code is plain scripts that hang everything on `window`. This loads them into a small
// stand-in for a browser, so the parts that don't touch the page can be tested in Node.
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const read = (file) => readFileSync(new URL(`../public/js/${file}`, import.meta.url), 'utf8');

export function loadClient({ quota = Infinity, demo = false } = {}) {
    const store = new Map();
    const toasts = [];
    const window = {
        localStorage: {
            getItem: (k) => (store.has(k) ? store.get(k) : null),
            setItem: (k, v) => {
                if (v.length > quota) throw new Error('QuotaExceededError');
                store.set(k, String(v));
            },
            removeItem: (k) => store.delete(k)
        },
        document: { addEventListener() {} },
        addEventListener() {},
        dispatchEvent() {},
        Event, CustomEvent, TextEncoder, TextDecoder, URL, URLSearchParams, Blob, FormData, Headers, DOMException, AbortSignal, btoa, atob, setTimeout, clearTimeout,
        console: { ...console, warn() {} }
    };
    window.window = window;
    vm.createContext(window);
    for (const file of ['core/services.js', 'core/script-runner.js', 'core/importers.js', 'ui/components.js']) {
        vm.runInContext(read(file), window, { filename: file });
    }
    window.Toast.show = (message) => toasts.push(message);
    window.toasts = toasts;
    if (demo) {
        vm.runInContext(readFileSync(new URL('../demo/demo.js', import.meta.url), 'utf8'), window, { filename: 'demo.js' });
        return window;
    }
    // Capture what would go to the proxy, and answer with whatever the test sets
    window.sent = [];
    window.reply = { status: 200, statusText: 'OK', headers: {}, data: '' };
    window.ApiService.sendToProxy = async (payload) => {
        window.sent.push(plain(payload));
        return window.reply;
    };
    return window;
}

// Objects made inside the VM have other prototypes, which deepEqual minds
export const plain = (value) => JSON.parse(JSON.stringify(value));
