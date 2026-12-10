import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isApex1rFlipped, runApex1r, runApex1r5, runApex2r } from "./apex-engines.ts";
import { ENGINE_FAMILIES } from "./engine-gates.ts";
import { runHalcyonAegis, runHalcyonOrion, runHalcyonVesper } from "./halcyon-engines.ts";
import { engineLimitPolicy, evaluatePendingLimit, isValidLimitGeometry } from "./limit-queue.ts";
import { walkPath } from "./paper.ts";
import { resampleClosed, runIndicator } from "./run.ts";
import { runKetex, runShetex, runT1, runT12 } from "./trex-variants.ts";
import {
  ALL_INDICATORS,
  INDICATOR_LABEL,
  SCAN_RULE,
  TF_MS,
  type Bar,
  type HtfMap,
  type Timeframe,
} from "./types.ts";

const EXACT_MOOTOOR_NAMES = [
  "APEX_1R",
  "APEX_1R5",
  "APEX_2R",
  "halcyon-aegis",
  "halcyon-orion",
  "halcyon-vesper",
  "ketex",
  "SHETEX",
  "T 1.2",
  "T1",
] as const;

function buildMultiRegimeBars(tf: Timeframe): { bars: Bar[]; htfMap: HtfMap } {
  const step = TF_MS[tf];
  const t0 = Date.UTC(2025, 0, 1);
  const bars: Bar[] = [];
  const push = (open: number, high: number, low: number, close: number, volume = 1200) => {
    bars.push({ time: t0 + bars.length * step, open, high, low, close, volume });
  };

  // Warmup oscillation so customAtr & EMAs stabilize cleanly
  let p = 100;
  for (let i = 0; i < 290; i++) {
    const dir = i % 2 === 0 ? 1 : -1;
    const o = p;
    const c = p + dir * 0.45;
    push(o, Math.max(o, c) + 0.35, Math.min(o, c) - 0.35, c, 1000);
    p = c;
  }

  // Bearish breakdown + double-top cover sweep (short setup under EMA84)
  for (let i = 0; i < 16; i++) {
    const o = p;
    const c = p - 0.5;
    push(o, o + 0.25, c - 0.2, c, 1150);
    p = c;
  }
  const baseShort = p;
  // Rally 1 to resistance
  push(baseShort, baseShort + 1.8, baseShort - 0.1, baseShort + 1.6, 1400);
  push(baseShort + 1.6, baseShort + 3.2, baseShort + 1.4, baseShort + 3.1, 1500);
  push(baseShort + 3.1, baseShort + 3.15, baseShort + 1.5, baseShort + 1.65, 1700);
  // Drop away > 2.5 ATR
  push(baseShort + 1.65, baseShort + 1.75, baseShort - 0.8, baseShort - 0.6, 1300);
  push(baseShort - 0.6, baseShort - 0.4, baseShort - 1.6, baseShort - 1.4, 1250);
  // Rally 2 into same resistance band & cover
  push(baseShort - 1.4, baseShort + 1.5, baseShort - 1.5, baseShort + 1.3, 1400);
  push(baseShort + 1.3, baseShort + 3.22, baseShort + 1.1, baseShort + 3.05, 1550);
  push(baseShort + 3.05, baseShort + 3.1, baseShort + 1.2, baseShort + 1.3, 1850);
  // Hold below FTC for 2 bars, then retrace to fill
  push(baseShort + 1.3, baseShort + 1.8, baseShort + 0.9, baseShort + 1.1, 1100);
  push(baseShort + 1.1, baseShort + 2.8, baseShort + 0.8, baseShort + 1.0, 1200);

  // Tight horizontal coil box [baseShort - 1.5 .. baseShort + 1.5]
  const boxMid = baseShort;
  for (let i = 0; i < 42; i++) {
    const phase = i % 6;
    if (phase === 0) push(boxMid - 0.2, boxMid + 1.4, boxMid - 0.4, boxMid + 1.1, 900);
    else if (phase === 1) push(boxMid + 1.1, boxMid + 1.45, boxMid - 0.1, boxMid + 0.1, 900);
    else if (phase === 2) push(boxMid + 0.1, boxMid + 0.2, boxMid - 1.4, boxMid - 1.1, 900);
    else if (phase === 3) push(boxMid - 1.1, boxMid + 0.2, boxMid - 1.45, boxMid + 0.1, 900);
    else if (phase === 4) push(boxMid + 0.1, boxMid + 1.38, boxMid - 0.2, boxMid + 1.05, 900);
    else push(boxMid + 1.05, boxMid + 1.42, boxMid - 0.2, boxMid - 0.1, 900);
  }

  const now = bars[bars.length - 1]!.time + step;
  const htfMap: HtfMap = {
    "5m": tf === "5m" ? bars : undefined,
    "15m": tf === "15m" ? bars : resampleClosed(bars, "15m", now),
    "1h": tf === "1h" ? bars : resampleClosed(bars, "1h", now),
    "4h": tf === "4h" ? bars : resampleClosed(bars, "4h", now),
    "1d": resampleClosed(bars, "1d", now),
    "1w": resampleClosed(bars, "1w", now),
  };
  return { bars, htfMap };
}

describe("MOOTOOR 10-engine suite contracts", () => {
  it("exposes exact MOOTOOR folder names across registries and purges all legacy names", () => {
    assert.deepEqual([...ALL_INDICATORS], [...EXACT_MOOTOOR_NAMES]);
    for (const name of EXACT_MOOTOOR_NAMES) {
      assert.equal(INDICATOR_LABEL[name], name);
    }
    const familyNames = ENGINE_FAMILIES.flatMap((f) => f.names);
    assert.deepEqual([...familyNames].sort(), [...EXACT_MOOTOOR_NAMES].sort());
    for (const tf of ["5m", "15m", "1h", "4h"] as Timeframe[]) {
      assert.deepEqual([...SCAN_RULE[tf]], [...EXACT_MOOTOOR_NAMES]);
    }
    const legacy = new Set(["APEX1", "APEX15", "APEX2", "TREX_FRACTAL", "KETEX", "RANGE2"]);
    for (const name of ALL_INDICATORS) {
      assert.equal(legacy.has(name), false);
    }
  });

  it("runs all 10 engines across all 4 timeframes cleanly with valid limit geometry", () => {
    const tfs: Timeframe[] = ["5m", "15m", "1h", "4h"];
    for (const tf of tfs) {
      const { bars, htfMap } = buildMultiRegimeBars(tf);
      for (const name of ALL_INDICATORS) {
        const res = runIndicator(bars, tf, name, undefined, undefined, htfMap);
        assert.ok(Array.isArray(res.signals));
        assert.ok(Number.isFinite(res.lastClose));
        for (const sig of res.signals) {
          assert.equal(sig.indicator, name);
          assert.ok(isValidLimitGeometry(sig.side, sig.entry, sig.sl, sig.tp));
          assert.ok(sig.rr > 0);
        }
        if (res.armedSetup) {
          assert.equal(res.armedSetup.indicator, name);
          assert.ok(
            isValidLimitGeometry(
              res.armedSetup.side,
              res.armedSetup.entry,
              res.armedSetup.sl,
              res.armedSetup.tp,
            ),
          );
        }
      }
    }
  });

  it("preserves APEX_1R, APEX_1R5, APEX_2R policies and direction constraints", () => {
    const { bars: bars5m, htfMap: htf5 } = buildMultiRegimeBars("5m");
    const a1 = runApex1r(bars5m, "5m", undefined, undefined, htf5);
    const a15 = runApex1r5(bars5m, "5m", undefined, undefined, htf5);
    const a2 = runApex2r(bars5m, "5m", undefined, undefined, htf5);

    for (const s of a1.signals) assert.equal(s.side, "short");
    for (const s of a15.signals) assert.equal(s.side, "short");
    for (const s of a2.signals) assert.equal(s.side, "short");

    assert.equal(engineLimitPolicy("APEX_1R").cancelOnFlip, true);
    assert.equal(engineLimitPolicy("APEX_1R").slBeforeTag, false);
    assert.equal(engineLimitPolicy("APEX_1R5").slBeforeTag, false);
    assert.equal(engineLimitPolicy("APEX_2R").slBeforeTag, true);

    // isApex1rFlipped detects bullish close above EMA84 flipping a pending short
    const flipped = isApex1rFlipped(
      bars5m.map((b, idx) =>
        idx === bars5m.length - 1 ? { ...b, close: 135, high: 136, low: 130 } : b,
      ),
      "5m",
      "short",
      undefined,
      htf5,
    );
    assert.equal(flipped, true);
  });

  it("preserves halcyon-aegis, halcyon-orion, halcyon-vesper limit policies and maxHold", () => {
    const pAegis = engineLimitPolicy("halcyon-aegis");
    const pOrion = engineLimitPolicy("halcyon-orion");
    const pVesper = engineLimitPolicy("halcyon-vesper");

    assert.equal(pAegis.slInvalidationMode, "close");
    assert.equal(pAegis.ttlInclusive, true);
    assert.equal(pAegis.sameBarSlReject, false);

    assert.equal(pOrion.slInvalidationMode, "close");
    assert.equal(pOrion.ttlInclusive, true);

    assert.equal(pVesper.slInvalidationMode, "close");
    assert.equal(pVesper.ttlInclusive, true);
    assert.equal(pVesper.sameBarSlReject, true);

    const { bars: bars15, htfMap: htf15 } = buildMultiRegimeBars("15m");
    const ha = runHalcyonAegis(bars15, "15m", undefined, undefined, htf15);
    const ho = runHalcyonOrion(bars15, "15m", undefined, undefined, htf15);
    const hv = runHalcyonVesper(bars15, "15m", undefined, undefined, htf15);
    for (const s of ha.signals) assert.equal(s.cancelOnTp, true);
    for (const s of ho.signals) assert.equal(s.maxHoldBars, 48);
    for (const s of hv.signals) {
      assert.equal(s.maxHoldBars, 48);
      assert.equal(s.sameBarSlReject, true);
    }
  });

  it("enforces halcyon-vesper sameBarSlReject and halcyon-orion maxHoldBars in queue/paper execution", () => {
    const t0 = Date.UTC(2026, 0, 1);
    const step = TF_MS["15m"];
    // Same bar tags FTC=100 AND wicks SL=98 without closing below SL: vesper rejects ("sl engulfed")
    const evalVesper = evaluatePendingLimit({
      order: {
        symbol: "ETHUSDT",
        timeframe: "15m",
        indicator: "halcyon-vesper",
        side: "long",
        entry: 100,
        sl: 98,
        tp: 103,
        rr: 1.5,
        armedBarTime: t0,
        ftcWait: 10,
      },
      closedBars: [{ time: t0 + step, open: 101, high: 101.5, low: 97.5, close: 100.5, volume: 100 }],
      ttlBars: 10,
      gateMuted: false,
      capReached: false,
      duplicateHeld: false,
      currentArmed: undefined,
    });
    assert.equal(evalVesper.action, "cancel");
    if (evalVesper.action === "cancel") {
      assert.equal(evalVesper.cancelReason, "sl engulfed");
    }

    // halcyon-orion time-stop exit after maxHoldBars
    const holdBars: Bar[] = Array.from({ length: 18 }, (_, k) => ({
      time: t0 + (k + 1) * step,
      open: 100.5,
      high: 101.2,
      low: 99.6,
      close: 100.8,
      volume: 100,
    }));
    const walked = walkPath({
      side: "long",
      entry: 100,
      sl: 98,
      tp: 104,
      bars: holdBars,
      maxHoldBars: 18,
    });
    assert.equal(walked.hit?.reason, "time");
    assert.equal(walked.barsHeld, 18);
  });

  it("runs ketex, SHETEX, T 1.2, T1 with BE and slBeforeTag semantics", () => {
    const t0 = Date.UTC(2026, 0, 1);
    const step = TF_MS["15m"];
    for (const ind of ["ketex", "SHETEX", "T 1.2", "T1"] as const) {
      const policy = engineLimitPolicy(ind);
      assert.equal(policy.slBeforeTag, true);
      assert.equal(policy.slInvalidationMode, "wick");
    }

    const { bars, htfMap } = buildMultiRegimeBars("15m");
    const k = runKetex(bars, "15m", undefined, undefined, htfMap);
    const sh = runShetex(bars, "15m", undefined, undefined, htfMap);
    const t1 = runT1(bars, "15m", undefined, undefined, htfMap);
    const t12 = runT12(bars, "15m", undefined, undefined, htfMap);
    assert.ok(Array.isArray(k.signals));
    assert.ok(Array.isArray(sh.signals));
    assert.ok(Array.isArray(t1.signals));
    assert.ok(Array.isArray(t12.signals));

    // Verify BE+cost move in walkPath matches T 1.2 / T1 rules
    const path = walkPath({
      side: "long",
      entry: 100,
      sl: 99,
      origSl: 99,
      tp: 101.2,
      beAtR: 0.32,
      beOffsetR: 0.1,
      bars: [
        { time: t0 + step, open: 100, high: 100.4, low: 99.9, close: 100.3, volume: 100 },
        { time: t0 + 2 * step, open: 100.3, high: 100.35, low: 100.05, close: 100.1, volume: 100 },
      ],
    });
    assert.equal(path.beMoved, true);
    assert.equal(path.hit?.reason, "be");
    assert.ok(Math.abs((path.hit?.exit ?? 0) - 100.1) < 1e-9);
  });
});
