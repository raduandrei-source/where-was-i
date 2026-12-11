# Where Was I – ONLYOFFICE plugin

An automatic bookmark for ONLYOFFICE documents. For every file it remembers where you last edited, and when you
open the file again it asks whether you want to go back there. While you work, Alt+← takes you back after a jump
(a link followed, the table of contents, Ctrl+End).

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
- **Back and Forward (1.1).** When the cursor jumps (you follow a link, for instance to a glossary or a footnote
  section, click an entry in the table of contents, press Ctrl+End, or click two pages away), the place you left is
  remembered; after a Ctrl+click on a link it is the very character you clicked (1.1.1). **Alt+←** takes you back
  there, to the same character, and **Alt+→** forward again, like in a web browser; several jumps can be undone one after the other. The same two commands are in the right-click menu
  (*Back to where you were*, *Forward again*) whenever there is somewhere to go. Moves made while typing do not
  count, and with nothing to go back to Alt+← stays a plain arrow key. The list lasts while the document is open.
- **Back after a search (1.2).** When a search (Ctrl+F, the search bar's arrows, Enter, the results list) takes you
  two pages or more away, the place where you were before searching is remembered. One search counts as one jump:
  however many matches you go through, Alt+← takes you straight back to where you started searching. The search is
  over once you type or click in the document again.
- **Leaves the document alone.** Nothing is written into the file and no Undo steps are added. The places are kept
  in the plugin's local storage (at most 400 files; the oldest are dropped).

A file is recognised by its full path: a file that is moved or renamed starts again from scratch, and documents
that have never been saved are not tracked.

## Install

1. Download `where-was-i-1.2.0.plugin` from the [Releases page](https://github.com/raduandrei-source/where-was-i/releases).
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
