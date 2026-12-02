'use strict';

// A local static preview. Deployed API behavior remains on Vercel.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '../public');
const types = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.mp4':'video/mp4','.vtt':'text/vtt','.xml':'application/xml','.txt':'text/plain'};
const port = Number(process.env.PORT) || 4173;
http.createServer((req, res) => {
  let pathname;
  try { pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); }
  catch { res.writeHead(400); return res.end(); }
  if (pathname.startsWith('/api/')) {
    res.writeHead(503, {'Content-Type':'application/json'});
    return res.end(JSON.stringify({available:false, error:'Local static preview. Customer services are available only through the deployed workspace.'}));
  }
  let file = path.resolve(root, '.' + pathname);
  if (!file.startsWith(root + path.sep) && file !== root) {res.writeHead(403); return res.end();}
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  fs.stat(file, (error, stat) => {
    if (error || !stat.isFile()) {res.writeHead(404); return res.end('Not found');}
    res.setHeader('Content-Type', types[path.extname(file)] || 'application/octet-stream');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Accept-Ranges', 'bytes');
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (range) {
      const start = Number(range[1]), end = Math.min(range[2] ? Number(range[2]) : stat.size - 1, stat.size - 1);
      if (start > end || start >= stat.size) {res.writeHead(416, {'Content-Range':`bytes */${stat.size}`}); return res.end();}
      res.writeHead(206, {'Content-Range':`bytes ${start}-${end}/${stat.size}`, 'Content-Length':end-start+1});
      return fs.createReadStream(file, {start, end}).pipe(res);
    }
    res.setHeader('Content-Length', stat.size);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}).listen(port, '127.0.0.1', () => console.log(`Ad Astra preview: http://127.0.0.1:${port}`));
