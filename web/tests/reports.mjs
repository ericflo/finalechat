// How a relayed agent's report that arrives as several posts reads. Runs
// under plain Node via type stripping:
//
//   node --test tests/reports.mjs
//
// from web/.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const { isBriefReport, reportDuration, reportMidTurn, reportPart, reportPreview, reportText } = await import("../src/lib/reports.ts");

it("keeps the same duration in the report and the jump list", () => {
  assert.equal(reportDuration({ duration_ms: 45900 }), "46s");
  assert.equal(reportDuration({ duration_ms: 60000 }), "1m");
  assert.equal(reportDuration({ duration_ms: 3600000 }), "1h");
  assert.equal(reportDuration({ duration_ms: 3900000 }), "1h 5m");
  assert.equal(reportDuration({ duration_ms: 40000, mid_turn: true }), undefined);
  assert.equal(reportDuration({}), undefined);
});

describe("a report part", () => {
  it("is read from meta part and parts", () => {
    assert.deepEqual(reportPart({ kind: "relay_report", part: 2, parts: 3 }), { part: 2, parts: 3 });
    assert.equal(reportPart({ kind: "relay_report" }), null);
  });

  it("is not claimed from numbers that do not describe one", () => {
    assert.equal(reportPart({ part: 1, parts: 1 }), null);
    assert.equal(reportPart({ part: 0, parts: 3 }), null);
    assert.equal(reportPart({ part: 4, parts: 3 }), null);
    assert.equal(reportPart({ part: 1.5, parts: 3 }), null);
    assert.equal(reportPart({ part: "1", parts: "3" }), null);
    assert.equal(reportPart({ parts: 3 }), null);
  });
});

describe("a report part's text", () => {
  const p = { part: 2, parts: 3 };

  it("drops the closing marker for its own numbers", () => {
    assert.equal(reportText("Shipped lava; sky next.\n\nMore here.\n\n_(part 2 of 3)_", p), "Shipped lava; sky next.\n\nMore here.");
    assert.equal(reportText("Text\n\n_(part 2 of 3)_\n", p), "Text");
    assert.equal(reportText("```go\nx := 1\n```\n\n_(part 2 of 3)_", p), "```go\nx := 1\n```");
  });

  it("keeps a last line that is not exactly that marker", () => {
    assert.equal(reportText("Text\n\n_(part 1 of 3)_", p), "Text\n\n_(part 1 of 3)_");
    assert.equal(reportText("Text\n\nsee _(part 2 of 3)_", p), "Text\n\nsee _(part 2 of 3)_");
    // The marker on the first line (an older form) is left as it is.
    assert.equal(reportText("_(part 2 of 3)_\n\nText", p), "_(part 2 of 3)_\n\nText");
  });

  it("is the body unchanged for a report in one post", () => {
    assert.equal(reportText("Done.\n\n_(part 2 of 3)_", null), "Done.\n\n_(part 2 of 3)_");
    assert.equal(reportText("Done.\n", null), "Done.\n");
  });
});

describe("words an agent wrote while it was still working", () => {
  it("are told from a turn's report by meta mid_turn", () => {
    assert.equal(reportMidTurn({ kind: "relay_report", mid_turn: true }), true);
    assert.equal(reportMidTurn({ kind: "relay_report", duration_ms: 26000, tools: 3 }), false);
  });

  it("are not claimed from anything but true", () => {
    assert.equal(reportMidTurn({ mid_turn: "true" }), false);
    assert.equal(reportMidTurn({ mid_turn: 1 }), false);
    assert.equal(reportMidTurn({}), false);
    assert.equal(reportMidTurn(null), false);
    assert.equal(reportMidTurn(undefined), false);
  });
});

describe("report previews", () => {
  it("shows short prose and links in place, keeping resources and structured content folded", () => {
    assert.ok(isBriefReport("**Done**. [Preview](/results) took 85 ms.\n"));
    assert.ok(isBriefReport("A".repeat(120)));
    for (const text of ["", " ", "A".repeat(121), "Part one\nPart two", "# Heading", "> Quote",
      "    code", "- First", "![Graph](plot.png)", '<img src="/plot.png">']) {
      assert.equal(isBriefReport(text), false, text);
    }
  });
  it("fits a follow-up fact without changing the quote", () => {
    assert.deepEqual(reportPreview("**Shipped.**\n\nAll 42 tests pass.\n\nDetails"), {
      lead: "Shipped.", preview: "Shipped. All 42 tests pass.",
    });
  });
  it("shows link labels in the preview and keeps their destinations in the quote", () => {
    const first = "Review [February](https://example.org/data_(2)/file) and [March](/reports/march).";
    assert.deepEqual(reportPreview(first + "\n\n**[Both](/archive) passed.**"), {
      lead: first, preview: "Review February and March. Both passed.",
    });
    assert.equal(reportPreview("Use `[label](url)` or https://example.org").preview,
      "Use [label](url) or https://example.org");
    assert.equal(reportPreview("![Chart](plot.png) and [](file.csv)").preview, "Chart and file.csv");
    assert.equal(reportPreview("```md\n[label](url)\n```").preview, "[label](url)");
  });
  it("does not append the first option in a list as a conclusion", () => {
    for (const prefix of ["- ", "1. ", "1) ", "> "]) {
      assert.equal(reportPreview("Options\n\n" + prefix + "Ship\n" + prefix + "Wait").preview, "Options");
    }
  });
  it("prefers prose after a fenced sample, with a fallback for code-only reports", () => {
    assert.equal(reportPreview("~~~go\nreturn write(m)\n~~~\n\nMarch needed a second pass.").lead, "March needed a second pass.");
    assert.equal(reportPreview("````md\n# Test\n```\nMore code").preview, "# Test");
  });
});
