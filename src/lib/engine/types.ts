export type Timeframe = "5m" | "15m" | "1h" | "4h";
export type KlineTf = Timeframe | "1d" | "1w";
export type Side = "long" | "short";
export type ApexName = "APEX_1R" | "APEX_1R5" | "APEX_2R";
export type HalcyonName = "halcyon-aegis" | "halcyon-orion" | "halcyon-vesper";
export type TrexName = "ketex" | "SHETEX" | "T 1.2" | "T1";
export type IndicatorName = ApexName | HalcyonName | TrexName;
export type VenueId = "paper" | "hyperliquid" | "lighter" | "aster" | "ourbit";
export type TradeMode = "paper" | "live";
export type SidesFilter = "Both" | "Long" | "Short";

export type Bar = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

export type HtfMap = Partial<Record<KlineTf, Bar[]>>;

export const INDICATOR_LABEL: Record<IndicatorName, string> = {
  APEX_1R: "APEX_1R",
  APEX_1R5: "APEX_1R5",
  APEX_2R: "APEX_2R",
  "halcyon-aegis": "halcyon-aegis",
  "halcyon-orion": "halcyon-orion",
  "halcyon-vesper": "halcyon-vesper",
  ketex: "ketex",
  SHETEX: "SHETEX",
  "T 1.2": "T 1.2",
  T1: "T1",
};

export function indicatorLabel(name: string): string {
  if (name in INDICATOR_LABEL) return INDICATOR_LABEL[name as IndicatorName];
  return name;
}

export function isApexName(name: string): name is ApexName {
  return name === "APEX_1R" || name === "APEX_1R5" || name === "APEX_2R";
}

export function isHalcyonName(name: string): name is HalcyonName {
  return name === "halcyon-aegis" || name === "halcyon-orion" || name === "halcyon-vesper";
}

export function isTrexName(name: string): name is TrexName {
  return name === "ketex" || name === "SHETEX" || name === "T 1.2" || name === "T1";
}

export type NativeExitRules = {
  /** Scaled exit TP1 price if used by an engine. */
  tp1?: number;
  /** Fraction of qty closed at TP1. */
  tp1Frac?: number;
  /** R multiple trigger to move stop to entry + beOffsetR * risk. */
  beAtR?: number;
  /** Offset in R for BE stop placement (e.g. cost/fee buffer). */
  beOffsetR?: number;
  /** Max bars held after fill before time-stop exit. */
  maxHoldBars?: number;
  /** Cancel resting limit if TP is reached before fill. */
  cancelOnTp?: boolean;
  /** Front-run invalidation R multiple if applicable. */
  frontRunR?: number;
  /** Gap-open guard if applicable. */
  openGapGuard?: boolean;
  /** Stateless 1-bar cancel/replace behavior if applicable. */
  replaceEveryBar?: boolean;
  /** Pending limit SL invalidation mode ("wick" = low/high touches SL, "close" = close crosses SL). */
  slInvalidationMode?: "wick" | "close";
  /** Whether SL breach check takes precedence over same-bar limit tag (`true` unless `invalidated and not tagged` or `tagged` before `touchedSl`). */
  slBeforeTag?: boolean;
  /** When `true`, `barsElapsed > ftcWait` expires BEFORE tag check (halcyon); when `false`, `barsElapsed >= ftcWait` expires AFTER tag check. */
  ttlInclusive?: boolean;
  /** Reject fill (and cancel "sl engulfed") if limit tag and wick SL touch occur on the exact same fill bar (halcyon-vesper). */
  sameBarSlReject?: boolean;
  /** Cancel pending limit if EMA84/HTF bias flips against order direction (APEX_1R). */
  cancelOnFlip?: boolean;
};

export type Signal = NativeExitRules & {
  barIndex: number;
  barTime: number;
  indicator: IndicatorName;
  side: Side;
  entry: number;
  sl: number;
  tp: number;
  rr: number;
  atr: number;
  reason: string;
};

export type ArmedSetup = NativeExitRules & {
  indicator: IndicatorName;
  side: Side;
  entry: number;
  sl: number;
  tp: number;
  rr: number;
  atr: number;
  armAge: number;
  ftcWait: number;
  armedBarIndex: number;
  armedBarTime: number;
  reason: string;
};

export type EngineResult = {
  signals: Signal[];
  lastAtr: number;
  lastClose: number;
  lastBias: "LONG" | "SHORT" | "FLAT";
  armed: "LONG" | "SHORT" | null;
  armedSetup?: ArmedSetup | null;
  armedSetups?: ArmedSetup[];
};

export const FEE_BPS = 4;
/** Longest custom ATR length is 264. Signals before this bar are noise. */
export const WARMUP = 266;

export const TF_MS: Record<KlineTf, number> = {
  "5m": 5 * 60 * 1000,
  "15m": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "4h": 4 * 60 * 60 * 1000,
  "1d": 24 * 60 * 60 * 1000,
  "1w": 7 * 24 * 60 * 60 * 1000,
};

/** @deprecated alias — same map as TF_MS */
export const HTF_MS = TF_MS;

/** Pine htfOf() — 4x */
export const HTF_OF: Record<Timeframe, KlineTf> = {
  "5m": "15m",
  "15m": "1h",
  "1h": "4h",
  "4h": "1d",
};

/** Pine htf2Of() — 16x */
export const HTF2_OF: Record<Timeframe, KlineTf> = {
  "5m": "1h",
  "15m": "4h",
  "1h": "1d",
  "4h": "1w",
};

export const APEX_INDICATORS: ApexName[] = ["APEX_1R", "APEX_1R5", "APEX_2R"];
export const HALCYON_INDICATORS: HalcyonName[] = [
  "halcyon-aegis",
  "halcyon-orion",
  "halcyon-vesper",
];
export const TREX_INDICATORS: TrexName[] = ["ketex", "SHETEX", "T 1.2", "T1"];

export const ALL_INDICATORS: IndicatorName[] = [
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
];

export const SCAN_RULE: Record<Timeframe, IndicatorName[]> = {
  "5m": [...ALL_INDICATORS],
  "15m": [...ALL_INDICATORS],
  "1h": [...ALL_INDICATORS],
  "4h": [...ALL_INDICATORS],
};
