// Puts a visitor's program on the hard disk inside a saved vAmiga state.

const BLOCK = 512;
const PRIME = 0x100000001b3n, UNPRIME = 0xce965057aff6957bn; // FNV-1a's multiplier and its inverse modulo 2^64
const times = (a, b) => BigInt.asUintN(64, a * b);

// 64-bit FNV-1a. In two 32-bit halves, because BigInt takes seconds for a whole disk.
function fnv64(bytes) {
  let high = 0xcbf29ce4, low = 0x84222325;
  for (let i = 0; i < bytes.length; i++) {
    low = (low ^ bytes[i]) >>> 0;
    const product = low * 0x1b3;
    high = (high * 0x1b3 + Math.floor(product / 0x100000000) + low * 0x100) >>> 0;
    low = product >>> 0;
  }
  return BigInt(high) << 32n | BigInt(low);
}

export function checkProgram(program) {
  if (!/^AMOS (Basic|Pro)/.test(String.fromCharCode(...program.subarray(0, 10))))
    throw new Error('That is not an AMOS program. Programs usually end in .AMOS.');
  // The blank file is longer than the program, so AMOS cannot notice a missing end by itself.
  if (programLength(program) > program.length) throw new Error('That AMOS program is incomplete. Try downloading it again.');
}

// How long the file should be: 16 bytes, the listing with its length in front, and the banks (Bnk.Load in AMOS's +Lib.s).
function programLength(program) {
  const view = new DataView(program.buffer, program.byteOffset, program.length);
  const name = at => String.fromCharCode(...program.subarray(at, at + 4));
  try {
    let at = 20 + view.getUint32(16);
    let banks = view.getUint16(at + 4);
    if (name(at) !== 'AmBs') return at; // AMOS reports what it does not know
    for (at += 6; banks > 0; banks--) {
      if (name(at) === 'AmBk') at += 12 + (view.getUint32(at + 8) & 0xFFFFFFF);
      else if (name(at) === 'AmSp' || name(at) === 'AmIc') {
        let images = view.getUint16(at + 4);
        for (at += 6; images > 0; images--) at += 10 + view.getUint16(at) * view.getUint16(at + 2) * view.getUint16(at + 4) * 2;
        at += 64; // palette
      } else return at;
    }
    return at;
  } catch { return Infinity; } // read past the end
}

export function insertProgram(state, program) {
  const view = new DataView(state.buffer, state.byteOffset, state.length);
  const find = (text, from) => {
    const [first, second] = [0, 4].map(i => new DataView(new TextEncoder().encode(text).buffer).getUint32(i));
    for (let at = state.indexOf(first >>> 24, from); at >= 0 && at + 8 <= state.length; at = state.indexOf(first >>> 24, at + 1))
      if (view.getUint32(at) === first && view.getUint32(at + 4) === second) return at;
    return -1;
  };

  // vAmiga stores a drive as: its size, a checksum, some fields, the disk's length, the disk, and 8 bytes of flags.
  const firstBlock = find('AMOSDROP', 0);
  let disk = firstBlock;
  const DOS1 = 0x444F5301;
  while (disk >= 8 && !(view.getUint32(disk) === DOS1 && isDiskLength(view.getBigUint64(disk - 8), firstBlock - disk))) disk -= BLOCK;
  if (disk < 8) throw new Error('The saved AMOS state has no disk to put the program on.');
  const end = disk + Number(view.getBigUint64(disk - 8));
  let drive = disk - 24;
  while (drive >= 0 && view.getBigUint64(drive) !== BigInt(end + 8 - drive)) drive--;
  if (drive < 0) throw new Error('The saved AMOS state has an unknown layout.');

  const before = fnv64(state.subarray(disk, end));
  // Program.AMOS is blank; each of its blocks starts with AMOSDROP and its number (see tools/build_disk.py).
  let blocks = 0;
  for (let at = firstBlock; at >= 0 && at < end; at = find('AMOSDROP', at + BLOCK)) {
    const from = view.getUint32(at + 8) * BLOCK;
    state.fill(0, at, at + BLOCK).set(program.subarray(from, from + BLOCK), at);
    blocks++;
  }
  if (program.length > blocks * BLOCK) throw new Error(`That program is too big. The limit is ${blocks * BLOCK / 2 ** 20} MB.`);
  const after = fnv64(state.subarray(disk, end));

  // The checksum ends with: hash = ((hash ^ fnv64(disk)) * PRIME ^ flags) * PRIME. Undo that, swap the disk, redo it.
  const flags = view.getBigUint64(end);
  const fields = times(times(view.getBigUint64(drive + 8), UNPRIME) ^ flags, UNPRIME) ^ before;
  view.setBigUint64(drive + 8, times(times(fields ^ after, PRIME) ^ flags, PRIME));
}

function isDiskLength(length, atLeast) {
  return length % BigInt(BLOCK) === 0n && length > BigInt(atLeast) && length < 2n ** 32n;
}
