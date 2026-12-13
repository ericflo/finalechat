import { useMemo, useState, type ReactNode } from "react";
import { Sheet } from "./Common";
import { IconClose, IconSearch } from "./Icons";
import "./table-reader.css";

// Keep useful inline formatting without parsing HTML again or loading
// embedded resources a second time when the reader opens.
function content(node: Element): ReactNode {
  return Array.from(node.childNodes, (child, i): ReactNode => {
    if (!(child instanceof Element)) return child.nodeType === Node.TEXT_NODE ? child.textContent : null;
    switch (child.tagName) {
      case "A":
        if (child.hasAttribute("href")) {
          return <a key={i} href={child.getAttribute("href")!} target="_blank" rel="noopener noreferrer nofollow">{content(child)}</a>;
        }
        return content(child);
      case "IMG": return child.getAttribute("alt") || "Image";
      case "BR": return <br key={i} />;
      case "B": case "STRONG": return <strong key={i}>{content(child)}</strong>;
      case "I": case "EM": return <em key={i}>{content(child)}</em>;
      case "CODE": return <code dir="ltr" key={i}>{child.textContent}</code>;
      case "S": case "DEL": return <del key={i}>{content(child)}</del>;
      default: return content(child);
    }
  });
}

function readTable(table: HTMLTableElement) {
  const [head, ...rows] = Array.from(table.rows);
  return {
    columns: Array.from(head!.cells, (cell, i) => ({
      title: cell.textContent?.trim() || `Column ${i + 1}`,
      align: cell.getAttribute("align") || undefined,
    })),
    rows: rows.map((row, index) => ({
      index,
      text: Array.from(row.cells, cell => cell.textContent).join(" ").toLowerCase(),
      cells: Array.from(row.cells, content),
    })),
  };
}

export function TableReader({ table, onClose }: { table: HTMLTableElement; onClose: () => void }) {
  const { columns, rows } = useMemo(() => readTable(table), [table]);
  const [cards, setCards] = useState(() => window.innerWidth < 640 && columns.length > 2);
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const visible = term ? rows.filter(row => row.text.includes(term)) : rows;
  const count = term ? `${visible.length} of ${rows.length}` : rows.length;

  return (
    <Sheet fitKeyboard label="Table viewer" className={rows.length > 6 ? "table-reader many" : "table-reader"} onClose={onClose}>
      <div className="table-title">
        <div>
          <h2>Table</h2>
          <span role="status">{count} {rows.length === 1 ? "row" : "rows"} · {columns.length} {columns.length === 1 ? "column" : "columns"}</span>
        </div>
        <div role="group" aria-label="Table layout">
          <button type="button" aria-pressed={!cards} onClick={() => setCards(false)}>Grid</button>
          <button type="button" aria-pressed={cards} onClick={() => setCards(true)}>By row</button>
        </div>
        <button type="button" aria-label="Close table viewer" onClick={onClose}><IconClose aria-hidden /></button>
      </div>
      <div className="table-filter">
        <IconSearch aria-hidden />
        <input type="text" dir="auto" value={query} placeholder="Filter rows" aria-label="Filter rows" onChange={e => setQuery(e.target.value)} />
        {query && <button type="button" aria-label="Clear filter" onClick={() => setQuery("")}><IconClose aria-hidden /></button>}
      </div>
      <div key={cards ? "rows" : "grid"} className="table-scroll" tabIndex={0}>
        {!visible.length ? <p className="table-empty">No matching rows</p> : cards ? (
          <ol className="table-cards">
            {visible.map(row => (
              <li key={row.index}>
                <h3>
                  <bdi>{columns[0]?.title}</bdi>
                  <bdi>{row.cells[0]}</bdi>
                  <span>Row {row.index + 1}</span>
                </h3>
                <dl>{row.cells.slice(1).map((cell, i) => (
                  <div key={i}><dt dir="auto">{columns[i + 1]?.title}</dt><dd dir="auto">{cell}</dd></div>
                ))}</dl>
              </li>
            ))}
          </ol>
        ) : (
          <table>
            <thead><tr>{columns.map((column, i) => <th scope="col" key={i} dir="auto" data-align={column.align}>{column.title}</th>)}</tr></thead>
            <tbody>{visible.map(row => (
              <tr key={row.index}>{row.cells.map((cell, i) => <td dir="auto" data-align={columns[i]?.align} key={i}>{cell}</td>)}</tr>
            ))}</tbody>
          </table>
        )}
      </div>
    </Sheet>
  );
}
