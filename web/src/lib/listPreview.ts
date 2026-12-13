// The left thumb zone belongs to Back. A drag starting farther into
// an agent message belongs to Reply, even if it crosses that boundary.
export function startsBackSwipe(x: number) {
  return innerWidth < 960 && x >= 0 && x <= Math.min(72, Math.max(48, innerWidth * .16));
}

// Only the last list, only in memory. A visual copy lets a gesture reveal
// the exact filter and scroll position without running a second screen's
// queries, subscriptions or keyboard handlers. The real list owns Back.
let saved: { path: string; content: HTMLElement; y: number; width: number } | undefined;

export function forgetListPreview() {
  saved = undefined;
}

export function rememberListPreview(path: string, y: number) {
  forgetListPreview();
  if (innerWidth >= 960 || !matchMedia("(any-pointer: coarse)").matches || !["/", "/board", "/saved", "/search"].includes(path)) return;
  const list = document.querySelector<HTMLElement>("#root > .page:is(.inbox,.board,.saved-page)");
  if (!list) return;

  // The default inbox at the top can be rendered from current store
  // data, including any changes to unread counts since opening the thread.
  if (path === "/" && !y && !location.search && !list.querySelector<HTMLInputElement>(".inbox-tools input")?.value) return;

  // Keep the layout of a long list but only copy visible rows. In
  // particular, don't carry hundreds of message previews into a thread.
  function copy(node: Node): Node {
    if (!(node instanceof HTMLElement)) return node.cloneNode(true);
    if (node.matches(".thread-entry, .watch-row, .saved-list > li, .question")) {
      const rect = node.getBoundingClientRect();
      if (rect.bottom > 0 && rect.top < innerHeight) return node.cloneNode(true);
      const spacer = node.cloneNode(false) as HTMLElement;
      spacer.style.height = rect.height + "px";
      return spacer;
    }
    const clone = node.cloneNode(false);
    for (const child of node.childNodes) clone.appendChild(copy(child));
    return clone;
  }

  const content = copy(list) as HTMLElement;
  for (const el of content.querySelectorAll("[id], [data-scroll-anchor], [name]")) {
    el.removeAttribute("id");
    el.removeAttribute("data-scroll-anchor");
    el.removeAttribute("name");
  }
  saved = { path, content, y, width: innerWidth };
}

export function showListPreview(container: HTMLElement, path: string) {
  if (!saved || saved.path !== path || saved.width !== innerWidth) return;
  for (const link of saved.content.querySelectorAll<HTMLAnchorElement>(".thread-row")) {
    link.classList.toggle("swipe-current", link.pathname === location.pathname);
  }
  container.appendChild(saved.content);
  container.scrollTop = saved.y;
}
