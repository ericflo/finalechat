import { memo, useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { useMarkdownActions } from "../components/MarkdownActions";
import { CopyButton, Sheet } from "../components/Common";
import { IconBook, IconClose, IconSearch } from "../components/Icons";
import { TopBar } from "../components/TopBar";
import { renderMarkdown } from "../lib/markdown";
import { navigate, onLinkClick } from "../lib/router";
import "./docs.css";

interface Section {
  id: string;
  label: string;
  parent: string | null;
}
interface Guide {
  html: string;
  sections: Section[];
}

function prepare(source: string): Guide {
  const template = document.createElement("template");
  template.innerHTML = renderMarkdown(source, "document");
  const root = template.content;
  const sections: Section[] = [];
  const ids = new Set<string>();
  let parent: string | null = null;
  // The reference already links to GitHub-style fragments such as
  // #post-threadsrefactivity. Only assign IDs after sanitizing the markdown.
  for (const heading of root.querySelectorAll<HTMLElement>("h1,h2,h3")) {
    const label = heading.textContent?.trim() ?? "";
    const slug = label.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").replace(/ +/g, "-") || "section";
    let id = slug;
    for (let i = 1; ids.has(id); i++) id = `${slug}-${i}`;
    heading.id = id;
    heading.tabIndex = -1;
    ids.add(id);
    sections.push({ id, label: heading.tagName === "H1" ? "Overview" : label, parent: heading.tagName === "H3" ? parent : null });
    if (heading.tagName === "H2") parent = id;
    const method = heading.tagName === "H3" && label.match(/^(GET|POST|PUT|DELETE|PATCH) (\/.*)$/);
    if (method) {
      const verb = document.createElement("span");
      verb.className = "doc-verb " + method[1];
      verb.textContent = method[1]!;
      heading.replaceChildren(verb, " " + method[2]);
    }
  }
  for (const link of root.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
    if (ids.has(link.hash.slice(1))) link.removeAttribute("target");
  }
  for (const table of root.querySelectorAll("table")) {
    const wrapper = document.createElement("div");
    wrapper.className = "table-scroll";
    // Three-column reference tables stack on phones. Preserve their
    // semantics in browsers where a grid row loses its table role.
    if (table.tHead?.rows[0]?.cells.length === 3) {
      table.className = "doc-fields";
      table.setAttribute("role", "table");
      for (const group of table.querySelectorAll("thead, tbody")) group.setAttribute("role", "rowgroup");
      for (const row of table.rows) {
        row.setAttribute("role", "row");
        for (const cell of row.cells) cell.setAttribute("role", cell.tagName === "TH" ? "columnheader" : "cell");
      }
    }
    table.replaceWith(wrapper);
    wrapper.append(table);
  }
  return { html: template.innerHTML, sections };
}

export function DocsScreen({ path, title }: { path: string; title: string }) {
  return <Reader key={path} path={path} title={title} />;
}

function Reader({ path, title }: { path: string; title: string }) {
  const [guide, setGuide] = useState<Guide | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState("");
  const article = useRef<HTMLElement>(null);
  const current = guide?.sections.find(section => section.id === active);
  useEffect(() => {
    const controller = new AbortController();
    fetch(path, { headers: { Accept: "text/markdown" }, signal: controller.signal })
      .then(r => r.ok ? r.text() : Promise.reject(new Error(`HTTP ${r.status}`)))
      .then(source => { if (!controller.signal.aborted) setGuide(prepare(source)); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [path, attempt]);

  useLayoutEffect(() => {
    const el = article.current;
    if (!guide || !el) return;
    const headings = Array.from(el.querySelectorAll<HTMLElement>("h1,h2,h3"));
    const topbar = el.closest(".docs-page")?.querySelector("header");
    headings.find(h => h.id === location.hash.slice(1))?.scrollIntoView();
    const update = () => {
      if (document.body.style.position === "fixed") return;
      const edge = (topbar?.getBoundingClientRect().bottom ?? 0) + 36;
      let selected = headings[0];
      for (const h of headings) {
        if (h.getBoundingClientRect().top > edge) break;
        selected = h;
      }
      if (innerHeight + scrollY >= document.documentElement.scrollHeight - 2) selected = headings.at(-1);
      setActive(selected?.id ?? "");
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [guide]);

  return (
    <div className="page docs-page">
      <TopBar title={title} backTo="/" subtitle={current === guide?.sections[0] ? undefined : current?.label}
        right={guide && <>
          {current && <CopyButton key={active} text={location.origin + location.pathname + "#" + active} className="btn small doc-share" label="Copy link" showLabel />}
          <button type="button" className="btn small doc-menu" onClick={() => setOpen(true)} aria-haspopup="dialog"><IconBook /> Contents</button>
        </>}
      />
      <main className="docs">
        {failed && <div className="doc-error" role="alert">
          Couldn’t load this document.
          <button className="btn small" type="button" onClick={() => { setFailed(false); setAttempt(n => n + 1); }}>Try again</button>
        </div>}
        {!guide && !failed && <div className="skeleton" aria-label="Loading document" />}
        {guide && <>
          <aside><Contents sections={guide.sections} active={active} /></aside>
          <article ref={article}><DocumentBody html={guide.html} /></article>
          {open && (
            <Sheet label="Contents" className="doc-sheet" onClose={() => setOpen(false)}>
              <div className="sheet-title">Contents<button type="button" className="icon-btn" aria-label="Close contents" onClick={() => setOpen(false)}><IconClose /></button></div>
              <Contents sections={guide.sections} active={active} close={() => setOpen(false)} />
            </Sheet>
          )}
        </>}
      </main>
    </div>
  );
}

// Don't replace the document (or lose a selection) when the reader scrolls.
const DocumentBody = memo(function DocumentBody({ html }: { html: string }) {
  const markdown = useMarkdownActions();
  return <>{markdown.reader}<div className="md" onClick={e => {
    const anchor = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]:not([target])');
    if (anchor) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      jump(anchor.hash);
    } else markdown.onClick(e);
  }} dangerouslySetInnerHTML={{ __html: html }} /></>;
});

function jump(hash: string) {
  const el = document.getElementById(hash.slice(1));
  if (!el) return;
  if (location.hash !== hash) navigate(hash, { transition: false });
  el.focus({ preventScroll: true });
  el.scrollIntoView();
}

function Contents({ sections, active, close }: { sections: Section[]; active: string; close?: () => void }) {
  const [filter, setFilter] = useState("");
  const list = useRef<HTMLElement>(null);
  const query = filter.trim().toLowerCase();
  const group = sections.find(section => section.id === active)?.parent || active;
  const matches = sections.filter(s => query ? s.label.toLowerCase().includes(query) : !s.parent || s.parent === group);

  useLayoutEffect(() => {
    const nav = list.current;
    if (!nav) return;
    if (query) {
      nav.scrollTop = 0;
      return;
    }
    const item = nav.querySelector('[aria-current]');
    if (!item) return;
    const bounds = nav.getBoundingClientRect();
    const row = item.getBoundingClientRect();
    if (row.top < bounds.top || row.bottom > bounds.bottom) nav.scrollTop += row.top - bounds.top - bounds.height / 3;
  }, [active, query]);

  const select = (e: MouseEvent<HTMLAnchorElement>) => {
    if (!close) {
      onLinkClick(e);
      return;
    }
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    const hash = e.currentTarget.hash;
    close();
    // Closing the sheet first releases its lock on the document scroll.
    requestAnimationFrame(() => jump(hash));
  };

  return (
    <div className="doc-contents">
      {!close && <h2>Contents</h2>}
      <div className="doc-filter">
        <IconSearch aria-hidden />
        <input type="search" value={filter} placeholder="Filter sections" aria-label="Filter sections" autoComplete="off"
          onChange={e => setFilter(e.target.value)} onKeyDown={e => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) {
              e.preventDefault();
              list.current?.querySelector("a")?.click();
            } else if (e.key === "Escape" && filter) {
              e.preventDefault();
              e.stopPropagation();
              setFilter("");
            }
          }} />
      </div>
      <nav aria-label="Document sections" ref={list}>
        {matches.map(s => (
          <a key={s.id} href={"#" + s.id} aria-current={active === s.id ? "location" : undefined}
            className={s.parent && !query ? "subsection" : ""} onClick={select}>{s.label}</a>
        ))}
        {!matches.length && <p role="status">No matching sections.</p>}
      </nav>
    </div>
  );
}
