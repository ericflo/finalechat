import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { onMessageRemoved } from "../lib/store";
import { CodeReader } from "./CodeReader";
import { copyCode } from "./Common";
import { TableReader } from "./TableReader";

type Reading = { source?: string } & (
  | { kind: "code"; language: string; text: string }
  | { kind: "table"; table: HTMLTableElement }
);

// Only the toolbars added after sanitization can open a reader.
export function useMarkdownActions() {
  const [reading, setReading] = useState<Reading | null>(null);
  const close = () => setReading(null);
  useEffect(() => {
    if (!reading?.source) return;
    return onMessageRemoved((_thread, id) => {
      if (reading.source === `message-${id}`) setReading(null);
    });
  }, [reading]);

  const onClick = (e: React.MouseEvent) => {
    const button = (e.target as Element).closest<HTMLButtonElement>(".code-head button, .table-head button, .snippet-line button");
    if (!button) return;
    if (button.classList.contains("code-copy")) {
      void copyCode(button);
      return;
    }
    const source = button.closest(".msg")?.id;
    const table = button.closest(".table-block")?.querySelector("table");
    if (table) {
      button.focus({ preventScroll: true });
      setReading({ kind: "table", table, source });
      return;
    }
    const block = button.closest(".code-block");
    const pre = block?.querySelector("pre");
    if (!pre || !block) return;
    if (button.classList.contains("code-wrap")) {
      const wrap = button.getAttribute("aria-pressed") !== "true";
      button.setAttribute("aria-pressed", String(wrap));
      if (wrap) pre.scrollLeft = 0;
    } else if (button.classList.contains("code-expand")) {
      button.focus({ preventScroll: true });
      setReading({ kind: "code", source, language: block.querySelector(".code-lang")?.textContent || "Code", text: pre.textContent ?? "" });
    }
  };
  const reader = reading && createPortal(
    reading.kind === "table" ? <TableReader table={reading.table} onClose={close} /> : <CodeReader snippet={reading} onClose={close} />,
    document.body,
  );
  return { onClick, reader };
}
