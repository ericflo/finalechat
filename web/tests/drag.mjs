import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { trackDrag, settleTiming } from "../src/lib/drag.ts";

describe("Drag to dismiss", () => {
  it("ignores taps, diagonal jitter and very short flicks", () => {
    const drag = trackDrag(100, 1);
    drag.move(142, 11);
    assert.equal(drag.release(142, 11, 120).commit, false);
    assert.equal(drag.release(95, 11, 120).commit, false);
  });
  it("a flick can finish early but momentum expires when held", () => {
    const drag = trackDrag(100, 1);
    drag.move(180, 51);
    assert.equal(drag.release(180, 60, 120).commit, true);
    assert.equal(drag.release(180, 150, 120).commit, false);
  });
  it("a slow pull can commit and a reversal cancels it", () => {
    const drag = trackDrag(100, 1);
    drag.move(275, 600);
    assert.equal(drag.release(275, 601, 120).commit, true);
    drag.move(230, 620);
    drag.move(235, 620);
    assert.equal(drag.release(230, 625, 120).commit, false);
  });
  it("follows release speed only in the direction of travel", () => {
    const slow = settleTiming(200, 0).duration;
    assert.equal(settleTiming(200, -1).duration, slow);
    assert.ok(settleTiming(200, 1).duration < slow);
    assert.equal(settleTiming(-200, -1).duration, settleTiming(200, 1).duration);
  });
});
