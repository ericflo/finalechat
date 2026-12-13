// Both the hold preview and the actions can grow after opening, e.g.
// when older messages arrive. Keep the panel beside its row and on screen.
export function besideRow(row: HTMLElement, panel: HTMLElement) {
  const list = row.closest(".sidebar-list");
  const place = () => {
    if (!row.isConnected) return;
    const box = row.getBoundingClientRect();
    const top = Math.max(10, Math.min(box.top - 6, innerHeight - panel.offsetHeight - 10));
    panel.style.left = Math.max(10, Math.min(box.right + 24, innerWidth - panel.offsetWidth - 10)) + "px";
    panel.style.top = top + "px";
    panel.style.setProperty("--row-y", box.top + box.height / 2 - top + "px");
  };
  place();
  const observer = new ResizeObserver(place);
  observer.observe(row);
  observer.observe(panel);
  list?.addEventListener("scroll", place);
  window.addEventListener("resize", place);
  return () => {
    observer.disconnect();
    list?.removeEventListener("scroll", place);
    window.removeEventListener("resize", place);
  };
}
