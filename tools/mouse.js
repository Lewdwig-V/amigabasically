// Use AMOS's buttons and menus in the built site, with a mouse and then with a finger on a phone.
// usage: node tools/mouse.js DIST OUT_DIR   (screenshots go to OUT_DIR)
const fs = require('fs'), path = require('path'), assert = require('assert');
const { open, type } = require('./driver');
const [dist, out] = process.argv.slice(2);

// Hardware coordinates of things in AMOS's editor.
const RUN_BUTTON = [240, 58], PROJECT = [180, 53], RUN = [180, 62], EDITOR = [216, 53], MACROS = [220, 95], NOWHERE = [350, 250];
const PHONE = { viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };

async function visit(name, options, test) {
  const { page, base, close } = await open(dist, options);
  try {
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    // iPhones have no pointer lock at all.
    if (options?.hasTouch) await page.addInitScript(() => { delete Document.prototype.exitPointerLock; delete Element.prototype.requestPointerLock; });
    await page.goto(base);
    await page.waitForSelector('body.ready');
    await page.waitForTimeout(500);
    const amiga = page.frame({ url: /emulator/ });
    const word = offset => amiga.evaluate(async offset => {
      const { findTables } = await import('../listing.js');
      const at = (window.tables ??= findTables(a => Module._wasm_peek(a))) + offset;
      return (Module._wasm_peek(at) & 255) << 8 | Module._wasm_peek(at + 1) & 255;
    }, offset);
    // Where a hardware coordinate is on the page.
    const spot = async ([x, y]) => {
      const frame = await page.locator('#amiga').boundingBox();
      const [left, top] = await amiga.evaluate(([x, y]) => {
        const box = document.getElementById('canvas').getBoundingClientRect();
        return [box.left + ((x - 35) * 4 - xOff) / clipped_width * box.width, box.top + (y - yOff) / clipped_height * box.height];
      }, [x, y]);
      return [frame.x + left, frame.y + top];
    };
    const ran = text => amiga.waitForFunction(text => {
      const bytes = [...text].map(c => c.charCodeAt(0));
      for (let a = 0; a < 0x400000; a++) if (bytes.every((v, i) => (Module._wasm_peek(a + i) & 255) === v)) return true;
      return false;
    }, text, { timeout: 15000, polling: 500 });
    let shots = 0;
    await test({ page, amiga, spot, ran, pointer: async () => [await word(-5528) / 2, await word(-5526) / 2], shot: () => page.screenshot({ path: path.join(out, `${name}-${++shots}.png`) }) });
    assert.deepEqual(errors, [], 'page errors');
    console.log(name, 'ok');
  } finally { await close(); }
}

// Each program makes a string that is only in memory once it has run, and then waits for a key.
const program = n => `A$="RAN"+"BY${n}" : Cls : Print A$ : Wait Key\n`;

async function withMouse({ page, amiga, spot, ran, pointer, shot }) {
  await page.mouse.click(500, 350); // captures the mouse and closes the title box
  await page.waitForTimeout(1500);
  assert(await amiga.evaluate(() => document.pointerLockElement !== null), 'the mouse is not captured');
  await type(page, program('MENU'));
  // A captured mouse only reports movements, so correct until AMOS's pointer is there.
  let at = [500, 350];
  const move = async to => {
    for (let tries = 0; tries < 40; tries++) {
      const now = await pointer(), off = to.map((v, i) => Math.max(-40, Math.min(40, (v - now[i]) * 2)));
      if (off.every(v => Math.abs(v) <= 2)) return;
      at = at.map((v, i) => v + off[i]);
      await amiga.evaluate(([movementX, movementY]) => document.dispatchEvent(new MouseEvent('mousemove', { movementX, movementY, bubbles: true })), off);
      await page.waitForTimeout(80);
    }
    assert.fail(`the mouse does not reach ${to}, it is at ${await pointer()}`);
  };
  await move(NOWHERE);
  await page.mouse.down({ button: 'right' });
  await page.waitForTimeout(500);
  await move(PROJECT);
  await page.waitForTimeout(500);
  await move(RUN);
  await page.waitForTimeout(500);
  await shot();
  await page.mouse.up({ button: 'right' });
  await ran('RANBYMENU');
}

async function withFinger({ page, amiga, spot, ran, pointer, shot }) {
  const held = () => page.getAttribute('#menu', 'aria-pressed').then(v => v === 'true');
  const tap = async to => { await page.touchscreen.tap(...await spot(to)); await page.waitForTimeout(1200); };
  const cdp = await page.context().newCDPSession(page);
  const touch = async (type, to) => {
    const [x, y] = to ? await spot(to) : [];
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: to ? [{ x, y }] : [] });
    await page.waitForTimeout(600);
  };
  const write = async text => {
    await page.tap('#keyboard');
    await page.keyboard.insertText(text.trim());
    await page.keyboard.press('Enter');
    await page.waitForTimeout(text.length * 180);
    await page.tap('#typed');
    await page.waitForTimeout(300);
  };
  const enter = async () => { await page.tap('#keyboard'); await page.keyboard.press('Enter'); await page.waitForTimeout(3000); await page.tap('#typed'); await page.waitForTimeout(300); };

  await tap(NOWHERE); // closes the title box
  await tap(NOWHERE);
  assert((await pointer()).every((v, i) => Math.abs(v - NOWHERE[i]) <= 2), `a tap at ${NOWHERE} put the pointer at ${await pointer()}`);
  await write(program('BUTTON'));
  await tap(RUN_BUTTON);
  await ran('RANBYBUTTON');
  await shot();
  await enter(); // ends the program
  await enter(); // back to the editor

  await write(program('TAPS'));
  await page.tap('#menu');
  await page.waitForTimeout(500);
  await tap(PROJECT);
  await shot();
  assert(await held(), 'a menu title must leave the menu open');
  await tap(EDITOR);
  await tap(MACROS);
  await shot();
  assert(await held(), 'an entry with a further menu must leave the menu open');
  await tap(PROJECT);
  await tap(RUN);
  assert(!await held(), 'choosing a command must close the menu');
  await page.waitForTimeout(3000); // a key pressed before the program starts is lost
  await enter(); // past the first program's Wait Key
  await ran('RANBYTAPS');
  await enter();
  await enter();

  await write(program('SLIDE'));
  await page.tap('#menu');
  await page.waitForTimeout(500);
  await touch('touchStart', PROJECT);
  await touch('touchMove', RUN);
  await touch('touchEnd');
  assert(!await held(), 'lifting the finger from a command must choose it');
  await page.waitForTimeout(3000);
  await enter();
  await enter();
  await ran('RANBYSLIDE');
  await shot();

  await page.tap('#menu');
  assert(await held());
  await page.tap('#menu');
  assert(!await held(), 'Menu again must let go');
  await page.tap('#menu');
  await tap(NOWHERE);
  assert(await held(), 'a tap beside the menu must leave it open');
  await page.tap('#menu');
  assert(!await held(), 'Menu again must let go after a tap too');

  // The emulator plays its drive noises this way, and the Amiga's own sound another.
  const noises = await amiga.evaluate(() => new Promise(resolve => {
    const start = AudioBufferSourceNode.prototype.start;
    let count = 0;
    AudioBufferSourceNode.prototype.start = function (...when) { count++; return start.apply(this, when); };
    setTimeout(() => { AudioBufferSourceNode.prototype.start = start; resolve(count); }, 6000);
  }));
  assert.equal(noises, 0, 'the empty floppy drive clicks');

  // A second finger on Joystick while the first is still on the screen.
  await touch('touchStart', NOWHERE);
  await page.evaluate(() => document.getElementById('joystick').click());
  await touch('touchEnd');
  const hint = () => page.locator('#halves').evaluate(e => Number(getComputedStyle(e).opacity));
  assert(await hint() > 0.9, 'the joystick does not show which half does what');
  await shot();
  const [x, y] = await spot(PROJECT);
  assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y).id, [x, y]), 'amiga', 'the hint is in the way of the finger');
  await page.waitForTimeout(4000);
  assert.equal(await hint(), 0, 'the hint does not go away');
  await page.evaluate(() => document.getElementById('joystick').click());
  await tap(EDITOR);
  assert((await pointer()).every((v, i) => Math.abs(v - EDITOR[i]) <= 2), 'taps do nothing after switching to the joystick and back');

  await page.tap('#examples');
  assert(await page.isVisible('#library a'), 'Examples and games does not open');

  const heights = await page.evaluate(() => ['', 'Short.', 'A very long text. '.repeat(20)].map(text => {
    document.getElementById('note').textContent = text;
    return document.getElementById('screen').offsetHeight;
  }));
  assert.equal(new Set(heights).size, 1, `the help text moves the picture: ${heights}`);

  await page.evaluate(() => { document.getElementById('library').close(); document.getElementById('note').textContent = 'Short.'; });
  await page.setViewportSize({ width: 667, height: 320 }); // the phone on its side
  await page.waitForTimeout(500);
  const [picture, message] = await page.evaluate(() => ['amiga', 'note'].map(id => document.getElementById(id).getBoundingClientRect().toJSON()));
  assert(picture.height > 300 && picture.width > 400, `the picture is too small on a phone on its side: ${picture.width} by ${picture.height}`);
  assert(message.bottom <= 320, 'the message is out of sight on a phone on its side');
}

(async () => {
  assert(out, 'usage: node tools/mouse.js DIST OUT_DIR');
  fs.mkdirSync(out, { recursive: true });
  await visit('mouse', undefined, withMouse);
  await visit('finger', PHONE, withFinger);
  console.log('ok');
})().catch(e => { console.error(e.message); process.exit(1); });
