// Shared by build_site.js and smoke.js: serve a folder and open it in Chrome.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright-core');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css', '.svg': 'image/svg+xml' };

exports.open = async root => {
  root = path.resolve(root);
  const server = http.createServer((q, r) => {
    const f = path.join(root, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html'));
    if (!f.startsWith(root + path.sep) || !fs.statSync(f, { throwIfNoEntry: false })?.isFile()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise(f => server.listen(0, '127.0.0.1', f));
  try {
    const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' });
    const page = await browser.newPage({ viewport: { width: 1000, height: 760 } });
    return { page, base: `http://127.0.0.1:${server.address().port}/`, close: async () => { await browser.close(); server.close(); } };
  } catch (e) { server.close(); throw e; }
};
