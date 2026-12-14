/* ES5 on purpose. Vite's module target is Chrome 87 (ESBUILD_MODULES_TARGET).
   Keep this a classic blocking script. Vite moves the module entry into
   <head>, but that script is deferred, so this file still runs first and
   boot.ts can see the flag. */
(function () {
  var MIN_CHROME = 87;
  var PLAY_URL = "https://play.google.com/store/apps/details?id=com.google.android.webview";
  var match = /Chrome\/(\d+)/.exec(navigator.userAgent || "");
  var major = match ? parseInt(match[1], 10) : 0;
  if (!major || major >= MIN_CHROME) return;
  window.__PIN_WEBVIEW_BLOCKED = true;

  function show() {
    var splash = document.getElementById("boot-splash");
    if (splash && splash.parentNode) splash.parentNode.removeChild(splash);
    var root = document.getElementById("root");
    if (!root) return;
    root.innerHTML = "";
    var panel = document.createElement("div");
    panel.id = "webview-update";
    panel.setAttribute("dir", "rtl");
    panel.setAttribute("lang", "he");
    panel.style.cssText = "margin:24px auto;max-width:28rem;padding:24px;border-radius:16px;background:#fff;color:#0b3d4a;font-family:sans-serif;line-height:1.5;text-align:right;";
    var title = document.createElement("h1");
    title.textContent = "Nine Lock";
    title.style.marginTop = "0";
    var text = document.createElement("p");
    text.textContent = "גרסת הדפדפן המובנה במכשיר ישנה מדי, ולכן האפליקציה לא יכולה להיפתח. עדכנו את Android System WebView או את Chrome מחנות Play, ואז פתחו את האפליקציה שוב.";
    var button = document.createElement("button");
    button.id = "webview-update-play";
    button.type = "button";
    button.setAttribute("data-play-url", PLAY_URL);
    button.textContent = "עדכון Android System WebView";
    button.style.cssText = "display:block;width:100%;margin-top:16px;padding:12px 16px;border:0;border-radius:999px;background:#0b3d4a;color:#fff;font-size:16px;";
    button.onclick = function () {
      window.location.href = PLAY_URL;
    };
    panel.appendChild(title);
    panel.appendChild(text);
    panel.appendChild(button);
    root.appendChild(panel);
  }

  if (document.getElementById("root")) show();
  else document.addEventListener("DOMContentLoaded", show);
})();
