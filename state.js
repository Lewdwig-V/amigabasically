// Puts a visitor's program on the hard disk inside a saved vAmiga state, and takes one off it.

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

// vAmiga stores a drive as: its size, a checksum, some fields, the disk's length, the disk, and 8 bytes of flags.
function findDisk(state, view) {
  const DOS1 = 0x444F5301; // the disk starts with "DOS" and 1, for the fast file system
  for (let disk = state.indexOf(0x44); disk >= 0 && disk + BLOCK <= state.length; disk = state.indexOf(0x44, disk + 1)) {
    if (disk < 24 || view.getUint32(disk) !== DOS1) continue;
    const length = view.getBigUint64(disk - 8);
    if (length % BigInt(BLOCK) !== 0n || length > BigInt(state.length - disk - 8)) continue;
    const end = disk + Number(length);
    for (let drive = disk - 24; drive >= 0 && drive > disk - 4096; drive--)
      if (view.getBigUint64(drive) === BigInt(end + 8 - drive)) return { drive, disk, end };
  }
  throw new Error('The saved AMOS state has no disk.');
}

// Where a file's header is, whatever drawer the file is in, or undefined.
function findFile(state, view, { disk, end }, name) {
  const HEADER = 2, FILE = -3;
  for (let header = disk; header < end; header += BLOCK) {
    if (view.getUint32(header) !== HEADER || view.getInt32(header + 508) !== FILE) continue;
    const text = String.fromCharCode(...state.subarray(header + 433, header + 433 + state[header + 432]));
    if (text.toLowerCase() === name.toLowerCase()) return header;
  }
}

export function hasFile(state, name) {
  const view = new DataView(state.buffer, state.byteOffset, state.length);
  return findFile(state, view, findDisk(state, view), name) !== undefined;
}

// The bytes of an AMOS program on the disk, or undefined if it is not there or not complete.
export function readProgram(state, name) {
  const view = new DataView(state.buffer, state.byteOffset, state.length);
  const { disk, end } = findDisk(state, view), SLOTS = 72;
  const header = findFile(state, view, { disk, end }, name);
  if (header === undefined) return;
  const program = new Uint8Array(Math.min(view.getUint32(header + 324), end - disk));
  // A header lists 72 data blocks, last slot first, and points to the block that lists the next 72.
  for (let at = 0, list = header; at < program.length; list = disk + view.getUint32(list + 504) * BLOCK) {
    for (let slot = SLOTS - 1; slot >= 0 && at < program.length; slot--, at += BLOCK) {
      const block = disk + view.getUint32(list + 24 + slot * 4) * BLOCK;
      if (block === disk || block >= end) return; // not written yet
      program.set(state.subarray(block, block + Math.min(BLOCK, program.length - at)), at);
    }
  }
  return program.length >= 20 && programLength(program) <= program.length ? program : undefined;
}

export function insertProgram(state, program) {
  const view = new DataView(state.buffer, state.byteOffset, state.length);
  const { drive, disk, end } = findDisk(state, view);
  const nextBlank = from => {
    for (let at = state.indexOf(0x41, from); at >= 0 && at < end; at = state.indexOf(0x41, at + 1))
      if (view.getUint32(at) === 0x414D4F53 && view.getUint32(at + 4) === 0x44524F50) return at; // AMOSDROP
    return -1;
  };

  const before = fnv64(state.subarray(disk, end));
  // Program.AMOS is blank; each of its blocks starts with AMOSDROP and its number (see tools/build_disk.py).
  let blocks = 0;
  for (let at = nextBlank(disk); at >= 0; at = nextBlank(at + BLOCK)) {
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
