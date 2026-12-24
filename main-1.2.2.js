/* Where Was I – background plugin.
 * Remembers, for every file, the place of the last edit (and the last cursor place)
 * and, when the file is opened again, asks whether to go back there.
 *
 * - The file is identified by its full path (desktop editors: AscDesktopEditor.LocalFileGetSourcePath).
 *   Documents never saved (no path) are not tracked.
 * - The place is kept as the document position plus up to 40 characters of the paragraph
 *   before and after the caret; at opening the text is searched and the match nearest to the
 *   old position wins, so the place is found again if text was added or removed above it.
 * - Edits are detected from the keys typed in the document (and paste / cut / drop);
 *   moving the cursor only updates the "last cursor place".
 * - Everything is stored in the plugin's localStorage; nothing is written into the document.
 * - Back / Forward (1.1.0): a jump of the cursor (a link followed, the glossary, a search, a click
 *   pages away) puts the place left behind on a "back" list for this session. Alt+Left goes back
 *   there, Alt+Right forward again; the same two commands are in the right-click menu.
 * - Links (1.1.1): on its own, a Ctrl+click on a link puts the caret at the start of the paragraph
 *   before the editor follows the link, so Back would land there. A Ctrl+click on an internal link
 *   (the link's tooltip reads "#bookmark") is therefore taken over: a plain click is replayed at
 *   the same point (the caret goes to the clicked character), that place goes on the back list,
 *   and the bookmark is reached with ApiBookmark.GoTo(), which lands where the editor would.
 * - Search (1.2.0): a search moves the selection without any key or click in the document, so the
 *   plugin listens to the editor's asc_onSetSearchCurrent (a match is selected: search bar, its
 *   arrows, Enter, the results list). One search is one jump: the place before the search goes on
 *   the back list once, as soon as a match lands two pages or more away, and the matches visited
 *   after it are not added. The search ends when you type or click in the document again.
 * - Alt key tips (1.2.1): the editor shows its key tips (letters over the toolbar) when Alt is
 *   released without another key having reached it since Alt went down. Alt+Left / Alt+Right are
 *   taken before the editor sees them, so when Alt came up before the arrow (quick typing) the
 *   tips came on and the next letters typed ran toolbar commands (styles, formatting) on the text
 *   just reached. After each Back / Forward the editor is now told that Alt was used with
 *   another key (a neutral keydown to its own handlers), so the tips stay off.
 * - No search when going to a place (1.2.2): the place is found by matching the remembered text
 *   against the paragraphs' own text, so the search bar keeps its results and nothing turns yellow.
 * - The question at opening (1.2.1) draws its own two buttons (the two halves of the bottom band,
 *   no box) and answers through onWindowMessage. */
(function (window) {
  "use strict";

  var P = window.Asc.plugin;
  var KEY = "whereWasI.v1";
  var MAX_DOCS = 400;      // oldest entries are dropped beyond this
  var MIN_POS = 300;       // closer than this to the top: nothing to resume
  var DEBOUNCE = 1200;     // ms after the last key before the place is read
  var DEBOUNCE_CLICK = 350; // ms after a click (a link followed shows up quickly as a jump)
  var JUMP_POS = 4000;     // a move this far (document positions, ~2 pages) is a jump…
  var JUMP_PAGES = 2;      // …and so is a move of this many pages
  var MAX_BACK = 30;

  var ready = false;       // false until the question at opening has been answered
  var dirty = false;       // a key that changes the text was pressed since the last read
  var timer = null, reading = false, readAgain = false;
  var win = null, mark = null, hooked = false, prev = null;
  var back = [], fwd = [];  // places left behind by jumps, this session only
  var navigating = false, skipJump = false;
  var synth = false;        // true while our own replayed mouse events are being dispatched
  var swallow = false, swallowTimer = null;  // the rest of a taken-over Ctrl+click is dropped
  var pending = false;      // a read is scheduled but has not run yet
  var search = null;        // { origin, pushed } while a search is being used

  /* ------------------------------------------------------------ storage */
  function loadAll() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
  }
  function saveAll(all) {
    var keys = Object.keys(all);
    if (keys.length > MAX_DOCS) {
      keys.sort(function (a, b) { return (all[a].t || 0) - (all[b].t || 0); });
      keys.slice(0, keys.length - MAX_DOCS).forEach(function (k) { delete all[k]; });
    }
    try { localStorage.setItem(KEY, JSON.stringify(all)); } catch (e) {}
  }
  function filePath() {
    var p = "";
    try { p = window.parent.AscDesktopEditor.LocalFileGetSourcePath() || ""; } catch (e) {}
    if (!p) { try { p = window.AscDesktopEditor.LocalFileGetSourcePath() || ""; } catch (e) {} }
    return p;
  }
  function docKey() {
    var p = filePath();
    return p ? p.replace(/\\/g, "/").toLowerCase() : "";
  }

  /* ------------------------------------------------------------ editor commands */
  function cmd(fn, scope) {
    return new Promise(function (resolve) {
      window.Asc.scope = scope || {};
      try {
        P.callCommand(fn, false, false, function (r) {
          var o = null;
          try { o = typeof r === "string" ? JSON.parse(r) : r; } catch (e) {}
          resolve(o);
        });
      } catch (e) { resolve(null); }
    });
  }

  /* Runs inside the editor. Reads the caret place; returns "" when there is no
   * usable caret in the main text (caret in a header, footnote, text box…).
   * Document positions are not text offsets: every boundary between runs takes a
   * position too, so the position "n characters after start" is found by a binary
   * search on the length of GetRange(start, x).GetText(). */
  function readPlace() {
    var d = Api.GetDocument();
    function len(a, b) { var r = d.GetRange(a, b); return r ? (r.GetText() || "").length : -1; }
    function advance(a, n) {
      if (n <= 0) return a;
      var lo = a + n, hi = a + n + 32;
      while (len(a, hi) >= 0 && len(a, hi) < n && hi < a + 8 * n + 256) hi += hi - a;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (len(a, mid) >= n) hi = mid; else lo = mid + 1; }
      return lo;
    }
    var p = d.GetCurrentParagraph();
    if (!p) return "";
    var pr = p.GetRange();
    var ps = pr ? pr.GetStartPos() : -1;
    if (typeof ps !== "number" || ps < 0) return "";
    var txt = (p.GetText() || "").replace(/\r?\n$/, "");
    // With a plain caret GetRangeBySelect gives only the paragraph; the caret offset
    // is found from the parts of the sentence before and after it.
    var off = 0;
    var sb = d.GetCurrentSentence("before") || "", sa = d.GetCurrentSentence("after") || "";
    var i = (sb + sa) ? txt.indexOf(sb + sa) : -1;
    if (i >= 0) off = i + sb.length;
    else if (sb && txt.indexOf(sb) >= 0) off = txt.indexOf(sb) + sb.length;
    var pos = advance(ps, off);
    // the caret must really be in the main text (not in a header, footnote…)
    if (txt) {
      var n = Math.max(off, Math.min(20, txt.length));
      var head = d.GetRange(ps, advance(ps, n));
      if (!head || head.GetText() !== txt.slice(0, n)) return "";
    }
    return JSON.stringify({ pos: pos, ps: ps, txt: txt.length > 400 ? txt.slice(0, 400) : txt,
      before: txt.slice(Math.max(0, off - 40), off), after: txt.slice(off, off + 40),
      page: d.GetCurrentPage() });
  }

  /* Runs inside the editor. Moves the caret to the remembered place.
   * No search (1.2.2): ApiDocument.Search runs the editor's own search engine, which replaces the
   * results of the search bar and, while the bar is open, paints the found text yellow. The place
   * is found in the text of the paragraphs instead (GetAllParagraphs + GetText, ~80 ms for 150
   * pages): the paragraph holding before+after (or only before, or only after) nearest to the old
   * position, then the caret position is counted from the paragraph start as in readPlace. */
  function goPlace() {
    var m = Asc.scope.mark, d = Api.GetDocument();
    var b = m.before || "", a = m.after || "";
    function len(x, y) { var r = d.GetRange(x, y); return r ? (r.GetText() || "").length : -1; }
    function advance(x, n) {
      if (n <= 0) return x;
      var lo = x + n, hi = x + n + 32;
      while (len(x, hi) >= 0 && len(x, hi) < n && hi < x + 8 * n + 256) hi += hi - x;
      while (lo < hi) { var mid = (lo + hi) >> 1; if (len(x, mid) >= n) hi = mid; else lo = mid + 1; }
      return lo;
    }
    var paras = [], texts = [], starts = [];
    try { paras = d.GetAllParagraphs() || []; } catch (e) { paras = []; }
    for (var k = 0; k < paras.length; k++) {
      var t = "";
      try { t = (paras[k].GetText() || "").replace(/\r?\n$/, ""); } catch (e) {}
      texts.push(t);
    }
    function startOf(k) {
      if (starts[k] === undefined) {
        var r = null;
        try { r = paras[k].GetRange(); } catch (e) {}
        starts[k] = r ? r.GetStartPos() : -1;
      }
      return starts[k];
    }
    // the occurrence of text (the caret "shift" characters after its start) nearest to m.pos
    function locate(text, shift) {
      var best = null, dist = Infinity;
      for (var k = 0; k < texts.length; k++) {
        var i = texts[k].indexOf(text);
        while (i >= 0) {
          var ps = startOf(k);
          if (ps >= 0) {
            var dd = Math.abs(ps + i + shift - m.pos);
            if (dd < dist) { dist = dd; best = { ps: ps, off: i + shift }; }
          }
          i = texts[k].indexOf(text, i + 1);
        }
      }
      return best;
    }
    var target = -1, how = "found", hit = null;
    if ((b + a).length >= 6) hit = locate(b + a, b.length);
    if (!hit && b.length >= 12) hit = locate(b, b.length);
    if (!hit && a.length >= 12) hit = locate(a, 0);
    if (hit) target = advance(hit.ps, hit.off);
    if (target < 0) {
      var end = d.GetRange().GetEndPos();
      target = Math.max(0, Math.min(m.pos, end - 1)); how = "approx";
    }
    // first a place past the target (below it when coming from above, above it when coming
    // from below), so that the editor scrolls past the target; the second command (moveTo)
    // then brings the caret back with the line well inside the view
    var last = d.GetRange().GetEndPos() - 1;
    var lead = typeof Asc.scope.lead === "number" ? Asc.scope.lead : 1100;
    if (typeof Asc.scope.from === "number" && Asc.scope.from > target) lead = -lead;
    d.MoveCursorToPos(Math.max(0, Math.min(target + lead, last)));
    return JSON.stringify({ ok: true, how: how, pos: target });
  }
  function moveTo() {
    Api.GetDocument().MoveCursorToPos(Asc.scope.pos);
    return "";
  }
  function goBookmark() {
    var b = null;
    try { b = Api.GetDocument().GetBookmark(Asc.scope.name); } catch (e) {}
    if (!b) return JSON.stringify({ ok: false });
    return JSON.stringify({ ok: !!b.GoTo() });
  }

  /* ------------------------------------------------------------ tracking */
  function schedule(ms) {
    if (!ready) return;
    clearTimeout(timer);
    pending = true;
    timer = setTimeout(read, ms || DEBOUNCE);
  }
  // a read still waiting for its delay is done now (before a search can move the caret away)
  function flush() {
    if (pending && ready && !navigating) { clearTimeout(timer); read(); }
  }
  function placeOf(o) { return { pos: o.pos, before: o.before, after: o.after, page: o.page }; }
  function isJump(a, b) {
    return Math.abs(b.pos - a.pos) > JUMP_POS || Math.abs((b.page | 0) - (a.page | 0)) >= JUMP_PAGES;
  }
  function pushBack(place) {
    back.push(place);
    if (back.length > MAX_BACK) back.shift();
    fwd = [];
  }
  function markEdit() { if (!ready) return; dirty = true; schedule(); }

  /* ------------------------------------------------------------ search */
  function onSearchCurrent(current) {
    if (!ready || navigating || typeof current !== "number" || current < 0) return;
    if (!search) search = { origin: prev ? placeOf(prev) : null, pushed: false };
    schedule(300);
  }
  function endSearch() { search = null; }

  function read() {
    pending = false;
    if (reading) { readAgain = true; return; }
    var key = docKey();
    if (!key) return;
    reading = true;
    var wasDirty = dirty; dirty = false;
    cmd(readPlace).then(function (o) {
      reading = false;
      if (o && typeof o.pos === "number") {
        // without key events (polling), an edit = same paragraph, different text
        if (!hooked && prev && prev.ps === o.ps && prev.txt !== o.txt) wasDirty = true;
        // a jump that is not the result of typing: the place left behind goes on the back list
        // (during a search: only the place before the search, once)
        if (prev && !wasDirty && !skipJump) {
          if (search) {
            if (!search.pushed && search.origin && isJump(search.origin, o)) {
              pushBack(search.origin);
              search.pushed = true;
            }
          } else if (isJump(prev, o)) {
            pushBack(placeOf(prev));
          }
        }
        skipJump = false;
        prev = o;
        var place = { pos: o.pos, before: o.before, after: o.after, page: o.page, t: Date.now() };
        var all = loadAll(), rec = all[key] || {};
        rec.cursor = place;
        if (wasDirty) rec.edit = place;
        rec.t = place.t;
        rec.name = filePath().replace(/^.*[\\/]/, "");
        all[key] = rec;
        saveAll(all);
      } else if (wasDirty) {
        dirty = true;  // could not read (header, picture…): try again at the next key
      }
      if (readAgain) { readAgain = false; schedule(); }
    });
  }

  var NAV = /^(Arrow|Page|Home$|End$|Shift|Control|Alt|Meta|OS$|Escape|F\d+$|CapsLock|NumLock|ScrollLock|Insert|ContextMenu|Pause|PrintScreen|Unidentified|AudioVolume|Media)/;

  function inDocument(e) {
    var t = e.target;
    if (!t || !t.closest) return true;
    return !!t.closest("#editor_sdk");
  }
  function onKey(e) {
    if (!inDocument(e)) { flush(); return; }   // typing in the search box, a dialog…
    var k = e.key || "";
    if (!(e.altKey && (k === "ArrowLeft" || k === "ArrowRight"))) endSearch();
    // Ctrl+F / Ctrl+H open the search: the place left behind must be known first
    if ((e.ctrlKey || e.metaKey) && /^[fh]$/i.test(k)) { flush(); return; }
    // Alt+Left / Alt+Right: back / forward (otherwise the editor treats them as plain arrows)
    if (e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && (k === "ArrowLeft" || k === "ArrowRight")) {
      var list = k === "ArrowLeft" ? back : fwd;
      if (ready && (list.length || navigating)) {
        e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        navigate(k === "ArrowLeft" ? -1 : 1);
        altUsed();
        return;
      }
    }
    if (e.ctrlKey || e.metaKey) {
      if (/^[xvzy]$/i.test(k) || k === "Backspace" || k === "Delete" || k === "Enter") markEdit();
      else schedule();
      return;
    }
    if (NAV.test(k)) schedule(); else markEdit();
  }
  /* The editor's key tips (HintManager) come on when Alt is released and no other key reached its
     document keydown handler since Alt went down. The arrow is stopped above, so its keydown is
     replayed to the editor's jQuery handlers only, as a key with no code: the tips decide they are
     not wanted, nothing else reacts to it, and the text area never sees it. */
  function altUsed() {
    try {
      var W = window.parent, jq = W.jQuery || W.$;
      if (jq && jq.Event) jq(W.document).trigger(jq.Event("keydown", { keyCode: 0, which: 0, key: "", altKey: true }));
    } catch (e) {}
  }
  function onEditEvent(e) { if (inDocument(e)) markEdit(); }
  function onClick(e) { if (!synth && inDocument(e) && e.button !== 2) schedule(DEBOUNCE_CLICK); }
  function onPress(e) {
    if (synth) return;
    if (inDocument(e)) endSearch();   // back in the text: the search is over
    else flush();                     // the search button, the search bar, a menu…
  }

  /* ------------------------------------------------------------ Ctrl+click on a link */
  // The editor shows a tooltip over a link ("#bookmark" + "Press Ctrl and click link") as soon as
  // the mouse is on it; its first line names the bookmark of an internal link. Hidden bookmarks
  // (_Toc…, _Ref…) cannot be reached through the API, so those links are left to the editor.
  function linkAnchor() {
    var doc = window.parent.document;
    var t = doc.querySelector(".link-tooltip.in");
    if (!t || !t.offsetParent) return null;
    var inner = t.querySelector(".tooltip-inner"), f = inner && inner.firstChild;
    var s = f && f.nodeType === 3 ? (f.nodeValue || "").trim() : "";
    return /^#[^\s_#][^\s#]*$/.test(s) ? s.slice(1) : null;
  }
  function stop(e) {
    e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation();
  }
  function endSwallow() { swallow = false; clearTimeout(swallowTimer); }
  function replayClick(e) {
    var W = window.parent, x = e.clientX, y = e.clientY;
    var el = W.document.elementFromPoint(x, y) || e.target;
    var base = { clientX: x, clientY: y, screenX: e.screenX, screenY: e.screenY, bubbles: true, cancelable: true,
      composed: true, view: W, button: 0, pointerId: e.pointerId || 1, pointerType: "mouse", isPrimary: true };
    synth = true;
    try {
      [["pointerdown", W.PointerEvent, 1], ["mousedown", W.MouseEvent, 1],
       ["pointerup", W.PointerEvent, 0], ["mouseup", W.MouseEvent, 0]].forEach(function (s) {
        var o = {}; for (var k in base) o[k] = base[k];
        o.buttons = s[2];
        el.dispatchEvent(new s[1](s[0], o));
      });
    } catch (err) {}
    synth = false;
  }
  function onPointer(e) {
    if (synth) return;
    if (swallow) {
      stop(e);
      if (e.type === "click" || e.type === "dblclick") endSwallow();
      return;
    }
    if (e.type !== "pointerdown" && e.type !== "mousedown") return;
    if (!ready || navigating || e.button !== 0 || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey) return;
    if (!inDocument(e)) return;
    var anchor = linkAnchor();
    if (!anchor) return;
    stop(e);
    swallow = true;
    clearTimeout(swallowTimer);
    swallowTimer = setTimeout(endSwallow, 2000);
    followLink(e, anchor);
  }
  function followLink(e, anchor) {
    navigating = true;
    clearTimeout(timer);
    replayClick(e);   // the caret goes to the clicked character
    cmd(readPlace).then(function (o) {
      var here = o && typeof o.pos === "number" ? o : null;
      return cmd(goBookmark, { name: anchor }).then(function (g) {
        if (g && g.ok && here) {
          back.push(placeOf(here));
          if (back.length > MAX_BACK) back.shift();
          fwd = [];
        }
        if (here) prev = here;
        navigating = false;
        skipJump = !!(g && g.ok);
        read();
      });
    });
  }

  /* ------------------------------------------------------------ back / forward */
  function navigate(dir) {
    if (navigating || !ready) return;
    var from = dir < 0 ? back : fwd, to = dir < 0 ? fwd : back;
    if (!from.length) return;
    endSearch();
    navigating = true;
    clearTimeout(timer);
    // the place we leave (read now, the last read may be older than the last click)
    cmd(readPlace).then(function (o) {
      var here = o && typeof o.pos === "number" ? placeOf(o) : (prev ? placeOf(prev) : null);
      var target = from.pop();
      if (here) { to.push(here); if (to.length > MAX_BACK) to.shift(); }
      return cmd(goPlace, { mark: target, lead: 650, from: here ? here.pos : undefined }).then(function (g) {
        if (!g || typeof g.pos !== "number") { navigating = false; return; }
        setTimeout(function () {
          cmd(moveTo, { pos: g.pos }).then(function () {
            navigating = false;
            skipJump = true;   // the move just made is not a new jump
            read();
          });
        }, 250);
      });
    });
  }

  /* Always answers, with an empty list when there is nothing to add: the editor waits for every
     plugin that listens to onContextMenuShow, and one that stays silent hides the items of all
     the others (1.1.2). */
  function contextMenu(options) {
    var items = [];
    var show = ready && options && (back.length || fwd.length) &&
      !(options.type && !/^(Target|Selection|Hyperlink)$/.test(options.type));
    if (show) {
      if (back.length) items.push({ id: "wwiBack", text: "Back to where you were (Alt+←)" });
      if (fwd.length) items.push({ id: "wwiForward", text: "Forward again (Alt+→)" });
    }
    P.executeMethod("AddContextMenuItem", [{ guid: P.guid, items: items }]);
  }

  function hook() {
    var doc = null;
    try { doc = window.parent.document; if (!doc.body) doc = null; } catch (e) { doc = null; }
    if (doc) {
      doc.addEventListener("keydown", onKey, true);
      ["paste", "cut", "drop", "compositionend"].forEach(function (ev) { doc.addEventListener(ev, onEditEvent, true); });
      doc.addEventListener("pointerup", onClick, true);
      doc.addEventListener("mouseup", onClick, true);
      doc.addEventListener("pointerdown", onPress, true);
      try {
        var api = window.parent.Asc.editor;
        api.asc_registerCallback("asc_onSetSearchCurrent", onSearchCurrent);
        // the plugin can be stopped and started again: the old frame must not stay registered
        window.addEventListener("pagehide", function () {
          try { api.asc_unregisterCallback("asc_onSetSearchCurrent", onSearchCurrent); } catch (e) {}
        });
      } catch (e) {}
      // on the window, capture phase: runs before the editor's own mouse handlers
      ["pointerdown", "mousedown", "pointerup", "mouseup", "click", "dblclick"].forEach(function (ev) {
        window.parent.addEventListener(ev, onPointer, true);
      });
      hooked = true;
    } else {
      setInterval(function () { if (ready) read(); }, 4000);
    }
  }

  /* ------------------------------------------------------------ question at opening */
  function fmtDate(t) {
    var d = new Date(t), now = new Date();
    var hm = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    var day = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (t >= day) return "today at " + hm;
    if (t >= day - 864e5) return "yesterday at " + hm;
    var M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return d.getDate() + " " + M[d.getMonth()] + (d.getFullYear() !== now.getFullYear() ? " " + d.getFullYear() : "") + " at " + hm;
  }

  function ask() {
    var key = docKey();
    var rec = key ? loadAll()[key] : null;
    mark = rec && (rec.edit || rec.cursor);
    if (!mark || mark.pos < MIN_POS || !(mark.before || mark.after)) { ready = true; return; }
    var info = {
      kind: rec.edit ? "edit" : "cursor",
      before: mark.before, after: mark.after,
      when: fmtDate(mark.t), page: (mark.page | 0) + 1
    };
    var theme = (P.theme && P.theme.type) || "light";
    var url = location.href.replace(/index\.html.*$/, "prompt.html") +
      "?theme-type=" + encodeURIComponent(theme) + "&d=" + encodeURIComponent(JSON.stringify(info));
    win = new window.Asc.PluginWindow();
    win.show({
      url: url,
      description: "Where Was I",
      isVisual: true,
      isModal: true,
      EditorsSupport: ["word"],
      size: [440, 176],
      buttons: []
    });
    // the window draws its own two buttons and sends the choice (0 = go there, 1 = not now)
    win.attachEvent("onWindowMessage", function (m) { answer(m && m.choice === 0 ? 0 : 1); });
  }

  function answer(id) {
    if (!win) return;
    try { win.close(); } catch (e) {}
    win = null;
    if (id === 0 && mark) {
      cmd(goPlace, { mark: mark }).then(function (o) {
        if (!o || typeof o.pos !== "number") { ready = true; return; }
        setTimeout(function () {
          cmd(moveTo, { pos: o.pos }).then(function () { ready = true; });
        }, 250);
      });
    } else {
      ready = true;
    }
  }

  P.button = function (id, windowId) {
    // the window's own close (×) comes here
    if (win && windowId == win.id) { answer(id); return; }
    if (windowId) { P.executeMethod("CloseWindow", [windowId]); return; }
  };

  P.init = function () {
    hook();
    try {
      P.attachEvent("onContextMenuShow", contextMenu);
      P.attachContextMenuClickEvent("wwiBack", function () { navigate(-1); });
      P.attachContextMenuClickEvent("wwiForward", function () { navigate(1); });
    } catch (e) {}
    setTimeout(ask, 700);
  };

  // for testing from the developer tools
  window.whereWasI = { read: read, ask: ask, all: loadAll, key: docKey, navigate: navigate,
    state: function () { return { ready: ready, hooked: hooked, dirty: dirty, back: back.slice(), fwd: fwd.slice(), prev: prev && placeOf(prev), search: search }; } };
})(window);
