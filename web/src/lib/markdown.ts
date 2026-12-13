import DOMPurify from "dompurify";
import { marked } from "marked";
import { linkSegments } from "./links";

marked.setOptions({ gfm: true, breaks: true });

DOMPurify.addHook("afterSanitizeAttributes", (node) => {
  // Give paragraphs their own reading direction. A mixed-language message
  // can contain an RTL list followed by English prose and a shell command.
  if (!node.hasAttribute("dir")) {
    if (node.tagName === "CODE" && node.parentElement?.tagName !== "PRE") node.setAttribute("dir", "ltr");
    // dir=auto skips descendants with their own dir. Leave the first
    // paragraph in a quote or loose list to set its container's direction.
    if (/^(P|H[1-6]|UL|OL|BLOCKQUOTE|TH|TD)$/.test(node.tagName) &&
        !node.matches("blockquote > p:first-child, li > p:first-child")) {
      node.setAttribute("dir", "auto");
    }
  }
  if (node.tagName === "A") {
    node.setAttribute("target", "_blank");
    node.setAttribute("rel", "noopener noreferrer nofollow");
  }
});

// Terminal output pasted by agents often carries colour codes; they are
// noise on a phone.
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(?:\x07|\x1b\\)/g;

export function stripANSI(s: string): string {
  return s.includes("\x1b") ? s.replace(ANSI, "") : s;
}

const cache = new Map<string, string>();
const cacheLimit = 400;

function remember(key: string, value: string): string {
  if (cache.size >= cacheLimit) {
    // Drop the oldest entries rather than everything at once.
    let n = 0;
    for (const k of cache.keys()) {
      cache.delete(k);
      if (++n >= 50) break;
    }
  }
  cache.set(key, value);
  return value;
}

const expandIcon = '<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M12 3h5v5m0-5-5.5 5.5M8 17H3v-5m0 5 5.5-5.5"/></svg>';

/** The controls stay put while a wide snippet scrolls. */
function decorateCode(html: string, documentMode: boolean): string {
  if (!html.includes("<pre>")) return html;
  // The docs already wrap on narrow screens.
  const wrap = documentMode ? "" : '<button type="button" class="code-wrap" aria-pressed="false" aria-label="Wrap lines" title="Wrap lines">Wrap</button>';
  const expand = `<button type="button" class="code-expand" aria-label="Expand code" title="Expand code" aria-haspopup="dialog">${expandIcon}</button>`;
  return html
    .replace(/<pre>(?:<code(?: class="language-([\w+.#-]+)")?>)?/g, (m, lang: string | undefined) => {
      const chip = lang ? `<span class="code-lang">${escapeHTML(lang)}</span>` : "<span></span>";
      return `<div class="code-block" dir="ltr"><div class="code-head">${chip}${wrap}<button type="button" class="code-copy" aria-label="Copy code">Copy</button>${expand}</div>${m}`;
    })
    .replace(/<\/pre>/g, "</pre></div>");
}

// Paths and commands sent on their own line get a touch-sized copy target.
// Keep code in prose, links, tables and fenced blocks untouched.
function decorateSnippets(root: DocumentFragment) {
  const boundary = (code: Element, side: "previousSibling" | "nextSibling") => {
    let node = code[side];
    while (node?.nodeType === Node.TEXT_NODE && !node.textContent?.trim()) node = node[side];
    return !node || node.nodeName === "BR";
  };
  // Bound the extra DOM in a large generated log.
  let remaining = 100;
  for (const code of root.querySelectorAll("p > code, li > code")) {
    if (code.childElementCount || !code.textContent?.trim() || code.closest("a, pre, table, summary") ||
        !boundary(code, "previousSibling") || !boundary(code, "nextSibling")) continue;
    // Prefer wrapping paths at a directory boundary. A soft break
    // contributes no characters to the copied text.
    const text = code.textContent;
    if (text.length < 1024 && /^(?:(?:~|\.{1,2})?\/|[A-Za-z]:\\)/.test(text)) {
      const parts = text.split(/(?<=[/\\])/);
      if (parts.length <= 32) {
        code.replaceChildren(parts[0]!);
        for (const part of parts.slice(1)) code.append(document.createElement("wbr"), part);
      }
    }
    const row = document.createElement("span");
    row.className = "snippet-line";
    row.dir = "ltr";
    row.innerHTML = `<button type="button" class="code-copy" aria-label="Copy snippet" title="Copy snippet">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M11 9h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2v-9q0-2 2-2ZM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
        <path d="M20 6L9 17l-5-5" stroke-width="3"/>
      </svg>
    </button>`;
    code.replaceWith(row);
    row.prepend(code);
    if (--remaining === 0) break;
  }
}

function decorateMessage(fragment: DocumentFragment | null, snippets: boolean): string {
  if (!fragment) return "";
  const template = document.createElement("template");
  template.content.append(fragment);
  if (snippets) decorateSnippets(template.content);
  // Keep complex HTML tables intact. Only a rectangular table with one
  // header row can be read unambiguously as a list of labeled records.
  for (const table of template.content.querySelectorAll("table")) {
    const columns = table.tHead?.rows[0]?.cells.length;
    const rows = table.rows.length - 1;
    if (!columns || !rows || table.tHead?.rows.length !== 1 || table.tFoot || table.caption ||
        table.querySelector("table, [colspan], [rowspan], pre") || table.parentElement?.closest("table") ||
        Array.from(table.rows).some(row => row.cells.length !== columns)) continue;
    const block = document.createElement("div");
    block.className = "table-block";
    block.dir = "ltr";
    block.innerHTML = `<div class="table-head">
      <span>${rows} ${rows === 1 ? "row" : "rows"} · ${columns} ${columns === 1 ? "column" : "columns"}</span>
      <button type="button" aria-label="Expand table" aria-haspopup="dialog">${expandIcon} Expand</button>
    </div><div class="table-scroll" role="region" aria-label="Table" tabindex="0"></div>`;
    table.replaceWith(block);
    block.lastElementChild!.append(table);
  }
  return template.innerHTML;
}

// marked labels fenced code with class="language-…", which decorateCode and
// the styles read; keep that one class and nothing else.
DOMPurify.addHook("uponSanitizeAttribute", (node, data) => {
  if (data.attrName === "class" && node.tagName === "CODE" && /^language-[\w+.#-]+$/.test(data.attrValue)) data.forceKeepAttr = true;
});

export function renderMarkdown(source: string, mode: "message" | "document" | "draft" = "message"): string {
  const key = mode + ":" + source;
  const hit = mode === "draft" ? undefined : cache.get(key);
  if (hit !== undefined) return hit;
  let html: string;
  try {
    html = marked.parse(stripANSI(source), { async: false, breaks: mode !== "document" }) as string;
  } catch {
    html = escapeHTML(source);
  }
  const config = {
    USE_PROFILES: { html: true },
    FORBID_TAGS: ["style", "form", "input", "button", "iframe", "object", "embed"],
    // An inline style could paint over the whole app (a fake login, say), and
    // so could borrowing the app's own class names (.viewer, .sheet); ids
    // would let a link scroll the page anywhere. Only a code fence's
    // language class survives (see the hook below).
    // Previewing an unsent draft must not load a remote resource.
    FORBID_ATTR: ["style", "class", "id", ...(mode === "draft" ? ["src", "srcset", "poster", "background"] : [])],
    ADD_ATTR: ["target"],
  };
  const snippets = mode === "message" && html.includes("<code>");
  const clean = snippets || (mode !== "document" && html.includes("<table>"))
    ? decorateMessage(DOMPurify.sanitize(html, { ...config, RETURN_DOM_FRAGMENT: true }), snippets)
    : DOMPurify.sanitize(html, config);
  // Avoid keeping a copy of every keystroke in the rendered message cache.
  const result = decorateCode(clean, mode === "document");
  return mode === "draft" ? result : remember(key, result);
}

export function escapeHTML(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
}

export function renderText(source: string): string {
  // Plain text with clickable links and preserved line breaks.
  const linked = linkSegments(stripANSI(source))
    .map((seg) => (typeof seg === "string" ? escapeHTML(seg) : `<a href="${escapeHTML(seg.url)}" target="_blank" rel="noopener noreferrer nofollow">${escapeHTML(seg.url)}</a>`))
    .join("");
  return linked.replace(/\n/g, "<br>");
}
