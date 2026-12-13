import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { tableMetric } from "../lib/tableMetrics";
import { Sheet } from "./Common";
import { IconBack, IconChevron, IconClose, IconDown, IconExpand, IconSearch, IconSwap } from "./Icons";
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
  const [head, ...body] = Array.from(table.rows);
  const columns = Array.from(head!.cells, (cell, i) => ({
    title: cell.textContent?.trim() || `Column ${i + 1}`,
    align: cell.getAttribute("align") || undefined,
  }));
  const rows = body.map((row, index) => {
    const labels = Array.from(row.cells, cell => cell.textContent.trim());
    return { index, labels, text: labels.join(" ").toLowerCase(), cells: Array.from(row.cells, content) };
  });
  // The first column stays visible as a label, as in the scrollable grid.
  const metrics = columns.flatMap(({ title }, column) => {
    // Joining lines or including a struck-out value can invent a number.
    if (column === 0 || body.some(row => row.cells[column]!.querySelector("br, img, del, s"))) return [];
    const metric = tableMetric(rows.map(row => row.labels[column]!));
    return metric ? [{ title, column, ...metric }] : [];
  });
  return { columns, rows, metrics };
}

type Layout = "Grid" | "By row" | "Compare";
const orders = {
  original: { label: "Sort", action: "Sort highest first", next: "highest" },
  highest: { label: "Highest", action: "Sort lowest first", next: "lowest" },
  lowest: { label: "Lowest", action: "Restore original order", next: "original" },
} as const;

export function TableReader({ table, onClose }: { table: HTMLTableElement; onClose: () => void }) {
  const { columns, rows, metrics } = useMemo(() => readTable(table), [table]);
  const [layout, setLayout] = useState<Layout>(() => {
    if (window.innerWidth >= 640 || columns.length <= 2) return "Grid";
    return metrics.length && rows.length > 4 ? "Compare" : "By row";
  });
  const [selected, setSelected] = useState(0);
  const [order, setOrder] = useState<keyof typeof orders>("original");
  const sort = orders[order];
  const [query, setQuery] = useState("");
  const term = query.trim().toLowerCase();
  const metric = layout === "Compare" ? metrics[selected] : undefined;
  const scroll = useRef<HTMLDivElement>(null);
  // Starting a new ranking should show its first result. In source order,
  // keep the same rows in view when the reader steps between columns.
  const ranking = order === "original" ? undefined : metric;
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [term, order, ranking]);
  const visible = rows.filter(row => row.text.includes(term));
  if (metric && order !== "original") visible.sort((a, b) => metric.compare(a.index, b.index, order));
  const count = term ? `${visible.length} of ${rows.length}` : rows.length;
  const layouts: Layout[] = ["Grid", "By row"];
  if (metrics.length) layouts.push("Compare");

  const fields = (cells: ReactNode[], start: number) => (
    <dl className="table-fields">{cells.slice(start).map((cell, i) => (
      <div key={i}><dt dir="auto">{columns[i + start]?.title}</dt><dd dir="auto">{cell}</dd></div>
    ))}</dl>
  );

  return (
    <Sheet fitKeyboard label="Table viewer" className={rows.length > 6 ? "table-reader many" : "table-reader"} onClose={onClose}>
      <div className="table-title" data-metrics={!!metrics.length || undefined}>
        <div>
          <h2>Table</h2>
          <span role="status">{count} {rows.length === 1 ? "row" : "rows"}<span> · {columns.length} {columns.length === 1 ? "column" : "columns"}</span></span>
        </div>
        <div role="group" aria-label="Table layout">
          {layouts.map(mode => <button type="button" key={mode} aria-pressed={mode === layout}
            onClick={() => setLayout(mode)}>{mode}</button>)}
        </div>
        <button type="button" aria-label="Close table viewer" onClick={onClose}><IconClose aria-hidden /></button>
      </div>
      <div className="table-toolbar">
        <div className="table-filter">
          <IconSearch aria-hidden />
          <input type="text" dir="auto" value={query} placeholder="Filter rows" aria-label="Filter rows" onChange={e => setQuery(e.target.value)} />
          {query && <button type="button" aria-label="Clear filter" onClick={() => setQuery("")}><IconClose aria-hidden /></button>}
        </div>
        {metric && <div className="metric-controls">
          {metrics.length > 1 ? <>
            <button type="button" aria-label="Previous column" onClick={() => setSelected((selected + metrics.length - 1) % metrics.length)}><IconBack aria-hidden /></button>
            <label>
              <bdi>{metric.title}</bdi><IconExpand aria-hidden />
              <select aria-label="Compare column" value={selected} onChange={e => setSelected(Number(e.target.value))}>
                {metrics.map((m, i) => <option key={i} value={i}>{m.title}</option>)}
              </select>
            </label>
            <button type="button" aria-label="Next column" onClick={() => setSelected((selected + 1) % metrics.length)}><IconChevron aria-hidden /></button>
          </> : <bdi>{metric.title}</bdi>}
          <button type="button" className="metric-sort" data-order={order}
            title={sort.action} aria-label={order === "original" ? sort.action : `${sort.label} first. ${sort.action}`}
            onClick={() => setOrder(sort.next)}>
            {order === "original" ? <IconSwap aria-hidden /> : <IconDown aria-hidden />}
            {sort.label}
          </button>
        </div>}
      </div>
      <div ref={scroll} key={layout} className="table-scroll" tabIndex={0}>
        {!visible.length ? <p className="table-empty">No matching rows</p> : metric ? (
          <div className="table-comparison" role="region" aria-label={`${metric.title} by ${columns[0]?.title}`}>
            {visible.map(({ index, labels, cells }) => (
              <details key={index}>
                <summary tabIndex={0}>
                  <bdi>{labels[0] || `Row ${index + 1}`}</bdi>
                  <span className="metric-track" aria-hidden data-missing={metric.values[index] === null || undefined}>
                    <span style={metric.bar(index)} />
                    {metric.zero > 0 && <i style={{ left: metric.zero + "%" }} />}
                  </span>
                  <bdi>{labels[metric.column] || "—"}</bdi>
                  <IconChevron aria-hidden />
                </summary>
                {fields(cells, 0)}
              </details>
            ))}
          </div>
        ) : layout === "By row" ? (
          <ol className="table-cards">
            {visible.map(row => (
              <li key={row.index}>
                <h3>
                  <bdi>{columns[0]?.title}</bdi>
                  <bdi>{row.cells[0]}</bdi>
                  <span>Row {row.index + 1}</span>
                </h3>
                {fields(row.cells, 1)}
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
