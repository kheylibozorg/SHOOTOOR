import {
  buildFillSignal,
  computeLastBias,
  createPivotStore,
  detectCoverPivots,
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
import type { Bar, EngineResult, HtfMap, Side, Signal, Timeframe } from "./types.ts";

type ApexProfile = {
  minBr: number;
  emaStack: boolean;
  requireDI: boolean;
  requireCover1: boolean;
  minTests: number;
  minAwayAtr: number;
  sides: "Both" | "Long" | "Short";
  slAtrMult: number;
  minRoomR: number;
  ftcWait: number;
  cooldownBars: number;
  minLegAtr: number;
  bandAtr: number;
  minStopPct: number;
  widenStop: boolean;
  minVol: number;
};

function getApex1rProfile(sec: number): ApexProfile {
  if (sec <= 300) {
    return {
      minBr: 0.45,
      emaStack: true,
      requireDI: true,
      requireCover1: false,
      minTests: 1,
      minAwayAtr: 1.5,
      sides: "Short",
      slAtrMult: 0.15,
      minRoomR: 1.8,
      ftcWait: 12,
      cooldownBars: 2,
      minLegAtr: 2.2,
      bandAtr: 0.8,
      minStopPct: 0.35,
      widenStop: false,
      minVol: 0,
    };
  }
  if (sec <= 900) {
    return {
      minBr: 0.55,
      emaStack: false,
      requireDI: false,
      requireCover1: true,
      minTests: 2,
      minAwayAtr: 1.5,
      sides: "Both",
      slAtrMult: 0.5,
      minRoomR: 1.2,
      ftcWait: 12,
      cooldownBars: 2,
      minLegAtr: 2.0,
      bandAtr: 0.85,
      minStopPct: 0.5,
      widenStop: false,
      minVol: 0,
    };
  }
  return {
    minBr: 0.6,
    emaStack: true,
    requireDI: false,
    requireCover1: true,
    minTests: 1,
    minAwayAtr: 1.0,
    sides: "Both",
    slAtrMult: 0.5,
    minRoomR: 1.2,
    ftcWait: 12,
    cooldownBars: 2,
    minLegAtr: 2.0,
    bandAtr: 0.85,
    minStopPct: 0.6,
    widenStop: false,
    minVol: 0,
  };
}

function getApex1r5Profile(sec: number): ApexProfile {
  if (sec <= 300) {
    return {
      minBr: 0.55,
      emaStack: true,
      requireDI: true,
      requireCover1: true,
      minTests: 2,
      minAwayAtr: 1.5,
      sides: "Short",
      slAtrMult: 0.15,
      minRoomR: 1.8,
      ftcWait: 12,
      cooldownBars: 2,
      minLegAtr: 2.6,
      bandAtr: 0.7,
      minStopPct: 0.233,
      widenStop: true,
      minVol: 0,
    };
  }
  if (sec <= 900) {
    return {
      minBr: 0.55,
      emaStack: true,
      requireDI: true,
      requireCover1: true,
      minTests: 2,
      minAwayAtr: 1.5,
      sides: "Both",
      slAtrMult: 0.35,
      minRoomR: 1.8,
      ftcWait: 8,
      cooldownBars: 5,
      minLegAtr: 2.6,
      bandAtr: 0.7,
      minStopPct: 0.35,
      widenStop: true,
      minVol: 0,
    };
  }
  return {
    minBr: 0.75,
    emaStack: true,
    requireDI: false,
    requireCover1: false,
    minTests: 1,
    minAwayAtr: 1.5,
    sides: "Both",
    slAtrMult: 0.15,
    minRoomR: 1.8,
    ftcWait: 12,
    cooldownBars: 2,
    minLegAtr: 2.2,
    bandAtr: 0.8,
    minStopPct: 0.4,
    widenStop: false,
    minVol: 0,
  };
}

function getApex2rProfile(sec: number): ApexProfile {
  if (sec <= 300) {
    return {
      minBr: 0.7,
      emaStack: false,
      requireDI: true,
      requireCover1: false,
      minTests: 2,
      minAwayAtr: 1.0,
      sides: "Short",
      slAtrMult: 0.15,
      minRoomR: 1.8,
      ftcWait: 12,
      cooldownBars: 2,
      minLegAtr: 2.2,
      bandAtr: 0.8,
      minStopPct: 0.175,
      widenStop: true,
      minVol: 0.8,
    };
  }
  if (sec <= 900) {
    return {
      minBr: 0.55,
      emaStack: false,
      requireDI: false,
      requireCover1: false,
      minTests: 1,
      minAwayAtr: 1.5,
      sides: "Short",
      slAtrMult: 0.15,
      minRoomR: 1.8,
      ftcWait: 12,
      cooldownBars: 2,
      minLegAtr: 2.2,
      bandAtr: 0.8,
      minStopPct: 0.25,
      widenStop: true,
      minVol: 0.9,
    };
  }
  return {
    minBr: 0.0,
    emaStack: false,
    requireDI: false,
    requireCover1: true,
    minTests: 1,
    minAwayAtr: 1.0,
    sides: "Short",
    slAtrMult: 0.15,
    minRoomR: 2.2,
    ftcWait: 8,
    cooldownBars: 3,
    minLegAtr: 2.6,
    bandAtr: 0.7,
    minStopPct: 0.45,
    widenStop: false,
    minVol: 0.0,
  };
}

function evalApexMultiTestReversal(
  d: ReturnType<typeof prepareTrexMarketData>,
  store: ReturnType<typeof createPivotStore>,
  i: number,
  prof: ApexProfile,
): {
  isReversalHigh: boolean;
  isReversalLow: boolean;
  highExt: number;
  highIn: number;
  highOff: number;
  lowExt: number;
  lowIn: number;
  lowOff: number;
} {
  const curA = d.catr[i]!;
  const cov = detectCoverPivots(d, i, 40, prof.minLegAtr, 2, true, true);
  let isReversalHigh = false;
  let isReversalLow = false;

  if (cov.newHighPivot && Number.isFinite(curA) && curA > 0) {
    let matches = 0;
    let firstAway = 0;
    let firstBroken = false;
    let firstA = curA;
    let got = false;
    for (let j = store.resPx.length - 1; j >= 0; j--) {
      const px = store.resPx[j]!;
      const a = store.resAtr[j]!;
      const b = store.resBar[j]!;
      const band = prof.bandAtr * Math.max(curA, a);
      if (Math.abs(cov.highExt - px) <= band && i - b >= 4) {
        matches += 1;
        if (!got) {
          const look = Math.min(300, i - b);
          firstAway = px - lowestSince(d, i, look);
          firstBroken = highestCloseSince(d, i, look) > px + 0.2 * a;
          firstA = a;
          got = true;
        }
      }
    }
    if (got && firstAway >= prof.minAwayAtr * firstA && !firstBroken && matches >= prof.minTests) {
      isReversalHigh = true;
    }
    pushPivot(store.resPx, store.resAtr, store.resBar, cov.highExt, curA, i, 40);
  }

  if (cov.newLowPivot && Number.isFinite(curA) && curA > 0) {
    let matches = 0;
    let firstAway = 0;
    let firstBroken = false;
    let firstA = curA;
    let got = false;
    for (let j = store.supPx.length - 1; j >= 0; j--) {
      const px = store.supPx[j]!;
      const a = store.supAtr[j]!;
      const b = store.supBar[j]!;
      const band = prof.bandAtr * Math.max(curA, a);
      if (Math.abs(cov.lowExt - px) <= band && i - b >= 4) {
        matches += 1;
        if (!got) {
          const look = Math.min(300, i - b);
          firstAway = highestSince(d, i, look) - px;
          firstBroken = lowestCloseSince(d, i, look) < px - 0.2 * a;
          firstA = a;
          got = true;
        }
      }
    }
    if (got && firstAway >= prof.minAwayAtr * firstA && !firstBroken && matches >= prof.minTests) {
      isReversalLow = true;
    }
    pushPivot(store.supPx, store.supAtr, store.supBar, cov.lowExt, curA, i, 40);
  }

  return {
    isReversalHigh,
    isReversalLow,
    highExt: cov.highExt,
    highIn: cov.highIn,
    highOff: cov.highOff,
    lowExt: cov.lowExt,
    lowIn: cov.lowIn,
    lowOff: cov.lowOff,
  };
}

/** Check APEX_1R pending limit flip invalidation (EMA84 / HTF EMA50 flipped against armDir). */
export function isApex1rFlipped(
  bars: Bar[],
  tf: Timeframe,
  side: Side,
  htfBars?: Bar[],
  htfMap?: HtfMap,
): boolean {
  if (!bars.length) return false;
  const d = prepareTrexMarketData(bars, tf, htfBars, undefined, htfMap);
  const i = d.n - 1;
  const e84 = d.ema84[i]!;
  const c = d.close[i]!;
  const htfC = d.htfCloseAt(i);
  const htfE = d.htfEma50At(i);
  if (side === "long") {
    const regimeLong = !Number.isFinite(e84) || c >= e84;
    const htfLongOk = !Number.isFinite(htfE) || htfC >= htfE * 0.997;
    return !regimeLong || !htfLongOk;
  }
  const regimeShort = !Number.isFinite(e84) || c <= e84;
  const htfShortOk = !Number.isFinite(htfE) || htfC <= htfE * 1.003;
  return !regimeShort || !htfShortOk;
}

export function runApex1r(
  bars: Bar[],
  tf: Timeframe,
  htfBars?: Bar[],
  htf2Bars?: Bar[],
  htfMap?: HtfMap,
): EngineResult {
  const sec = tfSeconds(tf);
  const prof = getApex1rProfile(sec);
  const rr = 1.0;
  const totalCostPct = 0.08 + 0.03;
  const costFloorPct = sec <= 900 ? totalCostPct / (rr * 0.2) : 0.0;
  const effMinStopPct = Math.max(prof.minStopPct, costFloorPct);

  const d = prepareTrexMarketData(bars, tf, htfBars, htf2Bars, htfMap);
  const store = createPivotStore();
  const signals: Signal[] = [];

  let arm: PendingArm | null = null;
  let lastFill = -9999;
  let posDir: 0 | 1 | -1 = 0;
  let posSl = NaN;
  let posTp = NaN;

  const tryArm = (i: number, dir: 1 | -1, extreme: number, inner: number, coverOff: number): PendingArm | null => {
    const curA = d.catr[i]!;
    if (!Number.isFinite(curA) || curA <= 0) return null;
    let ftc = (extreme + inner) * 0.5;
    ftc = dir === 1 ? Math.max(ftc, extreme + 0.2 * curA) : Math.min(ftc, extreme - 0.2 * curA);
    const costDist = ftc * totalCostPct * 0.01;
    const spreadSlPad = sec <= 900 ? ftc * 0.03 * 0.01 : 0.0;
    const slBuf = prof.slAtrMult * curA + spreadSlPad;
    let sl = dir === 1 ? extreme - slBuf : extreme + slBuf;
    let slDist = Math.abs(ftc - sl);
    const minDist = ftc * effMinStopPct * 0.01;
    const allowWiden = prof.widenStop || sec <= 900;
    if (slDist < minDist) {
      if (!allowWiden) return null;
      slDist = minDist;
      sl = dir === 1 ? ftc - slDist : ftc + slDist;
    }
    const tpDist = rr * slDist + costDist;
    const tp = dir === 1 ? ftc + tpDist : ftc - tpDist;
    const rm = roomR(store, dir, extreme, slDist);
    const reqRoom = Math.max(prof.minRoomR, slDist > 0 ? tpDist / slDist : prof.minRoomR);
    const limitSideOk = dir === 1 ? d.close[i]! > ftc : d.close[i]! < ftc;
    if (!limitSideOk || rm < reqRoom || i - lastFill < prof.cooldownBars) return null;

    return {
      dir,
      ftc,
      sl,
      tp,
      atr: curA,
      age: 0,
      ftcWait: prof.ftcWait,
      armedBarIndex: i,
      armedBarTime: d.time[i]!,
      coverOff,
      reason: `APEX_1R 2nd-test FTC (${tf})`,
      rules: {
        slInvalidationMode: "wick",
        slBeforeTag: false,
        ttlInclusive: false,
        cancelOnFlip: true,
      },
      slDist,
      costDist,
    };
  };

  for (let i = 2; i < d.n; i++) {
    if (posDir !== 0) {
      const hitSl = posDir === 1 ? d.low[i]! <= posSl : d.high[i]! >= posSl;
      const hitTp = posDir === 1 ? d.high[i]! >= posTp : d.low[i]! <= posTp;
      if (hitSl || hitTp) posDir = 0;
    }

    const e21 = d.ema21[i]!;
    const e84 = d.ema84[i]!;
    const e200 = d.ema200[i]!;
    const pdi = d.pdi[i]!;
    const mdi = d.mdi[i]!;
    const v = d.volume[i]!;
    const vs = d.volSma[i]!;
    const c = d.close[i]!;

    const htfC = d.htfCloseAt(i);
    const htfE = d.htfEma50At(i);
    const htf2C = d.htf2CloseAt(i);
    const htf2E = d.htf2Ema21At(i);

    const htfLongOk = !Number.isFinite(htfE) || htfC >= htfE * 0.997;
    const htfShortOk = !Number.isFinite(htfE) || htfC <= htfE * 1.003;
    const htf2LongOk = !Number.isFinite(htf2E) || htf2C >= htf2E;
    const htf2ShortOk = !Number.isFinite(htf2E) || htf2C <= htf2E;
    const regimeLong = !Number.isFinite(e84) || c >= e84;
    const regimeShort = !Number.isFinite(e84) || c <= e84;
    const stackUp =
      !prof.emaStack ||
      (Number.isFinite(e21) && Number.isFinite(e84) && Number.isFinite(e200) && e21 > e84 && c > e84 && c > e200);
    const stackDown =
      !prof.emaStack ||
      (Number.isFinite(e21) && Number.isFinite(e84) && Number.isFinite(e200) && e21 < e84 && c < e84 && c < e200);
    const diLong = !prof.requireDI || (Number.isFinite(pdi) && Number.isFinite(mdi) && pdi > mdi);
    const diShort = !prof.requireDI || (Number.isFinite(pdi) && Number.isFinite(mdi) && mdi > pdi);
    const bodyOk = d.br[i]! >= prof.minBr;
    const volOk = prof.minVol <= 0 || !Number.isFinite(vs) || vs <= 0 || v >= prof.minVol * vs;

    // 1) Process existing pending limit from prior bars BEFORE arming a new one
    if (arm) {
      arm.age += 1;
      const flipped =
        (arm.dir === 1 && (!regimeLong || !htfLongOk)) ||
        (arm.dir === -1 && (!regimeShort || !htfShortOk));
      const touchedFtc = arm.dir === 1 ? d.low[i]! <= arm.ftc : d.high[i]! >= arm.ftc;
      const touchedSl = arm.dir === 1 ? d.low[i]! <= arm.sl : d.high[i]! >= arm.sl;
      const touchedTp = arm.dir === 1 ? d.high[i]! >= arm.tp : d.low[i]! <= arm.tp;

      if (flipped) {
        arm = null;
      } else if (touchedFtc) {
        if (posDir === 0) {
          signals.push(buildFillSignal("APEX_1R", arm, i, d.time[i]!));
          lastFill = i;
          if (!touchedSl && !touchedTp) {
            posDir = arm.dir;
            posSl = arm.sl;
            posTp = arm.tp;
          }
        }
        arm = null;
      } else if (touchedSl || arm.age >= arm.ftcWait) {
        arm = null;
      }
    }

    // 2) Detect cover pivots & rev match
    const rev = evalApexMultiTestReversal(d, store, i, prof);

    // 3) Arm new Limit Order at bar close when second-test Cover completes
    const canLimitShort =
      prof.sides !== "Long" &&
      (!prof.requireCover1 || rev.highOff === 1) &&
      regimeShort &&
      stackDown &&
      diShort &&
      volOk &&
      bodyOk;
    const canLimitLong =
      prof.sides !== "Short" &&
      (!prof.requireCover1 || rev.lowOff === 1) &&
      regimeLong &&
      stackUp &&
      diLong &&
      volOk &&
      bodyOk;

    if (rev.isReversalHigh && htfShortOk && htf2ShortOk && canLimitShort && posDir === 0) {
      const next = tryArm(i, -1, rev.highExt, rev.highIn, rev.highOff);
      if (next) arm = next;
    }
    if (rev.isReversalLow && htfLongOk && htf2LongOk && canLimitLong && posDir === 0) {
      const next = tryArm(i, 1, rev.lowExt, rev.lowIn, rev.lowOff);
      if (next) arm = next;
    }
  }

  const last = d.n - 1;
  const setup = toArmedSetup("APEX_1R", arm);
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

export function runApex1r5(
  bars: Bar[],
  tf: Timeframe,
  htfBars?: Bar[],
  htf2Bars?: Bar[],
  htfMap?: HtfMap,
): EngineResult {
  const sec = tfSeconds(tf);
  const prof = getApex1r5Profile(sec);
  const rr = 1.5;
  const feePctRoundTrip = 0.08;
  const spreadPct = 0.02;
  const totalCostPct = feePctRoundTrip + spreadPct;
  const maxCostShare = 0.22;
  const costStopFloorPct = totalCostPct / (rr * maxCostShare);
  const effMinStopPct = Math.max(prof.minStopPct, costStopFloorPct);
  const effWidenStop = costStopFloorPct > prof.minStopPct ? true : prof.widenStop;

  const d = prepareTrexMarketData(bars, tf, htfBars, htf2Bars, htfMap);
  const store = createPivotStore();
  const signals: Signal[] = [];
  let arm: PendingArm | null = null;
  let lastFill = -9999;

  for (let i = 2; i < d.n; i++) {
    const e21 = d.ema21[i]!;
    const e84 = d.ema84[i]!;
    const e200 = d.ema200[i]!;
    const pdi = d.pdi[i]!;
    const mdi = d.mdi[i]!;
    const c = d.close[i]!;
    const htfC = d.htfCloseAt(i);
    const htfE = d.htfEma50At(i);
    const htf2C = d.htf2CloseAt(i);
    const htf2E = d.htf2Ema21At(i);

    const htfLongOk = !Number.isFinite(htfE) || htfC >= htfE * 0.997;
    const htfShortOk = !Number.isFinite(htfE) || htfC <= htfE * 1.003;
    const htf2LongOk = !Number.isFinite(htf2E) || htf2C >= htf2E;
    const htf2ShortOk = !Number.isFinite(htf2E) || htf2C <= htf2E;
    const regimeLong = !Number.isFinite(e84) || c >= e84;
    const regimeShort = !Number.isFinite(e84) || c <= e84;
    const stackUp =
      !prof.emaStack ||
      (Number.isFinite(e21) && Number.isFinite(e84) && Number.isFinite(e200) && e21 > e84 && c > e84 && c > e200);
    const stackDown =
      !prof.emaStack ||
      (Number.isFinite(e21) && Number.isFinite(e84) && Number.isFinite(e200) && e21 < e84 && c < e84 && c < e200);
    const diLong = !prof.requireDI || (Number.isFinite(pdi) && Number.isFinite(mdi) && pdi > mdi);
    const diShort = !prof.requireDI || (Number.isFinite(pdi) && Number.isFinite(mdi) && mdi > pdi);
    const bodyOk = d.br[i]! >= prof.minBr;
    const volOk = prof.minVol <= 0 || !Number.isFinite(d.volSma[i]) || d.volSma[i]! <= 0 || d.volume[i]! >= prof.minVol * d.volSma[i]!;

    // Process existing pending limit order BEFORE checking new arms
    if (arm) {
      arm.age += 1;
      const invalidated = arm.dir === 1 ? d.low[i]! <= arm.sl : d.high[i]! >= arm.sl;
      const tagged = arm.dir === 1 ? d.low[i]! <= arm.ftc : d.high[i]! >= arm.ftc;
      const tpRunaway = !tagged && (arm.dir === 1 ? d.high[i]! >= arm.tp : d.low[i]! <= arm.tp);

      if (invalidated && !tagged) {
        arm = null;
      } else if (tpRunaway) {
        arm = null;
      } else if (tagged) {
        signals.push(buildFillSignal("APEX_1R5", arm, i, d.time[i]!));
        lastFill = i;
        arm = null;
      } else if (arm.age >= arm.ftcWait) {
        arm = null;
      }
    }

    const rev = evalApexMultiTestReversal(d, store, i, prof);
    const curA = d.catr[i]!;

    const tryArm = (dir: 1 | -1, extreme: number, inner: number, coverOff: number): PendingArm | null => {
      if (!Number.isFinite(curA) || curA <= 0) return null;
      const sideOk = dir === 1 ? prof.sides !== "Short" : prof.sides !== "Long";
      const regOk = dir === 1 ? regimeLong : regimeShort;
      const stkOk = dir === 1 ? stackUp : stackDown;
      const diOk = dir === 1 ? diLong : diShort;
      const covOk = !prof.requireCover1 || coverOff === 1;
      if (!sideOk || !regOk || !stkOk || !diOk || !covOk || !bodyOk || !volOk) return null;

      const spreadPad = extreme * spreadPct * 0.01;
      const slBuf = prof.slAtrMult * curA + spreadPad;
      let sl = dir === 1 ? extreme - slBuf : extreme + slBuf;
      let ftc = (extreme + inner) * 0.5;
      ftc = dir === 1 ? Math.max(ftc, extreme + 0.2 * curA) : Math.min(ftc, extreme - 0.2 * curA);
      let slDist = Math.abs(ftc - sl);
      const minDist = ftc * effMinStopPct * 0.01;
      if (slDist < minDist) {
        if (!effWidenStop) return null;
        slDist = minDist;
        sl = dir === 1 ? ftc - slDist : ftc + slDist;
      }
      const rm = roomR(store, dir, extreme, slDist);
      const tp = dir === 1 ? ftc + rr * slDist : ftc - rr * slDist;
      if (rm < prof.minRoomR || i - lastFill < prof.cooldownBars) return null;

      return {
        dir,
        ftc,
        sl,
        tp,
        atr: curA,
        age: 0,
        ftcWait: prof.ftcWait,
        armedBarIndex: i,
        armedBarTime: d.time[i]!,
        coverOff,
        reason: `APEX_1R5 2nd-test FTC (${tf})`,
        rules: {
          cancelOnTp: true,
          slInvalidationMode: "wick",
          slBeforeTag: false,
          ttlInclusive: false,
        },
        slDist,
      };
    };

    if (!arm) {
      if (rev.isReversalHigh && htfShortOk && htf2ShortOk) {
        const next = tryArm(i === d.n - 1 ? -1 : -1, rev.highExt, rev.highIn, rev.highOff);
        if (next) arm = next;
      }
      if (!arm && rev.isReversalLow && htfLongOk && htf2LongOk) {
        const next = tryArm(1, rev.lowExt, rev.lowIn, rev.lowOff);
        if (next) arm = next;
      }
    }
  }

  const last = d.n - 1;
  const setup = toArmedSetup("APEX_1R5", arm);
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

export function runApex2r(
  bars: Bar[],
  tf: Timeframe,
  htfBars?: Bar[],
  htf2Bars?: Bar[],
  htfMap?: HtfMap,
): EngineResult {
  const sec = tfSeconds(tf);
  const prof = getApex2rProfile(sec);
  const rr = 2.0;
  const isLtf = sec <= 900;
  const totalCostPct = 0.08 + 0.03;
  const costFloorPct = isLtf ? totalCostPct * 4.5 : 0.0;
  const effMinStopPct = isLtf ? Math.max(prof.minStopPct, costFloorPct) : prof.minStopPct;
  const effSlAtrMult = isLtf ? Math.max(prof.slAtrMult, 0.25) : prof.slAtrMult;
  const effWidenStop = prof.widenStop || isLtf;

  const d = prepareTrexMarketData(bars, tf, htfBars, htf2Bars, htfMap);
  const store = createPivotStore();
  const signals: Signal[] = [];
  let arm: PendingArm | null = null;
  let lastFill = -9999;

  for (let i = 2; i < d.n; i++) {
    const rev = evalApexMultiTestReversal(d, store, i, prof);
    const curA = d.catr[i]!;

    const e21 = d.ema21[i]!;
    const e84 = d.ema84[i]!;
    const e200 = d.ema200[i]!;
    const pdi = d.pdi[i]!;
    const mdi = d.mdi[i]!;
    const c = d.close[i]!;
    const htfC = d.htfCloseAt(i);
    const htfE = d.htfEma50At(i);
    const htf2C = d.htf2CloseAt(i);
    const htf2E = d.htf2Ema21At(i);

    const htfLongOk = !Number.isFinite(htfE) || htfC >= htfE * 0.997;
    const htfShortOk = !Number.isFinite(htfE) || htfC <= htfE * 1.003;
    const htf2LongOk = !Number.isFinite(htf2E) || htf2C >= htf2E;
    const htf2ShortOk = !Number.isFinite(htf2E) || htf2C <= htf2E;
    const regimeLong = !Number.isFinite(e84) || c >= e84;
    const regimeShort = !Number.isFinite(e84) || c <= e84;
    const stackUp =
      !prof.emaStack ||
      (Number.isFinite(e21) && Number.isFinite(e84) && Number.isFinite(e200) && e21 > e84 && c > e84 && c > e200);
    const stackDown =
      !prof.emaStack ||
      (Number.isFinite(e21) && Number.isFinite(e84) && Number.isFinite(e200) && e21 < e84 && c < e84 && c < e200);
    const diLong = !prof.requireDI || (Number.isFinite(pdi) && Number.isFinite(mdi) && pdi > mdi);
    const diShort = !prof.requireDI || (Number.isFinite(pdi) && Number.isFinite(mdi) && mdi > pdi);
    const bodyOk = d.br[i]! >= prof.minBr;
    const volOk = prof.minVol <= 0 || !Number.isFinite(d.volSma[i]) || d.volSma[i]! <= 0 || d.volume[i]! >= prof.minVol * d.volSma[i]!;

    const tryArm = (dir: 1 | -1, extreme: number, inner: number, coverOff: number): PendingArm | null => {
      if (!Number.isFinite(curA) || curA <= 0) return null;
      const spreadPad = isLtf ? extreme * 0.03 * 0.01 : 0.0;
      const slBuf = effSlAtrMult * curA + spreadPad;
      let sl = dir === 1 ? extreme - slBuf : extreme + slBuf;
      let ftc = (extreme + inner) * 0.5;
      ftc = dir === 1 ? Math.max(ftc, extreme + 0.2 * curA) : Math.min(ftc, extreme - 0.2 * curA);
      let slDist = Math.abs(ftc - sl);
      const minDist = ftc * effMinStopPct * 0.01;
      if (slDist < minDist) {
        if (!effWidenStop) return null;
        slDist = minDist;
        sl = dir === 1 ? ftc - slDist : ftc + slDist;
      }
      const costDist = ftc * totalCostPct * 0.01;
      const tpOffset = isLtf ? costDist : 0.0;
      const tpDist = rr * slDist + tpOffset;
      const tp = dir === 1 ? ftc + tpDist : ftc - tpDist;
      const reqRoomR = prof.minRoomR + (isLtf && slDist > 0 ? costDist / slDist : 0.0);
      const rm = roomR(store, dir, extreme, slDist);
      const limitPxOk = dir === 1 ? ftc < c && sl < ftc : ftc > c && sl > ftc;
      if (!limitPxOk || rm < reqRoomR || i - lastFill < prof.cooldownBars) return null;

      return {
        dir,
        ftc,
        sl,
        tp,
        atr: curA,
        age: 0,
        ftcWait: prof.ftcWait,
        armedBarIndex: i,
        armedBarTime: d.time[i]!,
        coverOff,
        reason: `APEX_2R 2nd-test FTC (${tf})`,
        rules: {
          slInvalidationMode: "wick",
          slBeforeTag: true,
          ttlInclusive: false,
        },
        slDist,
        costDist,
      };
    };

    const armQualShort =
      prof.sides !== "Long" &&
      regimeShort &&
      stackDown &&
      diShort &&
      bodyOk &&
      volOk &&
      (!prof.requireCover1 || rev.highOff === 1);
    const armQualLong =
      prof.sides !== "Short" &&
      regimeLong &&
      stackUp &&
      diLong &&
      bodyOk &&
      volOk &&
      (!prof.requireCover1 || rev.lowOff === 1);

    let armedThisBar = false;
    if (rev.isReversalHigh && htfShortOk && htf2ShortOk && armQualShort) {
      const next = tryArm(-1, rev.highExt, rev.highIn, rev.highOff);
      if (next) {
        arm = next;
        armedThisBar = true;
      }
    }
    if (rev.isReversalLow && htfLongOk && htf2LongOk && armQualLong) {
      const next = tryArm(1, rev.lowExt, rev.lowIn, rev.lowOff);
      if (next) {
        arm = next;
        armedThisBar = true;
      }
    }

    if (arm && !armedThisBar) {
      arm.age += 1;
      const invalidated = arm.dir === 1 ? d.low[i]! <= arm.sl : d.high[i]! >= arm.sl;
      const tagged = arm.dir === 1 ? d.low[i]! <= arm.ftc : d.high[i]! >= arm.ftc;
      if (invalidated) {
        arm = null;
      } else if (tagged) {
        signals.push(buildFillSignal("APEX_2R", arm, i, d.time[i]!));
        lastFill = i;
        arm = null;
      } else if (arm.age >= arm.ftcWait) {
        arm = null;
      }
    }
  }

  const last = d.n - 1;
  const setup = toArmedSetup("APEX_2R", arm);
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
