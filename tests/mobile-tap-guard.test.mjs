import assert from "node:assert/strict";
import test from "node:test";

import {
  isScrollGesture,
  shouldSuppressTap,
} from "../lib/mobile-tap-guard.ts";

test("small finger jitter remains a tap but scrolling is detected", () => {
  assert.equal(isScrollGesture({ x: 100, y: 100 }, { x: 106, y: 108 }), false);
  assert.equal(isScrollGesture({ x: 100, y: 100 }, { x: 101, y: 112 }), true);
});

test("tap suppression expires after the guard window", () => {
  assert.equal(shouldSuppressTap(1_500, 1_200), true);
  assert.equal(shouldSuppressTap(1_500, 1_500), false);
});
