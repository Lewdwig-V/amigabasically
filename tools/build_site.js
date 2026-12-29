// Assemble the static site: our page, the vAmigaWeb player, and AMOS booted and saved at its title box.
// usage: node tools/build_site.js VAMIGAWEB_DIR DISK.hdf LICENCES_DIR DIST
// VAMIGAWEB_DIR is a checkout of vAmigaWeb/vAmigaWeb.github.io. LICENCES_DIR holds AMOS.txt, vAmigaWeb.txt and AROS.txt.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), assert = require('assert');
const { execFileSync } = require('child_process');
const { open } = require('./driver');
const [site, disk, licences, dist] = process.argv.slice(2);
const BOOT_SECONDS = 60; // emulated; the editor is up after about 40

function copyEmulator(to) {
  for (const f of ['css', 'img', 'js', 'sounds', 'manifest.json', 'vAmiga.js', 'vAmiga.wasm']) fs.cpSync(path.join(site, f), path.join(to, f), { recursive: true });
  let html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
  const swap = (what, re, by = '') => { assert.equal(html.match(new RegExp(re, 'g'))?.length, 1, `vAmigaWeb changed: ${what}`); html = html.replace(re, by); };
  swap('analytics', /<script src=https:\/\/cloud\.umami\.is[^>]*><\/script>/);
  swap('service worker', /<script>!async function\(\)\{let e=await navigator\.serviceWorker\.register.*?<\/script>/);
  swap('redirect to vAmigaWeb for old browsers', /<script>try\{function supportsExnref.*?<\/script>/);
  // Our page is the whole interface, so the emulator's own menu stays hidden.
  swap('end of head', /<\/head>/, '<style>#navbar,#button_show_menu{display:none!important}</style></head>');
  fs.writeFileSync(path.join(to, 'index.html'), html);
  fs.appendFileSync(path.join(to, 'js/vAmiga_ui.js'), `
// amigabasically: tells the page around this frame that a saved state can be loaded
message_handler_queue_worker = (handle => (msg, ...data) => {
    if (msg == "MSG_ROM_MISSING") window.emulatorReady = true;
    return handle(msg, ...data);
})(message_handler_queue_worker);
`);
}

async function saveState() {
  const { page, base, close } = await open(site);
  try {
    await page.goto(base + '#' + encodeURIComponent('{"AROS":true,"navbar":false,"dialog_on_missing_roms":false}'));
    await page.waitForFunction(() => typeof required_roms_loaded !== 'undefined' && required_roms_loaded);
    await page.waitForTimeout(1500);
    return Buffer.from(await page.evaluate(async ([hdf, seconds]) => {
      wasm_loadfile('amos.hdf', Uint8Array.from(atob(hdf), c => c.charCodeAt(0)));
      const now = () => Number(Module._wasm_get_cpu_cycles()) / 7093790;
      const end = now() + seconds;
      Module._wasm_set_manual_warp(1);
      while (now() < end) await new Promise(r => setTimeout(r, 50));
      Module._wasm_set_manual_warp(0);
      const j = JSON.parse(wasm_take_user_snapshot());
      const u = new Uint8Array(Module.HEAPU8.buffer, j.address, j.size);
      let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
      wasm_delete_user_snapshot();
      return btoa(s);
    }, [fs.readFileSync(disk).toString('base64'), BOOT_SECONDS]), 'base64');
  } finally { await close(); }
}

(async () => {
  assert(dist, 'usage: node tools/build_site.js VAMIGAWEB_DIR DISK.hdf LICENCES_DIR DIST');
  assert(!fs.existsSync(dist), `${dist} already exists`);
  const state = await saveState();
  copyEmulator(path.join(dist, 'emulator'));
  fs.copyFileSync(path.join(__dirname, '../web/index.html'), path.join(dist, 'index.html'));
  // Not named .gz: some hosts would decompress it on the way, and the page does that itself.
  fs.writeFileSync(path.join(dist, 'state.bin'), zlib.gzipSync(state, { level: 9 }));
  fs.cpSync(path.join(__dirname, '../web/licences'), path.join(dist, 'licences'), { recursive: true });
  for (const f of ['AMOS.txt', 'vAmigaWeb.txt', 'AROS.txt']) fs.copyFileSync(path.join(licences, f), path.join(dist, 'licences', f));
  const commit = execFileSync('git', ['-C', site, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  fs.writeFileSync(path.join(dist, 'licences/versions.txt'), `vAmigaWeb.github.io ${commit}\n`);
  console.log('built', dist);
})().catch(e => { console.error(e); process.exit(1); });
