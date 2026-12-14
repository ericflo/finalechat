import { useLayoutEffect, useRef, useState } from "react";
import type { ProjectGroup } from "../lib/inbox";
import { useSearchPattern } from "../lib/useSearchPattern";
import { highlightMatch } from "./highlightMatch";
import { IconChevron, IconClose, IconFolder, IconSearch } from "./Icons";
import "./project-filter.css";

// Use the switcher's own space, including when a phone keyboard is open.
// The caller supplies one snapshot so arrivals can't move a tap target.
export function ProjectFilter({ projects, autoFocus, onPick, onCancel, dialog = false }: {
  projects: ProjectGroup[];
  autoFocus: boolean;
  dialog?: boolean;
  onPick: (name: string, keyboard: boolean) => void;
  onCancel: () => void;
}) {
  const [query, setQuery] = useState("");
  const pattern = useSearchPattern(query.trim());
  const shown = pattern ? projects.filter(project => pattern.test(project.name)) : projects;
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!dialog && (autoFocus || matchMedia("(pointer: fine)").matches)) input.current?.focus({ preventScroll: true });
  }, [autoFocus, dialog]);
  // A small picker can hug the list. Hold the initial height while
  // filtering so the field stays under the pointer on a bottom sheet.
  useLayoutEffect(() => {
    const el = list.current;
    if (dialog && el) el.style.setProperty("--switch-height", el.scrollHeight + "px");
  }, [dialog]);
  useLayoutEffect(() => { if (list.current) list.current.scrollTop = 0; }, [query]);

  const navigate = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229 || e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (query) {
        setQuery("");
        input.current?.focus();
      } else onCancel();
    } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      const rows = Array.from(list.current?.querySelectorAll("button") ?? []);
      const i = rows.indexOf(e.target as HTMLButtonElement);
      if (i <= 0 && e.key === "ArrowUp") input.current?.focus();
      else rows[i + (e.key === "ArrowUp" ? -1 : 1)]?.focus();
    } else if (e.key === "Enter" && e.target === input.current && shown.length === 1) {
      e.preventDefault();
      onPick(shown[0]!.name, true);
    }
  };

  const heading = <>Recent projects <span>{shown.length}</span></>;
  return <>
    {dialog && (
      <div className="sheet-title">
        {heading}
        <button type="button" className="icon-btn" aria-label="Close project list" onClick={onCancel}><IconClose /></button>
      </div>
    )}
    <div className="search" onKeyDown={navigate}>
      <IconSearch aria-hidden />
      <input type="search" aria-label="Find project" placeholder="Find project" ref={input} data-sheet-focus={dialog && autoFocus ? "" : undefined}
        autoComplete="off" value={query} onChange={e => setQuery(e.target.value)} />
      {dialog ? query && (
        <button type="button" aria-label="Clear project search" onClick={() => {
          setQuery("");
          input.current?.focus();
        }}><IconClose /></button>
      ) : <button type="button" aria-label="Back to threads" onClick={onCancel}><IconClose /></button>}
    </div>
    <div className="sidebar-list project-filter" ref={list} onKeyDown={navigate}>
      {!dialog && <h2>{heading}</h2>}
      {shown.map(({ name, count, unread }) => (
        <button type="button" key={name} title={name} onClick={e => onPick(name, e.detail === 0)}>
          <IconFolder aria-hidden />
          <bdi>{highlightMatch(name, pattern, { before: 12 })}</bdi>
          {unread > 0 && <span className="unread-count" aria-label={`${unread} unread`}>{unread}</span>}
          <span className="project-total">{count} {count === 1 ? "thread" : "threads"}</span>
          <IconChevron aria-hidden />
        </button>
      ))}
      {!shown.length && <p role="status">No matching projects</p>}
    </div>
  </>;
}
