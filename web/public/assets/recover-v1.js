// This file has no imports. It must still work when the app entry or any
// of its dependencies is missing. Bump the filename on changes (immutable).
document.addEventListener("DOMContentLoaded", () => {
  const panel = document.querySelector("#root > #startup");
  const key = "fc.bootRetry";
  try {
    if (!panel) {
      sessionStorage.removeItem(key);
      return;
    }
    // One reload can pick up a matching shell during a rolling deployment.
    // Leave the user's history, deep link and draft storage alone.
    if (!sessionStorage.getItem(key)) {
      sessionStorage.setItem(key, "1");
      panel.querySelector("p").textContent = "Reconnecting…";
      setTimeout(() => {
        if (panel.isConnected) location.reload();
      }, 800);
      return;
    }
  } catch {
    // Without storage we cannot guard a reload loop. Leave a manual retry.
  }
  if (!panel) return;
  panel.querySelector("p").textContent = "Finalechat couldn’t load.";
  panel.dataset.failed = "";
  panel.querySelector("a").addEventListener("click", event => {
    event.preventDefault();
    location.reload();
  });
});
