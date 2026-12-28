/* ES5 on purpose — classic blocking script for early lang/dir before paint. */
(function () {
  var lang = "en";
  try {
    var saved = localStorage.getItem("ninelock_locale");
    var primary = (navigator.language || "").toLowerCase().split("-")[0];
    if (saved === "he" || saved === "en") lang = saved;
    else if (primary === "he") lang = "he";
  } catch (e) {}
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "he" ? "rtl" : "ltr";
})();
