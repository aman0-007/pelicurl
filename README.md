<div align="center">

<img src="public/img/logo.svg" alt="Pelicurl logo: a pelican carrying curly braces in its bill" width="130" />

# Pelicurl

**Send it. Test it. Chain it.**

An API client that runs on your own computer, in your browser. No account, no cloud and nothing to build.

[![Tests](https://github.com/aman0-007/pelicurl/actions/workflows/tests.yml/badge.svg)](https://github.com/aman0-007/pelicurl/actions/workflows/tests.yml)
[![Node.js 20.12+](https://img.shields.io/badge/Node.js-20.12+-111?logo=nodedotjs&logoColor=white)](https://nodejs.org)
[![Imports cURL and OpenAPI](https://img.shields.io/badge/imports-cURL_%2B_OpenAPI-ffb224)](#bring-your-requests)
[![One dependency](https://img.shields.io/badge/dependencies-1-ff7a3d)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-12355b)](LICENSE)

[**Try the demo**](https://aman0-007.github.io/pelicurl/) · [Get started](#run-it)

</div>

![Pelicurl on a computer and on a phone, showing a request and its response](.github/assets/readme-hero.png)

- **No CORS errors:** requests leave from your computer, not from the page, so any API answers.
- **Every kind of body:** JSON, form data with files, URL encoded, XML, text or a single file.
- **Paste a cURL command** into the URL bar and it becomes a request.
- **Workflows:** run requests in order, take values from one response and use them in the next.
- **Tests and scripts:** check responses in JavaScript, in a sandbox that cannot reach the network or the app.
- **Environments:** write `{{base}}` or `{{token}}` once, and switch between development and production.
- **Exact numbers:** a long id such as `12345678901234567890` is shown as it was sent, not rounded.
- **Code to copy:** any request as cURL, fetch, axios, Python or Go.
- **Yours only:** everything is saved in your browser. Nothing is tracked.

## See it in use

### Run a workflow

Log in, keep the token, find a book and order it. Each step uses what the last one returned.

![Running a three-step workflow until every step has passed](.github/assets/workflow.gif)

### From cURL to a saved request

Paste a command into the URL bar, send it, look through the answer and save it for later.

![Pasting a cURL command, sending it and saving it to a collection](.github/assets/curl.gif)

## Run it

You need [Node.js](https://nodejs.org) 20.12 or newer.

```bash
git clone https://github.com/aman0-007/pelicurl.git
cd pelicurl
npm install
npm start
```

Then open **http://localhost:3000**.

### Commands

| Command | What it does |
|---|---|
| `npm start` | Starts Pelicurl, for this computer only |
| `npm run dev:lan` | Also lets phones and other devices on your network use it. Set `PROXY_TOKEN` first |
| `npm test` | Runs the tests, without contacting anything outside |
| `npm run lint` | Checks every script for syntax errors |
| `npm run build:demo` | Builds the online demo into `dist/` |

### Settings

Copy `.env.example` to `.env`, or set these as environment variables.

| Name | Default | What it changes |
|---|---|---|
| `PORT` | `3000` | The port |
| `HOST` | `127.0.0.1` | The address it listens on. `0.0.0.0` opens it to your network |
| `PROXY_TOKEN` | none | A password that the page asks for before it sends anything |
| `ALLOWED_HOSTS` | none | Extra names the app may be opened with, such as `my-laptop.local` |
| `PROXY_TIMEOUT_MS` | `30000` | How long to wait when a request sets no timeout of its own |

## Bring your requests

| From | How |
|---|---|
| cURL, including "Copy as cURL" from a browser | Paste it into the URL bar |
| OpenAPI 3 or Swagger 2, as JSON or YAML | **Collections**, then **Import** |
| Another Pelicurl | **Backup**, then **Restore from file…** |

## Write a test

Open the **Scripts** tab. The first box runs before the request, the second after the response.

```js
// Pre-request
api.env.set('timestamp', Date.now());
```

```js
// Tests
api.test('finds a book', () => {
  api.expect(api.response.status).toBe(200);
  api.expect(api.response.json().books.length).toBeGreaterThan(0);
});
```

## How it works

1. The page fills in your variables and gives the request to a small server on your computer.
2. The server sends it, follows redirects if you want that, and returns the status, headers, body, time and size.
3. The page shows the answer, runs your tests and adds the request to your history.

The server answers only its own page, so other websites cannot send requests through it.

## Good to know

- Your work lives in one browser. Clearing its site data deletes it, so download a backup now and then.
- Secret values are hidden on screen and left out of backups, but they are not encrypted in your browser.
- GET and HEAD requests are sent without a body, and the `Host` header is always the one in the URL.
- A few ports meant for other services, such as 6000, cannot be used.
- Responses are held in memory. Use another tool for downloads of hundreds of megabytes.

## The online demo

[The demo](https://aman0-007.github.io/pelicurl/) is this same app without its server. A sample bookshop answers inside the
page, so you can send requests and run a workflow straight away. Other addresses are asked from your browser, which many
APIs refuse. That limit is the reason the real app has a server.

## Where things are

```
public/                    The page
  index.html, css/, img/   Layout, styles and logo
  js/app.js                Connects the buttons, tabs, workflows and lists
  js/core/services.js      Storage, variables, sending, workflows and backups
  js/core/importers.js     Reads cURL, YAML and OpenAPI
  js/core/script-runner.js Runs scripts in a sandbox
  js/ui/                   Dialogs, code snippets, the JSON tree and drag to sort
src/                       The server
  index.js, env.js         Starts it and reads the settings
  app.js                   The addresses it answers
  controllers/             Sends the request and reads the response
  middleware/              Decides who may use it
demo/                      The sample API and banner for the online demo
test/                      Tests for the server and the page's logic
```

## Contributing

Found a problem? [Open an issue](https://github.com/aman0-007/pelicurl/issues/new/choose).
To change something yourself, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

[MIT](LICENSE) © 2026 aman0-007.
