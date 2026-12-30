// devflow/plugins/qa-browser/lib/server.js — §9.4: loopback only, port 0, explicit MIME map, no traversal
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const MIME = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.json': 'application/json',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.wasm': 'application/wasm',
    '.bin': 'application/octet-stream'
};

function contentTypeFor (urlPath) {
    const clean = String(urlPath).split('?')[0].split('#')[0];
    return MIME[path.extname(clean).toLowerCase()] || 'application/octet-stream';
}

function startServer (rootDir, { onRequest = null } = {}) {
    const root = path.resolve(rootDir);
    return new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
            if (onRequest) {
                try { onRequest(req); } catch { /* a verbose hook must never break a request */ }
            }
            let urlPath;
            try {
                urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
            } catch {
                res.writeHead(400);
                res.end('bad request');
                return;
            }
            const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');
            const file = path.resolve(root, rel);
            const inside = file === root || file.startsWith(root + path.sep);
            if (!inside) { res.writeHead(403); res.end('forbidden'); return; }
            fs.readFile(file, (err, buf) => {
                if (err) { res.writeHead(404); res.end('not found'); return; }
                res.writeHead(200, { 'Content-Type': contentTypeFor(file), 'Cache-Control': 'no-store' });
                res.end(buf);
            });
        });
        server.on('error', reject);
        server.listen(0, '127.0.0.1', () => {
            const { port } = server.address();
            resolve({
                port,
                url: `http://127.0.0.1:${port}/`,
                close: () => new Promise((done) => server.close(() => done()))
            });
        });
    });
}

module.exports = { startServer, contentTypeFor, MIME };
