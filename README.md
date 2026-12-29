# amigabasically

AMOS Professional in a browser tab, on vAmigaWeb and the AROS ROM. The page opens straight into the editor from a saved machine state.
Drop a `.AMOS` file on it, or press "Open a program", and it loads into the editor.
"Download program" saves what is in the editor as a `.AMOS` file.
Your session is kept in the browser, so you can close the tab and carry on later.
The listing, links to programs, the starter library and touch controls are not built yet.

## Does AMOS Pro run on AROS? Yes, with a small patch (2026-12-29)

Tested with the AROS ROM of 2026-08-20 that vAmigaWeb ships, on a 68000 with 2 MB chip and 2 MB fast RAM.

| Test | Result |
|---|---|
| Boot to the editor | Works |
| Type a program and run it | Works |
| `AMAL_1.AMOS` and `Wonderland.AMOS` | Work: sprites, scrolling, joystick, sampled sound |
| Save the state, reload, restore | Works: 27 MB, or 2.5 MB gzipped |

Two things had to be fixed, in `tools/build_disk.py`:

- **Slow screens.** AROS fills each new or closed layer pixel by pixel, about 30 s per screen. `AMOS.library` now asks for no fill.
- **Missing files.** AMOS needs `C:Assign` and three maths libraries that are not in the ROM. They come from the AROS m68k boot ISO.

The first saved state, `state.bin`, is taken with the title box showing, because it carries the copyright notice. The first click or key press closes it.

## How opening a file works

The disk holds a blank `Program.AMOS`. A second saved state, `load.bin`, has AMOS's Load box open with that name typed in.
To open a file, `web/state.js` writes it over the blank one inside the state and corrects vAmiga's checksum.
The page then restores the state and presses Return.

- Opening a program replaces the whole session. The page asks first if you have typed anything.
- Programs can be up to 2 MB. Listings over 128 KB make AMOS ask whether to enlarge its buffer.
- AMOS always shows the name as `Program.AMOS`. Files that a program loads from its own disk are not brought along.

## How downloading works

The page presses the keys for AMOS's own Save As, with the Amiga running as fast as it can, and `web/state.js` reads the new file off the disk inside the saved state.
Then it puts the machine back as it was before. This takes about 6 seconds.

- It only works in the editor. If a program is running or a box is open, the page says so and nothing changes.
- The file is named after the one you opened, or `Program.AMOS`.
- AMOS may write the banks in another order than the original file. Their contents stay the same.
- While the screen holds the mouse, press Ctrl+S, or Esc first to free the mouse for the button.

## How the session is kept

One second after the last key or click, at least every ten seconds while you keep typing, and when the tab is hidden, the page saves the whole machine to the browser's cache storage (about 3 MB).

- There is one session per browser. With two tabs open, the last one to save wins.
- It needs https or localhost, and the browser may delete it, for example when you clear site data.
- A newer emulator cannot reopen it. The page says so and starts afresh.
- "Start again" deletes it.
- If you leave before the last change is saved, the browser asks first. Leaving anyway loses about the last second.

## Build it

Get the [AMOS repository](https://github.com/AOZ-Studio/AMOS-Professional-Official), a checkout of
[vAmigaWeb.github.io](https://github.com/vAmigaWeb/vAmigaWeb.github.io), and an extracted
[AROS amiga-m68k boot ISO](https://sourceforge.net/projects/aros/files/nightly2/).
Put the three licence texts in one folder as `AMOS.txt`, `vAmigaWeb.txt` and `AROS.txt`
(from the AMOS repository, the [vAmigaWeb source](https://github.com/vAmigaWeb/vAmigaWeb) and the AROS download). Then:

    pip install amitools
    npm i --no-save playwright-core
    python tools/build_disk.py <amos-repo>/AMOS <aros-iso> amos.hdf
    node tools/build_site.js <vAmigaWeb.github.io> amos.hdf <licences> dist
    node tools/smoke.js dist out <amos-repo>/AMOS/Productivity1/Quatro.AMOS

`dist` is a plain static site. To look at it: `python -m http.server -d dist`, then open http://localhost:8000.

## Licence

AGPL version 3, see `LICENSE`. AMOS Professional (MIT), vAmigaWeb (GPL version 3) and AROS (APL 1.1) keep their own licences.
