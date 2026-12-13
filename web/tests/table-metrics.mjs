import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { tableMetric } from "../src/lib/tableMetrics.ts";

describe("Markdown table comparisons", () => {
  it("accepts consistent units and exact numeric cells", () => {
    assert.deepEqual(tableMetric([" 1,032.5 ms", "30ms", "0 ms"]).values, [1032.5, 30, 0]);
    assert.deepEqual(tableMetric(["$1.50", "$2,010"]).values, [1.5, 2010]);
    assert.deepEqual(tableMetric(["1 MiB/s", "2 MiB/s"]).values, [1, 2]);
    assert.equal(tableMetric(["0", "0"]).bar(0).width, "0%");
  });
  it("anchors signed measurements at zero and keeps missing values last in both orders", () => {
    const column = tableMetric(["+5%", "−15%", "—", "5%", "0%", "N/A"]);
    assert.equal(column.zero, 75);
    assert.deepEqual(column.bar(0), { width: "25%", left: "75%" });
    assert.deepEqual(column.bar(1), { width: "75%", left: "0%" });
    assert.equal(column.bar(2), undefined);
    const sorted = order => column.values.map((_, i) => i).sort((a, b) => column.compare(a, b, order));
    assert.deepEqual(sorted("highest"), [0, 3, 4, 1, 2, 5]);
    assert.deepEqual(sorted("lowest"), [1, 4, 0, 3, 2, 5]);
  });
  it("skips ambiguous, mixed or sparse columns", () => {
    for (const cells of [["1 ms", "2 s"], ["1 MB", "2 Mb"], ["€12", "$15"], ["1%", "2"],
      ["1,23", "2,34"], ["1.2.3", "1.2.4"], ["20", "<1"], ["3", "—", ""], ["3", "1–3"],
      ["1", "9007199254740993"], ["1", "1".repeat(5000)]]) assert.equal(tableMetric(cells), undefined);
  });
});
