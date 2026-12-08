// Loaded as the only module entry. webview-guard.js runs first and sets the
// flag on Chrome older than the Vite target, so this file never mounts React
// there. Removing a module script from the DOM does not cancel one that is
// already scheduled.
const blocked = (window as Window & { __PIN_WEBVIEW_BLOCKED?: boolean }).__PIN_WEBVIEW_BLOCKED;
if (!blocked) {
  void import("./main");
}
