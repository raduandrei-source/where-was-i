# Development notes

## ONLYOFFICE API pitfalls (editor 10.0)

- Plugins get no event when the cursor moves. The plugin listens to keys and clicks in the editor's document
  (`window.parent.document`; clicks arrive as `pointerup`, `mouseup` is swallowed) and reads the place 1.2 s after
  the last action.
- With a plain cursor (no selection) `GetRangeBySelect()` only gives the start of the paragraph. The cursor offset is
  worked out from `GetCurrentSentence("before")` and `GetCurrentSentence("after")`.
- Document positions are not text offsets: every boundary between runs takes a position of its own. The position
  "n characters after the paragraph start" is found by a binary search on `GetRange(start, x).GetText().length`.
- Do not use `ApiDocument.Search` / `ApiParagraph.Search` to find a place: they run the editor's own search engine,
  which replaces the search bar's results and, while the bar is open, paints the found text yellow (it goes away
  later). Since 1.2.2 the place is found in `GetAllParagraphs()` + `GetText()` (about 80 ms for 150 pages, 1100
  paragraphs): the paragraph holding before+after (else before, else after) nearest to the old position.
- After `MoveCursorToPos` the editor scrolls just enough to show the cursor, so the line ends up at the bottom edge.
  The plugin first moves about 1100 characters further down, then back, so the line lands well inside the view.
- Back / Forward: the place is read 350 ms after a click (1.2 s after a key); a move of more than 4000
  positions or 2 pages that is not typing counts as a jump and the previous place goes on the back list. The cursor
  cannot be read at the moment of the click (`callCommand` runs after the editor has already moved it), so the place
  left behind is the last one read. Alt+Left / Alt+Right are caught in the capture phase on `window.parent.document`
  only when there is somewhere to go; otherwise the editor gets them (it treats them as plain arrows).
- A Ctrl+click on a link first puts the cursor at the start of the paragraph (on mousedown) and follows the link on
  mouseup, so the place read before the jump is the paragraph start, not the word. Since 1.1.1 a Ctrl+click on an
  internal link is taken over in the capture phase on `window.parent` (before the editor's handlers): the real
  pointer and mouse events of that click are dropped, a plain click (`pointerdown`/`mousedown`/`pointerup`/`mouseup`)
  is dispatched at the same point, which the editor accepts and which puts the cursor on the clicked character, that
  place goes on the back list, and the link is followed with `ApiDocument.GetBookmark(name).GoTo()`, which lands
  where the editor's own follow does. A replayed Ctrl+click right after the plain one is not followed by the editor
  (it counts as a double click), hence `GoTo`.
- The bookmark comes from the link tooltip, which the editor shows as soon as the mouse is over a link:
  `.link-tooltip.in .tooltip-inner` starts with a text node `#bookmark` (then `<br><b>Press Ctrl and click link</b>`).
  External links, links with their own screen tip and hidden bookmarks (`_Toc…`, unreadable through the API) are
  left to the editor. The editor's internal objects are minified, so the link under the cursor cannot be asked for.
- When going back, the pre-move is placed on the side the view comes from (650 positions above the target when
  coming from below), so the line ends in the upper part of the view rather than at the edge.
- Context menu items need `"events": ["onContextMenuShow", "onContextMenuClick"]` in `config.json`; the editor
  reads this when a document is opened, so an already open document does not get the events after an update.
  `onContextMenuShow` gives `{type: "Target" | "Selection" | "Header" | …}`.
- The editor waits for an answer from every plugin that listens to `onContextMenuShow`: a plugin that returns
  without calling `AddContextMenuItem` hides the items of all the other plugins. Since 1.1.2 the plugin always
  answers, with an empty `items` list when it has nothing to add.
- A search moves the selection without any key or click in the document, so nothing in the document triggers a
  read. The plugin registers `asc_onSetSearchCurrent` on the editor API (`window.parent.Asc.editor.asc_registerCallback`,
  `asc_*` names are not minified); it fires whenever a match is selected. `asc_onSearchEnd` is not the end of a search
  but "the content changed". The callback is unregistered on `pagehide`, since the plugin can be restarted.
- The place before a search must be known when the first match is selected: a read still waiting for its delay is
  done at once on Ctrl+F / Ctrl+H and on any key or click outside the document (search box, search button).
- Alt key tips: the editor's `HintManager` (`web-apps/apps/common/main/lib/controller/HintManager.js`) sets
  `_needShow` on every jQuery `keydown` on the editor document (true only for Alt itself) and shows the tips on the
  Alt `keyup` if `_needShow` is still true. Because the arrow of Alt+Left / Alt+Right is stopped in the capture phase,
  `_needShow` stayed true from the Alt keydown; if Alt came up before the arrow, the tips came on, focus went to the
  toolbar and the next letters typed ran toolbar commands (styles) on the text just reached. Since 1.2.1 the plugin
  triggers a jQuery-only `keydown` with `keyCode: 0` on `window.parent.document` after each Back / Forward
  (`altUsed()`): `_needShow` becomes false, no other handler reacts to code 0, and the text area never sees it.
- The question window has no editor buttons (`buttons: []`); it draws the two halves of its bottom band itself and
  answers with `Asc.plugin.sendToPlugin("onWindowMessage", {choice})`, received through
  `PluginWindow.attachEvent("onWindowMessage", …)`. The window's own × still calls `Asc.plugin.button(-1, windowId)`.
- `asc_pluginStop` on a background plugin puts it on the editor's `asc_plugins_background_stopped` list
  (localStorage), so it stays off in new tabs; `asc_pluginRun` takes it off again. A plugin restarted in an open
  tab may load the old `index.html` from the cache; a newly opened document loads the current files.
- The file path comes from `AscDesktopEditor.LocalFileGetSourcePath()` in the editor frame (`window.parent`).

## Versions and cache

On any code change raise the version in `config.json` and in the file names (`main-X.Y.Z.js`,
`prompt-X.Y.Z.js`, `prompt-X.Y.Z.css`), otherwise ONLYOFFICE may keep using cached files.

The `.plugin` package is a zip of the plugin files at its root: `config.json`, `index.html`, `main-*.js`,
`prompt.*`, `prompt-*`, `resources/`. It does not include `README.md`, `DEVELOPMENT.md`, `LICENSE` or `.git`.

## Tested

1.2.2, 2026-12-11 (copy of the thesis): search bar open on "peisa" (3/33), click in the text, Alt+← back to the
paragraph left before the search: nothing turns yellow, the bar keeps "peisa" and its ↓ arrow selects the next
"peisa". Back to the middle of a word (`următ|or.`), Forward, Back again: exact place each time.

1.2.1, 2026-12-11 (copies of a 147-page thesis): Back, Forward, Back with Alt released before the arrow, no key tips,
focus stays in the text, each lands on the right place; letters typed after Back go into the text with the
paragraph's style unchanged; Alt pressed alone still shows the key tips. The question window: click on *Go there*
(lands on the saved character), Esc (closes, document untouched).

1.2.0, 2026-12-11 (test copy): search from page 1 to a match on page 6, Esc, Alt+← back to `docum|entul` on page 1;
one search with two queries and three matches (page 6 → 1 → 13) leaves a single Back entry, the place before the
search (`Paragraful |44.`), and Alt+← returns there.

1.1.2, 2026-12-09: with Back/Forward empty, the right-click item of another plugin (Keep Superscript) shows.

1.1.1, 2026-12-08: a real Ctrl+click in the middle of a glossary link (page 35 → 110), Alt+← back to that character
(`georefe|rențierea`), a second Ctrl+click on another link, Alt+→ and Alt+← again, plain clicks afterwards.

1.1.0, 2026-12-08: Ctrl+click on a glossary link (page 35 → 114) and Alt+← back to the same character, Ctrl+click on
a table-of-contents entry and back, Alt+→ forward, the right-click item *Back to where you were*, Alt+← with an
empty list still moves the cursor one character.

1.0.0: 
ONLYOFFICE Desktop 10.0, 2026-12-06: starts by itself when a file is opened, the question window with the text
snippet, the jump from page 1 to page 6 to the exact character, finding the place after the text moved, start and
end of a paragraph, text that is gone (approximate place), one Ctrl+Z still undoes the user's typing.
Not yet checked: that the stored places survive a full restart of ONLYOFFICE.
