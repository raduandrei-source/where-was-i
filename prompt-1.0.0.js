/* Where Was I – the question window. Data comes in the URL (?d=…), the buttons are the editor's. */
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
  window.Asc.plugin.init = function () {};
  window.Asc.plugin.onThemeChanged = function (t) {
    window.Asc.plugin.onThemeChangedBase && window.Asc.plugin.onThemeChangedBase(t);
    document.documentElement.className = t && /dark/.test(t.type) ? "dark" : "";
  };
})(window);
