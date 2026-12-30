// Type on a phone's keyboard in the built site, and get in the way while the text is still on its way to the Amiga.
// usage: node tools/typing.js DIST
const assert = require('assert');
const { open } = require('./driver');
const [dist] = process.argv.slice(2);

const PHONE = { viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true };
const LONG = 'Rem ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'; // takes the Amiga about 12 seconds

// As when the phone shows another app.
const leave = page => page.evaluate(() => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: true });
  document.dispatchEvent(new Event('visibilitychange'));
  Object.defineProperty(document, 'hidden', { configurable: true, value: false });
});
const listed = async (page, text) => {
  await page.evaluate(() => { if (document.getElementById('listing').hidden) document.getElementById('list').click(); });
  await page.waitForFunction(text => document.getElementById('text').textContent.trim() === text, text, { timeout: 25000 })
    .catch(async () => assert.equal((await page.textContent('#text')).trim(), text));
};

const TESTS = {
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
    const results = await Promise.allSettled(Object.entries(TESTS).map(async ([name, test]) => {
      const page = await visit(await first.context().browser().newContext(PHONE));
      await page.tap('#keyboard');
      try { await test(page, visit); } catch (e) { throw new Error(`${name}: ${e.message}`); }
      console.log(name, 'ok');
    }));
    for (const { reason } of results) if (reason) { console.error(reason.message); process.exitCode = 1; }
    assert.deepEqual(errors, [], 'page errors');
  } finally { await close(); }
})().catch(e => { console.error(e.message); process.exit(1); });
