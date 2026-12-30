// Type in the built site, on a phone's keyboard and on a desktop, and get in the way while the text is still on its way to the Amiga.
// usage: node tools/typing.js DIST
const assert = require('assert');
const fs = require('fs');
const { open, type } = require('./driver');
const [dist] = process.argv.slice(2);

const PHONE = { viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true };
const DESKTOP = { viewport: { width: 1366, height: 680 }, permissions: ['clipboard-read', 'clipboard-write'] };
const LONG = 'Rem ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'; // takes the Amiga about 12 seconds

// As when the phone shows another app.
const leave = page => page.evaluate(() => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  document.dispatchEvent(new Event('visibilitychange'));
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
});
const openExample = async (page, file) => {
  await page.evaluate(file => document.querySelector(`#library a[href$="${file}"]`).click(), file);
  await page.waitForFunction(file => document.title.startsWith(file), file);
  await page.waitForTimeout(3000);
};
const press = (page, keys) => page.keyboard.press(keys, { delay: 80 });
const listed = async (page, text) => {
  await page.evaluate(() => { if (document.getElementById('listing').hidden) document.getElementById('list').click(); });
  await page.waitForFunction(text => document.getElementById('text').textContent.replace(/ +$/gm, '').trim() === text, text, { timeout: 25000 }) // AMOS puts a space after some words
    .catch(async () => assert.equal((await page.textContent('#text')).replace(/ +$/gm, '').trim(), text));
};

const ON_PHONE = {
  async 'leaving in the middle of a capital'(page) {
    const text = 'Rem "A"+"B":(C)*{D}_E?F!G@H#I$J%K^L&M';
    await page.keyboard.insertText(text);
    await page.keyboard.press('Enter');
    for (let i = 0; i < 50; i++) { await leave(page); await page.waitForTimeout(137); }
    await listed(page, text);
  },
  async 'closing with text on its way'(page, visit) {
    await page.keyboard.insertText(LONG);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(2130);
    await leave(page);
    await page.waitForFunction(() => document.getElementById('kept').textContent.includes('is kept'));
    const context = page.context();
    await page.close({ runBeforeUnload: false });
    await listed(await visit(context), LONG);
  },
  async 'opening a program while typing'(page) {
    await page.keyboard.insertText(LONG);
    await page.waitForTimeout(700);
    await page.evaluate(() => document.querySelector('#library a[href$="AMAL_1.AMOS"]').click());
    await page.waitForFunction(() => document.title.startsWith('AMAL_1'));
    await page.waitForTimeout(7000);
    await page.evaluate(() => document.getElementById('list').click());
    await page.focus('#typing');
    await page.keyboard.insertText('Rem AFTER');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.getElementById('text').textContent.includes('Rem AFTER'), null, { timeout: 10000 });
    assert(!/ABC/.test(await page.textContent('#text')), 'the text went into the new program');
  },
  async 'a word that the keyboard corrects'(page) { // Android composes it in the field, here with characters that AMOS lacks
    await page.keyboard.insertText('Rem ');
    const keyboard = await page.context().newCDPSession(page);
    for (const text of ['a…', 'a.', 'a.é', 'a.ok']) await keyboard.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length });
    await keyboard.send('Input.insertText', { text: 'a.ok' });
    await page.keyboard.press('Enter');
    await listed(page, 'Rem a.ok');
  },
  async 'stopping a program'(page) {
    await page.tap('#typed');
    await openExample(page, 'AMAL_4.AMOS');
    await page.tap('#run');
    await page.waitForTimeout(4000);
    await page.tap('#stop');
    await page.waitForTimeout(2000);
    await page.tap('#keyboard');
    await page.keyboard.press('Enter'); // closes AMOS's box that says so
    await page.waitForTimeout(1500);
    await page.keyboard.insertText('Rem STOPPED');
    await page.keyboard.press('Enter');
    await page.evaluate(() => document.getElementById('list').click());
    await page.waitForFunction(() => document.getElementById('text').textContent.includes('Rem STOPPED'), null, { timeout: 10000 });
  },
};

const PASTED = 'Rem "Pasted"\nFor I=1 To 10\n   If I>5\n      Print "Big",I;" of ";10\n   End If\nNext I\n'
  + Array.from({ length: 24 }, (_, i) => `Print "Line ${i} (of 24)"+Str$(${i}*2)\n`).join('')
  // Long ones, which take AMOS a while to draw.
  + Array.from({ length: 60 }, (_, i) => `${i % 5 < 4 ? `If A${i}>${i} and B$="long line number ${i}" Then Print "This is a rather long line, ";"with some text in it";Str$(${i}*2+1);" and more" : A${i}=A${i}+1` : ''}\n`).join('');
const ON_DESKTOP = {
  async 'pasting a program'(page) {
    await press(page, 'ArrowUp');
    await page.waitForTimeout(500);
    const copied = PASTED.replaceAll('\n', '\r\n').replaceAll('   ', '\t').replace('Print "Big"', 'Print\t"\bBig"');
    await page.evaluate(text => navigator.clipboard.writeText(text), copied);
    // Text that is written while AMOS draws the line gets cut off, but only now and then. So look at how long the cursor has stood still.
    const amiga = page.frame({ url: /emulator/ });
    await amiga.evaluate(async () => {
      const { cursor, findTables } = await import('../listing.js');
      const { _wasm_peek: peek, _wasm_poke: poke, _wasm_execute_one_frame: frame } = Module, tables = findTables(peek);
      let last, still = 0;
      window.shortest = Infinity;
      Module._wasm_execute_one_frame = () => {
        frame();
        const { line, x } = cursor(peek, tables), now = `${line},${x}`;
        still = now === last ? still + 1 : 0;
        last = now;
      };
      Module._wasm_poke = (...to) => { shortest = Math.min(shortest, still); poke(...to); };
    });
    const start = Date.now();
    await press(page, 'Control+v');
    await page.keyboard.press('x'); // waits outside
    await page.keyboard.down('Control');
    await page.waitForTimeout(1500);
    await page.keyboard.up('Control');
    await page.waitForFunction(() => document.getElementById('note').textContent === '', null, { timeout: 40000 });
    console.log(`  ${PASTED.length} characters pasted in ${((Date.now() - start) / 1000).toFixed(1)} s`);
    const still = await amiga.evaluate(() => shortest);
    assert(still >= 4 && still < Infinity, `text must be written, and not while AMOS draws: ${still} frames after the cursor moved`);
    await type(page, 'Rem GOES ON\n'); // the Amiga must not stand still now
    await page.waitForTimeout(1500);
    assert((await page.textContent('#text')).includes('Rem GOES ON'), 'AMOS must go on at once after a paste');
    await listed(page, PASTED + 'Rem GOES ON');
    await press(page, 'Control+v');
    await page.waitForTimeout(300);
    await press(page, 'Escape');
    await page.waitForTimeout(1500);
    assert.match(await page.textContent('#note'), /^Stopped/);
    assert((await page.textContent('#text')).length < PASTED.length * 1.5, 'Esc must stop it');
    await press(page, 'Enter');
    await page.evaluate(() => navigator.clipboard.writeText('x'.repeat(200000))); // not a program, but it must not block the keyboard
    await press(page, 'Control+v');
    await page.waitForTimeout(500);
    await press(page, 'Escape');
    await page.waitForTimeout(500);
    await type(page, '\nRem FREE\n');
    await page.waitForFunction(() => document.getElementById('text').textContent.includes('Rem FREE'), null, { timeout: 10000 });
  },
  async 'taking a paste back'(page) {
    await press(page, 'ArrowUp');
    await page.waitForTimeout(500);
    const lines = 'Print "One"\nPrint "Two"\nPrint "Three"';
    await page.evaluate(text => { // the other test has the clipboard
      const clipboardData = new DataTransfer();
      clipboardData.setData('text', text);
      document.body.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }, lines + '\n');
    await listed(page, lines);
    const times = async (count, keys) => { for (let i = 0; i < count; i++) { await press(page, keys); await page.waitForTimeout(100); } };
    await times(20, 'Control+u'); // Undo, more often than there is something to take back
    await times(20, 'Control+Shift+u'); // Redo
    await page.waitForTimeout(1000);
    await listed(page, lines);
    await times(20, 'Control+u');
    await press(page, 'Enter'); // AMOS stores a line when the cursor leaves it
    await page.waitForTimeout(1500);
    assert.equal((await page.textContent('#text')).trim(), '', 'Undo must take all of a paste back');
  },
  async 'downloading while a box is open'(page) {
    await press(page, 'ArrowUp');
    await page.waitForTimeout(500);
    await type(page, 'Print "Kept"\n');
    await press(page, 'F1'); // the program ends with a box
    await page.waitForTimeout(4000);
    await page.click('#download');
    await page.waitForFunction(() => document.getElementById('note').textContent.startsWith('An AMOS box is open'), null, { timeout: 2000 });
    await press(page, 'Enter');
    await page.waitForTimeout(1500);
    const [file] = await Promise.all([page.waitForEvent('download', { timeout: 40000 }), page.click('#download')]);
    assert(fs.readFileSync(await file.path()).includes('Kept'), 'the download is not the program');
  },
  async 'typing beside AMOS'(page) {
    await press(page, 'ArrowUp');
    await page.waitForTimeout(500);
    await page.mouse.click(1000, 300); // the listing
    await type(page, 'Print "AB"\n');
    await page.mouse.click(30, 665); // between the buttons
    await type(page, 'Print "CD"\n');
    await listed(page, 'Print "AB"\nPrint "CD"');
  },
  async 'other keyboards'(page) {
    await press(page, 'ArrowUp');
    await page.waitForTimeout(500);
    const keyboard = await page.context().newCDPSession(page);
    const SHIFT = 8, CTRL = 2, ALTGR = 3; // Ctrl and Alt, as Windows does
    const send = (type, key, code, modifiers = 0) => keyboard.send('Input.dispatchKeyEvent', { type, key, code, modifiers, ...type === 'keyDown' && key.length === 1 && { text: key } });
    const hold = async (modifier, keys) => { // keys overlap, as in fast typing
      const names = { [SHIFT]: [['Shift', 'ShiftRight']], [CTRL]: [['Control', 'ControlLeft']], [ALTGR]: [['Control', 'ControlLeft'], ['AltGraph', 'AltRight']] }[modifier] ?? [];
      for (const [key, code] of names) await send('rawKeyDown', key, code, modifier);
      for (const [i, [key, code]] of keys.entries()) {
        await send('keyDown', key, code, modifier);
        await page.waitForTimeout(60);
        if (i) await send('keyUp', ...keys[i - 1], modifier);
        await page.waitForTimeout(60);
      }
      await send('keyUp', ...keys.at(-1), modifier);
      for (const [key, code] of names) await send('keyUp', key, code);
      await page.waitForTimeout(60);
    };
    const line = async (...parts) => { for (const [modifier, keys] of parts) await hold(modifier, keys); await press(page, 'Enter'); };
    const rem = [[0, [['r', 'KeyR'], ['e', 'KeyE'], ['m', 'KeyM'], [' ', 'Space']]]];
    // German: Shift for "=(A)/, none for z+#, AltGr for @[], and letters that the Amiga lacks
    await line(...rem, [SHIFT, [['"', 'Digit2'], ['=', 'Digit0'], ['A', 'KeyA'], ['(', 'Digit8'], ['Z', 'KeyY'], [')', 'Digit9'], ['/', 'Digit7']]],
      [0, [['z', 'KeyY'], ['ä', 'Quote'], ['+', 'BracketRight'], ['#', 'Backslash'], ['b', 'KeyB']]],
      [ALTGR, [['@', 'KeyQ'], ['[', 'Digit8'], [']', 'Digit9']]], [0, [['c', 'KeyC']]]);
    // French: Shift for digits. British: # and \. Russian: by place.
    await line(...rem, [SHIFT, [['1', 'Digit1'], ['2', 'Digit2']]], [0, [['&', 'Digit1'], ['"', 'Digit3'], ['a', 'KeyQ'], ['q', 'KeyA'], ['#', 'Backslash'], ['3', 'Digit3'], ['#', 'Backslash'], ['\\', 'IntlBackslash'], ['\u0444', 'KeyA']]]);
    // American, with a dead key in between
    await line(...rem, [SHIFT, [['A', 'KeyA'], ['"', 'Quote'], ['B', 'KeyB']]], [0, [['Dead', 'Backquote'], ['^', 'Space'], ['=', 'Equal'], ['1', 'Digit1']]]);
    await listed(page, 'Rem "=A(Z)/z+#b@[]c\nRem 12&"aq#3#\\a\nRem A"B^=1');
    // The key marked Y deletes the line with Ctrl, wherever it is.
    await press(page, 'ArrowUp');
    await hold(CTRL, [['y', 'KeyZ']]);
    await press(page, 'ArrowUp');
    await listed(page, 'Rem "=A(Z)/z+#b@[]c\nRem 12&"aq#3#\\a');
    // A Shift that is pressed during a character which needs it anyway must not leave the page's own one down.
    const amiga = page.frame({ url: /emulator/ });
    await amiga.evaluate(() => {
      const press = Module._wasm_key;
      window.down = new Set();
      Module._wasm_key = (key, on) => { down[on ? 'add' : 'delete'](key); press(key, on); };
    });
    await send('keyDown', '&', 'Digit1');
    await send('rawKeyDown', 'Shift', 'ShiftRight', SHIFT);
    await send('keyUp', '&', 'Digit1', SHIFT);
    await send('keyUp', 'Shift', 'ShiftRight');
    assert.deepEqual(await amiga.evaluate(() => [...down]), [], 'keys left down');
    // And one that comes and goes during such a character must not take its Shift away.
    await send('keyDown', '&', 'Digit1');
    await send('rawKeyDown', 'Shift', 'ShiftLeft', SHIFT);
    await send('keyUp', 'Shift', 'ShiftLeft');
    assert.deepEqual((await amiga.evaluate(() => [...down])).sort(), [0x07, 0x60].sort(), '& is Shift and 7');
    await send('keyUp', '&', 'Digit1');
    assert.deepEqual(await amiga.evaluate(() => [...down]), [], 'keys left down');
  },
  async 'playing an example'(page) {
    const running = () => page.frame({ url: /emulator/ }).evaluate(async () => {
      const { findTables, isRunning } = await import('../listing.js'), peek = at => Module._wasm_peek(at);
      return isRunning(peek, findTables(peek));
    });
    const play = async name => {
      await page.click('#examples');
      await page.click(`[aria-label="Play ${name}"]`);
      for (let tries = 0; tries < 40 && !await running(); tries++) await page.waitForTimeout(300);
      assert(await running(), name + ' must start');
    };
    const joystick = () => page.getAttribute('#joystick', 'aria-pressed');
    await play('Planet Zybex');
    assert.equal(await joystick(), 'true');
    await press(page, 'Control+d');
    await page.waitForTimeout(300);
    assert.match(await page.textContent('#note'), /^A program is running/);
    for (let tries = 0; tries < 5 && await running(); tries++) { // it does not listen while it loads, which takes longer on a busy computer
      await page.waitForTimeout(3000);
      await press(page, 'Control+c');
      await page.waitForTimeout(1500);
    }
    assert(!await running(), 'Ctrl+C must stop it');
    await play('Quatro');
    assert.match(await page.title(), /^Quatro_C/, 'Play must start the compiled version');
    assert.equal(await joystick(), 'false');
    const amiga = page.frame({ url: /emulator/ });
    await amiga.evaluate(() => {
      const press = Module._wasm_key;
      window.runs = 0;
      Module._wasm_key = (key, on) => { if (key === 0x50 && on) runs++; press(key, on); };
    });
    await page.evaluate(() => { // the second one only to read, while the first is still loading
      document.querySelector('[aria-label="Play Starfield"]').click();
      setTimeout(() => document.querySelector('#library a[href$="AMAL_1.AMOS"]').click(), 700);
    });
    await page.waitForFunction(() => document.title.startsWith('AMAL_1'));
    await page.waitForTimeout(4000);
    assert.equal(await amiga.evaluate(() => runs), 0, 'F1 must not reach a program that was opened to read');
  },
  async 'leaving AMOS by key, and Mute'(page) {
    const focus = () => page.evaluate(() => document.activeElement.id);
    await press(page, 'Control+l');
    assert.equal(await focus(), 'text');
    await page.focus('#hide');
    await press(page, 'Enter');
    assert(!await page.isVisible('#listing'), 'Enter on its X closes the listing');
    await press(page, 'Control+l');
    assert.equal(await focus(), 'text');
    await press(page, 'Tab');
    assert.equal(await focus(), 'open');
    await page.click('#examples');
    await page.mouse.click(5, 300);
    assert(!await page.isVisible('#library'), 'a click outside closes the examples');
    await page.click('#mute');
    const volume = () => page.frame({ url: /emulator/ }).evaluate(() => current_sound_volume);
    assert.equal(await volume(), 0);
    await page.reload(); // must not ask: nothing was changed
    await page.waitForSelector('body.ready');
    assert.equal(await volume(), 0);
    await page.click('#mute');
    assert(await volume() > 0);
  },
  async 'asking before work is lost'(page) {
    const asked = [];
    page.on('dialog', d => asked.push(d.message()));
    await openExample(page, 'AMAL_4.AMOS');
    await press(page, 'F1');
    await page.waitForTimeout(4000);
    await press(page, 'Control+c');
    await page.waitForTimeout(1500);
    await openExample(page, 'AMAL_1.AMOS');
    assert.deepEqual(asked, [], 'nothing was changed');
    // Ctrl+Y deletes a line. Pressed inside the Amiga, so that the page knows as little as of a menu command.
    await page.frame({ url: /emulator/ }).evaluate(async () => {
      for (const [key, down] of [[0x63, 1], [0x15, 1], [0x15, 0], [0x63, 0]]) { Module._wasm_key(key, down); await new Promise(r => setTimeout(r, 80)); }
    });
    await page.waitForTimeout(500);
    await openExample(page, 'AMAL_4.AMOS');
    assert.equal(asked.length, 1, 'a line was deleted');
  },
};

(async () => {
  assert(dist, 'usage: node tools/typing.js DIST');
  const { page: first, base, close } = await open(dist);
  try {
    const errors = [];
    const visit = async context => {
      const page = await context.newPage();
      page.on('pageerror', e => errors.push(e.message));
      page.on('dialog', d => d.accept());
      await page.goto(base);
      await page.waitForSelector('body.ready');
      await page.waitForSelector('#library a', { state: 'attached' });
      await page.waitForTimeout(800);
      return page;
    };
    for (const [tests, options] of [[ON_PHONE, PHONE], [ON_DESKTOP, DESKTOP]]) {
      const results = await Promise.allSettled(Object.entries(tests).map(async ([name, test]) => {
        const page = await visit(await first.context().browser().newContext(options));
        if (options === PHONE) await page.tap('#keyboard');
        try { await test(page, visit); } catch (e) { throw new Error(`${name}: ${e.message}`); }
        console.log(name, 'ok');
      }));
      for (const { reason } of results) if (reason) { console.error(reason.message); process.exitCode = 1; }
    }
    assert.deepEqual(errors, [], 'page errors');
  } finally { await close(); }
})().catch(e => { console.error(e.message); process.exit(1); });
