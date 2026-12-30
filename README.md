# amigabasically

**Try it: https://lewdwig-v.github.io/amigabasically/**

AMOS Professional in a browser tab, on vAmigaWeb and the AROS ROM. The page opens straight into the editor from a saved machine state.
Drop a `.AMOS` file on it, or press "Open a program", and it loads into the editor.
"Download program" saves what is in the editor as a `.AMOS` file.
Your session is kept in the browser, so you can close the tab and carry on later.
"Examples and games" lists some of the programs that came with AMOS. "Play" starts one, and its name opens it in the editor. A link can open any program.
AMOS's WB button shows a Guru Meditation, because the AROS ROM has no Workbench. A click leads back.
"Faster Amiga" (Ctrl+G) runs the processor at 28 MHz instead of 7. Big games get smoother, but some programs then run too fast.
Many games need a joystick: Ctrl+J makes the arrow keys and Space one, and back. While it is on, those keys do not work in the editor.
A game controller works as the joystick as soon as you press one of its buttons.
On a phone or tablet, tap to click and slide to drag. "Menu" holds the right mouse button: tap a menu's title and then a command, or slide to it. "Menu" again lets go. On its side, the buttons are beside the picture.
With "Joystick" on, the left half of the screen is the stick and the right half fires. "Keyboard" opens the device's own keyboard, with a row of keys that it lacks.
"Listing" (Ctrl+L) shows the program as text beside the screen, in the colours and font of AMOS's editor. You can scroll, select and copy it, but not edit it.

## Does AMOS Pro run on AROS? Yes, with a small patch (2026-12-29)

Tested with the AROS ROM of 2026-12-29, on a 68000 with 2 MB chip and 2 MB fast RAM.

| Test | Result |
|---|---|
| Boot to the editor | Works |
| Type a program and run it | Works |
| `AMAL_1.AMOS` and `Wonderland.AMOS` | Work: sprites, scrolling, joystick, sampled sound |
| Save the state, reload, restore | Works: 27 MB, or 2.5 MB gzipped |

Sessions saved before these fixes keep the old ROM and AMOS until a program is opened or "Delete session" is pressed.

These things had to be fixed, in `tools/build_disk.py` and `tools/build_site.js`:

- **Slow screens.** AROS fills each new or closed layer pixel by pixel, about 30 s per screen. `AMOS.library` now asks for no fill.
- **Slow copies.** The ROM that vAmigaWeb ships (2026-08-20) takes 27 s for most whole-screen `Screen Copy` commands. AROS has fixed that since, so the build uses the newer ROM from the AROS m68k boot ISO: 28 ms.
- **Smeared copies.** AROS does not notice when AMOS copies part of a screen over itself. A small patch to `AMOS.library` lets it.
- **Slow sideways copies.** AROS does not use the blitter for some copies that overlap along the same rows: 28 s for 200×200 pixels. The same patch does them in strips: 64 ms.
- **Crash on `Dir$=`.** AMOS unlocked the folder twice, which AROS does not survive. `AMOSPro.Lib` now does it once.
- **Missing files.** AMOS needs `C:Assign`, three maths libraries and `diskfont.library`, which are not in the ROM. They come from the same ISO.

The first saved state, `state.bin`, is taken with the title box showing, because it carries the copyright notice. The first click or key press closes it.

## How opening a file works

The disk holds a blank `Program.AMOS`. A second saved state, `load.bin`, has AMOS's Load box open with that name typed in.
To open a file, `web/state.js` writes it over the blank one inside the state and corrects vAmiga's checksum.
The page then restores the state and presses Return.

- Opening a program replaces the whole session. The page asks first if AMOS says that the program was changed, or if text is still on its way to it.
- Programs can be up to 2 MB. Listings over 128 KB make AMOS ask whether to enlarge its buffer.
- AMOS always shows the name as `Program.AMOS`. Files that a program loads from its own disk are not brought along.

## Links to programs

`?open=` followed by an address opens that program, for example `?open=library/Quatro.AMOS` or
`?open=https://raw.githubusercontent.com/someone/something/main/Game.AMOS`.

- The address is relative to the page. Another site must allow other sites to read its files (CORS), as raw.githubusercontent.com does.
- The page asks first if it would replace a program that you changed.
- Reloading, or following the same link again, returns to your session. Choosing the program under "Examples and games" opens it afresh.
- `web/library.json` lists the examples. `tools/build_site.js` copies them from the AMOS repository, and our own from `web/demos`. The pictures and music of AMOS's examples are already on the emulated disk.
- With `"joystick": true` there, "Play" turns the joystick on.
- "Play" and the name open the compiled file from `web/compiled`, which has `_C` in its name. "Source" opens the program itself.

## How downloading works

The page presses the keys for AMOS's own Save As, with the Amiga running as fast as it can, and `web/state.js` reads the new file off the disk inside the saved state.
Then it puts the machine back as it was before. This takes about 6 seconds.

- It only works in the editor. If a program is running or a box is open, the page says so at once and nothing changes. It knows from two flags in AMOS's memory.
- The file is named after the one you opened, or `Program.AMOS`.
- AMOS may write the banks in another order than the original file. Their contents stay the same.
- While the screen holds the mouse, press Ctrl+D, or Esc first to free the mouse for the button.

## How the keyboard works

The page looks at the character that a key types, not at the place of the key, so `"` and `(` work on every keyboard layout.
Characters that an American Amiga keyboard lacks, such as £ and ä, do nothing. On a keyboard with another alphabet the letters go by their place.

## How pasting works

Ctrl+V puts the text into the editor, about a thousand characters a second, and AMOS formats it as if you had typed it. Esc stops that. For each line the page presses only the first and the last key and writes the rest into the line that AMOS is editing, in the Amiga's memory. Where AMOS is not in its editor, such as in a file box, it presses every key, about 40 a second. All keys of the first line are pressed too, because AMOS's Undo could not take that line back otherwise.
Characters that an American Amiga keyboard lacks are left out.

## How touch works

A tap has to land where the finger is, but an Amiga mouse only reports movements. So the page writes the position into AMOS's own variables, next to the ones it reads for the listing, and then presses the button.
A program that reads the mouse hardware itself does not see that.
While "Menu" holds the right button, the page asks AMOS's memory whether the entry under the finger is a command. If it is, lifting the finger lets go of the button, which chooses it.

## Our own examples

`web/demos` has three small intros in the style of the old cracktros, with crews, logos and tunes made up for this. The `.txt` files are the sources. To make the `.AMOS` files from them:

    node tools/tokenise.js dist web/demos/Wait_Vbl.txt web/demos/Wait_Vbl.AMOS

## Compiled examples

Every example has a compiled version in `web/compiled`, and a new one needs its own too. AMOS's compiler makes them. It is a command-line program, and `vamos` from amitools runs it outside an Amiga. It looks for `AMOSPro_Interpreter_Config` in `S:`, so copy that file from `<amos-repo>/AMOS` to `<system>/s` first, where `<system>` is an empty folder:

    pip install amitools greenlet machine68k
    vamos -C 68020 -m 8192 -V AMOSPro:<amos-repo>/AMOS -V system:<system> -V demos:web/demos -V compiled:web/compiled -V ram:/tmp -- \
      AMOSPro:APSystem/APCmp FROM demos:Wait_Vbl.AMOS TO compiled:Wait_Vbl_C.AMOS TYPE=3 NOERR LONG NODEF NOWB \
      LIBS=AMOSPro:APSystem/ CONFIG=AMOSPro:AMOSPro_Compiler_Config TEMP=ram:

- `TYPE=3` makes a program that still loads and runs in AMOS, but its listing is one locked procedure.
- Interpreted, the intros are choppy. The others start a little sooner when compiled, and Dithell's Wonderland answers the joystick faster.
- Compiling makes calculations faster, not drawing. AROS draws slanted lines without the blitter, about 65 ms for a long one, so `Wait_Vbl` keeps its pictures.
- All of them were started from source and compiled. They look the same and stop with Ctrl+C, and the four large games were played a little.

## How the listing works

Once a second, `web/listing.js` reads the program from the editor's buffer in the Amiga's memory and turns it into text the way AMOS does.
The names of the instructions come from AMOS's own tables in that memory, extensions included.

- It opens by itself in windows at least 1200 pixels wide, except on phones and tablets.
- A line you type appears once the cursor leaves it, because AMOS stores it then.
- Ctrl+L opens it and puts the keyboard there, to scroll and copy, or to go on to the buttons with Tab. Ctrl+L again closes it and returns to AMOS.
- Folded procedures are shown in full. Of locked ones only the first line is shown, as in AMOS.
- The text is the same as AMOS's own "Save Ascii" for all 196 bundled programs, except that a note marks the two locked procedures. The last digit of a decimal number can differ in rare cases.
- `web/amos.woff2` is the font AMOS draws with, AROS's Topaz. `tools/build_font.py` makes it from AROS's source.

## How the session is kept

Three seconds after the last key or click, at least every ten seconds while you keep typing, and when the tab is hidden, the page saves the whole machine to the browser's cache storage (about 3 MB).

- There is one session per browser. With two tabs open, the last one to save wins.
- It needs https or localhost, and the browser may delete it, for example when you clear site data.
- A newer emulator cannot reopen it. The page says so and starts afresh.
- "Delete session" deletes it.
- If you changed the program and leave before the last change is saved, the browser asks first. Leaving anyway loses about the last three seconds.

## Build it

Get the [AMOS repository](https://github.com/AOZ-Studio/AMOS-Professional-Official), a checkout of
[vAmigaWeb.github.io](https://github.com/vAmigaWeb/vAmigaWeb.github.io) at commit `a527282d106214ee6ae4ea5641b30c70d83f5b1f`, and an extracted
[AROS amiga-m68k boot ISO](https://sourceforge.net/projects/aros/files/nightly2/), the nightly of 2026-12-29 (commit aea7220ba4).
Keep that commit unless you have a reason: every visitor loses the session kept in the browser when the emulator changes.
Put the two licence texts in one folder as `AMOS.txt` and `vAmigaWeb.txt`
(from the AMOS repository and the [vAmigaWeb source](https://github.com/vAmigaWeb/vAmigaWeb)).
The build stops if the ROM is not the AROS version that `web/licences` describes: check the licences of the new version, then update that folder. Then:

    pip install amitools
    npm i --no-save playwright-core
    python tools/build_disk.py <amos-repo>/AMOS <aros-iso> amos.hdf
    node tools/build_site.js <vAmigaWeb.github.io> <amos-repo>/AMOS <aros-iso> amos.hdf <licences> dist
    node tools/smoke.js dist out <amos-repo>/AMOS/Productivity1/Quatro.AMOS
    node tools/mouse.js dist out
    node tools/typing.js dist

`dist` is a plain static site. GitHub Pages serves the live one from the `gh-pages` branch, which holds the contents of `dist` and an empty `.nojekyll`.
To publish, build and test an up-to-date `main` as above, because an older one would take away what others have published. Then:

    git worktree add ../pages gh-pages    # only the first time
    git -C ../pages pull --ff-only
    git -C ../pages rm -rq --ignore-unmatch .
    cp -r dist/. ../pages/ && touch ../pages/.nojekyll
    git -C ../pages add -A
    git -C ../pages diff --cached --stat --ignore-space-at-eol  # only what you changed; state.bin and load.bin differ after every build
    git -C ../pages commit -m "Publish the site built from $(git rev-parse --short HEAD)"
    git -C ../pages push                  # refused if somebody published in the meantime: start again

To look at it: `python -m http.server -d dist`, then open http://localhost:8000.

## Licence

The code in this repository is under the AGPL version 3, see `LICENSE`. These keep their own licences:

- AMOS Professional: MIT. vAmigaWeb: GPL version 3.
- AROS: mostly the AROS Public License 1.1. `web/amos.woff2` and `web/licences/AROS-default_font.c` are under it too.
- **`state.bin` and `load.bin` in the built site may not be used commercially**, so neither may the site with them in it. The AROS ROM inside them contains a CD-ROM file system that may only be distributed for non-commercial purposes.

`web/licences` has the details, the notices, and the source that must come with the site.
