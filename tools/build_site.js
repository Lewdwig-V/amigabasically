// Assemble the static site: our page, the vAmigaWeb player, and AMOS booted and saved in two states.
// usage: node tools/build_site.js VAMIGAWEB_DIR AMOS_DIR AROS_DIR DISK.hdf LICENCES_DIR DIST
// VAMIGAWEB_DIR is a checkout of vAmigaWeb/vAmigaWeb.github.io. AROS_DIR is the same as for build_disk.py. LICENCES_DIR holds AMOS.txt and vAmigaWeb.txt.
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto'), assert = require('assert');
const { execFileSync } = require('child_process');
const { open, type } = require('./driver');
const [site, amos, aros, disk, licences, dist] = process.argv.slice(2);
const BOOT_SECONDS = 60; // emulated; the editor is up after about 40
const ROMS = ['aros-rom', 'aros-ext'];
const rom = name => path.join(aros, 'boot/amiga', name + '.bin');
const AROS_FILES = [...ROMS.map(rom), ...['C/Assign', 'Libs/mathtrans.library', 'Libs/mathieeedoubbas.library', 'Libs/mathieeedoubtrans.library', 'Libs/diskfont.library'].map(f => path.join(aros, f))]; // as in build_disk.py
const LOAD_BOX_SECONDS = 60; // emulated; AROS draws the Load box slowly

function copyEmulator(to, commit) {
  for (const f of ['css', 'img', 'js', 'sounds', 'manifest.json', 'vAmiga.js', 'vAmiga.wasm']) fs.cpSync(path.join(site, f), path.join(to, f), { recursive: true });
  let html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
  const swap = (what, re, by = '') => { assert.equal(html.match(new RegExp(re, 'g'))?.length, 1, `vAmigaWeb changed: ${what}`); html = html.replace(re, by); };
  swap('analytics', /<script src=https:\/\/cloud\.umami\.is[^>]*><\/script>/);
  swap('service worker', /<script>!async function\(\)\{let e=await navigator\.serviceWorker\.register.*?<\/script>/);
  swap('redirect to vAmigaWeb for old browsers', /<script>try\{function supportsExnref.*?<\/script>/);
  // Its address can carry a script to run, so it only opens inside our page, which picks the address. Another site's frame does not count.
  // The counter lets our page show how much of the emulator has arrived.
  swap('start of head', /<head>/, `<head><script>if (!frameElement) { history.replaceState(null, '', location.pathname); location.replace('../'); }
  window.fetch = (get => async (what, ...rest) => {
    const r = await get(what, ...rest);
    return String(what).endsWith('vAmiga.wasm') ? parent.counted?.(r, 'emulator') ?? r : r; // an older page, still in a browser's cache, has no counter
  })(window.fetch);</script>`);
  // Our page is the whole interface, so the emulator's own menu stays hidden.
  swap('end of head', /<\/head>/, '<style>#navbar,#button_show_menu{display:none!important}</style></head>');
  fs.writeFileSync(path.join(to, 'index.html'), html);
  // It would run any script that another site sends it, on our origin.
  const ui = path.join(to, 'js/vAmiga_ui.js'), listener = "window.addEventListener('message', event => {";
  const code = fs.readFileSync(ui, 'utf8').split(listener);
  assert.equal(code.length, 2, 'vAmigaWeb changed: message listener');
  fs.writeFileSync(ui, code.join(listener + ' if (event.origin !== location.origin) return;'));
  fs.appendFileSync(ui, `
// amigabasically: tells the page around this frame that a saved state can be loaded
message_handler_queue_worker = (handle => (msg, ...data) => {
    if (msg == "MSG_ROM_MISSING") window.emulatorReady = true;
    return handle(msg, ...data);
})(message_handler_queue_worker);
window.emulatorVersion = '${commit}';
`);
}

// Two states: AMOS at its title box, and AMOS with "Program.AMOS" typed into its Load box, one Return from loading it.
async function saveStates() {
  const { page, base, close } = await open(site);
  // Emulated seconds, run as fast as the computer allows.
  const run = seconds => page.evaluate(async seconds => {
    const now = () => Number(Module._wasm_get_cpu_cycles()) / 7093790;
    const end = now() + seconds;
    Module._wasm_set_manual_warp(1);
    while (now() < end) await new Promise(r => setTimeout(r, 50));
    Module._wasm_set_manual_warp(0);
  }, seconds);
  const save = async () => Buffer.from(await page.evaluate(() => {
    const j = JSON.parse(wasm_take_user_snapshot());
    const u = new Uint8Array(Module.HEAPU8.buffer, j.address, j.size);
    let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192));
    wasm_delete_user_snapshot();
    return btoa(s);
  }), 'base64');
  try {
    // The ROM that vAmigaWeb brings copies unaligned bitmaps pixel by pixel. A state holds its ROM, so only this build needs the newer one.
    // On the context, because vAmigaWeb's service worker makes these requests.
    const replaced = [];
    for (const name of ROMS) await page.context().route(new RegExp(`/roms/${name}-\\d+\\.bin$`), route => { replaced.push(name); return route.fulfill({ path: rom(name) }); });
    await page.goto(base + '#' + encodeURIComponent('{"AROS":true,"navbar":false,"dialog_on_missing_roms":false}'));
    await page.waitForFunction(() => typeof required_roms_loaded !== 'undefined' && required_roms_loaded);
    await page.waitForTimeout(1500);
    assert.deepEqual(replaced, ROMS, 'vAmigaWeb changed: AROS ROM files');
    await page.evaluate(hdf => wasm_loadfile('amos.hdf', Uint8Array.from(atob(hdf), c => c.charCodeAt(0))), fs.readFileSync(disk).toString('base64'));
    await run(BOOT_SECONDS);
    const editor = await save();

    await page.keyboard.press('ArrowUp', { delay: 80 }); // closes the title box
    await run(5);
    await page.evaluate(async () => { // Amiga+L, by raw key code because browsers keep that key to themselves
      const wait = () => new Promise(r => setTimeout(r, 80));
      for (const [key, down] of [[0x66, 1], [0x28, 1], [0x28, 0], [0x66, 0]]) { Module._wasm_key(key, down); await wait(); }
    });
    await run(LOAD_BOX_SECONDS);
    await type(page, 'Program.AMOS');
    await run(2);
    const load = await save();
    const stamps = load.toString('latin1').split('AMOSDROP').length - 1;
    assert.equal(stamps, 4096, 'the placeholder blocks must each be in the state exactly once');
    return { 'state.bin': editor, 'load.bin': load };
  } finally { await close(); }
}

(async () => {
  assert(dist, 'usage: node tools/build_site.js VAMIGAWEB_DIR AMOS_DIR AROS_DIR DISK.hdf LICENCES_DIR DIST');
  assert(!fs.existsSync(dist), `${dist} already exists`);
  // The licences page must link the source of this very ROM, and its notices were checked for that version only.
  const source = fs.readFileSync(rom('aros-rom')).toString('latin1').match(/Version Git (\w+)/)?.[1];
  assert(source && fs.readFileSync(path.join(__dirname, '../web/licences/index.html'), 'utf8').includes(`AROS/tree/${source}`),
    `the ROM is AROS ${source}: check its licences again and update web/licences`);
  const states = await saveStates();
  const commit = execFileSync('git', ['-C', site, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  copyEmulator(path.join(dist, 'emulator'), commit);
  for (const f of ['index.html', 'state.js', 'listing.js', 'amos.woff2']) fs.copyFileSync(path.join(__dirname, '../web', f), path.join(dist, f));
  // Not named .gz: some hosts would decompress it on the way, and the page does that itself.
  for (const name in states) fs.writeFileSync(path.join(dist, name), zlib.gzipSync(states[name], { level: 9 }));
  const page = path.join(dist, 'index.html'), sizes = { state: 'state.bin', emulator: 'emulator/vAmiga.wasm' };
  let html = fs.readFileSync(page, 'utf8');
  for (const [part, file] of Object.entries(sizes)) {
    assert(html.includes(`data-${part}="`), 'the progress bar needs the size of ' + file);
    html = html.replace(new RegExp(`data-${part}="\\d+"`), `data-${part}="${fs.statSync(path.join(dist, file)).size}"`);
  }
  // A browser may keep an old copy for some minutes, which would not fit a new page. A new address gets the new file.
  for (const file of ['state.js', 'listing.js']) {
    assert(html.includes(`'./${file}'`), 'the page does not import ' + file);
    html = html.replace(`'./${file}'`, `'./${file}?${crypto.createHash('sha256').update(fs.readFileSync(path.join(dist, file))).digest('hex').slice(0, 8)}'`);
  }
  fs.writeFileSync(page, html);
  const library = path.join(__dirname, '../web/library.json');
  const web = path.join(__dirname, '../web');
  for (const { file } of JSON.parse(fs.readFileSync(library)).flatMap(group => group.programs)) { // our own are in web/demos
    const compiled = path.basename(file).replace(/\.AMOS$/, '_C.AMOS');
    for (const from of [path.join(file.startsWith('demos/') ? web : amos, file), path.join(web, 'compiled', compiled)])
      fs.cpSync(from, path.join(dist, 'library', path.basename(from)), { errorOnExist: true, force: false });
  }
  fs.copyFileSync(library, path.join(dist, 'library/index.json'));
  fs.cpSync(path.join(__dirname, '../web/licences'), path.join(dist, 'licences'), { recursive: true });
  for (const f of ['AMOS.txt', 'vAmigaWeb.txt']) fs.copyFileSync(path.join(licences, f), path.join(dist, 'licences', f));
  fs.copyFileSync(path.join(__dirname, '../LICENSE'), path.join(dist, 'licences/amigabasically.txt'));
  fs.writeFileSync(path.join(dist, 'licences/versions.txt'), `vAmigaWeb.github.io ${commit}\n` +
    `AROS ${source}\n` + AROS_FILES.map(f => `AROS ${path.basename(f)} sha256 ${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex')}\n`).join(''));
  console.log('built', dist);
})().catch(e => { console.error(e); process.exit(1); });
