"""Build a bootable AMOS Professional hard disk image for the AROS ROM.

usage: python tools/build_disk.py AMOS_DIR AROS_DIR OUT.hdf [PROGRAM]

AMOS_DIR  the AMOS folder of AOZ-Studio/AMOS-Professional-Official
AROS_DIR  the root of an AROS amiga-m68k boot ISO, extracted
PROGRAM   optional .AMOS path on the disk to run at boot, instead of the editor
Needs: pip install amitools
"""
import os
import struct
import sys

import amitools.fs.DosType as DosType
from amitools.fs.ADFSVolume import ADFSVolume
from amitools.fs.blkdev.BlkDevFactory import BlkDevFactory
from amitools.fs.FSString import FSString

# AMOS runs c:assign itself, and needs these libraries for trig and fonts; the AROS ROM has none of them.
AROS_FILES = ['C/Assign', 'Libs/mathtrans.library',
              'Libs/mathieeedoubbas.library', 'Libs/mathieeedoubtrans.library',
              'Libs/diskfont.library']

# The page overwrites this file, block by block, with the program a visitor opens. FFS puts its own
# blocks in between, so every block carries a stamp the page can find inside the saved state.
# shortcut: programs over 2 MB do not fit, raise this if the machine ever gets more RAM
PLACEHOLDER = b''.join(b'AMOSDROP' + struct.pack('>I', i) + bytes(500) for i in range(4096))


def patch_library(data):
    """Open screens with LAYERS_NOBACKFILL. AMOS clears its own bitplanes, and AROS
    fills layers pixel by pixel: about 30 s for every screen opened or closed."""
    d = bytearray(data)
    long = lambda o: struct.unpack('>I', d[o:o + 4])[0]
    code, call_site, size = 0x24, 0x1db8, long(0x20) * 4
    old = bytes.fromhex('342c004c5342 48c2 362c004e5343 48c3 7801 95ca 4eaeffdc')
    assert long(0) == 0x3f3 and long(code + size) == 0x3f2 and d.count(old) == 1 \
        and d.find(old) == call_site, 'not the AMOS.library this patch was written for'
    new = (bytes.fromhex('4cac000c004c 5382 5383 7801 95ca 4eb9')  # d2/d3 = width-1/height-1; jsr stub
           + struct.pack('>I', size) + bytes.fromhex('4e71 4e71'))
    stub = bytes.fromhex(
        '2f0b 2f08'           # save a3 and the LayerInfo
        '367c0001 4eaeff46'   # CreateUpfrontHookLayer(..., LAYERS_NOBACKFILL, ...)
        '205f 2f00'           # a0 = LayerInfo, save the layer
        '224b 4eaeff34'       # InstallLayerInfoHook: DeleteLayer uses it, and the root layer only exists now
        '201f 265f 4e75')
    assert len(new) == len(old) and len(stub) % 4 == 0
    d[call_site:call_site + len(old)] = new
    reloc = struct.pack('>5I', 0x3ec, 1, 0, call_site - code + 16, 0)
    d[code + size:code + size] = stub + reloc
    for o in (0x14, 0x20):
        struct.pack_into('>I', d, o, long(o) + len(stub) // 4)
    return patch_screen_copy(bytes(d))


def patch_screen_copy(data):
    """Give BltBitMap one BitMap, not two equal ones, to copy within a screen.
    AROS compares their addresses to see whether a copy could overwrite its own source."""
    # WScCpy: three tests for a multiple of 16, then "not done: moveq #-1,d7; rts"
    old = bytes.fromhex('bc3c00cc 661a 3e00 0247000f 6612 3e02 0247000f 660a 3e04 0247000f 6602 6004 7eff 4e75')
    new = bytes.fromhex(
        'bc3c00cc 660c'                 # cmp.b #$CC,d6; bne .no
        '3e00 8e42 8e44 0247000f 6712'  # the same three tests in one, which makes the room
        '2e280008 bea90008 6602 2248'   # .no: if the first planes are the same, a1 = a0
        '4e71 7eff 4e75')
    assert data.count(old) == 1 and len(new) == len(old), 'not the AMOS.library this patch was written for'
    return data.replace(old, new)


def patch_config(data):
    """Room for listings of 128 KB instead of 32, so AMOS does not stop to ask when it loads a long one."""
    size = slice(34, 38)  # PI_DefSize, after the 8-byte header
    assert data[:4] == b'PId1' and data[size] == struct.pack('>I', 32 * 1024), 'not the config this patch was written for'
    return data[:34] + struct.pack('>I', 128 * 1024) + data[38:]


PATCHES = {'APSystem/AMOS.library': patch_library, 'AMOSPro_Interpreter_Config': patch_config}


def main(amos, aros, out, program=''):
    if os.path.exists(out):
        sys.exit(f'{out} already exists')
    dev = BlkDevFactory().create(out, options={'size': '20Mi'})
    vol = ADFSVolume(dev)
    vol.create(FSString('AMOSPro'), dos_type=DosType.DOS1)
    read = lambda *p: open(os.path.join(*p), 'rb').read()
    write = lambda data, path: vol.write_file(data, FSString(path))

    def tree(host, path):
        for name in sorted(os.listdir(host)):
            src, dst = os.path.join(host, name), path + name
            if os.path.isdir(src):
                vol.create_dir(FSString(dst))
                tree(src, dst + '/')
            else:
                data = read(src)
                write(PATCHES.get(dst, lambda same: same)(data), dst)

    tree(amos, '')
    for name in ('S', 'C', 'Libs'):
        vol.create_dir(FSString(name))
    for name in AROS_FILES:
        write(read(aros, name), name)
    for n in range(1, 8):  # Planet Zybex looks for its levels in the current drawer, which is the root
        write(read(amos, f'Productivity1/Planet_Zybex/level{n}_screen.abk'), f'level{n}_screen.abk')
    write(PLACEHOLDER, 'Program.AMOS')
    write(f'AMOSPro {program}'.strip().encode('latin1') + b'\n', 'S/Startup-Sequence')
    vol.close()
    dev.close()


if __name__ == '__main__':
    if len(sys.argv) not in (4, 5):
        sys.exit(__doc__)
    main(*sys.argv[1:])
