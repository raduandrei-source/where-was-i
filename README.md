# Where Was I – ONLYOFFICE plugin

An automatic bookmark for ONLYOFFICE documents. For every file it remembers where you last edited, and when you
open the file again it asks whether you want to go back there.

**Authors:** Radu Andrei & Claude · **License:** MIT · **ONLYOFFICE:** Desktop Editors 8.2+ (tested on 10.0), text documents

**[Download](https://github.com/raduandrei-source/where-was-i/releases)**

---

## How it works

- **Runs in the background.** Once installed it starts by itself with every document; there is nothing to switch on.
  To pause it, use the switch next to *Where Was I* in **Plugins → Background plugins** (the choice is remembered).
- **Remembers the last edit.** Typing, Enter, Backspace, Delete, paste, cut and Ctrl+Z / Ctrl+Y count as editing;
  just moving the cursor does not. If a file has not been edited yet, the last cursor place is kept instead.
- **Asks when you open the file.** A small window shows the text around the place (the cursor marked in red), the
  date and the page. **Go there** moves the cursor to that exact character and scrolls the page; **Not now** leaves
  the document at the top. Nothing is asked when the place is at the very beginning of the document.
- **Finds the place even if the text moved.** The 40 characters before and after the cursor are searched and the
  match nearest to the old position wins, so text added or removed above the place does not matter. If that text is
  gone, the cursor goes to the old position.
- **Leaves the document alone.** Nothing is written into the file and no Undo steps are added. The places are kept
  in the plugin's local storage (at most 400 files; the oldest are dropped).

A file is recognised by its full path: a file that is moved or renamed starts again from scratch, and documents
that have never been saved are not tracked.

## Install

1. Download `where-was-i-1.0.0.plugin` from the [Releases page](https://github.com/raduandrei-source/where-was-i/releases).
2. In ONLYOFFICE: **Plugins → Settings → Add plugin** and choose the file.

Or copy the files of this repository into
`%LOCALAPPDATA%\ONLYOFFICE\DesktopEditors\data\sdkjs-plugins\{41B9BDF7-D029-4259-AF3F-AC161BBEF87B}\`
and restart ONLYOFFICE.

## Repository layout

| Path | Content |
|---|---|
| `config.json`, `index.html`, `main-*.js` | The background plugin: tracking, storage, finding the place again |
| `prompt.html`, `prompt-*.js`, `prompt-*.css` | The question window shown when a file is opened |
| `resources/` | Icons (light and dark themes) |
| `DEVELOPMENT.md` | ONLYOFFICE API pitfalls found while building it, how it was tested |
