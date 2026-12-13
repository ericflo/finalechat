// Only compare complete, consistently labelled measurements. Keep the
// original cell text for display, including formatting and missing values.
const measurement = /^([+−-]?)([$€£¥₹]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*([%‰×]|[\p{L}°µ]+(?:\/[\p{L}]+)?)?$/u;
const missing = /^(?:[-–—]|n\/?a)?$/i;

export function tableMetric(cells: string[]) {
  const values: (number | null)[] = [];
  let low = 0;
  let high = 0;
  let count = 0;
  let unit: string | undefined;
  for (const cell of cells) {
    const text = cell.trim();
    if (missing.test(text)) {
      values.push(null);
      continue;
    }
    const match = measurement.exec(text);
    if (!match) return;
    const [, sign, prefix, whole, fraction = "", suffix = ""] = match;
    const label = prefix + suffix;
    if (unit !== undefined && unit !== label) return;
    unit = label;
    const value = Number(whole!.replaceAll(",", "") + fraction) * (sign && sign !== "+" ? -1 : 1);
    if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) return;
    values.push(value);
    low = Math.min(low, value);
    high = Math.max(high, value);
    count++;
  }
  if (count < 2) return;
  // Include zero even when all measurements have the same sign. Filtering
  // rows should never change the scale or the relative size of a bar.
  const range = high - low || 1;
  const zero = -low / range * 100;
  return {
    values,
    zero,
    bar(index: number) {
      const value = values[index];
      if (value == null) return;
      const width = Math.abs(value) / range * 100;
      return { width: width + "%", left: (value < 0 ? zero - width : zero) + "%" };
    },
    compare(a: number, b: number, order: "highest" | "lowest") {
      const x = values[a], y = values[b];
      if (x == null) return y == null ? 0 : 1;
      if (y == null) return -1;
      return order === "highest" ? y - x : x - y;
    },
  };
}
