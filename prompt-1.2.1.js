/* Where Was I – the question window. Data comes in the URL (?d=…). The two halves of the bottom
   band are the buttons; the choice goes to the plugin as onWindowMessage {choice: 0 | 1}. */
(function (window) {
  "use strict";
  var q = new URLSearchParams(location.search), d = {};
  try { d = JSON.parse(q.get("d") || "{}"); } catch (e) {}
  if (/dark/.test(q.get("theme-type") || "")) document.documentElement.className = "dark";
  var $ = function (id) { return document.getElementById(id); };
  $("q").textContent = d.kind === "edit" ? "Resume where you last edited?" : "Go back to where you left off?";
  $("b").textContent = (d.before && d.before.length >= 40 ? "…" : "") + (d.before || "");
  $("a").textContent = (d.after || "") + (d.after && d.after.length >= 40 ? "…" : "");
  $("meta").textContent = (d.kind === "edit" ? "Last edit " : "Last visit ") + (d.when || "") + (d.page ? " · page " + d.page : "");

  var sent = false;
  function choose(c) {
    if (sent) return;
    sent = true;
    window.Asc.plugin.sendToPlugin("onWindowMessage", { choice: c });
  }
  $("go").addEventListener("click", function () { choose(0); });
  $("no").addEventListener("click", function () { choose(1); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); choose(document.activeElement === $("no") ? 1 : 0); }
    else if (e.key === "Escape") { e.preventDefault(); choose(1); }
  });

  // the window takes the keys (Enter = go there, Esc = not now) without a half looking pressed
  document.body.tabIndex = -1;
  window.Asc.plugin.init = function () { document.body.focus(); };
  window.Asc.plugin.onThemeChanged = function (t) {
    window.Asc.plugin.onThemeChangedBase && window.Asc.plugin.onThemeChangedBase(t);
    document.documentElement.className = t && /dark/.test(t.type) ? "dark" : "";
  };
})(window);
