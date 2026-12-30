// Turn the text of an AMOS program into a .AMOS file, with the names from AMOS's own tables in the built site.
// usage: node tools/tokenise.js DIST PROGRAM.txt PROGRAM.AMOS
// Not everything AMOS knows: extensions with two forms of a name (Pack, Unpack, Music Off after Trap) may come out wrong. AMOS reports those.
const fs = require('fs'), assert = require('assert');
const { open } = require('./driver');
const [dist, from, to] = process.argv.slice(2);

const OPERATORS = [['<>', 0xFF66], ['><', 0xFF70], ['<=', 0xFF7A], ['=<', 0xFF84], ['>=', 0xFF8E], ['=>', 0xFF98], ['=', 0xFFA2], ['<', 0xFFAC],
  ['>', 0xFFB6], ['+', 0xFFC0], ['-', 0xFFCA], ['*', 0xFFE2], ['/', 0xFFEC], ['^', 0xFFF6]];
const WORDS = { xor: 0xFF3E, or: 0xFF4C, and: 0xFF58, mod: 0xFFD4 };
// Bytes that follow a token, which AMOS fills in when it tests the program. As in web/listing.js.
const EXTRA = { 0x23C: 2, 0x250: 2, 0x268: 2, 0x27E: 2, 0x2BE: 2, 0x2D0: 2, 0x25A4: 2, 0x404: 2, 0x290: 4, 0x29E: 4, 0x316: 4, 0x376: 8,
  0x2A40: 6, 0x2A4A: 6, 0x2A54: 6, 0x2A64: 6 };

// Every token: [extension, token, name, type]. Runs in the page.
async function readTables() {
  const { findTables } = await import('../listing.js');
  const byte = at => Module._wasm_peek(at) & 255;
  const long = at => (byte(at) << 24 | byte(at + 1) << 16 | byte(at + 2) << 8 | byte(at + 3)) >>> 0;
  const tables = findTables(at => Module._wasm_peek(at)), tokens = [];
  for (let extension = 0; extension < 27; extension++) {
    const table = long(tables + extension * 4);
    if (!table || table >= 0x400000 || table & 1) continue;
    for (let at = table; at < table + 0x4000;) {
      let next = at + 4, name = '', type = '';
      while (byte(next) < 128) name += String.fromCharCode(byte(next++));
      name += String.fromCharCode(byte(next++) & 127); // the last letter is marked
      while (byte(next) < 0xF0) type += String.fromCharCode(byte(next++));
      next += 1;
      next += next & 1;
      tokens.push([extension, at - table, name, type]);
      at = next;
      if (long(at) === 0 && byte(at + 4) === 0) break;
    }
  }
  return tokens;
}

// Motorola's fast floating point
function float(value) {
  if (value === 0) return 0;
  let exponent = Math.floor(Math.log2(value)) + 1, mantissa = Math.round(value / 2 ** exponent * 2 ** 24);
  if (mantissa >= 2 ** 24) { mantissa /= 2; exponent++; }
  return (mantissa * 256 + exponent + 64) >>> 0;
}

function tokeniser(tokens) {
  const names = new Map();
  for (const [extension, token, raw, type] of tokens) {
    const name = raw.replace(/^!/, '').trimEnd().toLowerCase();
    if (!name || /[\0-\x1f]/.test(name) || token < 0x54 || /^[a-z]$/.test(name)) continue;
    // Some words are both an instruction and a function, each with its own token.
    const kind = type.startsWith('I') ? 'instruction' : 'function', entry = names.get(name) ?? { first: [extension, token] };
    entry[kind] ??= [extension, token];
    names.set(name, entry);
  }
  const longestFirst = [...names].sort((a, b) => b[0].length - a[0].length);
  return (source, number) => {
    const bytes = [], text = source.trimEnd(), low = text.toLowerCase(), indent = text.match(/^ */)[0].length;
    const word = v => bytes.push(v >> 8 & 255, v & 255), long = v => { word(v >>> 16); word(v & 0xFFFF); };
    const string = s => { for (const c of s) bytes.push(c.charCodeAt(0) & 255); if (s.length % 2) bytes.push(0); };
    const name = (token, s, flags) => { word(token); word(0); bytes.push(s.length + s.length % 2, flags); string(s); };
    let at = indent, start = true, before = '', m;
    while (at < text.length) {
      const rest = low.slice(at);
      if (rest[0] === ' ') { at++; continue; }
      if (start && /^('|rem\b)/.test(rest)) {
        let remark = text.slice(at + (rest[0] === "'" ? 1 : 3));
        if (rest[0] !== "'") remark = remark.replace(/^ /, '');
        if (remark.length % 2) remark += ' ';
        word(rest[0] === "'" ? 0x652 : 0x64A);
        word(remark.length);
        string(remark);
        break;
      }
      if (rest[0] === '"' || rest[0] === "'") {
        const end = text.indexOf(rest[0], at + 1);
        assert(end > 0, `line ${number}: a string does not end`);
        word(rest[0] === '"' ? 0x26 : 0x2E);
        word(end - at - 1);
        string(text.slice(at + 1, end));
        at = end + 1;
      } else if ((m = /^\$[0-9a-f]+/.exec(rest))) { word(0x36); long(parseInt(m[0].slice(1), 16)); at += m[0].length; }
      else if ((m = /^%[01]+/.exec(rest))) { word(0x1E); long(parseInt(m[0].slice(1), 2)); at += m[0].length; }
      else if ((m = /^(\d+\.\d*|\.\d+)(e[-+]?\d+)?/.exec(rest))) { word(0x46); long(float(Number(m[0]))); at += m[0].length; }
      else if ((m = /^\d+/.exec(rest))) { word(0x3E); long(Number(m[0])); at += m[0].length; }
      else if ((m = /^(xor|or|and|mod)(?![a-z0-9_])/.exec(rest))) { word(WORDS[m[0]]); at += m[0].length; }
      else if ((m = OPERATORS.find(([o]) => rest.startsWith(o)))) { word(m[1]); at += m[0].length; }
      else if (at === indent && (m = /^([a-z_][a-z0-9_]*):/.exec(rest)) && !names.has(m[1])) { // a label, and after it a statement still starts
        name(0x0C, m[1], 0);
        at += m[0].length;
        continue;
      } else if ((m = longestFirst.find(([n]) => rest.startsWith(n) && !(/[a-z0-9]$/.test(n) && /^[a-z0-9_$#]/.test(rest.slice(n.length)))))) {
        const [extension, token] = (start ? m[1].instruction : m[1].function) ?? m[1].first;
        if (extension) { word(0x4E); bytes.push(extension, 0); word(token); }
        else { word(token); bytes.push(...Array(EXTRA[token] ?? 0).fill(0)); }
        at += m[0].length;
        start = [':', 'then', 'else'].includes(m[0]);
        before = m[0];
        continue;
      } else if ((m = /^([a-z_][a-z0-9_]*)([#$]?)/.exec(rest))) {
        at += m[0].length;
        if (text[at] === '[' && before !== 'procedure') name(0x12, m[1], 0x80);
        else name(0x06, m[1], ['', '#', '$'].indexOf(m[2]) | (/^ *\(/.test(text.slice(at)) ? 0x40 : 0));
      } else assert.fail(`line ${number}: cannot read ${text.slice(at, at + 20)}`);
      start = false;
      before = '';
    }
    const length = (bytes.length + 4) / 2;
    assert(length < 256, `line ${number} is too long`);
    return [length, indent + 1, ...bytes, 0, 0];
  };
}

(async () => {
  assert(to, 'usage: node tools/tokenise.js DIST PROGRAM.txt PROGRAM.AMOS');
  const { page, base, close } = await open(dist);
  try {
    await page.goto(base);
    await page.waitForSelector('body.ready');
    const line = tokeniser(await page.frame({ url: /emulator/ }).evaluate(readTables));
    const listing = fs.readFileSync(from, 'utf8').trimEnd().split('\n').flatMap((text, i) => line(text, i + 1));
    const head = Buffer.alloc(20);
    head.write('AMOS Pro101v');
    head.writeUInt32BE(listing.length, 16);
    fs.writeFileSync(to, Buffer.concat([head, Buffer.from(listing), Buffer.from('AmBs\0\0')])); // and no banks
  } finally { await close(); }
})().catch(e => { console.error(e.message); process.exit(1); });
