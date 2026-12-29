import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadClient, plain } from './helpers.js';

test('the demo workflow passes against the sample API', async () => {
    const w = loadClient({ demo: true });
    const result = await w.ChainService.runChain(w.StorageService.getChains()[0]);
    assert.equal(result.passed, true);
});

test('the sample API explains mistakes', async () => {
    const w = loadClient({ demo: true });
    const send = (state) => w.ApiService.execute({ method: 'GET', ...state });
    assert.equal((await send({ url: '{{base}}/books/99' })).status, 404);
    assert.equal((await send({ url: '{{base}}/orders', method: 'POST', bodyFormat: 'json', body: '{"bookId":1}' })).status, 401);
    assert.equal((await send({ url: 'shop.example/books?q=kindred' })).data.total, 1);
});

test('the demo asks other addresses from the browser, and says why that can fail', async () => {
    const w = loadClient({ demo: true });
    let asked;
    w.fetch = async (url, options) => { asked = { url: String(url), ...options }; return new Response('{"ok":true}', { status: 200 }); };
    assert.deepEqual(plain((await w.ApiService.execute({ url: 'https://api.test/x', method: 'GET' })).data), { ok: true });
    assert.equal(asked.url, 'https://api.test/x');
    assert.equal(asked.credentials, 'omit');
    w.fetch = async () => { throw new TypeError('Failed to fetch'); };
    await assert.rejects(w.ApiService.execute({ url: 'https://api.test/x', method: 'GET' }), /api\.test.*browser/);
});

test('the demo build adds the sample API before the app starts', () => {
    const root = fileURLToPath(new URL('..', import.meta.url));
    execFileSync(process.execPath, ['scripts/build-demo.js'], { cwd: root });
    const html = readFileSync(`${root}/dist/index.html`, 'utf8');
    assert.ok(html.indexOf('demo/demo.js') > html.indexOf('core/importers.js') && html.indexOf('demo/demo.js') < html.indexOf('js/app.js'));
    assert.match(html, /class="demo-bar"/);
    rmSync(`${root}/dist`, { recursive: true });
});
