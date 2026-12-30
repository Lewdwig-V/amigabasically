// Reads the program in AMOS's editor out of the Amiga's memory and turns it into text, as AMOS does (Detok in its +Edit.s).
// peek(address) gives one byte. AMOS's own token tables are in that memory too, extensions included, so no names are kept here.

const MEMORY = 0x400000;
const REM = 0x64A, PROCEDURE = 0x376, EXTENSION = 0x4E;
// From the pointer to AMOS's token table to the pointer to the editor's current window (AdTokens and Edt_Current in +Equ.s).
const TO_WINDOW = 0xB96;
// And to the byte that says whether AMOS's screens are in front, with one after it that is set during the switch (T_AMOSHere).
const TO_IN_FRONT = -174;
// And to AMOS's mouse position, in half pixels (T_MouseX, then T_MouseY), and to the menu command under it (MnZoAct, then MnAct).
const TO_MOUSE = -5528, TO_COMMAND = 1888;
export const OPERATORS = { // Dtk_Operateurs
  0xFF3E: ' xor ', 0xFF4C: ' or ', 0xFF58: ' and ', 0xFF66: '<>', 0xFF70: '><', 0xFF7A: '<=', 0xFF84: '=<', 0xFF8E: '>=', 0xFF98: '=>',
  0xFFA2: '=', 0xFFAC: '<', 0xFFB6: '>', 0xFFC0: '+', 0xFFCA: '-', 0xFFD4: ' mod ', 0xFFE2: '*', 0xFFEC: '/', 0xFFF6: '^',
};
// In the editor's window: whether its current line was edited and not stored yet (Edt_LEdited). In the program: whether it was changed since
// it was opened or saved (Prg_Change).
const EDITED = 74, CHANGED = 31;
// Also in the window: the text of the lines on the screen (Edt_BufE), the first of them, and the cursor (Edt_YPos, Edt_XCu, Edt_YCu).
// A line there is its length in a word, up to 250 characters, and in its last byte whether it is closed to changes.
const LINES = 8, TOP = 60, CURSOR_X = 62, CURSOR_Y = 64, LINE_SIZE = 256, LONGEST = 250;
// Bytes that follow a token (TInst). The others have none.
export const EXTRA = { 0x23C: 2, 0x250: 2, 0x268: 2, 0x27E: 2, 0x2BE: 2, 0x2D0: 2, 0x25A4: 2, 0x404: 2, 0x290: 4, 0x29E: 4, 0x316: 4, 0x376: 8,
  0x2A40: 6, 0x2A4A: 6, 0x2A54: 6, 0x2A64: 6 };

const reader = peek => {
  const byte = at => peek(at) & 255;
  const word = at => byte(at) << 8 | byte(at + 1);
  return { byte, word, long: at => word(at) * 0x10000 + word(at + 2) };
};
const inside = (...addresses) => addresses.every(at => at > 0 && at < MEMORY && at % 2 === 0);

// Where the listing starts and ends, if `tables` is where AMOS keeps its pointers to the token tables.
function listingAt({ byte, long }, tables) {
  const names = long(tables), rem = names + 4 + REM;
  if (!inside(names) || byte(rem) !== 0x72 || byte(rem + 1) !== 0x65 || byte(rem + 2) !== 0xED) return; // "rem", its last letter marked
  const window = long(tables + TO_WINDOW);
  if (!inside(window)) return;
  const program = long(window + 4);
  if (!inside(program)) return;
  const end = long(program + 14), start = long(program + 18);
  if (inside(start, end) && start < end) return { start, end };
}

// Finds AMOS's pointers. They stay where they are while the machine runs.
export function findTables(peek) {
  const memory = reader(peek);
  for (let at = 0; at < MEMORY; at += 2) if (listingAt(memory, at)) return at;
}

// The bytes of the listing, or undefined if AMOS is not at `tables` any more.
export function readBytes(peek, tables) {
  const found = tables !== undefined && listingAt(reader(peek), tables);
  return found ? Uint8Array.from({ length: found.end - found.start }, (_, i) => peek(found.start + i)) : undefined;
}

// Whether the program in the editor has changes that AMOS has not saved, or undefined if AMOS is not at `tables` any more.
// AMOS keeps account of that itself, for its own question before it closes a program.
export function isChanged(peek, tables) {
  const memory = reader(peek);
  if (tables === undefined || !listingAt(memory, tables)) return;
  const window = memory.long(tables + TO_WINDOW);
  return memory.word(window + EDITED) !== 0 || memory.byte(memory.long(window + 4) + CHANGED) !== 0;
}

// The line that the cursor is in and the place in it, or undefined if AMOS is not at `tables` any more.
function lineAt(memory, tables) {
  if (tables === undefined || !listingAt(memory, tables)) return;
  const window = memory.long(tables + TO_WINDOW), row = memory.word(window + CURSOR_Y);
  const at = memory.long(window + LINES) + row * LINE_SIZE;
  if (!inside(at)) return;
  const length = memory.word(at);
  return { window, at, length, line: memory.word(window + TOP) + row, x: Math.min(memory.word(window + CURSOR_X), length) };
}
export const cursor = (peek, tables) => lineAt(reader(peek), tables);

// Puts text at the cursor in the line that AMOS is editing, as it does itself (R_InsChar). True if it fits.
export function insertInLine(peek, poke, tables, text) {
  const memory = reader(peek), found = lineAt(memory, tables);
  if (!found) return;
  const { window, at, length, x } = found, start = at + 2;
  if (length + text.length > LONGEST || memory.byte(at + LINE_SIZE - 1)) return false;
  for (let i = length - 1; i >= x; i--) poke(start + i + text.length, memory.byte(start + i));
  [...text].forEach((c, i) => poke(start + x + i, c.charCodeAt(0)));
  for (const [to, value] of [[at, length + text.length], [window + CURSOR_X, x + text.length], [window + EDITED, 1]]) {
    poke(to, value >> 8);
    poke(to + 1, value & 255);
  }
  return true;
}

// Whether a program is running (Edt_Runned), or undefined if AMOS is not at `tables` any more.
export function isRunning(peek, tables) {
  const memory = reader(peek);
  if (tables !== undefined && listingAt(memory, tables)) return memory.long(tables + TO_WINDOW + 4) !== 0;
}

// The address of a flag that AMOS's editor clears each time round its loop (Ed_FUndo, 45 bytes after Edt_Current), so not while a box is open.
export function editorFlag(peek, tables) {
  if (tables !== undefined && listingAt(reader(peek), tables)) return tables + TO_WINDOW + 45;
}

// Whether AMOS has gone to the back and shows the Workbench, or undefined if AMOS is not at `tables` any more.
export function workbenchShows(peek, tables) {
  const memory = reader(peek);
  if (tables !== undefined && listingAt(memory, tables)) return memory.word(tables + TO_IN_FRONT) === 0;
}

// Puts AMOS's mouse pointer at a hardware coordinate. AMOS itself keeps it inside its limits. True unless AMOS is not at `tables` any more.
export function movePointer(peek, poke, tables, x, y) {
  if (tables === undefined || !listingAt(reader(peek), tables)) return;
  [x, y].forEach((value, i) => {
    const half = Math.max(0, Math.round(value * 2)), at = tables + TO_MOUSE + i * 2;
    poke(at, half >> 8);
    poke(at + 1, half & 255);
  });
  return true;
}

// Whether the pointer is on a menu command. A title, or an entry that opens a further menu, is not one.
export function onCommand(peek, tables) {
  const memory = reader(peek);
  if (tables === undefined || !listingAt(memory, tables)) return;
  const entry = memory.long(tables + TO_COMMAND + 2);
  return memory.word(tables + TO_COMMAND) !== 0 && inside(entry) && memory.long(entry + 8) === 0; // MnLat, the menu it opens
}

// AMOS capitalises each word, but not after a space at the start.
const capitals = name => name[0].toUpperCase() + name.slice(1).replace(/ [a-z]/g, s => s.toUpperCase());

// A name and its type: I is an instruction, V a variable, O an operator, a digit a function.
function tokenName(memory, table, token) {
  const byte = at => {
    if (at < 0 || at >= MEMORY) throw new RangeError('unknown token'); // damaged program: without this the loops never end
    return memory.byte(at);
  };
  let at = table + 4 + (token << 16 >> 16), end = at;
  while (byte(end) < 128) end++;
  const type = String.fromCharCode(byte(end + 1));
  // Another form of the token before it, which has the name.
  for (let c = byte(at); c >= 0x80 && c <= 0x9F; c = byte(at)) {
    at -= 4 + c - 0x80;
    if (c !== 0x80) break;
    do at--; while (byte(at) !== 0x21 && byte(at) !== 0x80);
  }
  if (byte(at) === 0x21) at++; // ! marks a name that other forms share
  let name = '';
  do name += String.fromCharCode(byte(at) & 127); while (byte(at++) < 128);
  return { name: capitals(name), type };
}

const tidy = digits => digits.includes('.') ? digits.replace(/\.?0+$/, '') : digits;

// Motorola's fast floating point, written as FloatToAsc in +Lib.s does.
function float(bits) {
  const unit = 2 ** ((bits & 127) - 88), sign = bits & 128 ? '-' : '';
  let size = (bits >>> 8) * unit;
  if (size === 0) return '0.0';
  // AMOS stores 0.001 up to 2.6 units too low and rounds as wrongly on the way back, so take the round number next to it.
  for (let digits = 1; digits < 7; digits++) {
    const round = Number(size.toPrecision(digits));
    if (Math.abs(round - size) < 2.6 * unit) { size = round; break; }
  }
  const [digits, power] = size.toExponential(8).split('e'), exponent = Number(power);
  if (exponent >= 6 || exponent <= -4) {
    const text = tidy(exponent > 0 ? digits.slice(0, 7) : size.toExponential(6).split('e')[0]); // large ones are cut, not rounded
    return `${sign}${text}${text.includes('.') ? ' ' : ''}E${power[0]}${power.slice(1).padStart(2, '0')}`;
  }
  const text = tidy(size.toFixed(exponent < 0 ? 6 - exponent : 5 - exponent));
  return sign + text + (text.includes('.') ? '' : '.0');
}

// Numbers of programs that use Set Double Precision. AMOS adds .0 even after an exponent.
function double(value) {
  const [digits, power] = value.toExponential(14).split('e'), exponent = Number(power);
  const text = exponent < -4 || exponent > 14 ? `${tidy(digits)}e${power[0]}${power.slice(1).padStart(3, '0')}` : String(Number(value.toPrecision(15)));
  return text.includes('.') ? text : text + '.0';
}

export function listingText(bytes, peek, tables) {
  const memory = reader(peek), names = new Map();
  const nameOf = (extension, token) => {
    const key = extension << 16 | token;
    if (!names.has(key)) {
      const table = memory.long(tables + extension * 4);
      names.set(key, table ? tokenName(memory, table, token) : { name: `Extension ${String.fromCharCode(65 + extension)}`, type: 'I' });
    }
    return names.get(key);
  };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const text = (from, length) => String.fromCharCode(...bytes.subarray(from, from + length)).replace(/\0.*/s, '');
  const lines = [];
  for (let line = 0, next; line < bytes.length - 1 && bytes[line]; line = next) {
    next = line + bytes[line] * 2;
    let out = ' '.repeat(Math.max(0, bytes[line + 1] - 1)), afterVariable = false;
    const space = () => { if (out && !out.endsWith(' ')) out += ' '; };
    let hidden = false;
    for (let at = line + 2; at < next - 1;) {
      const token = view.getUint16(at);
      at += 2;
      if (token === 0) break;
      if (token <= 0x18) { // variable, label, procedure or line number: 2 bytes, length, type, name
        if (afterVariable) space();
        const length = bytes[at + 2], name = text(at + 4, length).replace(/[a-z]+/g, s => s.toUpperCase());
        out += name + (token === 0x0C ? /^\d/.test(name) ? '' : ':' : ['', '#', '$', ''][bytes[at + 3] & 3]);
        at += 4 + length;
        afterVariable = true;
        continue;
      }
      if (token < EXTENSION && afterVariable) space();
      afterVariable = false;
      if (token === 0x26 || token === 0x2E) {
        const length = view.getUint16(at), quote = token === 0x26 ? '"' : "'";
        out += quote + String.fromCharCode(...bytes.subarray(at + 2, at + 2 + length)) + quote;
        at += 2 + length + length % 2;
      } else if (token < EXTENSION) {
        if (token === 0x1E) out += '%' + view.getUint32(at).toString(2);
        else if (token === 0x36) out += '$' + view.getUint32(at).toString(16).toUpperCase();
        else if (token === 0x3E) out += view.getInt32(at);
        else out += float(view.getUint32(at));
        at += 4;
      } else if (token === 0x2B6A) {
        out += double(view.getFloat64(at));
        at += 8;
      } else if (token === 0x74) {
        out = out.replace(/ $/, '') + '(';
      } else if (OPERATORS[token]) {
        out += OPERATORS[token];
      } else {
        const { name, type } = token === EXTENSION ? nameOf(bytes[at], view.getUint16(at + 2)) : nameOf(0, token);
        if (!/[OV0-8]/.test(type)) space();
        out += name;
        if (token === REM || token === REM + 8) {
          out += text(at + 2, view.getUint16(at));
          break;
        }
        if (type === 'I') out += ' ';
        if (token === PROCEDURE && at === line + 4) {
          // 4 bytes of length up to End Proc, 2 for the lock, then flags: folded, locked, scrambled, machine code
          hidden = bytes[at + 6] & 0x80 && bytes[at + 6] & 0x70;
          if (hidden) next = line + view.getUint32(at) + 14;
        }
        at += token === EXTENSION ? 4 : EXTRA[token] ?? 0;
      }
    }
    lines.push(out);
    if (hidden) lines.push('   (this procedure is locked)');
  }
  return lines.join('\n');
}
