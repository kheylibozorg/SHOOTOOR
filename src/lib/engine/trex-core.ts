import { customAtr, dmi, ema, sma, htfAtIndex } from "./math.ts";
import {
  HTF2_OF,
  HTF_OF,
  TF_MS,
  type ArmedSetup,
  type Bar,
  type HtfMap,
  type IndicatorName,
  type NativeExitRules,
  type Side,
  type Signal,
  type Timeframe,
} from "./types.ts";

export function tfSeconds(tf: Timeframe): number {
  return TF_MS[tf] / 1000;
}

/** Reasonable exchange tick size estimate matching TradingView syminfo.mintick on crypto perps. */
export function estimateMintick(price: number): number {
  if (!Number.isFinite(price) || price <= 0) return 0.01;
  if (price >= 10000) return 0.1;
  if (price >= 100) return 0.01;
  if (price >= 10) return 0.001;
  if (price >= 1) return 0.0001;
  return price * 1e-4;
}

export type TrexMarketData = {
  n: number;
  open: number[];
  high: number[];
  low: number[];
  close: number[];
  volume: number[];
  time: number[];
  catr: number[];
  ema21: number[];
  ema84: number[];
  ema200: number[];
  pdi: number[];
  mdi: number[];
  adx: number[];
  volSma: number[];
  rng: number[];
  body: number[];
  upSh: number[];
  dnSh: number[];
  br: number[];
  isBull: boolean[];
  isBear: boolean[];
  isDoji: boolean[];
  cType: number[];
  htfCloseAt: (i: number) => number;
  htfEma21At: (i: number) => number;
  htfEma50At: (i: number) => number;
  htf2CloseAt: (i: number) => number;
  htf2Ema21At: (i: number) => number;
};

export function prepareTrexMarketData(
  bars: Bar[],
  tf: Timeframe,
  directHtfBars?: Bar[],
  directHtf2Bars?: Bar[],
  htfMap?: HtfMap,
): TrexMarketData {
  const n = bars.length;
  const open = bars.map((b) => b.open);
  const high = bars.map((b) => b.high);
  const low = bars.map((b) => b.low);
  const close = bars.map((b) => b.close);
  const volume = bars.map((b) => b.volume);
  const time = bars.map((b) => b.time);

  const catr = customAtr(high, low, close);
  const ema21 = ema(close, 21);
  const ema84 = ema(close, 84);
  const ema200 = ema(close, 200);
  const { pdi, mdi, adx } = dmi(high, low, close, 14, 14);
  const volSma = sma(volume, 20);

  const rng = new Array<number>(n);
  const body = new Array<number>(n);
  const upSh = new Array<number>(n);
  const dnSh = new Array<number>(n);
  const br = new Array<number>(n);
  const isBull = new Array<boolean>(n);
  const isBear = new Array<boolean>(n);
  const isDoji = new Array<boolean>(n);
  const cType = new Array<number>(n);

  for (let i = 0; i < n; i++) {
    const r = Math.max(high[i]! - low[i]!, 1e-10);
    const b = Math.abs(close[i]! - open[i]!);
    rng[i] = r;
    body[i] = b;
    upSh[i] = high[i]! - Math.max(close[i]!, open[i]!);
    dnSh[i] = Math.min(close[i]!, open[i]!) - low[i]!;
    br[i] = b / r;
    isBull[i] = close[i]! > open[i]!;
    isBear[i] = close[i]! < open[i]!;
    isDoji[i] = !isBull[i]! && !isBear[i]!;
    const a = catr[i]!;
    if (!Number.isFinite(a) || a <= 0) {
      cType[i] = 0;
    } else {
      const ratio = r / a;
      cType[i] = ratio < 0.8 ? 0 : ratio <= 1.2 ? 1 : ratio <= 2.5 ? 2 : 3;
    }
  }

  const htfTf = HTF_OF[tf];
  const htf2Tf = HTF2_OF[tf];
  const htfBars = htfMap?.[htfTf] ?? directHtfBars ?? [];
  const htf2Bars = htfMap?.[htf2Tf] ?? directHtf2Bars ?? [];
  const htfMs = TF_MS[htfTf];
  const htf2Ms = TF_MS[htf2Tf];
  const ltfMs = TF_MS[tf];

  const htfTimes = htfBars.map((b) => b.time);
  const htfCloses = htfBars.map((b) => b.close);
  const htfEma21 = htfCloses.length ? ema(htfCloses, 21) : [];
  const htfEma50 = htfCloses.length ? ema(htfCloses, 50) : [];

  const htf2Times = htf2Bars.map((b) => b.time);
  const htf2Closes = htf2Bars.map((b) => b.close);
  const htf2Ema21 = htf2Closes.length ? ema(htf2Closes, 21) : [];

  const htfIdxCache = new Array<number>(n).fill(-2);
  const htf2IdxCache = new Array<number>(n).fill(-2);

  const getHtfIdx = (i: number) => {
    if (htfIdxCache[i] === -2) {
      htfIdxCache[i] = htfTimes.length ? htfAtIndex(htfTimes, time[i]! + ltfMs, htfMs) : -1;
    }
    return htfIdxCache[i]!;
  };
  const getHtf2Idx = (i: number) => {
    if (htf2IdxCache[i] === -2) {
      htf2IdxCache[i] = htf2Times.length ? htfAtIndex(htf2Times, time[i]! + ltfMs, htf2Ms) : -1;
    }
    return htf2IdxCache[i]!;
  };

  return {
    n,
    open,
    high,
    low,
    close,
    volume,
    time,
    catr,
    ema21,
    ema84,
    ema200,
    pdi,
    mdi,
    adx,
    volSma,
    rng,
    body,
    upSh,
    dnSh,
    br,
    isBull,
    isBear,
    isDoji,
    cType,
    htfCloseAt: (i) => {
      const idx = getHtfIdx(i);
      return idx >= 0 ? htfCloses[idx]! : NaN;
    },
    htfEma21At: (i) => {
      const idx = getHtfIdx(i);
      return idx >= 0 ? htfEma21[idx]! : NaN;
    },
    htfEma50At: (i) => {
      const idx = getHtfIdx(i);
      return idx >= 0 ? htfEma50[idx]! : NaN;
    },
    htf2CloseAt: (i) => {
      const idx = getHtf2Idx(i);
      return idx >= 0 ? htf2Closes[idx]! : NaN;
    },
    htf2Ema21At: (i) => {
      const idx = getHtf2Idx(i);
      return idx >= 0 ? htf2Ema21[idx]! : NaN;
    },
  };
}

export function isMaster(d: TrexMarketData, idx: number, bull: boolean): boolean {
  if (idx < 0 || idx >= d.n) return false;
  if (d.cType[idx] !== 1) return false;
  const dirOk = bull ? d.isBull[idx] || d.isDoji[idx] : d.isBear[idx] || d.isDoji[idx];
  if (!dirOk) return false;
  const r = d.rng[idx]!;
  return d.body[idx]! / r >= 0.8 || d.upSh[idx]! / r >= 0.8 || d.dnSh[idx]! / r >= 0.8;
}

function origLowOff(d: TrexMarketData, i: number, lb: number): number {
  let mn = Infinity;
  let off = 0;
  const maxK = Math.min(lb, i);
  for (let k = 0; k <= maxK; k++) {
    const v = d.low[i - k]!;
    if (v < mn) {
      mn = v;
      off = k;
    }
  }
  return off;
}

function origHighOff(d: TrexMarketData, i: number, lb: number): number {
  let mx = -Infinity;
  let off = 0;
  const maxK = Math.min(lb, i);
  for (let k = 0; k <= maxK; k++) {
    const v = d.high[i - k]!;
    if (v > mx) {
      mx = v;
      off = k;
    }
  }
  return off;
}

function threeMasters(
  d: TrexMarketData,
  i: number,
  origOff: number,
  endOff: number,
  bull: boolean,
): boolean {
  if (origOff <= endOff) return false;
  let count = 0;
  for (let off = endOff; off <= origOff; off++) {
    if (isMaster(d, i - off, bull)) count += 1;
  }
  return count >= 3;
}

function moveOkUp(d: TrexMarketData, i: number, eOff: number, lb: number, minLegAtr: number): boolean {
  const oOff = origLowOff(d, i, lb);
  const idx = i - eOff;
  if (idx < 0 || oOff <= eOff) return false;
  const a = d.catr[idx]!;
  if (!Number.isFinite(a) || a <= 0) return false;
  const leg = d.high[idx]! - d.low[i - oOff]!;
  return leg >= minLegAtr * a || threeMasters(d, i, oOff, eOff, true);
}

function moveOkDn(d: TrexMarketData, i: number, eOff: number, lb: number, minLegAtr: number): boolean {
  const oOff = origHighOff(d, i, lb);
  const idx = i - eOff;
  if (idx < 0 || oOff <= eOff) return false;
  const a = d.catr[idx]!;
  if (!Number.isFinite(a) || a <= 0) return false;
  const leg = d.high[i - oOff]! - d.low[idx]!;
  return leg >= minLegAtr * a || threeMasters(d, i, oOff, eOff, false);
}

export function detectCoverPivots(
  d: TrexMarketData,
  i: number,
  legLookback: number,
  minLegAtr: number,
  coverMax = 2,
  needThird = true,
  useLongbar = true,
): {
  newHighPivot: boolean;
  highExt: number;
  highIn: number;
  highOff: number;
  newLowPivot: boolean;
  lowExt: number;
  lowIn: number;
  lowOff: number;
} {
  const curA = d.catr[i]!;
  if (!Number.isFinite(curA) || curA <= 0) {
    return {
      newHighPivot: false,
      highExt: NaN,
      highIn: NaN,
      highOff: 0,
      newLowPivot: false,
      lowExt: NaN,
      lowIn: NaN,
      lowOff: 0,
    };
  }

  const third = d.rng[i]! / 3.0;
  const lastThirdBear = !needThird || d.close[i]! <= d.low[i]! + third;
  const lastThirdBull = !needThird || d.close[i]! >= d.high[i]! - third;

  const coverHighAt = (eOff: number): [boolean, number, number] => {
    const idx = i - eOff;
    if (idx < 0) return [false, NaN, NaN];
    const ea = d.catr[idx]!;
    if (!Number.isFinite(ea) || ea <= 0) return [false, NaN, NaN];
    const m = isMaster(d, idx, true);
    const lb = useLongbar && d.cType[idx]! >= 2;
    const line = m ? d.low[idx]! : lb ? d.high[idx]! - ea : NaN;
    const ok =
      Number.isFinite(line) &&
      moveOkUp(d, i, eOff, legLookback, minLegAtr) &&
      d.close[i]! < line &&
      lastThirdBear;
    const ext = d.high[idx]!;
    const inn = Math.min(d.open[idx]!, d.close[idx]!);
    return [ok, ext, inn];
  };

  const coverLowAt = (eOff: number): [boolean, number, number] => {
    const idx = i - eOff;
    if (idx < 0) return [false, NaN, NaN];
    const ea = d.catr[idx]!;
    if (!Number.isFinite(ea) || ea <= 0) return [false, NaN, NaN];
    const m = isMaster(d, idx, false);
    const lb = useLongbar && d.cType[idx]! >= 2;
    const line = m ? d.high[idx]! : lb ? d.low[idx]! + ea : NaN;
    const ok =
      Number.isFinite(line) &&
      moveOkDn(d, i, eOff, legLookback, minLegAtr) &&
      d.close[i]! > line &&
      lastThirdBull;
    const ext = d.low[idx]!;
    const inn = Math.max(d.open[idx]!, d.close[idx]!);
    return [ok, ext, inn];
  };

  const [cH1, xH1, iH1] = coverHighAt(1);
  const [cH2, xH2, iH2] = coverHighAt(2);
  const [cL1, xL1, iL1] = coverLowAt(1);
  const [cL2, xL2, iL2] = coverLowAt(2);

  let newHighPivot = cH1 || (coverMax >= 2 && cH2 && !cH1);
  let newLowPivot = cL1 || (coverMax >= 2 && cL2 && !cL1);
  const highExt = cH1 ? xH1 : xH2;
  const highIn = cH1 ? iH1 : iH2;
  const highOff = cH1 ? 1 : 2;
  const lowExt = cL1 ? xL1 : xL2;
  const lowIn = cL1 ? iL1 : iL2;
  const lowOff = cL1 ? 1 : 2;

  if (newHighPivot && newLowPivot) {
    if (highExt - highIn >= lowIn - lowExt) newLowPivot = false;
    else newHighPivot = false;
  }

  return { newHighPivot, highExt, highIn, highOff, newLowPivot, lowExt, lowIn, lowOff };
}

export type PivotStore = {
  resPx: number[];
  resAtr: number[];
  resBar: number[];
  supPx: number[];
  supAtr: number[];
  supBar: number[];
};

export function createPivotStore(): PivotStore {
  return { resPx: [], resAtr: [], resBar: [], supPx: [], supAtr: [], supBar: [] };
}

export function pushPivot(
  pxArr: number[],
  atrArr: number[],
  barArr: number[],
  px: number,
  atrVal: number,
  barIdx: number,
  maxLen = 40,
): void {
  pxArr.push(px);
  atrArr.push(atrVal);
  barArr.push(barIdx);
  if (pxArr.length > maxLen) {
    pxArr.shift();
    atrArr.shift();
    barArr.shift();
  }
}

export function lowestSince(d: TrexMarketData, i: number, look: number): number {
  let mn = d.low[i]!;
  const maxK = Math.min(i, Math.max(0, look));
  for (let k = 0; k <= maxK; k++) {
    if (d.low[i - k]! < mn) mn = d.low[i - k]!;
  }
  return mn;
}

export function highestSince(d: TrexMarketData, i: number, look: number): number {
  let mx = d.high[i]!;
  const maxK = Math.min(i, Math.max(0, look));
  for (let k = 0; k <= maxK; k++) {
    if (d.high[i - k]! > mx) mx = d.high[i - k]!;
  }
  return mx;
}

export function highestCloseSince(d: TrexMarketData, i: number, look: number): number {
  let mx = d.close[i]!;
  const maxK = Math.min(i, Math.max(0, look));
  for (let k = 0; k <= maxK; k++) {
    if (d.close[i - k]! > mx) mx = d.close[i - k]!;
  }
  return mx;
}

export function lowestCloseSince(d: TrexMarketData, i: number, look: number): number {
  let mn = d.close[i]!;
  const maxK = Math.min(i, Math.max(0, look));
  for (let k = 0; k <= maxK; k++) {
    if (d.close[i - k]! < mn) mn = d.close[i - k]!;
  }
  return mn;
}

export function roomR(
  store: PivotStore,
  dir: 1 | -1,
  extreme: number,
  slDist: number,
): number {
  if (slDist <= 0) return 0;
  if (dir === 1) {
    let best = 1e20;
    for (const px of store.resPx) {
      if (px > extreme && px < best) best = px;
    }
    return best < 1e20 ? (best - extreme) / slDist : 99.0;
  }
  let best = -1e20;
  for (const px of store.supPx) {
    if (px < extreme && px > best) best = px;
  }
  return best > -1e20 ? (extreme - best) / slDist : 99.0;
}

export type PendingArm = {
  dir: 1 | -1;
  ftc: number;
  sl: number;
  tp: number;
  atr: number;
  age: number;
  ftcWait: number;
  armedBarIndex: number;
  armedBarTime: number;
  coverOff?: number;
  reason: string;
  rules: NativeExitRules;
  slDist: number;
  costDist?: number;
};

export function toArmedSetup(
  indicator: IndicatorName,
  arm: PendingArm | null,
): ArmedSetup | null {
  if (!arm) return null;
  const risk = Math.abs(arm.ftc - arm.sl);
  const rr = risk > 0 ? Math.abs(arm.tp - arm.ftc) / risk : 0;
  return {
    indicator,
    side: arm.dir === 1 ? "long" : "short",
    entry: arm.ftc,
    sl: arm.sl,
    tp: arm.tp,
    rr,
    atr: arm.atr,
    armAge: arm.age,
    ftcWait: arm.ftcWait,
    armedBarIndex: arm.armedBarIndex,
    armedBarTime: arm.armedBarTime,
    reason: arm.reason,
    ...arm.rules,
  };
}

export function buildFillSignal(
  indicator: IndicatorName,
  arm: PendingArm,
  barIndex: number,
  barTime: number,
): Signal {
  const risk = Math.abs(arm.ftc - arm.sl);
  const rr = risk > 0 ? Math.abs(arm.tp - arm.ftc) / risk : 0;
  return {
    barIndex,
    barTime,
    indicator,
    side: arm.dir === 1 ? "long" : "short",
    entry: arm.ftc,
    sl: arm.sl,
    tp: arm.tp,
    rr,
    atr: arm.atr,
    reason: arm.reason,
    ...arm.rules,
  };
}

export function computeLastBias(d: TrexMarketData): "LONG" | "SHORT" | "FLAT" {
  if (d.n === 0) return "FLAT";
  const last = d.n - 1;
  const e21 = d.ema21[last]!;
  const e84 = d.ema84[last]!;
  const c = d.close[last]!;
  if (Number.isFinite(e21) && Number.isFinite(e84)) {
    if (c >= e84 && e21 >= e84) return "LONG";
    if (c <= e84 && e21 <= e84) return "SHORT";
  }
  return "FLAT";
}
