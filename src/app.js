import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import proxyRoutes from './routes/proxy.routes.js';
import { apiGuard, hostGuard } from './middleware/request-guard.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

// Files travel as base64, which makes them a third larger
const BODY_LIMIT = '50mb';
const FILE_LIMIT_MB = 37;

export function createApp({ allowedHosts = [], token = '' } = {}) {
    const app = express();
    app.disable('x-powered-by');

    // No CORS middleware on purpose: the UI is served from this same origin,
    // and allowing other origins would let any website use the proxy.
    app.use(hostGuard({ allowedHosts }));
    app.use((req, res, next) => {
        res.set({
            'X-Content-Type-Options': 'nosniff',
            'X-Frame-Options': 'DENY', // no other page may put this app in a frame and trick you into clicking
            'Referrer-Policy': 'same-origin'
        });
        next();
    });
    app.use(express.static(publicDir));

    // Mounted on the same path as the routes, so both always agree on what counts as an API request
    app.use('/api', apiGuard({ token }), express.json({ limit: BODY_LIMIT }), proxyRoutes, (req, res) => {
        res.status(404).json({ error: 'Not found', details: `There is no ${req.method} ${req.originalUrl}` });
    });

    app.get('/health', (req, res) => {
        res.json({ status: 'ok' });
    });

    // The UI reads every /api answer as JSON, so errors have to be JSON too
    app.use((err, req, res, next) => {
        if (res.headersSent) return next(err);
        const status = err.status || err.statusCode || 500;
        if (err.type === 'entity.too.large') {
            return res.status(413).json({ error: 'Request too large', details: `Bodies and files can be up to about ${FILE_LIMIT_MB} MB` });
        }
        if (status >= 500) console.error(err);
        res.status(status).json({ error: status < 500 ? 'Bad request' : 'Internal error', details: status < 500 ? err.message : 'See the terminal for details' });
    });

    return app;
}
