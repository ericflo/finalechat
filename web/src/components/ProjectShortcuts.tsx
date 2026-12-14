import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ProjectGroup } from "../lib/inbox";
import { Sheet } from "./Common";
import { IconChevron, IconDown, IconFolder } from "./Icons";
import { ProjectFilter } from "./ProjectFilter";

type Props = {
  projects: ProjectGroup[];
  onPick: (name: string, keyboard: boolean) => void;
  onEscape: () => void;
};

export function ProjectShortcuts({ projects, onPick, onEscape }: Props) {
  const list = useRef<HTMLDivElement>(null);
  const [picker, setPicker] = useState<"keyboard" | "touch" | null>(null);
  const [direction, setDirection] = useState<"next" | "start" | null>(null);

  useLayoutEffect(() => {
    const el = list.current!;
    const update = () => {
      const last = el.lastElementChild as HTMLElement;
      // Measure against the entire row, including the space currently
      // occupied by the arrow. It can disappear when the device rotates.
      const fits = last.offsetLeft + last.offsetWidth <= el.parentElement!.clientWidth;
      const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
      setDirection(fits ? null : end ? "start" : "next");
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    el.addEventListener("scroll", update);
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", update);
    };
  }, [projects]);

  return <>
    <div className="project-shortcuts" role="group" aria-label="Search recent projects"
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); onEscape(); } }}>
      <div ref={list} tabIndex={-1}>
        <button type="button" className="browse-projects" aria-label="Browse recent projects" aria-haspopup="dialog"
          onClick={e => setPicker(!e.detail || matchMedia("(pointer: fine)").matches ? "keyboard" : "touch")}>
          Projects <IconDown aria-hidden />
        </button>
        {projects.slice(0, 6).map(({ name }) => (
          <button key={name} type="button" title={name} aria-label={`Filter by project ${name}`} onClick={e => onPick(name, e.detail === 0)}>
            <IconFolder aria-hidden /><bdi>{name}</bdi>
          </button>
        ))}
      </div>
      {direction && <button type="button" className={direction} aria-label={direction === "start" ? "First projects" : "More projects"}
        onClick={() => {
          const el = list.current!;
          el.scrollLeft = direction === "start" ? 0 : el.scrollLeft + el.clientWidth * .8;
        }}><IconChevron aria-hidden /></button>}
    </div>
    {picker && createPortal(
      <Sheet className="thread-switcher project-picker" label="Choose a project" fitKeyboard onClose={() => setPicker(null)}>
        <ProjectFilter projects={projects} dialog autoFocus={picker === "keyboard"} onCancel={() => setPicker(null)}
          onPick={(name, keyboard) => {
            setPicker(null);
            onPick(name, keyboard);
          }} />
      </Sheet>, document.body,
    )}
  </>;
}
