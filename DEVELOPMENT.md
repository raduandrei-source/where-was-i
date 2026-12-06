# Development notes

## ONLYOFFICE API pitfalls (editor 10.0)

- Plugins get no event when the cursor moves. The plugin listens to keys and clicks in the editor's document
  (`window.parent.document`; clicks arrive as `pointerup`, `mouseup` is swallowed) and reads the place 1.2 s after
  the last action.
- With a plain cursor (no selection) `GetRangeBySelect()` only gives the start of the paragraph. The cursor offset is
  worked out from `GetCurrentSentence("before")` and `GetCurrentSentence("after")`.
- Document positions are not text offsets: every boundary between runs takes a position of its own. The end of a
  `Search` result is exactly the cursor place after the found text, so the place is restored with `Search`.
- After `MoveCursorToPos` the editor scrolls just enough to show the cursor, so the line ends up at the bottom edge.
  The plugin first moves about 1100 characters further down, then back, so the line lands well inside the view.
- The file path comes from `AscDesktopEditor.LocalFileGetSourcePath()` in the editor frame (`window.parent`).

## Versions and cache

On any code change raise the version in `config.json` and in the file names (`main-X.Y.Z.js`,
`prompt-X.Y.Z.js`, `prompt-X.Y.Z.css`), otherwise ONLYOFFICE may keep using cached files.

The `.plugin` package is a zip of the plugin files at its root: `config.json`, `index.html`, `main-*.js`,
`prompt.*`, `prompt-*`, `resources/`. It does not include `README.md`, `DEVELOPMENT.md`, `LICENSE` or `.git`.

## Tested

ONLYOFFICE Desktop 10.0, 2026-12-06: starts by itself when a file is opened, the question window with the text
snippet, the jump from page 1 to page 6 to the exact character, finding the place after the text moved, start and
end of a paragraph, text that is gone (approximate place), one Ctrl+Z still undoes the user's typing.
Not yet checked: that the stored places survive a full restart of ONLYOFFICE.
