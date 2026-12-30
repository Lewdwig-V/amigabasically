// Use the built site as a visitor would: open it, click, type a program, run it, hear it, open a file, download it, come back later.
// usage: node tools/smoke.js DIST OUT_DIR PROGRAM.AMOS   (screenshots go to OUT_DIR)
const fs = require('fs'), path = require('path'), assert = require('assert');
const { open, type } = require('./driver');
const [dist, out, program] = process.argv.slice(2);

(async () => {
  assert(program, 'usage: node tools/smoke.js DIST OUT_DIR PROGRAM.AMOS');
  fs.mkdirSync(out, { recursive: true });
  const { page, base, close } = await open(dist);
  try {
    const outside = [], errors = [];
    page.on('request', r => { if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) outside.push(r.url()); });
    page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
    page.on('pageerror', e => errors.push(e.message));
    page.on('filechooser', () => {}); // Playwright only sees file dialogs once something listens, and starting to listen takes a moment
    const dialogs = [];
    page.on('dialog', d => { dialogs.push(d.message()); d.accept(); });
    const shot = n => page.screenshot({ path: path.join(out, n + '.png') });

    const start = Date.now();
    await page.goto(base);
    await page.waitForSelector('body.ready');
    await page.waitForFunction(() => document.getElementById('progress').value === 2, null, { timeout: 5000 });
    console.log('ready after', Date.now() - start, 'ms');
    await page.waitForTimeout(500);
    await shot('1-open');
    let amiga = page.frame({ url: /emulator/ });
    const ramHas = bytes => amiga.evaluate(bytes => {
      for (let a = 0; a < 0x400000; a++) if (bytes.every((v, i) => (Module._wasm_peek(a + i) & 255) === v)) return true;
      return false;
    }, [...Buffer.from(bytes)]);
    const drop = (name, bytes) => amiga.evaluate(([name, bytes]) => {
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(new File([new Uint8Array(bytes)], name));
      for (const type of ['dragover', 'drop'])
        document.getElementById('canvas').dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true }));
    }, [name, [...bytes]]);

    await page.mouse.click(500, 350); // dismisses the title box and lets the browser play sound
    await page.waitForTimeout(1500);
    // The joined string exists only once the program has run.
    await type(page, 'Print "RES"+"ULT"\nDo : Boom : Wait 40 : Loop\n');
    await shot('2-typed');
    assert(!await ramHas('RESULT'), 'RESULT is in memory before the run, so the next check proves nothing');
    await page.keyboard.press('F1', { delay: 60 });
    await page.waitForTimeout(5000);
    await shot('3-ran');
    assert(await ramHas('RESULT'), 'the program did not run');

    const sound = await amiga.evaluate(async () => {
      const at = Module._wasm_get_sound_buffer_address() / 4;
      let peak = 0;
      for (let i = 0; i < 100; i++) {
        for (let j = 0; j < 2048; j++) peak = Math.max(peak, Math.abs(Module.HEAPF32[at + j]));
        await new Promise(r => setTimeout(r, 20));
      }
      return { peak, context: audioContext.state };
    });
    console.log('sound', JSON.stringify(sound));
    assert(sound.context === 'running' && sound.peak > 0.001, 'no sound');

    await drop('holiday.txt', Buffer.from('Dear diary, this is not a program.'));
    await page.waitForFunction(() => document.getElementById('note').textContent.includes('not an AMOS program'));
    assert(await ramHas('RESULT'), 'a refused file must leave the running program alone');
    assert.deepEqual(dialogs, []);

    const file = fs.readFileSync(program), listing = file.subarray(20, 20 + file.readUInt32BE(16)), lastBank = file.subarray(-64);
    assert(!await ramHas(listing), 'the listing is already in memory, so the next check proves nothing');
    await drop('cut.AMOS', file.subarray(0, -10));
    await page.waitForFunction(() => document.getElementById('note').textContent.includes('incomplete'));
    await drop(path.basename(program), file);
    await page.waitForFunction(name => document.title.startsWith(name), path.basename(program));
    assert.match(dialogs.join(), /will be lost/); // only because something was typed
    await page.waitForTimeout(6000);
    await shot('4-dropped');
    assert(await ramHas(listing), 'the dropped program did not load');
    assert(await ramHas(lastBank), 'the banks of the dropped program did not load');
    assert(!await ramHas('RESULT'), 'the old program is still there');

    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press('Control+o')]);
    await chooser.setFiles(program);
    await page.waitForFunction(() => document.getElementById('note').textContent.startsWith('Opening'));
    await page.waitForFunction(() => document.getElementById('note').textContent === '');
    await page.waitForTimeout(6000);
    assert(await ramHas(listing), 'Ctrl+O did not load the program');
    assert.equal(dialogs.length, 1, 'nothing was typed, so there is nothing to warn about');

    const listed = text => page.waitForFunction(text => document.getElementById('text').textContent.includes(text), text, { timeout: 5000 });
    await page.keyboard.press('Control+l');
    await listed('Global MX,MY,BD(),PLYR'); // Quatro
    await page.keyboard.press('Control+a');
    assert(!(await page.evaluate(() => getSelection().toString())).includes('Licences'), 'Ctrl+A must select the listing only');
    await page.focus('#amiga');
    await type(page, 'Rem KEPTMARK\n');
    await listed('Rem KEPTMARK');
    await page.focus('#typing'); // what a phone's keyboard types into
    await page.keyboard.insertText('Rem “PHONE” ');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    await listed('Rem "PHONE"');
    await page.focus('#amiga');
    await shot('4b-listing');
    await page.keyboard.press('Control+l');
    await page.keyboard.press('Control+l');
    await page.click('#hide');
    assert(!await page.isVisible('#listing'));

    // Left Amiga and A, like AMOS's WB button, show the Workbench that is not there.
    await amiga.evaluate(() => [[0x66, 1], [0x20, 1], [0x20, 0], [0x66, 0]].forEach(([key, down], i) => setTimeout(() => Module._wasm_key(key, down), i * 80)));
    await page.waitForSelector('#guru', { timeout: 5000 });
    await shot('4c-guru');
    await page.click('#guru');
    await page.waitForSelector('#guru', { state: 'hidden', timeout: 5000 });
    assert(await ramHas('KEPTMARK'));
    await page.waitForTimeout(4000); // kept 1 s after the last key
    assert.match(await page.textContent('#kept'), /is kept/);

    const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Control+d')]);
    assert.equal(download.suggestedFilename(), path.basename(program));
    const saved = fs.readFileSync(await download.path());
    assert(saved.includes('KEPTMARK'), 'the download lacks the last change');
    assert(saved.includes(listing), 'the download lacks the listing');
    assert(saved.includes(lastBank), 'the download lacks a bank'); // AMOS writes the banks in another order
    await page.waitForTimeout(500);
    assert(await ramHas('KEPTMARK') && !await ramHas('dl1.amos'), 'downloading must leave the machine as it was');

    const reload = async action => {
      await Promise.all([page.waitForEvent('load'), action()]);
      await page.waitForSelector('body.ready');
      amiga = page.frame({ url: /emulator/ });
      await page.waitForTimeout(1000);
    };
    await reload(() => page.reload());
    await shot('5-returned');
    assert(await ramHas('KEPTMARK'), 'the session was not kept');
    assert(await ramHas(lastBank), 'the banks were not kept');
    assert((await page.title()).startsWith(path.basename(program)));

    await page.keyboard.press('Control+e');
    await page.click('#library a[href$="Wonderland.AMOS"]'); // asks first, because of KEPTMARK
    await page.waitForFunction(() => document.title.startsWith('Wonderland.AMOS'));
    assert.equal(dialogs.length, 2);
    assert(page.url().endsWith('?open=library/Wonderland.AMOS'));
    await page.waitForTimeout(6000);
    assert(await ramHas("Dithell's Wonderland"), 'the example did not load');
    const speed = () => amiga.evaluate(() => wasm_get_config_item('CPU.OVERCLOCKING'));
    assert.equal(await speed(), 0);
    await page.keyboard.press('Control+g');
    assert.equal(await speed(), 4);
    await page.keyboard.press('Control+j');
    await page.keyboard.down('ArrowLeft');
    assert.equal(await amiga.evaluate(() => port_state['2x']), 'PULL_LEFT');
    await page.keyboard.up('ArrowLeft');
    assert.equal(await amiga.evaluate(() => port_state['2x']), 'RELEASE_X');
    await page.keyboard.press('Control+j');
    await amiga.evaluate(() => {
      const pad = { connected: true, index: 1, axes: [1, 0], buttons: [{ pressed: true }], timestamp: 1 };
      Object.defineProperty(navigator, 'getGamepads', { value: () => [{ ...pad, index: 0, axes: [0, 0], buttons: [{ pressed: false }] }, pad] });
    });
    await amiga.waitForFunction(() => port_state['2x'] === 'PULL_RIGHT' && port_state['2fire'] === 'PRESS_FIRE', null, { timeout: 3000 });
    await page.waitForTimeout(2500);

    // A compiled example, which plays a tune once it has drawn its logo.
    await page.keyboard.press('Control+e');
    assert.deepEqual(await page.$$eval('#library a[href*="Syntax_Terror"]', links => links.map(a => `${a.textContent} ${a.href.split('/').pop()}`)),
      ['Syntax Terror Syntax_Terror_C.AMOS', 'Source Syntax_Terror.AMOS']);
    await page.click('#library a[href$="Syntax_Terror_C.AMOS"]');
    await page.waitForFunction(() => document.title.startsWith('Syntax_Terror_C.AMOS'));
    await page.waitForTimeout(4000);
    await page.keyboard.press('F1', { delay: 60 });
    await amiga.waitForFunction(() => {
      const at = Module._wasm_get_sound_buffer_address() / 4;
      return Module.HEAPF32.subarray(at, at + 2048).some(v => Math.abs(v) > 0.01);
    }, null, { timeout: 40000 });
    await page.waitForTimeout(3000);
    await shot('5b-compiled');

    await reload(() => page.click('#again'));
    assert.equal(page.url(), base);
    await shot('6-again');
    assert(!await ramHas('KEPTMARK'), 'Start again kept the old session');
    assert.equal(await page.title(), 'AMOS Professional');

    // What the newer ROM and the patches to AMOS are for: unaligned copies that overlap themselves, down and sideways, and Dir$.
    await page.keyboard.press('ArrowUp', { delay: 60 });
    await page.waitForTimeout(1500);
    await type(page, 'Cls 0 : Ink 2 : Draw 3,0 To 203,100\nScreen Copy 0,3,0,303,180 To 0,10,8\nScreen Copy 0,3,0,203,150 To 0,28,0\nIf Point(135,58)=2 : Print "COP"+"IED" : End If\nDir$="AMOSPro:Tutorial/"\nPrint "MO"+"VED"\nWait Key\n');
    await page.keyboard.press('F1', { delay: 60 });
    await page.waitForTimeout(5000);
    await shot('7-copied');
    assert(await ramHas('COPIED'), 'Screen Copy is slow or wrong');
    assert(await ramHas('MOVED'), 'setting Dir$ failed');

    assert.deepEqual(outside, [], 'requests to other servers');
    assert.deepEqual(errors, [], 'page errors');
    console.log('ok');
  } finally { await close(); }
})().catch(e => { console.error(e.message); process.exit(1); });
