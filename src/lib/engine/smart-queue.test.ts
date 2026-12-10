import assert from "node:assert/strict";
import test from "node:test";
import {
  approachDistanceAtr,
  buildEngineUsageMap,
  clampMaxLimitQueue,
  pickSwapVictim,
  rankQueueCandidates,
  resolveEffectiveQueueCap,
  resolveSmartLimitTtlBars,
  shouldStageInWatchQueue,
} from "./smart-queue.ts";

test("clampMaxLimitQueue supports 0 (auto) and bounds 1..40", () => {
  assert.equal(clampMaxLimitQueue(0), 0);
  assert.equal(clampMaxLimitQueue(-5), 0);
  assert.equal(clampMaxLimitQueue(1), 1);
  assert.equal(clampMaxLimitQueue(12), 12);
  assert.equal(clampMaxLimitQueue(100), 40);
});

test("resolveEffectiveQueueCap honors safeLimitMode vs user maxLimitQueue", () => {
  assert.equal(
    resolveEffectiveQueueCap({ safeLimitMode: true, maxPositions: 4, openCount: 1, maxLimitQueue: 20 }),
    3,
  );
  assert.equal(
    resolveEffectiveQueueCap({ safeLimitMode: false, maxPositions: 4, openCount: 1, maxLimitQueue: 12 }),
    12,
  );
  assert.equal(
    resolveEffectiveQueueCap({ safeLimitMode: false, maxPositions: 6, openCount: 2, maxLimitQueue: 0 }),
    12,
  );
});

test("resolveSmartLimitTtlBars preserves exact engine-native wait bars across all timeframes", () => {
  assert.equal(resolveSmartLimitTtlBars("4h", 0, 8), 8);
  assert.equal(resolveSmartLimitTtlBars("1h", 0, 12), 12);
  assert.equal(resolveSmartLimitTtlBars("15m", 0, 11), 11);
  assert.equal(resolveSmartLimitTtlBars("5m", 0, 300), 300);
  assert.equal(resolveSmartLimitTtlBars("4h", 10, 14), 14);
});

test("shouldStageInWatchQueue lets all 10 engines emit confirmed limits directly", () => {
  assert.equal(shouldStageInWatchQueue({ timeframe: "4h", distanceAtr: 2.1 }), false);
  assert.equal(shouldStageInWatchQueue({ timeframe: "1h", distanceAtr: 1.4 }), false);
  assert.equal(shouldStageInWatchQueue({ timeframe: "5m", distanceAtr: 2.0 }), false);
});

test("approachDistanceAtr normalizes distance to entry", () => {
  assert.equal(approachDistanceAtr({ entry: 100, currentPrice: 101.5, atr: 1.5 }), 1);
  assert.equal(approachDistanceAtr({ entry: 100, currentPrice: 100, atr: 2 }), 0);
});

test("rankQueueCandidates orders closer / faster setups first and deduplicates coin:side", () => {
  const ranked = rankQueueCandidates([
    {
      symbol: "ETHUSDT",
      coin: "ETH",
      timeframe: "1h",
      indicator: "APEX_1R",
      side: "long",
      distanceAtr: 2.4,
      rr: 2.0,
    },
    {
      symbol: "SOLUSDT",
      coin: "SOL",
      timeframe: "5m",
      indicator: "halcyon-aegis",
      side: "short",
      distanceAtr: 0.3,
      rr: 2.0,
    },
    {
      symbol: "BTCUSDT",
      coin: "BTC",
      timeframe: "15m",
      indicator: "APEX_1R",
      side: "long",
      distanceAtr: 0.6,
      rr: 1.0,
    },
    {
      symbol: "BTCUSDT",
      coin: "BTC",
      timeframe: "4h",
      indicator: "T 1.2",
      side: "long",
      distanceAtr: 1.8,
      rr: 1.2,
    },
  ]);

  assert.equal(ranked.length, 3);
  assert.equal(ranked[0]?.coin, "SOL");
  assert.equal(ranked[1]?.coin, "BTC");
  assert.equal(ranked[2]?.coin, "ETH");
});

test("rankQueueCandidates always ranks strictly closest-first without forced equal-count quotas", () => {
  const usage = buildEngineUsageMap({
    openIndicators: ["halcyon-orion", "halcyon-orion", "halcyon-orion"],
    pendingIndicators: ["halcyon-orion"],
    recentSignalIndicators: ["halcyon-orion", "halcyon-orion"],
  });

  // Even when halcyon-orion already has high usage, its closer setups (0.2, 0.3) STILL stay ahead of 1.5..2.5 ATR setups
  const ranked = rankQueueCandidates(
    [
      { symbol: "BTCUSDT", coin: "BTC", timeframe: "5m", indicator: "halcyon-orion", side: "short", distanceAtr: 0.2, rr: 2.2 },
      { symbol: "ETHUSDT", coin: "ETH", timeframe: "5m", indicator: "halcyon-orion", side: "short", distanceAtr: 0.3, rr: 2.2 },
      { symbol: "SOLUSDT", coin: "SOL", timeframe: "15m", indicator: "APEX_1R5", side: "long", distanceAtr: 1.5, rr: 1.5 },
      { symbol: "ADAUSDT", coin: "ADA", timeframe: "1h", indicator: "SHETEX", side: "long", distanceAtr: 2.1, rr: 1.9 },
    ],
    { engineUsage: usage },
  );

  assert.deepEqual(
    ranked.map((r) => r.coin),
    ["BTC", "ETH", "SOL", "ADA"],
  );
});

test("rankQueueCandidates breaks exact distance+TF ties fairly across sibling engines", () => {
  // Five coins where Cover-Pivot siblings share identical entry distance & timeframe
  const candidates = (["BTC", "ETH", "SOL", "ADA", "LINK"] as const).flatMap((coin, idx) => [
    { symbol: `${coin}USDT`, coin, timeframe: "15m" as const, indicator: "ketex" as const, side: "short" as const, distanceAtr: 1.2 + idx * 0.1, rr: 2.3 },
    { symbol: `${coin}USDT`, coin, timeframe: "15m" as const, indicator: "APEX_2R" as const, side: "short" as const, distanceAtr: 1.2 + idx * 0.1, rr: 2.0 },
    { symbol: `${coin}USDT`, coin, timeframe: "15m" as const, indicator: "SHETEX" as const, side: "short" as const, distanceAtr: 1.2 + idx * 0.1, rr: 1.9 },
    { symbol: `${coin}USDT`, coin, timeframe: "15m" as const, indicator: "T 1.2" as const, side: "short" as const, distanceAtr: 1.2 + idx * 0.1, rr: 1.3 },
    { symbol: `${coin}USDT`, coin, timeframe: "15m" as const, indicator: "T1" as const, side: "short" as const, distanceAtr: 1.2 + idx * 0.1, rr: 1.1 },
  ]);

  const ranked = rankQueueCandidates(candidates);
  assert.equal(ranked.length, 5);
  assert.deepEqual(
    ranked.map((r) => r.coin),
    ["BTC", "ETH", "SOL", "ADA", "LINK"],
  );
  // Exact-distance ties share fairly across all 5 sibling engines instead of ketex taking 5/5
  assert.equal(new Set(ranked.map((r) => r.indicator)).size, 5);
});

test("pickSwapVictim evicts farthest active limit when closer setup arrives (>= 0.2 ATR) and respects htfAtCap", () => {
  const victim = pickSwapVictim({
    incoming: {
      symbol: "SOLUSDT",
      coin: "SOL",
      timeframe: "5m",
      indicator: "APEX_1R",
      side: "short",
      distanceAtr: 0.25,
      rr: 1.0,
    },
    activePending: [
      { id: 1, symbol: "BTCUSDT", coin: "BTC", timeframe: "15m", distanceAtr: 2.0 },
      { id: 2, symbol: "ETHUSDT", coin: "ETH", timeframe: "15m", distanceAtr: 0.7 },
      { id: 3, symbol: "AVAXUSDT", coin: "AVAX", timeframe: "1h", distanceAtr: 1.6 },
    ],
    htfMaxPositions: 4,
    htfOpenCount: 0,
    htfPendingCount: 1,
  });
  assert.equal(victim?.id, 1);

  const moderateSwap = pickSwapVictim({
    incoming: {
      symbol: "SOLUSDT",
      coin: "SOL",
      timeframe: "5m",
      indicator: "ketex",
      side: "short",
      distanceAtr: 0.9,
      rr: 2.0,
    },
    activePending: [
      { id: 1, symbol: "BTCUSDT", coin: "BTC", timeframe: "15m", distanceAtr: 1.35 },
    ],
    htfMaxPositions: 4,
    htfOpenCount: 0,
    htfPendingCount: 0,
  });
  assert.equal(moderateSwap?.id, 1);

  const noChurnWhenAlmostEqual = pickSwapVictim({
    incoming: {
      symbol: "SOLUSDT",
      coin: "SOL",
      timeframe: "5m",
      indicator: "ketex",
      side: "short",
      distanceAtr: 1.85,
      rr: 2.0,
    },
    activePending: [
      { id: 1, symbol: "BTCUSDT", coin: "BTC", timeframe: "15m", distanceAtr: 2.0 },
    ],
    htfMaxPositions: 4,
    htfOpenCount: 0,
    htfPendingCount: 0,
  });
  assert.equal(noChurnWhenAlmostEqual, null);

  const sameCoinVictim = pickSwapVictim({
    incoming: {
      symbol: "BTCUSDT",
      coin: "BTC",
      timeframe: "5m",
      indicator: "SHETEX",
      side: "long",
      distanceAtr: 0.15,
      rr: 2.0,
    },
    activePending: [
      { id: 10, symbol: "ETHUSDT", coin: "ETH", side: "long", timeframe: "5m", distanceAtr: 3.0 },
      { id: 11, symbol: "BTCUSDT", coin: "BTC", side: "long", timeframe: "15m", distanceAtr: 1.2 },
    ],
    htfMaxPositions: 4,
    htfOpenCount: 0,
    htfPendingCount: 0,
    sameCoinSideOnly: true,
  });
  assert.equal(sameCoinVictim?.id, 11);
});
