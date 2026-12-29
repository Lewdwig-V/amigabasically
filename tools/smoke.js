// Use the built site as a visitor would: open it, click, type a program, run it, hear it.
// usage: node tools/smoke.js DIST OUT_DIR   (screenshots go to OUT_DIR)
const fs = require('fs'), path = require('path'), assert = require('assert');
const { open } = require('./driver');
const [dist, out] = process.argv.slice(2);

(async () => {
  assert(out, 'usage: node tools/smoke.js DIST OUT_DIR');
  fs.mkdirSync(out, { recursive: true });
  const { page, base, close } = await open(dist);
  try {
    const outside = [], errors = [];
    page.on('request', r => { if (/^https?:/.test(r.url()) && !r.url().startsWith(base)) outside.push(r.url()); });
    page.on('response', r => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => { errors.push('dialog: ' + d.message()); d.dismiss(); });
    const shot = n => page.screenshot({ path: path.join(out, n + '.png') });

    const start = Date.now();
    await page.goto(base);
    await page.waitForSelector('body.ready');
    console.log('ready after', Date.now() - start, 'ms');
    await page.waitForTimeout(500);
    await shot('1-open');
    const amiga = page.frame({ url: /emulator/ });
    const ramHas = s => amiga.evaluate(s => {
      const b = [...s].map(c => c.charCodeAt(0));
      for (let a = 0; a < 0x400000; a++) if (b.every((v, i) => (Module._wasm_peek(a + i) & 255) === v)) return true;
      return false;
    }, s);

    await page.mouse.click(500, 350); // dismisses the title box and lets the browser play sound
    await page.waitForTimeout(1500);
    const press = async (key, shift) => {
      if (shift) await page.keyboard.down('Shift');
      await page.keyboard.press(key, { delay: 60 });
      if (shift) await page.keyboard.up('Shift');
      await page.waitForTimeout(40);
    };
    // The joined string exists only once the program has run.
    const program = 'Print "RES"+"ULT"\nDo : Boom : Wait 40 : Loop\n';
    for (const c of program) await press(c === '\n' ? 'Enter' : c, /[A-Z":+]/.test(c));
    await shot('2-typed');
    assert(!await ramHas('RESULT'), 'RESULT is in memory before the run, so the next check proves nothing');
    await press('F1');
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
    assert.deepEqual(outside, [], 'requests to other servers');
    assert.deepEqual(errors, [], 'page errors');
    console.log('ok');
  } finally { await close(); }
})().catch(e => { console.error(e.message); process.exit(1); });
