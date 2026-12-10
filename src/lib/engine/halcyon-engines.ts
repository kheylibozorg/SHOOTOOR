import {
  atr,
  chop as chopIndicator,
  customAtr,
  dmi,
  ema,
  highest,
  highestbars,
  htfAtIndex,
  lowest,
  lowestbars,
  sma,
} from "./math.ts";
import { computeLastBias, prepareTrexMarketData, tfSeconds } from "./trex-core.ts";
import type {
  ArmedSetup,
  Bar,
  EngineResult,
  HalcyonName,
  HtfMap,
  NativeExitRules,
  Signal,
  Timeframe,
} from "./types.ts";

type LockSeries = {
  locked: boolean[];
  lockHi: number[];
  lockLo: number[];
};

function computeLockSeries(
  bars: Bar[],
  opts: {
    boxLen: number;
    minCompress: number;
    minAge: number;
    unlockBars: number;
    adxMax: number;
    squeeze: number;
    chopMin: number;
    emaSepMax: number;
    minRangeAtr: number;
    maxRangeAtr: number;
    breakAtr?: number;
    adxKill?: number;
  },
): LockSeries {
  const n = bars.length;
  const lockedArr = new Array<boolean>(n).fill(false);
  const lockHiArr = new Array<number>(n).fill(NaN);
  const lockLoArr = new Array<number>(n).fill(NaN);
  if (n === 0) return { locked: lockedArr, lockHi: lockHiArr, lockLo: lockLoArr };

  const high = bars.map((b) => b.high);
  const low = bars.map((b) => b.low);
  const close = bars.map((b) => b.close);
  const prevHigh = high.map((_, idx) => (idx > 0 ? high[idx - 1]! : NaN));
  const prevLow = low.map((_, idx) => (idx > 0 ? low[idx - 1]! : NaN));

  const boxHi = highest(prevHigh, opts.boxLen);
  const boxLo = lowest(prevLow, opts.boxLen);
  const hiBars = highestbars(prevHigh, opts.boxLen);
  const loBars = lowestbars(prevLow, opts.boxLen);
  const catr = customAtr(high, low, close);
  const atr14 = atr(high, low, close, 14);
  const atr100 = atr(high, low, close, 100);
  const ema21 = ema(close, 21);
  const ema84 = ema(close, 84);
  const { adx } = dmi(high, low, close, 14, 14);
  const chop = chopIndicator(high, low, close, 14);

  const breakAtr = opts.breakAtr ?? 0.1;
  const adxKill = opts.adxKill ?? 32.0;

  let compressRun = 0;
  let unlockRun = 0;
  let locked = false;
  let lockHi = NaN;
  let lockLo = NaN;

  for (let i = 0; i < n; i++) {
    const cAtr = catr[i]!;
    const bHi = boxHi[i]!;
    const bLo = boxLo[i]!;
    const ht = bHi - bLo;
    let compressing = false;

    if (Number.isFinite(cAtr) && cAtr > 0 && Number.isFinite(ht) && ht > 0) {
      const ha = ht / cAtr;
      const a14 = atr14[i]!;
      const a100 = atr100[i]!;
      const atrRatio = Number.isFinite(a14) && Number.isFinite(a100) ? a14 / Math.max(a100, 1e-12) : NaN;
      const hiAge = Math.abs(hiBars[i]!);
      const loAge = Math.abs(loBars[i]!);
      const adxV = adx[i]!;
      const chopV = chop[i]!;
      const e21 = ema21[i]!;
      const e84 = ema84[i]!;

      const adxOk = !Number.isFinite(adxV) || adxV <= opts.adxMax;
      const sqOk = !Number.isFinite(atrRatio) || atrRatio <= opts.squeeze;
      const chopOk = !Number.isFinite(chopV) || chopV >= opts.chopMin;
      const emaOk = !Number.isFinite(e21) || !Number.isFinite(e84) || Math.abs(e21 - e84) <= opts.emaSepMax * cAtr;
      const ageOk = hiAge >= opts.minAge && loAge >= opts.minAge;
      const widthOk = ha >= opts.minRangeAtr && ha <= opts.maxRangeAtr;
      compressing = adxOk && sqOk && chopOk && emaOk && ageOk && widthOk;
    }

    compressRun = compressing ? compressRun + 1 : 0;
    unlockRun = compressing ? 0 : unlockRun + 1;

    if (!locked) {
      if (compressRun >= opts.minCompress && Number.isFinite(cAtr) && cAtr > 0 && Number.isFinite(bHi) && Number.isFinite(bLo)) {
        locked = true;
        lockHi = bHi;
        lockLo = bLo;
      }
    }

    const height = lockHi - lockLo;
    const broke =
      locked &&
      Number.isFinite(cAtr) &&
      (close[i]! > lockHi + breakAtr * cAtr || close[i]! < lockLo - breakAtr * cAtr);
    const adxDead = locked && Number.isFinite(adx[i]!) && adx[i]! >= adxKill;

    if (locked && (broke || adxDead || unlockRun >= opts.unlockBars || !Number.isFinite(height) || height <= 0)) {
      locked = false;
      lockHi = NaN;
      lockLo = NaN;
    }

    lockedArr[i] = locked;
    lockHiArr[i] = lockHi;
    lockLoArr[i] = lockLo;
  }

  return { locked: lockedArr, lockHi: lockHiArr, lockLo: lockLoArr };
}

type HalcyonProfile = {
  is5: boolean;
  is15: boolean;
  is1h: boolean;
  is4h: boolean;
  isLtf: boolean;
  boxLen: number;
  minCompress: number;
  minAge: number;
  unlockBars: number;
  adxMax: number;
  squeeze: number;
  chopMin: number;
  emaSepMax: number;
  minRangeAtr: number;
  maxRangeAtr: number;
  ftcWait: number;
  cooldownBars: number;
  maxHold: number;
  minStopPct: number;
  minTpPct: number;
  bufferFrac: number;
  maxTpBoxFrac: number;
  edgePct: number;
  awayPct: number;
  entryMaxPct: number;
  maxPokeAtr: number;
  adxKill: number;
  volMax: number;
  maxSlFrac: number;
  fillMinBody: number;
  fillChopMin: number;
  minBoxPct: number;
};

function getHalcyonProfile(tf: Timeframe, rr: number): HalcyonProfile {
  const sec = tfSeconds(tf);
  const is5 = sec <= 300;
  const is15 = sec > 300 && sec <= 900;
  const is1h = sec > 900 && sec <= 3600;
  const is4h = sec > 3600;

  let maxSlFrac = 0.32;
  let fillMinBody = 0.0;
  let fillChopMin = 0.0;
  let minBoxPct = 0.0;

  if (is5) {
    if (rr >= 1.9) {
      maxSlFrac = 0.16;
      fillMinBody = 0.28;
      fillChopMin = 50.0;
    } else if (rr >= 1.4) {
      maxSlFrac = 0.16;
      fillMinBody = 0.24;
      fillChopMin = 46.0;
    } else {
      maxSlFrac = 0.2;
    }
  } else if (is15) {
    if (rr >= 1.9) {
      maxSlFrac = 0.16;
      fillMinBody = 0.18;
    } else if (rr >= 1.4) {
      maxSlFrac = 0.32;
      fillMinBody = 0.16;
      minBoxPct = 0.018;
    } else {
      maxSlFrac = 0.24;
      fillMinBody = 0.16;
    }
  } else if (is1h) {
    if (rr >= 1.9) {
      maxSlFrac = 0.32;
      fillMinBody = 0.16;
    } else if (rr >= 1.4) {
      maxSlFrac = 0.32;
    } else {
      maxSlFrac = 0.28;
    }
  } else {
    maxSlFrac = 0.32;
  }

  return {
    is5,
    is15,
    is1h,
    is4h,
    isLtf: sec <= 900,
    boxLen: is5 ? 16 : is15 ? 20 : is1h ? 16 : 14,
    minCompress: 3,
    minAge: 1,
    unlockBars: is5 ? 10 : 12,
    adxMax: is5 ? 30.0 : 32.0,
    squeeze: is5 ? 1.05 : 1.1,
    chopMin: is5 ? 38.0 : 36.0,
    emaSepMax: is5 ? 1.8 : 2.2,
    minRangeAtr: is5 ? 0.9 : 0.8,
    maxRangeAtr: is5 ? 5.5 : 6.0,
    ftcWait: is5 ? 18 : 10,
    cooldownBars: 2,
    maxHold: is5 ? 96 : is15 ? 48 : is1h ? 28 : 18,
    minStopPct: is5 ? 0.003 : 0.0032,
    minTpPct: is5 ? 0.003 : 0.005,
    bufferFrac: 0.03,
    maxTpBoxFrac: 0.7,
    edgePct: 0.2,
    awayPct: 0.28,
    entryMaxPct: 0.32,
    maxPokeAtr: 0.55,
    adxKill: 32.0,
    volMax: is5 ? 3.0 : 9.0,
    maxSlFrac,
    fillMinBody,
    fillChopMin,
    minBoxPct,
  };
}

type HalcyonContext = {
  n: number;
  open: number[];
  high: number[];
  low: number[];
  close: number[];
  volume: number[];
  time: number[];
  catr: number[];
  adx: number[];
  chop: number[];
  volSma: number[];
  locked: boolean[];
  lockHi: number[];
  lockLo: number[];
  bias: "LONG" | "SHORT" | "FLAT";
};

function prepareHalcyonContext(
  bars: Bar[],
  tf: Timeframe,
  prof: HalcyonProfile,
  directHtfBars?: Bar[],
  htfMap?: HtfMap,
): HalcyonContext {
  const n = bars.length;
  const open = bars.map((b) => b.open);
  const high = bars.map((b) => b.high);
  const low = bars.map((b) => b.low);
  const close = bars.map((b) => b.close);
  const volume = bars.map((b) => b.volume);
  const time = bars.map((b) => b.time);

  const catr = customAtr(high, low, close);
  const { adx } = dmi(high, low, close, 14, 14);
  const chop = chopIndicator(high, low, close, 14);
  const volSma = sma(volume, 20);

  const natLock = computeLockSeries(bars, prof);
  let locked = natLock.locked;
  let lockHi = natLock.lockHi;
  let lockLo = natLock.lockLo;

  if (prof.is5) {
    const htf15Bars = htfMap?.["15m"] ?? directHtfBars ?? [];
    locked = new Array<boolean>(n).fill(false);
    lockHi = new Array<number>(n).fill(NaN);
    lockLo = new Array<number>(n).fill(NaN);
    if (htf15Bars.length > 0) {
      const htfLock = computeLockSeries(htf15Bars, {
        boxLen: 16,
        minCompress: 3,
        minAge: 1,
        unlockBars: 10,
        adxMax: 30.0,
        squeeze: 1.05,
        chopMin: 38.0,
        emaSepMax: 1.8,
        minRangeAtr: 0.9,
        maxRangeAtr: 5.5,
      });
      const htfTimes = htf15Bars.map((b) => b.time);
      const ltfMs = 5 * 60 * 1000;
      const htfMs = 15 * 60 * 1000;
      for (let i = 0; i < n; i++) {
        const idx = htfAtIndex(htfTimes, time[i]! + ltfMs, htfMs);
        if (idx >= 0) {
          locked[i] = htfLock.locked[idx]!;
          lockHi[i] = htfLock.lockHi[idx]!;
          lockLo[i] = htfLock.lockLo[idx]!;
        }
      }
    }
  }

  const biasData = prepareTrexMarketData(bars, tf, directHtfBars, undefined, htfMap);
  return {
    n,
    open,
    high,
    low,
    close,
    volume,
    time,
    catr,
    adx,
    chop,
    volSma,
    locked,
    lockHi,
    lockLo,
    bias: computeLastBias(biasData),
  };
}

type HalcyonArm = {
  dir: 1 | -1;
  ftc: number;
  sl: number;
  tp: number;
  atr: number;
  age: number;
  ftcWait: number;
  armedBarIndex: number;
  armedBarTime: number;
  reason: string;
  rules: NativeExitRules;
};

function finalizeHalcyonResult(
  indicator: HalcyonName,
  ctx: HalcyonContext,
  signals: Signal[],
  arm: HalcyonArm | null,
): EngineResult {
  const last = ctx.n - 1;
  let setup: ArmedSetup | null = null;
  if (arm) {
    const risk = Math.abs(arm.ftc - arm.sl);
    setup = {
      indicator,
      side: arm.dir === 1 ? "long" : "short",
      entry: arm.ftc,
      sl: arm.sl,
      tp: arm.tp,
      rr: risk > 0 ? Math.abs(arm.tp - arm.ftc) / risk : 0,
      atr: arm.atr,
      armAge: arm.age,
      ftcWait: arm.ftcWait,
      armedBarIndex: arm.armedBarIndex,
      armedBarTime: arm.armedBarTime,
      reason: arm.reason,
      ...arm.rules,
    };
  }
  return {
    signals,
    lastAtr: last >= 0 && Number.isFinite(ctx.catr[last]) ? ctx.catr[last]! : 0,
    lastClose: last >= 0 ? ctx.close[last]! : 0,
    lastBias: ctx.bias,
    armed: setup ? (setup.side === "long" ? "LONG" : "SHORT") : null,
    armedSetup: setup,
    armedSetups: setup ? [setup] : [],
  };
}

function makeFillSignal(
  indicator: HalcyonName,
  arm: HalcyonArm,
  barIndex: number,
  barTime: number,
): Signal {
  const risk = Math.abs(arm.ftc - arm.sl);
  return {
    barIndex,
    barTime,
    indicator,
    side: arm.dir === 1 ? "long" : "short",
    entry: arm.ftc,
    sl: arm.sl,
    tp: arm.tp,
    rr: risk > 0 ? Math.abs(arm.tp - arm.ftc) / risk : 0,
    atr: arm.atr,
    reason: arm.reason,
    ...arm.rules,
  };
}

export function runHalcyonAegis(
  bars: Bar[],
  tf: Timeframe,
  htfBars?: Bar[],
  _htf2Bars?: Bar[],
  htfMap?: HtfMap,
): EngineResult {
  const rr = 1.0;
  const slAtrMult = 0.14;
  const limitSweepAtr = 0.04;
  const totalCostPct = (0.08 + 0.03) / 100.0;
  const spreadDec = 0.03 / 100.0;
  const ltfMinTpCostMult = 3.5;
  const ltfSlSpreadPad = 1.5;
  const ltfMinStopFloor = 0.3;

  const prof = getHalcyonProfile(tf, rr);
  const ctx = prepareHalcyonContext(bars, tf, prof, htfBars, htfMap);
  const signals: Signal[] = [];

  let prevLocked = false;
  let loTouches = 0;
  let hiTouches = 0;
  let leftLo = false;
  let leftHi = false;
  let lastFill = -9999;
  let arm: HalcyonArm | null = null;

  for (let i = 0; i < ctx.n; i++) {
    const locked = ctx.locked[i]!;
    const lockHi = ctx.lockHi[i]!;
    const lockLo = ctx.lockLo[i]!;
    const justLocked = locked && !prevLocked;
    prevLocked = locked;

    const hi = ctx.high[i]!;
    const lo = ctx.low[i]!;
    const c = ctx.close[i]!;
    const op = ctx.open[i]!;
    const rng = Math.max(hi - lo, 1e-10);
    const closeLocL = (c - lo) / rng;
    const closeLocS = (hi - c) / rng;
    const vs = ctx.volSma[i]!;
    const volOk = prof.volMax >= 8.5 || !Number.isFinite(vs) || vs <= 0 || ctx.volume[i]! <= prof.volMax * vs;

    if (justLocked) {
      loTouches = 1;
      hiTouches = 1;
      const ht0 = lockHi - lockLo;
      leftLo = c >= lockLo + prof.awayPct * ht0;
      leftHi = c <= lockHi - prof.awayPct * ht0;
      arm = null;
    }
    if (!locked) {
      arm = null;
      loTouches = 0;
      hiTouches = 0;
      leftLo = false;
      leftHi = false;
      continue;
    }

    const height = lockHi - lockLo;
    const cAtr = ctx.catr[i]!;
    const chp = ctx.chop[i]!;

    // Step 1: Monitor pending limit order
    if (!justLocked && arm) {
      arm.age += 1;
      const tagged = arm.dir === 1 ? lo <= arm.ftc : hi >= arm.ftc;
      const invalidated = arm.dir === 1 ? c < arm.sl : c > arm.sl;
      const tpRanAway = !tagged && (arm.dir === 1 ? hi >= arm.tp : lo <= arm.tp);

      if (arm.age > arm.ftcWait) {
        arm = null;
      } else if (tpRanAway) {
        arm = null;
      } else if (tagged) {
        if (i - lastFill >= prof.cooldownBars) {
          signals.push(makeFillSignal("halcyon-aegis", arm, i, ctx.time[i]!));
          lastFill = i;
          if (arm.dir === 1) leftLo = false;
          else leftHi = false;
        }
        arm = null;
      } else if (invalidated) {
        arm = null;
      }
    }

    // Step 2: Arm pending limit order
    if (!justLocked && !arm && i - lastFill >= prof.cooldownBars && Number.isFinite(cAtr) && cAtr > 0 && height > 0) {
      const nearLo = lo <= lockLo + prof.edgePct * height;
      const nearHi = hi >= lockHi - prof.edgePct * height;
      const pokeLo = lo < lockLo;
      const pokeHi = hi > lockHi;
      const pokeOkLo = pokeLo ? lockLo - lo <= prof.maxPokeAtr * cAtr : true;
      const pokeOkHi = pokeHi ? hi - lockHi <= prof.maxPokeAtr * cAtr : true;
      if (nearLo) loTouches += 1;
      else if (c >= lockLo + prof.awayPct * height) leftLo = true;
      if (nearHi) hiTouches += 1;
      else if (c <= lockHi - prof.awayPct * height) leftHi = true;

      let goL =
        leftLo &&
        nearLo &&
        pokeOkLo &&
        volOk &&
        loTouches >= 2 &&
        c >= lockLo &&
        c - lockLo <= prof.entryMaxPct * height &&
        closeLocL >= 0.45;
      let goS =
        leftHi &&
        nearHi &&
        pokeOkHi &&
        volOk &&
        hiTouches >= 2 &&
        c <= lockHi &&
        lockHi - c <= prof.entryMaxPct * height &&
        closeLocS >= 0.45;
      if (goL && goS) {
        if (c - lockLo <= lockHi - c) goS = false;
        else goL = false;
      }
      const armSide: 0 | 1 | -1 = goL ? 1 : goS ? -1 : 0;
      if (armSide !== 0) {
        const preChopOk = !Number.isFinite(chp) || chp >= prof.fillChopMin;
        let ftc = armSide === 1 ? Math.min(lo, lockLo) : Math.max(hi, lockHi);
        const sweepOff = Math.min(limitSweepAtr * cAtr, prof.maxPokeAtr * cAtr * 0.65);
        if (armSide === 1 && ftc >= lockLo) ftc = lockLo - sweepOff;
        else if (armSide === -1 && ftc <= lockHi) ftc = lockHi + sweepOff;

        const costDist = ftc * totalCostPct;
        const spreadPad = prof.isLtf ? ftc * spreadDec * ltfSlSpreadPad : 0.0;
        const effMinStopPct = prof.isLtf ? Math.max(prof.minStopPct, ltfMinStopFloor / 100.0) : prof.minStopPct;
        const minSl = effMinStopPct * ftc;
        let slDist = Math.max(slAtrMult * cAtr + spreadPad, minSl);
        const minTpBase = prof.minTpPct * ftc;
        const minTpCost = prof.isLtf ? Math.max(minTpBase, ltfMinTpCostMult * costDist) : minTpBase;
        const feeComp = (1.0 + rr) * costDist;
        slDist = Math.max(slDist, (minTpCost - feeComp) / rr);
        const room = armSide === 1 ? lockHi - prof.bufferFrac * height - ftc : ftc - (lockLo + prof.bufferFrac * height);
        if (room > 0 && preChopOk) {
          const maxForRr = Math.max(0.0, (room - feeComp) / rr);
          if (slDist > maxForRr) slDist = maxForRr;
          const slOk = slDist >= minSl && slDist <= prof.maxSlFrac * height;
          const tpDist = rr * slDist + feeComp;
          const tpOk = tpDist + 1e-12 >= minTpCost;
          const tpBoxOk = tpDist / height <= prof.maxTpBoxFrac + 1e-12;
          const boxPctOk = height / ftc >= prof.minBoxPct;
          const nearOk =
            armSide === 1
              ? ftc - lockLo <= prof.entryMaxPct * height
              : lockHi - ftc <= prof.entryMaxPct * height;
          if (slOk && tpOk && tpBoxOk && boxPctOk && nearOk && slDist > 0) {
            void op;
            arm = {
              dir: armSide,
              ftc,
              sl: armSide === 1 ? ftc - slDist : ftc + slDist,
              tp: armSide === 1 ? ftc + tpDist : ftc - tpDist,
              atr: cAtr,
              age: 0,
              ftcWait: prof.ftcWait,
              armedBarIndex: i,
              armedBarTime: ctx.time[i]!,
              reason: `halcyon-aegis coil limit (${tf})`,
              rules: {
                cancelOnTp: true,
                slInvalidationMode: "close",
                slBeforeTag: false,
                ttlInclusive: true,
              },
            };
          }
        }
      }
    }
  }

  return finalizeHalcyonResult("halcyon-aegis", ctx, signals, arm);
}

export function runHalcyonOrion(
  bars: Bar[],
  tf: Timeframe,
  htfBars?: Bar[],
  _htf2Bars?: Bar[],
  htfMap?: HtfMap,
): EngineResult {
  const rr = 2.0;
  const slAtrMult = 0.14;
  const limitOffAtr = 0.0;
  const feeBps = 4.0;
  const spreadBps = 2.0;
  const spreadFrac = spreadBps / 10000.0;
  const rtCostFrac = (2.0 * feeBps + spreadBps) / 10000.0;

  const prof = getHalcyonProfile(tf, rr);
  const ctx = prepareHalcyonContext(bars, tf, prof, htfBars, htfMap);
  const signals: Signal[] = [];

  let prevLocked = false;
  let loTouches = 0;
  let hiTouches = 0;
  let leftLo = false;
  let leftHi = false;
  let lastFill = -9999;
  let arm: HalcyonArm | null = null;

  for (let i = 0; i < ctx.n; i++) {
    const locked = ctx.locked[i]!;
    const lockHi = ctx.lockHi[i]!;
    const lockLo = ctx.lockLo[i]!;
    const justLocked = locked && !prevLocked;
    prevLocked = locked;

    const hi = ctx.high[i]!;
    const lo = ctx.low[i]!;
    const c = ctx.close[i]!;
    const rng = Math.max(hi - lo, 1e-10);
    const closeLocL = (c - lo) / rng;
    const closeLocS = (hi - c) / rng;
    const vs = ctx.volSma[i]!;
    const volOk = prof.volMax >= 8.5 || !Number.isFinite(vs) || vs <= 0 || ctx.volume[i]! <= prof.volMax * vs;

    if (justLocked) {
      loTouches = 1;
      hiTouches = 1;
      const ht0 = lockHi - lockLo;
      leftLo = c >= lockLo + prof.awayPct * ht0;
      leftHi = c <= lockHi - prof.awayPct * ht0;
      arm = null;
    }
    if (!locked) {
      arm = null;
      loTouches = 0;
      hiTouches = 0;
      leftLo = false;
      leftHi = false;
      continue;
    }

    const height = lockHi - lockLo;
    const cAtr = ctx.catr[i]!;
    const adxV = ctx.adx[i]!;
    const chp = ctx.chop[i]!;

    // Check pending Limit Order fill / expiration
    if (!justLocked && arm) {
      arm.age += 1;
      const tagged = arm.dir === 1 ? lo <= arm.ftc : hi >= arm.ftc;
      if (arm.age > arm.ftcWait) {
        arm = null;
      } else if (tagged) {
        if (i - lastFill >= prof.cooldownBars) {
          signals.push(makeFillSignal("halcyon-orion", arm, i, ctx.time[i]!));
          lastFill = i;
          if (arm.dir === 1) leftLo = false;
          else leftHi = false;
        }
        arm = null;
      }
    }

    // Arm new limit order
    if (!justLocked && !arm && i - lastFill >= prof.cooldownBars && Number.isFinite(cAtr) && cAtr > 0 && height > 0) {
      const nearLo = lo <= lockLo + prof.edgePct * height;
      const nearHi = hi >= lockHi - prof.edgePct * height;
      const pokeLo = lo < lockLo;
      const pokeHi = hi > lockHi;
      const pokeOkLo = pokeLo ? lockLo - lo <= prof.maxPokeAtr * cAtr : true;
      const pokeOkHi = pokeHi ? hi - lockHi <= prof.maxPokeAtr * cAtr : true;
      if (nearLo) loTouches += 1;
      else if (c >= lockLo + prof.awayPct * height) leftLo = true;
      if (nearHi) hiTouches += 1;
      else if (c <= lockHi - prof.awayPct * height) leftHi = true;

      const reqArmLoc = 0.52;
      const preArmChopOk = !Number.isFinite(chp) || chp >= Math.max(prof.chopMin, prof.fillChopMin);
      const adxPrev2 = i >= 2 ? ctx.adx[i - 2]! : NaN;
      const preArmAdxOk =
        !Number.isFinite(adxV) ||
        (adxV < prof.adxKill - 1.5 && !(adxV > 25.0 && Number.isFinite(adxPrev2) && adxV > adxPrev2 + 2.0));

      let goL =
        leftLo &&
        nearLo &&
        pokeOkLo &&
        volOk &&
        loTouches >= 2 &&
        c >= lockLo &&
        c - lockLo <= prof.entryMaxPct * height &&
        closeLocL >= reqArmLoc &&
        preArmChopOk &&
        preArmAdxOk;
      let goS =
        leftHi &&
        nearHi &&
        pokeOkHi &&
        volOk &&
        hiTouches >= 2 &&
        c <= lockHi &&
        lockHi - c <= prof.entryMaxPct * height &&
        closeLocS >= reqArmLoc &&
        preArmChopOk &&
        preArmAdxOk;
      if (goL && goS) {
        if (c - lockLo <= lockHi - c) goS = false;
        else goL = false;
      }
      const armSide: 0 | 1 | -1 = goL ? 1 : goS ? -1 : 0;
      if (armSide !== 0) {
        const rawFtc = armSide === 1 ? Math.min(lo, lockLo) : Math.max(hi, lockHi);
        const ftc =
          armSide === 1 ? Math.min(rawFtc + limitOffAtr * cAtr, c) : Math.max(rawFtc - limitOffAtr * cAtr, c);

        const spreadPad = prof.isLtf ? spreadFrac * ftc : 0.0;
        const costPx = prof.isLtf ? rtCostFrac * ftc : 0.0;
        const minSl = prof.isLtf ? Math.max(prof.minStopPct, rtCostFrac * 2.5) * ftc : prof.minStopPct * ftc;
        const minNetTp = prof.isLtf ? Math.max(prof.minTpPct, rtCostFrac * 3.0) * ftc : prof.minTpPct * ftc;

        let slDist = Math.max(slAtrMult * cAtr + spreadPad, minSl);
        slDist = Math.max(slDist, minNetTp / rr);
        const room = armSide === 1 ? lockHi - prof.bufferFrac * height - ftc : ftc - (lockLo + prof.bufferFrac * height);
        if (room > costPx) {
          const maxForRr = (room - costPx) / rr;
          if (slDist > maxForRr) slDist = maxForRr;
          const tpDist = rr * slDist + costPx;
          const netTpDist = tpDist - rtCostFrac * ftc;
          const slOk = slDist >= minSl && slDist <= prof.maxSlFrac * height;
          const nearOk =
            armSide === 1 ? ftc - lockLo <= prof.entryMaxPct * height : lockHi - ftc <= prof.entryMaxPct * height;
          const tpOk =
            tpDist <= room + 1e-10 &&
            tpDist / ftc + 1e-12 >= prof.minTpPct &&
            (!prof.isLtf || netTpDist >= minNetTp - 1e-10);
          const tpBoxOk = tpDist / height <= prof.maxTpBoxFrac + 1e-12;
          const boxPctOk = height / ftc >= prof.minBoxPct;

          if (slOk && nearOk && tpOk && tpBoxOk && boxPctOk && slDist > 0) {
            arm = {
              dir: armSide,
              ftc,
              sl: armSide === 1 ? ftc - slDist : ftc + slDist,
              tp: armSide === 1 ? ftc + tpDist : ftc - tpDist,
              atr: cAtr,
              age: 0,
              ftcWait: prof.ftcWait,
              armedBarIndex: i,
              armedBarTime: ctx.time[i]!,
              reason: `halcyon-orion coil limit (${tf})`,
              rules: {
                maxHoldBars: prof.maxHold,
                slInvalidationMode: "close",
                slBeforeTag: false,
                ttlInclusive: true,
              },
            };
          }
        }
      }
    }
  }

  return finalizeHalcyonResult("halcyon-orion", ctx, signals, arm);
}

export function runHalcyonVesper(
  bars: Bar[],
  tf: Timeframe,
  htfBars?: Bar[],
  _htf2Bars?: Bar[],
  htfMap?: HtfMap,
): EngineResult {
  const rr = 1.5;
  const slAtrMult = 0.14;
  const limitOffsetPct = 0.0;
  const entryFeeBps = 2.0;
  const exitFeeBps = 5.0;
  const spreadBps = 4.0;
  const minCostMult = 3.0;
  const minNetRR = 0.95;
  const maxCostSharePct = 35.0;
  const totalCostPct = (entryFeeBps + exitFeeBps + spreadBps) / 10000.0;
  const spreadFrac = spreadBps / 10000.0;

  const prof = getHalcyonProfile(tf, rr);
  const ctx = prepareHalcyonContext(bars, tf, prof, htfBars, htfMap);
  const signals: Signal[] = [];

  let prevLocked = false;
  let loTouches = 0;
  let hiTouches = 0;
  let leftLo = false;
  let leftHi = false;
  let lastFill = -9999;
  let arm: HalcyonArm | null = null;

  for (let i = 0; i < ctx.n; i++) {
    const locked = ctx.locked[i]!;
    const lockHi = ctx.lockHi[i]!;
    const lockLo = ctx.lockLo[i]!;
    const justLocked = locked && !prevLocked;
    prevLocked = locked;

    const hi = ctx.high[i]!;
    const lo = ctx.low[i]!;
    const c = ctx.close[i]!;
    const op = ctx.open[i]!;
    const rng = Math.max(hi - lo, 1e-10);
    const closeLocL = (c - lo) / rng;
    const closeLocS = (hi - c) / rng;
    const bodyFrac = Math.abs(c - op) / rng;
    const vs = ctx.volSma[i]!;
    const volOk = prof.volMax >= 8.5 || !Number.isFinite(vs) || vs <= 0 || ctx.volume[i]! <= prof.volMax * vs;

    if (justLocked) {
      loTouches = 1;
      hiTouches = 1;
      const ht0 = lockHi - lockLo;
      leftLo = c >= lockLo + prof.awayPct * ht0;
      leftHi = c <= lockHi - prof.awayPct * ht0;
      arm = null;
    }
    if (!locked) {
      arm = null;
      loTouches = 0;
      hiTouches = 0;
      leftLo = false;
      leftHi = false;
      continue;
    }

    const height = lockHi - lockLo;
    const cAtr = ctx.catr[i]!;
    const chp = ctx.chop[i]!;

    // Pending limit monitoring
    if (!justLocked && arm) {
      arm.age += 1;
      const tagged = arm.dir === 1 ? lo <= arm.ftc : hi >= arm.ftc;
      const slHitSameBar = arm.dir === 1 ? lo <= arm.sl : hi >= arm.sl;
      const invalidated = arm.dir === 1 ? c < arm.sl : c > arm.sl;

      if (arm.age > arm.ftcWait) {
        arm = null;
      } else if (tagged) {
        if (!slHitSameBar && i - lastFill >= prof.cooldownBars) {
          signals.push(makeFillSignal("halcyon-vesper", arm, i, ctx.time[i]!));
          lastFill = i;
          if (arm.dir === 1) leftLo = false;
          else leftHi = false;
        }
        arm = null;
      } else if (invalidated) {
        arm = null;
      }
    }

    // Arming next Limit Order (FTC Arm mode + LTF Cost Shield)
    if (!justLocked && !arm && i - lastFill >= prof.cooldownBars && Number.isFinite(cAtr) && cAtr > 0 && height > 0) {
      const nearLo = lo <= lockLo + prof.edgePct * height;
      const nearHi = hi >= lockHi - prof.edgePct * height;
      const pokeLo = lo < lockLo;
      const pokeHi = hi > lockHi;
      const pokeOkLo = pokeLo ? lockLo - lo <= prof.maxPokeAtr * cAtr : true;
      const pokeOkHi = pokeHi ? hi - lockHi <= prof.maxPokeAtr * cAtr : true;
      if (nearLo) loTouches += 1;
      else if (c >= lockLo + prof.awayPct * height) leftLo = true;
      if (nearHi) hiTouches += 1;
      else if (c <= lockHi - prof.awayPct * height) leftHi = true;

      const armChopOk = !Number.isFinite(chp) || chp >= prof.fillChopMin;
      const armBodyOk = bodyFrac >= Math.min(prof.fillMinBody, 0.2);
      let goL =
        leftLo &&
        nearLo &&
        pokeOkLo &&
        volOk &&
        loTouches >= 2 &&
        c >= lockLo &&
        c - lockLo <= prof.entryMaxPct * height &&
        closeLocL >= 0.45 &&
        armChopOk &&
        armBodyOk;
      let goS =
        leftHi &&
        nearHi &&
        pokeOkHi &&
        volOk &&
        hiTouches >= 2 &&
        c <= lockHi &&
        lockHi - c <= prof.entryMaxPct * height &&
        closeLocS >= 0.45 &&
        armChopOk &&
        armBodyOk;
      if (goL && goS) {
        if (c - lockLo <= lockHi - c) goS = false;
        else goL = false;
      }
      const armSide: 0 | 1 | -1 = goL ? 1 : goS ? -1 : 0;
      if (armSide !== 0) {
        const baseFtc = armSide === 1 ? Math.min(lo, lockLo) : Math.max(hi, lockHi);
        const ftc = armSide === 1 ? baseFtc + limitOffsetPct * height : baseFtc - limitOffsetPct * height;
        const minSlBase = prof.minStopPct * ftc;
        const costFloorSl = (prof.isLtf ? totalCostPct * minCostMult : totalCostPct * 2.0) * ftc;
        const effMinSl = Math.max(minSlBase, costFloorSl);
        const spreadPad = prof.isLtf ? spreadFrac * ftc : spreadFrac * 0.5 * ftc;
        let slDist = Math.max(slAtrMult * cAtr + spreadPad, effMinSl);
        slDist = Math.max(slDist, (prof.minTpPct * ftc) / rr);
        const room = armSide === 1 ? lockHi - prof.bufferFrac * height - ftc : ftc - (lockLo + prof.bufferFrac * height);
        const tpAdd = totalCostPct * ftc;
        const effMaxSlFrac =
          totalCostPct > 0 && prof.isLtf ? Math.min(prof.maxTpBoxFrac / rr, Math.max(prof.maxSlFrac, 0.24)) : prof.maxSlFrac;
        if (room > tpAdd) {
          const maxForRr = (room - tpAdd) / rr;
          if (slDist > maxForRr) slDist = maxForRr;
          const slOk = slDist >= effMinSl - 1e-9 && slDist <= effMaxSlFrac * height + 1e-9;
          const tpDist = rr * slDist + tpAdd;
          const tpCand = armSide === 1 ? ftc + tpDist : ftc - tpDist;
          const fit =
            armSide === 1 ? tpCand <= lockHi - prof.bufferFrac * height + 1e-12 : tpCand >= lockLo + prof.bufferFrac * height - 1e-12;
          const near =
            armSide === 1
              ? ftc - lockLo <= prof.entryMaxPct * height + 1e-9
              : lockHi - ftc <= prof.entryMaxPct * height + 1e-9;
          const tpOk = tpDist / ftc + 1e-12 >= prof.minTpPct;
          const tpBoxOk = tpDist / height <= prof.maxTpBoxFrac + 1e-12;
          const boxPctOk = height / ftc >= prof.minBoxPct;
          const slPct = slDist / ftc;
          const tpPct = tpDist / ftc;
          const netTpPct = tpPct - totalCostPct;
          const netSlPct = slPct + totalCostPct;
          const netRR = netSlPct > 0 ? netTpPct / netSlPct : 0.0;
          const costShare = tpPct > 0 ? (totalCostPct / tpPct) * 100.0 : 100.0;
          const costOk =
            totalCostPct <= 0 ||
            (netTpPct > 0 && netRR >= minNetRR - 1e-9 && costShare <= maxCostSharePct + 1e-9);

          if (slOk && fit && near && tpOk && tpBoxOk && boxPctOk && costOk && slDist > 0) {
            arm = {
              dir: armSide,
              ftc,
              sl: armSide === 1 ? ftc - slDist : ftc + slDist,
              tp: tpCand,
              atr: cAtr,
              age: 0,
              ftcWait: prof.ftcWait,
              armedBarIndex: i,
              armedBarTime: ctx.time[i]!,
              reason: `halcyon-vesper coil limit (${tf})`,
              rules: {
                maxHoldBars: prof.maxHold,
                slInvalidationMode: "close",
                slBeforeTag: false,
                sameBarSlReject: true,
                ttlInclusive: true,
              },
            };
          }
        }
      }
    }
  }

  return finalizeHalcyonResult("halcyon-vesper", ctx, signals, arm);
}
