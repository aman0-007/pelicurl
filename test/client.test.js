import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadClient, plain } from './helpers.js';

const row = (key, value, enabled = true) => ({ key, value, enabled });
const setEnv = (w, vars) => w.StorageService.updateActiveEnv(vars);
const send = async (w, state, options) => { await w.ApiService.execute(state, options); return w.sent.at(-1); };

// --- Building requests --------------------------------------------------------
test('fills in variables in query params', async () => {
    const w = loadClient();
    setEnv(w, { q: 'a b&c' });
    const { targetUrl } = await send(w, { url: 'http://x.test/', params: { '{{q}}': '{{q}}' } });
    assert.equal(targetUrl, 'http://x.test/?a+b%26c=a+b%26c');
});

test('sends repeated query params, and leaves out disabled ones', async () => {
    const { targetUrl } = await send(loadClient(), { url: 'http://x.test/?z=0#top', rawParams: [row('tag', 'a'), row('tag', 'b'), row('no', '1', false)] });
    assert.equal(targetUrl, 'http://x.test/?z=0&tag=a&tag=b');
});

test('adds http:// to a URL without a scheme', async () => {
    assert.equal((await send(loadClient(), { url: 'localhost:3000/a' })).targetUrl, 'http://localhost:3000/a');
});

test('auth replaces a header that differs only in case', async () => {
    const { headers } = await send(loadClient(), { url: 'http://x.test', headers: { authorization: 'old' }, authType: 'bearer', authToken: 't' });
    assert.deepEqual(headers, { Authorization: 'Bearer t' });
});

test('names that every object has are not variables', async () => {
    const w = loadClient();
    assert.equal(w.StorageService.applyEnv('{{constructor}}'), '{{constructor}}');
    assert.deepEqual(plain(w.StorageService.findUndefinedVars(['{{toString}}'])), ['toString']);
});

test('asks for a file instead of sending an empty one', async () => {
    const w = loadClient();
    const form = (field) => ({ url: 'http://x.test', method: 'POST', bodyFormat: 'form-data', rawFormData: [{ key: 'f', type: 'file', ...field }] });
    await assert.rejects(w.ApiService.execute(form({ value: '' })), /Choose a file/);
    await assert.rejects(w.ApiService.execute({ url: 'http://x.test', method: 'POST', bodyFormat: 'binary' }), /Choose a file/);
    assert.equal((await send(w, form({ value: '', filename: 'empty.txt' }))).multipartFields[0].filename, 'empty.txt');
});

// --- JSON and formats -----------------------------------------------------------
test('formatting JSON keeps large numbers', () => {
    const { JsonText } = loadClient();
    assert.equal(JsonText.format('{"id":12345678901234567890,"a":[],"s":"x: {1, \\"2\\"}","n":[1.0,null]}'),
        '{\n  "id": 12345678901234567890,\n  "a": [],\n  "s": "x: {1, \\"2\\"}",\n  "n": [\n    1.0,\n    null\n  ]\n}');
    assert.throws(() => JsonText.format('{"a":}'));
    assert.equal(JsonText.parse('{"id":12345678901234567890}').id, '12345678901234567890');
    assert.equal(JsonText.parse('{"id":9007199254740991}').id, 9007199254740991);
    const value = { a: 'é\\"\n', b: [{}, [[]], { c: false }], d: -1.5e3 };
    assert.equal(JsonText.format(JSON.stringify(value)), JSON.stringify(value, null, 2));
});

test('CSV has every column, and XML is escaped', () => {
    const { FormatterService: f } = loadClient();
    assert.equal(f.formatOutput([{ a: 1 }, { b: 'x"y', a: null }], 'csv'), '"a","b"\n"1",\n,"x""y"');
    assert.equal(f.formatOutput([1, 2], 'csv'), '"value"\n"1"\n"2"');
    assert.equal(f.formatOutput({ a: '<b>&', 1: null, l: [1, 2] }, 'xml'), '<root>\n  <_1/>\n  <a>&lt;b&gt;&amp;</a>\n  <l>1</l>\n  <l>2</l>\n</root>');
});

// --- Workflows --------------------------------------------------------------------
test('workflow variables reach form fields, and settings are honoured', async () => {
    const w = loadClient();
    w.reply = { status: 200, headers: {}, data: { id: 1 }, text: '{"id": 12345678901234567890}' };
    const chain = {
        steps: [
            { id: 'a', url: 'http://x.test', extracts: [{ target: 'body_json', sourcePath: '$.id', variableName: 'big' }], assertions: [{ type: 'body_contains', value: '"id": 1234' }] },
            { id: 'b', url: 'http://x.test/{{big}}', method: 'POST', bodyFormat: 'form-data', rawFormData: [{ key: 'id', type: 'text', value: '{{big}}' }], followRedirects: false, timeoutSec: 7 }
        ]
    };
    const result = await w.ChainService.runChain(chain);
    assert.equal(result.passed, true);
    const last = w.sent.at(-1);
    assert.equal(last.targetUrl, 'http://x.test/12345678901234567890');
    assert.equal(last.multipartFields[0].value, '12345678901234567890');
    assert.equal(last.followRedirects, false);
    assert.equal(last.timeoutMs, 7000);
});

test('values from a response are not searched for variables again', async () => {
    const w = loadClient();
    setEnv(w, { secret: 's3cret' });
    assert.equal((await send(w, { url: 'http://x.test', method: 'POST', bodyFormat: 'text', body: '{{v}}' }, { vars: { v: '{{secret}}' } })).body, '{{secret}}');
});

test('JSON paths', () => {
    const { ChainService: c } = loadClient();
    const data = { $id: 1, 'a.b': 2, list: [{ x: 3 }], n: null };
    for (const [path, expected] of [['$id', 1], ["['a.b']", 2], ['$.list[0].x', 3], ['list.x', 3], ['$', data], ['$["list"][0]["x"]', 3], ['nope.x', undefined]]) {
        assert.deepEqual(c.resolvePath(data, path), expected, path);
    }
});

// --- cURL -------------------------------------------------------------------------
test('cURL: bundled options, and values that are not the URL', () => {
    const { Importers: I } = loadClient();
    const r = I.parseCurl("curl -sSLXPUT --cookie-jar jar.txt --max-redirs 5 -c c.txt -H'X-A: 1' x.test/a -d'{\"id\":12345678901234567890}'");
    assert.equal(r.method, 'PUT');
    assert.equal(r.url, 'http://x.test/a');
    assert.equal(r.followRedirects, true);
    assert.equal(r.headers['X-A'], '1');
    assert.equal(r.body, '{\n  "id": 12345678901234567890\n}');
    // Values that look like options stay values
    assert.equal(I.parseCurl('curl -X POST -d -sL http://x.test').url, 'http://x.test');
});

test('cURL: form values are decoded once, not encoded twice', async () => {
    const w = loadClient();
    const r = w.Importers.parseCurl("curl http://x.test -d 'a=b%20c&d=e+f'");
    assert.deepEqual(plain(r.rawUrlencoded.map(p => p.value)), ['b c', 'e f']);
    assert.equal((await send(w, r)).body, 'a=b+c&d=e+f');
});

test('cURL: escapes from browsers on Linux, macOS and Windows', () => {
    const { Importers: I } = loadClient();
    assert.equal(I.parseCurl("curl 'http://x.test' --data-raw $'{\"a\":\"hi\\u0021 it\\'s\"}'").body, '{\n  "a": "hi! it\'s"\n}');
    const win = I.parseCurl('curl ^"http://x.test/?a=1^&b=2^" ^\r\n  -H ^"accept: */*^" ^\r\n  --data-raw ^"^{^\\^"k^\\^":1^}^"');
    assert.equal(win.url, 'http://x.test/');
    assert.deepEqual(plain(win.params), { a: '1', b: '2' });
    assert.equal(win.headers.accept, '*/*');
    assert.equal(win.body, '{\n  "k": 1\n}');
});

test('cURL: --json', () => {
    const r = loadClient().Importers.parseCurl(`curl --json '{"a":1}' http://x.test`);
    assert.equal(r.method, 'POST');
    assert.equal(r.bodyFormat, 'json');
    assert.equal(r.headers.Accept, 'application/json');
});

test('a cURL snippet reads back as the same request', async () => {
    const w = loadClient();
    const state = {
        url: 'http://x.test/a', method: 'POST', rawParams: [row('t', 'a b'), row('t', '$HOME')], headers: { 'X-Q': `it's "$(id)" \`x\`` },
        bodyFormat: 'json', body: '{\n  "a": "it\'s $HOME"\n}', authType: 'basic', authUser: 'u', authPass: 'p:w'
    };
    const back = w.Importers.parseCurl(w.Snippets.generate(state).curl());
    assert.deepEqual(await send(w, back), await send(w, state));
});

test('snippets leave variables readable and send nothing for a body of "none"', () => {
    const { Snippets } = loadClient();
    const all = Snippets.generate({ url: '{{base}}/a', method: 'POST', params: { q: '{{v}}' }, bodyFormat: 'none', body: 'stale' });
    for (const [name, make] of Object.entries(all)) {
        assert.match(make(), /\{\{base\}\}\/a\?q=\{\{v\}\}/, name);
        assert.doesNotMatch(make(), /stale/, name);
    }
});

// --- OpenAPI ----------------------------------------------------------------------
test('YAML: text over several lines, apostrophes and nested lists', () => {
    const { Importers: I } = loadClient();
    const doc = I.parseYAML(`\uFEFF# comment
a: Don't stop # comment
b: this goes on
  over two lines
c: "quoted # not a comment,
  still going" # comment
d: [1, 'it''s # x',
  {k: v}]
e:
  -   name: x
      other: 1
  - - 1
    - 2
f: |
  keep
    this
"g h": 1
`);
    assert.deepEqual(plain(doc), {
        a: "Don't stop", b: 'this goes on over two lines', c: 'quoted # not a comment, still going', d: [1, "it's # x", { k: 'v' }],
        e: [{ name: 'x', other: 1 }, [1, 2]], f: 'keep\n  this\n', 'g h': 1
    });
});

test('OpenAPI: overridden parameters, references and file fields', () => {
    const { Importers: I } = loadClient();
    const { requests } = I.openApiToRequests({
        openapi: '3.0.0',
        info: { title: 'T' },
        components: { schemas: { Size: { type: 'integer', default: 20 }, Base: { type: 'object', properties: { id: { type: 'integer' } } } } },
        paths: {
            '/up/{id}': {
                parameters: [{ in: 'query', name: 'size', schema: { type: 'integer', default: 1 } }],
                post: {
                    parameters: [{ in: 'query', name: 'size', required: true, schema: { $ref: '#/components/schemas/Size' } }],
                    requestBody: { content: { 'multipart/form-data': { schema: { type: 'object', properties: { file: { type: 'string', format: 'binary' }, note: { type: 'string' } } } } } }
                },
                put: { requestBody: { content: { 'application/json': { schema: { allOf: [{ $ref: '#/components/schemas/Base' }], properties: { extra: { type: 'boolean' } } } } } } }
            }
        }
    });
    const [post, put] = requests;
    assert.deepEqual(plain(post.rawParams), [row('size', '20')]);
    assert.deepEqual(plain(post.rawFormData.map(f => f.type)), ['file', 'text']);
    assert.deepEqual(JSON.parse(put.body), { id: 0, extra: true });
});

// --- Storage and backup ---------------------------------------------------------------
test('says so when the browser storage is full', () => {
    const w = loadClient({ quota: 5000 });
    assert.equal(w.StorageService.set('apiCollections', ['x'.repeat(6000)]), false);
    assert.match(w.toasts[0], /storage is full/);
});

test('backups from before the rename still restore, and broken entries are skipped', () => {
    const w = loadClient();
    const result = w.BackupService.restore({
        format: 'api-client-pro', type: 'backup', version: 1,
        data: { history: [null, { url: 'http://x.test', method: 'GET', timestamp: 1 }], collections: [null, { id: 'c', url: 'u' }], workflows: [{ name: 'w', steps: [null, { url: 'a' }, { url: 'b' }] }] }
    });
    assert.deepEqual([result.history, result.collections, result.workflows], [1, 1, 1]);
    const steps = w.StorageService.getChains().find(c => c.name === 'w').steps;
    assert.equal(new Set(steps.map(s => s.id)).size, 2);
    assert.throws(() => w.BackupService.restore({ format: 'other', type: 'backup', data: {} }));
});
