// Shared by build_site.js, smoke.js and mouse.js: serve a folder, open it in Chrome, type into it.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright-core');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css', '.svg': 'image/svg+xml' };

// Type into whatever has the focus, slowly enough for the Amiga to see every key.
exports.type = async (page, text) => {
  for (const c of text) {
    const shift = /[A-Z":+()$]/.test(c);
    if (shift) await page.keyboard.down('Shift');
    await page.keyboard.press(c === '\n' ? 'Enter' : c, { delay: 60 });
    if (shift) await page.keyboard.up('Shift');
    await page.waitForTimeout(40);
  }
};

exports.open = async (root, options = { viewport: { width: 1000, height: 760 } }) => {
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
    const page = await browser.newPage(options);
    return { page, base: `http://127.0.0.1:${server.address().port}/`, close: async () => { await browser.close(); server.close(); } };
  } catch (e) { server.close(); throw e; }
};
