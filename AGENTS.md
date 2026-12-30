# Notes for coding agents

AMOS Professional in a browser tab. `README.md` explains how each part works and how to build, test and publish. Read the section on the part you change, and correct it in the same pull request.

## Where things are

- `web/index.html`: the whole interface. The emulator runs in a frame inside it.
- `web/state.js`: puts files on the disk inside a saved machine state, and takes them off.
- `web/listing.js`: reads AMOS's memory: the program, the names of its commands, the menus and the mouse.
- `web/library.json`, `web/demos`, `web/compiled`: the examples, the sources of our own, and the compiled version of every one.
- `tools/build_disk.py`: makes the hard disk and patches AMOS. `tools/build_site.js`: makes `dist` and patches the emulator.
- `tools/smoke.js`, `mouse.js` and `typing.js`: the tests. They drive the built site in Chrome through `driver.js`.

## Rules

- Plain JavaScript and Python. No framework, bundler or `package.json`, and nothing that the page loads from another server.
- Change the sources, never `dist` or the `gh-pages` branch by hand. Emulator changes go into `copyEmulator` in `tools/build_site.js`, and must stop the build if the text they replace is gone.
- Keep the vAmigaWeb commit that the README names. Another one makes every visitor's kept session unreadable.
- A new AROS version needs its licences checked first. The built site may not be used commercially.
- Never lose a visitor's work: ask before replacing a program they typed in, and keep the session after changes.
- Treat programs, file names and `?open=` addresses as hostile. Show them with `textContent`, not `innerHTML`.
- Messages must not move or resize the Amiga's picture.
- Comments say why, in plain words. `shortcut:` marks a limit chosen on purpose.

## Traps

- The Amiga misses keys that come too fast. In the page, send them through its queue (`send`, `sendKeys`, `tap`), and in tests through `type` in `driver.js`.
- The page presses keys inside the emulator's frame. Buttons that must not take the focus from AMOS need `onmousedown` with `preventDefault`.
- The mouse, a finger and a phone's keyboard take different paths. Check each one that your change touches.
- Tests need a fresh `dist`. If you only changed files in `web`, the hard disk image can stay.

## Before you hand over

1. Build the site and run all three tests. Say which you did not run, and that Chrome's phone mode is not a real phone.
2. A bug fix comes with a check that fails without it.
3. Work on a branch and open a pull request. Codex reviews it: wait for that to finish.
4. Merge or publish only when the owner says so. Others publish too, so follow the README's steps from an up-to-date `main`.
