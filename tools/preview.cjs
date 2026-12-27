#!/usr/bin/env node
// Loopback-only HTTP preview for a clone or unpacked distribution.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const root = fs.realpathSync(path.join(__dirname, '..'));
const mime = {
    '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
    '.json':'application/json', '.md':'text/markdown; charset=utf-8', '.css':'text/css',
    '.jpg':'image/jpeg', '.webp':'image/webp', '.png':'image/png', '.svg':'image/svg+xml',
    '.bin':'application/octet-stream'
};
const port = Number(process.argv[2] ?? 8000);
if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid preview port');
const server = http.createServer((req,res) => {
    if (!['GET','HEAD'].includes(req.method)) return res.writeHead(405).end();
    try {
        let name = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname).slice(1);
        if (name === '' || name === 'dorm/') name += 'index.html';
        const type = mime[path.extname(name)];
        if (!type || !/^[A-Za-z0-9_-][A-Za-z0-9_.\/-]*$/.test(name) || name.includes('..')) {
            return res.writeHead(404).end();
        }
        const file = fs.realpathSync(path.join(root, name));
        if (!file.startsWith(root + path.sep)) return res.writeHead(404).end();
        const stat = fs.statSync(file);
        if (!stat.isFile()) return res.writeHead(404).end();
        res.writeHead(200, {'Content-Type':type, 'Content-Length':stat.size, 'Cache-Control':'no-cache'});
        if (req.method === 'HEAD') return res.end();
        fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch {
        res.writeHead(404).end();
    }
});
server.on('error', e => {
    console.error(e.code === 'EADDRINUSE' ? 'Port busy. Run node tools/preview.cjs 0 for a free port.' : e.message);
    process.exitCode = 1;
});
server.listen(port,'127.0.0.1', () => {
    console.log('Beyond the First View · http://127.0.0.1:' + server.address().port + '/');
    console.log('Press Ctrl+C to stop.');
});
