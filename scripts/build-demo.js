// Builds the demo for GitHub Pages into dist/: the app's own files, plus the sample API and a banner.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(import.meta.url), '..', '..');
const dist = join(root, 'dist');
const SITE = 'https://aman0-007.github.io/pelicurl/';
const REPO = 'https://github.com/aman0-007/pelicurl';

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist);
cpSync(join(root, 'public'), dist, { recursive: true });
cpSync(join(root, 'demo'), join(dist, 'demo'), { recursive: true });
cpSync(join(root, '.github/assets/social-preview.png'), join(dist, 'img/social-preview.png'));

let html = readFileSync(join(dist, 'index.html'), 'utf8');
const addBefore = (marker, text) => {
    if (html.split(marker).length !== 2) throw new Error(`Expected exactly one "${marker}" in index.html`);
    html = html.replace(marker, () => text + marker);
};

addBefore('</head>', `    <link rel="stylesheet" href="./demo/demo.css">
    <link rel="canonical" href="${SITE}">
    <meta property="og:url" content="${SITE}">
    <meta property="og:image" content="${SITE}img/social-preview.png">
    <meta property="og:image:width" content="1280">
    <meta property="og:image:height" content="640">
    <meta name="twitter:card" content="summary_large_image">
`);
addBefore('<main ', `<aside class="demo-bar" aria-label="About this demo">
        <span>This is a demo with a made-up bookshop. <span class="demo-more">Press send, or run the workflow.</span></span>
        <a href="${REPO}#run-it">Get the full app</a>
    </aside>

    `);
addBefore('<script src="./js/app.js"></script>', '<script src="./demo/demo.js"></script>\n    ');
html = html.replace('<title>Pelicurl</title>', '<title>Pelicurl: try the API client in your browser</title>');
writeFileSync(join(dist, 'index.html'), html);
console.log('Demo built in dist/');
