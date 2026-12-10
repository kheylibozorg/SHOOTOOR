import { runApex1r, runApex1r5, runApex2r } from "./apex-engines.ts";
import { runHalcyonAegis, runHalcyonOrion, runHalcyonVesper } from "./halcyon-engines.ts";
import { resample } from "./math.ts";
import { runKetex, runShetex, runT1, runT12 } from "./trex-variants.ts";
import {
  SCAN_RULE,
  TF_MS,
  type ArmedSetup,
  type Bar,
  type EngineResult,
  type HtfMap,
  type IndicatorName,
  type KlineTf,
  type Signal,
  type Timeframe,
} from "./types.ts";

export function runIndicator(
  bars: Bar[],
  tf: Timeframe,
  name: IndicatorName,
  htfBars?: Bar[],
  htf2Bars?: Bar[],
  htfMap?: HtfMap,
): EngineResult {
  switch (name) {
    case "APEX_1R":
      return runApex1r(bars, tf, htfBars, htf2Bars, htfMap);
    case "APEX_1R5":
      return runApex1r5(bars, tf, htfBars, htf2Bars, htfMap);
    case "APEX_2R":
      return runApex2r(bars, tf, htfBars, htf2Bars, htfMap);
    case "halcyon-aegis":
      return runHalcyonAegis(bars, tf, htfBars, htf2Bars, htfMap);
    case "halcyon-orion":
      return runHalcyonOrion(bars, tf, htfBars, htf2Bars, htfMap);
    case "halcyon-vesper":
      return runHalcyonVesper(bars, tf, htfBars, htf2Bars, htfMap);
    case "ketex":
      return runKetex(bars, tf, htfBars, htf2Bars, htfMap);
    case "SHETEX":
      return runShetex(bars, tf, htfBars, htf2Bars, htfMap);
    case "T 1.2":
      return runT12(bars, tf, htfBars, htf2Bars, htfMap);
    case "T1":
      return runT1(bars, tf, htfBars, htf2Bars, htfMap);
  }
}

/** Drop the still-forming candle. Never slice blindly — at exact close the last row is already closed. */
export function onlyClosedBars(bars: Bar[], tf: KlineTf, now = Date.now()): Bar[] {
  const ms = TF_MS[tf];
  return bars.filter((b) => Number.isFinite(b.time) && b.time + ms <= now + 2000);
}

/** Resample closed lower-timeframe bars into strictly closed target-timeframe buckets. */
export function resampleClosed(bars: Bar[], targetTf: KlineTf, now = Date.now()): Bar[] {
  return onlyClosedBars(resample(bars, TF_MS[targetTf]), targetTf, now);
}

export function scanBarClosed(
  bars: Bar[],
  tf: Timeframe,
  htfBars?: Bar[],
  lastN = 1,
  htf2Bars?: Bar[],
  names?: readonly IndicatorName[],
  htfMap?: HtfMap,
): Signal[] {
  const list = names === undefined ? SCAN_RULE[tf] : names;
  if (!bars.length || !list.length) return [];
  const n = Math.max(1, Math.min(8, lastN));
  const want = new Set(bars.slice(-n).map((b) => b.time));
  const found: Signal[] = [];
  for (const name of list) {
    try {
      const res = runIndicator(bars, tf, name, htfBars, htf2Bars, htfMap);
      for (const sig of res.signals) {
        if (!want.has(sig.barTime)) continue;
        found.push(sig);
      }
    } catch {
      /* isolate single engine failure so remaining engines continue scanning */
    }
  }
  return found;
}

export function scanArmedClosed(
  bars: Bar[],
  tf: Timeframe,
  htfBars?: Bar[],
  htf2Bars?: Bar[],
  names?: readonly IndicatorName[],
  htfMap?: HtfMap,
): ArmedSetup[] {
  const list = names === undefined ? SCAN_RULE[tf] : names;
  if (!bars.length || !list.length) return [];
  const found: ArmedSetup[] = [];
  for (const name of list) {
    try {
      const res = runIndicator(bars, tf, name, htfBars, htf2Bars, htfMap);
      if (res.armedSetups && res.armedSetups.length) {
        found.push(...res.armedSetups);
      } else if (res.armedSetup) {
        found.push(res.armedSetup);
      }
    } catch {
      /* isolate single engine failure so remaining engines continue scanning */
    }
  }
  return found;
}

export function allSignals(
  bars: Bar[],
  tf: Timeframe,
  name: IndicatorName,
  htfBars?: Bar[],
  htf2Bars?: Bar[],
  htfMap?: HtfMap,
) {
  return runIndicator(bars, tf, name, htfBars, htf2Bars, htfMap).signals;
}

export { resample };
export { TF_MS, HTF_MS, type ArmedSetup } from "./types.ts";
