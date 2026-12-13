import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { compareTimestamps, compactTime, dayLabel, relativeTime } from "../src/lib/time.ts";

const now = new Date(2026, 2, 9, 12);
const ago = seconds => new Date(+now - seconds * 1000).toISOString();

describe("Conversation dates", () => {
  it("orders a read marker one microsecond before a message, including trimmed fractions", () => {
    const at = fraction => "2026-04-03T18:23:00" + fraction + "Z";
    for (const [marker, message] of [["", ".000001"], [".123", ".123001"], [".12345", ".123451"], [".499999", ".5"]]) {
      assert.ok(compareTimestamps(at(marker), at(message)) < 0);
      assert.ok(compareTimestamps(at(message), at(marker)) > 0);
    }
    assert.equal(compareTimestamps(at(".123"), at(".123000")), 0);
    assert.equal(compareTimestamps(at(".123"), "2026-04-03T11:23:00.123-07:00"), 0);
  });
  it("rolls rounded minutes and hours into the next unit", () => {
    assert.equal(compactTime(ago(44), +now), "now");
    assert.equal(compactTime(ago(45), +now), "1m");
    assert.equal(compactTime(ago(3569), +now), "59m");
    assert.equal(compactTime(ago(3570), +now), "1h");
    assert.equal(compactTime(ago(23 * 3600), +now), "23h");
    assert.equal(compactTime(ago(86399), +now), new Date(ago(86399)).toLocaleDateString(undefined, { weekday: "short" }));
    const format = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
    assert.equal(relativeTime(ago(3599), +now), format.format(-1, "hour"));
    assert.equal(relativeTime(ago(-3599), +now), format.format(1, "hour"));
    assert.equal(relativeTime(ago(86399), +now), format.format(-1, "day"));
  });

  it("distinguishes local midnights and includes the year on archived dates", () => {
    assert.equal(dayLabel(new Date(2026, 2, 9, 0).toISOString(), now), "Today");
    assert.equal(dayLabel(new Date(2026, 2, 8, 0).toISOString(), now), "Yesterday");
    const older = new Date(2025, 2, 9, 10);
    assert.equal(dayLabel(older.toISOString(), now), older.toLocaleDateString(undefined, { weekday: "short", month: "long", day: "numeric", year: "numeric" }));
    assert.equal(dayLabel(new Date(2025, 11, 31, 23).toISOString(), new Date(2026, 0, 1, 1)), "Yesterday");
  });
});
