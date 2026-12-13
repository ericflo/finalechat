import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fileVariants } from "../src/lib/fileVariants.ts";

describe("Related filenames in the gallery", () => {
  it("keeps the revision and extension separate from repeated text", () => {
    const names = [7, 23, 28].map(n => `Review-round-${n}-on-a-narrow-device.png`);
    const variants = fileVariants([...names, names[0]]);
    assert.equal(variants.size, 3);
    for (const [name, parts] of variants) assert.equal(parts.join(""), name);
    assert.deepEqual(variants.get(names[1]), ["Review-round-", "23", "-on-a-narrow-device", ".png"]);
  });
  it("keeps Unicode words intact and distinguishes separate series", () => {
    const files = ["captures.📱.report.png", "captures.💻.report.png", "output_01_results.txt", "output_02_results.txt"];
    const variants = fileVariants(files);
    assert.deepEqual(files.map(name => variants.get(name)[1]), ["📱", "💻", "01", "02"]);
  });
  it("leaves short names, duplicates and unrelated files alone", () => {
    const name = "Final-form-2026-12-13.pdf";
    assert.equal(fileVariants(["see-01.png", "see-02.png", name, name, "Export-round-1-on-a-narrow-device.png"]).size, 0);
  });
});
