import {
  buildFillSignal,
  computeLastBias,
  createPivotStore,
  detectCoverPivots,
  estimateMintick,
  highestCloseSince,
  highestSince,
  lowestCloseSince,
  lowestSince,
  prepareTrexMarketData,
  pushPivot,
  roomR,
  tfSeconds,
  toArmedSetup,
  type PendingArm,
} from "./trex-core.ts";
import type { Bar, EngineResult, HtfMap, Signal, Timeframe } from "./types.ts";

function evalTrexFirstMatchReversal(
  d: ReturnType<typeof prepareTrexMarketData>,
  store: ReturnType<typeof createPivotStore>,
  i: number,
  legLookback: number,
  minLegAtr: number,
): {
  isReversalHigh: boolean;
  isReversalLow: boolean;
  highExt: number;
  highIn: number;
  lowExt: number;
  lowIn: number;
} {
  const curA = d.catr[i]!;
  const cov = detectCoverPivots(d, i, legLookback, minLegAtr, 2, true, true);
  let isReversalHigh = false;
  let isReversalLow = false;

  if (cov.newHighPivot && Number.isFinite(curA) && curA > 0) {
    for (let j = store.resPx.length - 1; j >= 0; j--) {
      const px = store.resPx[j]!;
      const a = store.resAtr[j]!;
      const b = store.resBar[j]!;
      const band = 0.7 * Math.max(curA, a);
      if (Math.abs(cov.highExt - px) <= band && i - b >= 4) {
        const look = Math.min(300, i - b);
        const away = px - lowestSince(d, i, look);
        const broken = highestCloseSince(d, i, look) > px + 0.2 * a;
        if (away >= 1.0 * a && !broken) {
          isReversalHigh = true;
        }
        break;
      }
    }
    pushPivot(store.resPx, store.resAtr, store.resBar, cov.highExt, curA, i, 40);
  }

  if (cov.newLowPivot && Number.isFinite(curA) && curA > 0) {
    for (let j = store.supPx.length - 1; j >= 0; j--) {
      const px = store.supPx[j]!;
      const a = store.supAtr[j]!;
      const b = store.supBar[j]!;
      const band = 0.7 * Math.max(curA, a);
      if (Math.abs(cov.lowExt - px) <= band && i - b >= 4) {
        const look = Math.min(300, i - b);
        const away = highestSince(d, i, look) - px;
        const broken = lowestCloseSince(d, i, look) < px - 0.2 * a;
        if (away >= 1.0 * a && !broken) {
          isReversalLow = true;
        }
        break;
      }
    }
    pushPivot(store.supPx, store.supAtr, store.supBar, cov.lowExt, curA, i, 40);
  }

  return {
    isReversalHigh,
    isReversalLow,
    highExt: cov.highExt,
    highIn: cov.highIn,
    lowExt: cov.lowExt,
    lowIn: cov.lowIn,
  };
}

export function runKetex(
  bars: Bar[],
  tf: Timeframe,
  htfBars?: Bar[],
  htf2Bars?: Bar[],
  htfMap?: HtfMap,
): EngineResult {
  const sec = tfSeconds(tf);
  const rr = 2.2;
  const minRoomR = 2.2;
  const slAtrMult = 0.35;
  const ftcWait = 8;
  const cooldownBars = 5;
  const roundTripFeeRate = (2.0 * 4.0) / 10000.0;
  const minSlCostMult = 4.0;
  const minSlPctLtf = 0.18;

  const d = prepareTrexMarketData(bars, tf, htfBars, htf2Bars, htfMap);
  const store = createPivotStore();
  const signals: Signal[] = [];
  let arm: PendingArm | null = null;
  let lastFill = -9999;

  for (let i = 2; i < d.n; i++) {
    const c = d.close[i]!;
    const e84 = d.ema84[i]!;
    const htfC = d.htfCloseAt(i);
    const htfE = d.htfEma21At(i);

    const htfLongOk = !Number.isFinite(htfE) || htfC >= htfE * 0.997;
    const htfShortOk = !Number.isFinite(htfE) || htfC <= htfE * 1.003;
    const regimeLong = !Number.isFinite(e84) || c >= e84;
    const regimeShort = !Number.isFinite(e84) || c <= e84;

    if (arm) {
      arm.age += 1;
      const invalidated = arm.dir === 1 ? d.low[i]! <= arm.sl : d.high[i]! >= arm.sl;
      const tagged = arm.dir === 1 ? d.low[i]! <= arm.ftc : d.high[i]! >= arm.ftc;
      if (invalidated) {
        arm = null;
      } else if (tagged) {
        if ((arm.dir === 1 && regimeLong) || (arm.dir === -1 && regimeShort)) {
          signals.push(buildFillSignal("ketex", arm, i, d.time[i]!));
          lastFill = i;
        }
        arm = null;
      } else if (arm.age >= arm.ftcWait) {
        arm = null;
      }
    }

    const rev = evalTrexFirstMatchReversal(d, store, i, 40, 2.6);
    const curA = d.catr[i]!;

    const tryArm = (dir: 1 | -1, extreme: number, inner: number): PendingArm | null => {
      if (!Number.isFinite(curA) || curA <= 0) return null;
      const regOk = dir === 1 ? regimeLong : regimeShort;
      if (!regOk) return null;

      const slBuf = slAtrMult * curA;
      const rawSl = dir === 1 ? extreme - slBuf : extreme + slBuf;
      let ftc = (extreme + inner) * 0.5;
      ftc = dir === 1 ? Math.max(ftc, extreme + 0.2 * curA) : Math.min(ftc, extreme - 0.2 * curA);
      const rawSlDist = Math.abs(ftc - rawSl);

      const estSpreadPx = Math.max(2.0 * estimateMintick(c), c * (2.0 / 10000.0));
      const totalCostPx = c * roundTripFeeRate + estSpreadPx;
      const costFloor = minSlCostMult * totalCostPx;
      const ltfFloor = sec <= 900 ? c * (minSlPctLtf / 100.0) : 0.0;
      const minAllowed = Math.max(costFloor, ltfFloor);
      let safeSlDist = rawSlDist;
      if (sec <= 900 || rawSlDist < minAllowed) {
        safeSlDist = Math.max(rawSlDist, minAllowed) + 0.5 * estSpreadPx;
      }

      const sl = dir === 1 ? ftc - safeSlDist : ftc + safeSlDist;
      const tpDist = rr * safeSlDist + totalCostPx;
      const tp = dir === 1 ? ftc + tpDist : ftc - tpDist;
      const rm = roomR(store, dir, extreme, safeSlDist);
      if (rm < minRoomR || i - lastFill < cooldownBars) return null;

      return {
        dir,
        ftc,
        sl,
        tp,
        atr: curA,
        age: 0,
        ftcWait,
        armedBarIndex: i,
        armedBarTime: d.time[i]!,
        reason: `ketex 2nd-test FTC (${tf})`,
        rules: {
          slInvalidationMode: "wick",
          slBeforeTag: true,
          ttlInclusive: false,
        },
        slDist: safeSlDist,
      };
    };

    if (rev.isReversalHigh && htfShortOk) {
      const next = tryArm(-1, rev.highExt, rev.highIn);
      if (next) arm = next;
    }
    if (rev.isReversalLow && htfLongOk) {
      const next = tryArm(1, rev.lowExt, rev.lowIn);
      if (next) arm = next;
    }
  }

  const last = d.n - 1;
  const setup = toArmedSetup("ketex", arm);
  return {
    signals,
    lastAtr: last >= 0 && Number.isFinite(d.catr[last]) ? d.catr[last]! : 0,
    lastClose: last >= 0 ? d.close[last]! : 0,
    lastBias: computeLastBias(d),
    armed: setup ? (setup.side === "long" ? "LONG" : "SHORT") : null,
    armedSetup: setup,
    armedSetups: setup ? [setup] : [],
  };
}

export function runShetex(
  bars: Bar[],
  tf: Timeframe,
  htfBars?: Bar[],
  htf2Bars?: Bar[],
  htfMap?: HtfMap,
): EngineResult {
  const slAtrMult = 0.35;
  const tpR = 1.8;
  const ftcWait = 8;
  const minRoomR = 1.6;
  const spreadPct = 0.02;
  const feeRoundTripPct = 0.08;
  const minSlCostMult = 5.0;
  const cooldownBars = 5;

  const d = prepareTrexMarketData(bars, tf, htfBars, htf2Bars, htfMap);
  const store = createPivotStore();
  const signals: Signal[] = [];
  let arm: PendingArm | null = null;
  let lastFill = -9999;

  for (let i = 2; i < d.n; i++) {
    const htfC = d.htfCloseAt(i);
    const htfE = d.htfEma50At(i);
    const htfLongOk = !Number.isFinite(htfE) || htfC >= htfE * 0.997;
    const htfShortOk = !Number.isFinite(htfE) || htfC <= htfE * 1.003;

    if (arm) {
      arm.age += 1;
      const invalidated = arm.dir === 1 ? d.low[i]! <= arm.sl : d.high[i]! >= arm.sl;
      const tagged = arm.dir === 1 ? d.low[i]! <= arm.ftc : d.high[i]! >= arm.ftc;
      if (invalidated) {
        arm = null;
      } else if (tagged) {
        signals.push(buildFillSignal("SHETEX", arm, i, d.time[i]!));
        lastFill = i;
        arm = null;
      } else if (arm.age >= arm.ftcWait) {
        arm = null;
      }
    }

    const rev = evalTrexFirstMatchReversal(d, store, i, 40, 2.6);
    const curA = d.catr[i]!;

    const tryArm = (dir: 1 | -1, extreme: number, inner: number): PendingArm | null => {
      if (!Number.isFinite(curA) || curA <= 0) return null;
      const slBuf = slAtrMult * curA;
      const rawSl = dir === 1 ? extreme - slBuf : extreme + slBuf;
      let ftc = (extreme + inner) * 0.5;
      ftc = dir === 1 ? Math.max(ftc, extreme + 0.2 * curA) : Math.min(ftc, extreme - 0.2 * curA);

      const spreadAbs = ftc * (spreadPct / 100.0);
      const feeAbs = ftc * (feeRoundTripPct / 100.0);
      const totalCost = spreadAbs + feeAbs;
      const rawSlDist = Math.abs(ftc - rawSl);
      const safeMinSlDist = totalCost * minSlCostMult;
      const effSlDist = Math.max(rawSlDist + spreadAbs, safeMinSlDist);
      const sl = dir === 1 ? ftc - effSlDist : ftc + effSlDist;
      const tp = dir === 1 ? ftc + tpR * effSlDist + totalCost : ftc - tpR * effSlDist - totalCost;
      const rm = roomR(store, dir, extreme, effSlDist);
      if (rm < minRoomR || i - lastFill < cooldownBars) return null;

      return {
        dir,
        ftc,
        sl,
        tp,
        atr: curA,
        age: 0,
        ftcWait,
        armedBarIndex: i,
        armedBarTime: d.time[i]!,
        reason: `SHETEX 2nd-test FTC (${tf})`,
        rules: {
          slInvalidationMode: "wick",
          slBeforeTag: true,
          ttlInclusive: false,
        },
        slDist: effSlDist,
      };
    };

    if (rev.isReversalHigh && htfShortOk) {
      const next = tryArm(-1, rev.highExt, rev.highIn);
      if (next) arm = next;
    }
    if (rev.isReversalLow && htfLongOk) {
      const next = tryArm(1, rev.lowExt, rev.lowIn);
      if (next) arm = next;
    }
  }

  const last = d.n - 1;
  const setup = toArmedSetup("SHETEX", arm);
  return {
    signals,
    lastAtr: last >= 0 && Number.isFinite(d.catr[last]) ? d.catr[last]! : 0,
    lastClose: last >= 0 ? d.close[last]! : 0,
    lastBias: computeLastBias(d),
    armed: setup ? (setup.side === "long" ? "LONG" : "SHORT") : null,
    armedSetup: setup,
    armedSetups: setup ? [setup] : [],
  };
}

export function runT1(
  bars: Bar[],
  tf: Timeframe,
  htfBars?: Bar[],
  htf2Bars?: Bar[],
  htfMap?: HtfMap,
): EngineResult {
  const sec = tfSeconds(tf);
  const slAtrMult = 0.35;
  const tpR = 1.0;
  const beAtR = 0.35;
  const ftcWait = 12;
  const minRoomR = 1.2;
  const minStopPct = 0.5;
  const minTpPct = 0.5;
  const spreadPct = 0.03;
  const feeRoundPct = 0.08;
  const minSlCostMult = 2.0;
  const minNetTpPct = 0.12;
  const maxSlExpandAtr = 1.5;
  const cooldownBars = 2;

  const totalCostPct = spreadPct + feeRoundPct;
  const useFloorNow = sec < 900;
  const effMinStopPct = useFloorNow
    ? Math.max(totalCostPct * minSlCostMult, (minNetTpPct + totalCostPct) / Math.max(tpR, 0.1))
    : minStopPct;
  const effMinTpPct = useFloorNow ? minNetTpPct + totalCostPct : minTpPct;

  const d = prepareTrexMarketData(bars, tf, htfBars, htf2Bars, htfMap);
  const store = createPivotStore();
  const signals: Signal[] = [];
  let arm: PendingArm | null = null;
  let lastFill = -9999;

  for (let i = 2; i < d.n; i++) {
    const htfC = d.htfCloseAt(i);
    const htfE = d.htfEma50At(i);
    const htfLongOk = !Number.isFinite(htfE) || htfC >= htfE * 0.997;
    const htfShortOk = !Number.isFinite(htfE) || htfC <= htfE * 1.003;

    // Pine restingNextBarOnly=true: process existing pending limit BEFORE arming new one
    if (arm) {
      arm.age += 1;
      const invalidated = arm.dir === 1 ? d.low[i]! <= arm.sl : d.high[i]! >= arm.sl;
      const tagged = arm.dir === 1 ? d.low[i]! <= arm.ftc : d.high[i]! >= arm.ftc;
      if (invalidated) {
        arm = null;
      } else if (tagged) {
        signals.push(buildFillSignal("T1", arm, i, d.time[i]!));
        lastFill = i;
        arm = null;
      } else if (arm.age >= arm.ftcWait) {
        arm = null;
      }
    }

    const rev = evalTrexFirstMatchReversal(d, store, i, 40, 2.0);
    const curA = d.catr[i]!;

    const tryArm = (dir: 1 | -1, extreme: number, inner: number): PendingArm | null => {
      if (!Number.isFinite(curA) || curA <= 0) return null;
      let ftc = (extreme + inner) * 0.5;
      ftc = dir === 1 ? Math.max(ftc, extreme + 0.2 * curA) : Math.min(ftc, extreme - 0.2 * curA);
      const slBuf = slAtrMult * curA;
      const spreadPx = ftc * (spreadPct / 100.0);
      const costPx = ftc * (totalCostPct / 100.0);
      const slRaw = dir === 1 ? extreme - slBuf - spreadPx : extreme + slBuf + spreadPx;
      const slDistRaw = Math.abs(ftc - slRaw);
      const minSlDist = ftc * (effMinStopPct / 100.0);

      let sl = slRaw;
      let slDist = slDistRaw;
      if (slDistRaw < minSlDist) {
        const maxSlPx =
          dir === 1 ? extreme - maxSlExpandAtr * curA - spreadPx : extreme + maxSlExpandAtr * curA + spreadPx;
        const maxSlDist = Math.abs(ftc - maxSlPx);
        if (maxSlDist >= minSlDist) {
          slDist = minSlDist;
          sl = dir === 1 ? ftc - slDist : ftc + slDist;
        } else {
          slDist = maxSlDist;
          sl = maxSlPx;
        }
      }

      const tpFeePad = costPx;
      const tpDist = tpR * slDist + tpFeePad;
      const tp = dir === 1 ? ftc + tpDist : ftc - tpDist;
      const rm = roomR(store, dir, extreme, slDist);
      const stopPct = (slDist / Math.max(ftc, 1e-10)) * 100.0;
      const tpPct = (tpDist / Math.max(ftc, 1e-10)) * 100.0;
      const netTpPct = tpPct - totalCostPct;

      const ok =
        rm >= minRoomR &&
        i - lastFill >= cooldownBars &&
        stopPct >= effMinStopPct - 1e-6 &&
        tpPct >= effMinTpPct - 1e-6 &&
        (!useFloorNow || netTpPct >= minNetTpPct - 1e-6);
      if (!ok || slDist <= 0) return null;

      return {
        dir,
        ftc,
        sl,
        tp,
        atr: curA,
        age: 0,
        ftcWait,
        armedBarIndex: i,
        armedBarTime: d.time[i]!,
        reason: `T1 2nd-test FTC (${tf})`,
        rules: {
          beAtR: (beAtR * slDist + tpFeePad) / slDist,
          beOffsetR: tpFeePad / slDist,
          slInvalidationMode: "wick",
          slBeforeTag: true,
          ttlInclusive: false,
        },
        slDist,
      };
    };

    if (rev.isReversalHigh && htfShortOk) {
      const next = tryArm(-1, rev.highExt, rev.highIn);
      if (next) arm = next;
    }
    if (rev.isReversalLow && htfLongOk) {
      const next = tryArm(1, rev.lowExt, rev.lowIn);
      if (next) arm = next;
    }
  }

  const last = d.n - 1;
  const setup = toArmedSetup("T1", arm);
  return {
    signals,
    lastAtr: last >= 0 && Number.isFinite(d.catr[last]) ? d.catr[last]! : 0,
    lastClose: last >= 0 ? d.close[last]! : 0,
    lastBias: computeLastBias(d),
    armed: setup ? (setup.side === "long" ? "LONG" : "SHORT") : null,
    armedSetup: setup,
    armedSetups: setup ? [setup] : [],
  };
}

export function runT12(
  bars: Bar[],
  tf: Timeframe,
  htfBars?: Bar[],
  htf2Bars?: Bar[],
  htfMap?: HtfMap,
): EngineResult {
  const sec = tfSeconds(tf);
  const slAtrMult = 0.35;
  const tpR = 1.2;
  const beAtR = 0.32;
  const ftcWait = 12;
  const minRoomR = 1.5;
  const minStopPct = 0.5;
  const minTpPct = 0.5;
  const spreadTicks = 2.0;
  const roundTripFeePct = 0.08;
  const minSlCostMult = 4.0;
  const maxWidenAtr = 4.0;
  const cooldownBars = 3;
  const tfScale = sec > 0 && sec < 900 ? Math.sqrt(sec / 900.0) : 1.0;

  const d = prepareTrexMarketData(bars, tf, htfBars, htf2Bars, htfMap);
  const store = createPivotStore();
  const signals: Signal[] = [];
  let arm: PendingArm | null = null;
  let lastFill = -9999;

  for (let i = 2; i < d.n; i++) {
    const htfC = d.htfCloseAt(i);
    const htfE = d.htfEma50At(i);
    const htfLongOk = !Number.isFinite(htfE) || htfC >= htfE * 0.997;
    const htfShortOk = !Number.isFinite(htfE) || htfC <= htfE * 1.003;

    const rev = evalTrexFirstMatchReversal(d, store, i, 40, 2.4);
    const curA = d.catr[i]!;

    const tryArm = (dir: 1 | -1, extreme: number, inner: number): PendingArm | null => {
      if (!Number.isFinite(curA) || curA <= 0) return null;
      let ftc = (extreme + inner) * 0.5;
      ftc = dir === 1 ? Math.max(ftc, extreme + 0.2 * curA) : Math.min(ftc, extreme - 0.2 * curA);

      const spreadDist = spreadTicks * estimateMintick(ftc);
      const feeDist = ftc * (roundTripFeePct / 100.0);
      const totalCost = spreadDist + feeDist;
      const slBuf = slAtrMult * curA + spreadDist;
      let sl = dir === 1 ? extreme - slBuf : extreme + slBuf;
      let slDist = Math.abs(ftc - sl);

      const minStopDist = ftc * ((minStopPct * tfScale) / 100.0);
      const minTpDist = ftc * ((minTpPct * tfScale) / 100.0);
      const costSafeSlDist = totalCost * minSlCostMult;
      const reqSlDist = Math.max(minStopDist, minTpDist / Math.max(tpR, 1e-6), costSafeSlDist);

      if (slDist < reqSlDist * 0.999999) {
        if (reqSlDist <= maxWidenAtr * curA + spreadDist) {
          slDist = reqSlDist;
          sl = dir === 1 ? ftc - slDist : ftc + slDist;
        } else {
          return null;
        }
      }

      const tpDist = tpR * slDist + totalCost;
      const tp = dir === 1 ? ftc + tpDist : ftc - tpDist;
      const rm = roomR(store, dir, extreme, slDist);
      const stopPctNow = (slDist / Math.max(ftc, 1e-10)) * 100.0;
      const tpPctNow = (tpDist / Math.max(ftc, 1e-10)) * 100.0;
      const coolOk = i - lastFill >= cooldownBars;
      const ok =
        rm >= minRoomR &&
        coolOk &&
        stopPctNow >= minStopPct * tfScale * 0.999 &&
        tpPctNow >= minTpPct * tfScale * 0.999;
      if (!ok || slDist <= 0) return null;

      return {
        dir,
        ftc,
        sl,
        tp,
        atr: curA,
        age: 0,
        ftcWait,
        armedBarIndex: i,
        armedBarTime: d.time[i]!,
        reason: `T 1.2 2nd-test FTC (${tf})`,
        rules: {
          beAtR,
          beOffsetR: totalCost / slDist,
          slInvalidationMode: "wick",
          slBeforeTag: true,
          ttlInclusive: false,
        },
        slDist,
      };
    };

    let justArmed = false;
    if (rev.isReversalHigh && htfShortOk) {
      const next = tryArm(-1, rev.highExt, rev.highIn);
      if (next) {
        arm = next;
        justArmed = true;
      }
    }
    if (rev.isReversalLow && htfLongOk) {
      const next = tryArm(1, rev.lowExt, rev.lowIn);
      if (next) {
        arm = next;
        justArmed = true;
      }
    }

    // strictLimitFill=true -> only evaluate pending orders from PRIOR bars
    if (arm && !justArmed) {
      arm.age += 1;
      const invalidated = arm.dir === 1 ? d.low[i]! <= arm.sl : d.high[i]! >= arm.sl;
      const tagged = arm.dir === 1 ? d.low[i]! <= arm.ftc : d.high[i]! >= arm.ftc;
      if (invalidated) {
        arm = null;
      } else if (tagged) {
        signals.push(buildFillSignal("T 1.2", arm, i, d.time[i]!));
        lastFill = i;
        arm = null;
      } else if (arm.age >= arm.ftcWait) {
        arm = null;
      }
    }
  }

  const last = d.n - 1;
  const setup = toArmedSetup("T 1.2", arm);
  return {
    signals,
    lastAtr: last >= 0 && Number.isFinite(d.catr[last]) ? d.catr[last]! : 0,
    lastClose: last >= 0 ? d.close[last]! : 0,
    lastBias: computeLastBias(d),
    armed: setup ? (setup.side === "long" ? "LONG" : "SHORT") : null,
    armedSetup: setup,
    armedSetups: setup ? [setup] : [],
  };
}
