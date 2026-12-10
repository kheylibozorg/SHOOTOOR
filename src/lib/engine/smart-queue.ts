import { clampHtfMaxPositions, clampMaxPositions, isHtfTf } from "./fill-gates.ts";
import type { IndicatorName, Side, Timeframe } from "./types.ts";

export const HTF_HOT_ZONE_ATR = 1.25;
export const SWAP_IMPROVEMENT_ATR = 0.2;
const TIE_DIST_EPSILON_ATR = 0.05;

export function clampMaxLimitQueue(raw: unknown): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n <= 0) return 0; // 0 = auto
  return Math.min(40, Math.max(1, n));
}

export function resolveEffectiveQueueCap(opts: {
  safeLimitMode: boolean;
  maxPositions: unknown;
  openCount: number;
  maxLimitQueue: unknown;
}): number {
  const maxPos = clampMaxPositions(opts.maxPositions);
  if (opts.safeLimitMode) {
    return Math.max(0, maxPos - Math.max(0, Math.round(opts.openCount)));
  }
  const custom = clampMaxLimitQueue(opts.maxLimitQueue);
  if (custom > 0) return custom;
  return Math.max(8, maxPos * 2);
}

/**
 * Resolves exact native wait/TTL bars defined by the engine itself.
 * The robot never caps or overrides an engine's native TTL on any timeframe.
 */
export function resolveSmartLimitTtlBars(
  _tf: Timeframe,
  _limitTtlBars: unknown,
  indicatorFtcWait: unknown,
): number {
  const wait = Math.round(Number(indicatorFtcWait));
  if (!Number.isFinite(wait) || wait <= 0) return 8;
  return Math.min(5000, Math.max(1, wait));
}

export function approachDistanceAtr(opts: {
  entry: number;
  currentPrice: number;
  atr: number;
}): number {
  if (!Number.isFinite(opts.entry) || !(opts.entry > 0) || !Number.isFinite(opts.currentPrice) || !(opts.currentPrice > 0)) {
    return 999;
  }
  const dist = Math.abs(opts.entry - opts.currentPrice);
  const atr = Number.isFinite(opts.atr) && opts.atr > 0 ? opts.atr : opts.entry * 0.01;
  if (!(atr > 0)) return 999;
  return Number((dist / atr).toFixed(4));
}

/**
 * All 10 engines emit confirmed limit orders directly — never demote them to bot-watch unless venue slots are full.
 */
export function shouldStageInWatchQueue(_opts: {
  timeframe: Timeframe;
  distanceAtr: number;
}): boolean {
  return false;
}

export type ScoredQueueCandidate = {
  symbol: string;
  coin: string;
  timeframe: Timeframe;
  indicator: IndicatorName;
  side: Side;
  distanceAtr: number;
  rr: number;
};

export type EngineUsageMap = Partial<Record<IndicatorName, number>>;

export type RankQueueOptions = {
  engineUsage?: EngineUsageMap;
};

export function buildEngineUsageMap(opts: {
  openIndicators: string[];
  pendingIndicators: string[];
  recentSignalIndicators?: string[];
}): EngineUsageMap {
  const usage: Record<string, number> = {};
  for (const ind of opts.openIndicators) {
    if (ind) usage[ind] = (usage[ind] ?? 0) + 3;
  }
  for (const ind of opts.pendingIndicators) {
    if (ind) usage[ind] = (usage[ind] ?? 0) + 2;
  }
  if (opts.recentSignalIndicators?.length) {
    const recentCap: Record<string, number> = {};
    for (const ind of opts.recentSignalIndicators) {
      if (!ind) continue;
      const cur = recentCap[ind] ?? 0;
      if (cur >= 4) continue;
      recentCap[ind] = cur + 1;
      usage[ind] = (usage[ind] ?? 0) + 1;
    }
  }
  return usage as EngineUsageMap;
}

const TF_SPEED_RANK: Record<Timeframe, number> = {
  "5m": 0,
  "15m": 1,
  "1h": 2,
  "4h": 3,
};

/**
 * Compares two limit candidates for queue priority (negative = a fills sooner / higher priority).
 * 1. Smaller approach distance in ATR (closer to fill).
 * 2. Faster timeframe (5m < 15m < 1h < 4h).
 * 3. Higher planned R:R.
 */
export function compareQueuePriority(a: ScoredQueueCandidate, b: ScoredQueueCandidate): number {
  const distDiff = a.distanceAtr - b.distanceAtr;
  if (Math.abs(distDiff) > TIE_DIST_EPSILON_ATR) return distDiff;
  const tfDiff = TF_SPEED_RANK[a.timeframe] - TF_SPEED_RANK[b.timeframe];
  if (tfDiff !== 0) return tfDiff;
  return b.rr - a.rr;
}

function compareDistanceFirstWithFairTie(
  a: ScoredQueueCandidate,
  b: ScoredQueueCandidate,
  loadA: number,
  loadB: number,
): number {
  const distDiff = a.distanceAtr - b.distanceAtr;
  if (Math.abs(distDiff) > TIE_DIST_EPSILON_ATR) return distDiff;
  const tfDiff = TF_SPEED_RANK[a.timeframe] - TF_SPEED_RANK[b.timeframe];
  if (tfDiff !== 0) return tfDiff;
  if (loadA !== loadB) return loadA - loadB;
  if (Math.abs(b.rr - a.rr) > 1e-6) return b.rr - a.rr;
  return a.indicator.localeCompare(b.indicator);
}

/**
 * Deduplicates per coin+side and sorts strictly closest-first (`distanceAtr` ascending,
 * then fastest timeframe). No engine quotas or forced round-robin division: whichever engine's
 * signal is closer goes to the exchange queue first, while true identical-distance/TF ties
 * break by lower active/recent engine usage before R:R so one family member doesn't steal every tie.
 */
export function rankQueueCandidates<T extends ScoredQueueCandidate>(items: T[], opts?: RankQueueOptions): T[] {
  if (!items.length) return [];

  const groupsMap = new Map<string, { key: string; items: T[]; minDist: number }>();
  for (const item of items) {
    const key = `${item.coin}:${item.side}`;
    const existing = groupsMap.get(key);
    if (existing) {
      existing.items.push(item);
      if (item.distanceAtr < existing.minDist) existing.minDist = item.distanceAtr;
    } else {
      groupsMap.set(key, { key, items: [item], minDist: item.distanceAtr });
    }
  }

  // Resolve least-contested coin:side groups first so solo coins claim usage deterministically before ties.
  const groups = [...groupsMap.values()].sort((a, b) => {
    if (a.items.length !== b.items.length) return a.items.length - b.items.length;
    if (a.minDist !== b.minDist) return a.minDist - b.minDist;
    return a.key.localeCompare(b.key);
  });

  const usageLoad: Record<string, number> = {};
  if (opts?.engineUsage) {
    for (const [k, v] of Object.entries(opts.engineUsage)) {
      if (typeof v === "number" && Number.isFinite(v) && v > 0) usageLoad[k] = v;
    }
  }

  const winners: T[] = [];
  for (const group of groups) {
    let best = group.items[0]!;
    for (let i = 1; i < group.items.length; i++) {
      const cand = group.items[i]!;
      const cmp = compareDistanceFirstWithFairTie(
        cand,
        best,
        usageLoad[cand.indicator] ?? 0,
        usageLoad[best.indicator] ?? 0,
      );
      if (cmp < 0) best = cand;
    }
    winners.push(best);
    usageLoad[best.indicator] = (usageLoad[best.indicator] ?? 0) + 1;
  }

  const baseUsage: Record<string, number> = {};
  if (opts?.engineUsage) {
    for (const [k, v] of Object.entries(opts.engineUsage)) {
      if (typeof v === "number" && Number.isFinite(v) && v > 0) baseUsage[k] = v;
    }
  }

  return winners.sort((a, b) =>
    compareDistanceFirstWithFairTie(a, b, baseUsage[a.indicator] ?? 0, baseUsage[b.indicator] ?? 0),
  );
}

export type ActivePendingOrderView = {
  id: number;
  symbol: string;
  coin: string;
  side?: Side;
  timeframe: Timeframe;
  indicator?: IndicatorName;
  distanceAtr: number;
};

/**
 * When the active venue queue is full (or margin-reserved / same coin+side is queued farther away),
 * swaps a farther resting order back into bot watch when the incoming order is closer by >= SWAP_IMPROVEMENT_ATR.
 */
export function pickSwapVictim(opts: {
  incoming: ScoredQueueCandidate;
  activePending: ActivePendingOrderView[];
  htfMaxPositions: unknown;
  htfOpenCount: number;
  htfPendingCount: number;
  engineUsage?: EngineUsageMap;
  sameCoinSideOnly?: boolean;
}): ActivePendingOrderView | null {
  if (!opts.activePending.length) return null;

  const htfMax = clampHtfMaxPositions(opts.htfMaxPositions);
  const incomingIsHtf = isHtfTf(opts.incoming.timeframe);
  const htfAtCap = incomingIsHtf && htfMax > 0 && opts.htfOpenCount + opts.htfPendingCount >= htfMax;

  const evictable = opts.activePending.filter((p) => {
    if (opts.sameCoinSideOnly) {
      if (p.coin !== opts.incoming.coin) return false;
      if (p.side && p.side !== opts.incoming.side) return false;
    } else if (htfAtCap && !isHtfTf(p.timeframe)) {
      return false;
    }
    return p.distanceAtr - opts.incoming.distanceAtr >= SWAP_IMPROVEMENT_ATR;
  });
  if (!evictable.length) return null;

  evictable.sort((a, b) => b.distanceAtr - a.distanceAtr);
  return evictable[0] ?? null;
}
