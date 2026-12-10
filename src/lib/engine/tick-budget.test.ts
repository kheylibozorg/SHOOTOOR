import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  MIN_SCAN_BUDGET_MS,
  SCAN_MIN_REMAINING_MS,
  TAIL_RESERVE_LOCAL_MS,
  TAIL_RESERVE_SERVERLESS_MS,
  canLaunchScanWorker,
  canStartChartScan,
  computePreScanDeadline,
  computeScanDeadline,
  remainingTimeoutMs,
  shouldReuseDbUniverse,
  splitQueueKlineKeys,
} from "./tick-budget.ts";

describe("tick-budget deadlines and chart scan guards", () => {
  it("caps pre-scan and reserves scan + tail budget on local 45s budget", () => {
    const t0 = 1_000_000;
    const totalBudgetMs = 45_000;
    const scanDeadline = computeScanDeadline({ t0, totalBudgetMs });
    const preDeadline = computePreScanDeadline({
      t0,
      totalBudgetMs,
      hasDueTfs: true,
    });
    assert.equal(scanDeadline, t0 + totalBudgetMs - TAIL_RESERVE_LOCAL_MS);
    assert.equal(preDeadline, t0 + 8_000);
    assert.ok(scanDeadline - preDeadline >= MIN_SCAN_BUDGET_MS);
    assert.equal(
      canStartChartScan({ now: preDeadline, deadline: scanDeadline, hasDueTfs: true }),
      true,
    );
  });

  it("reserves 4s chart scan and 2s post-scan tail on 8s serverless VERCEL budget", () => {
    const t0 = 1_000_000;
    const totalBudgetMs = 8_000;
    const scanDeadline = computeScanDeadline({ t0, totalBudgetMs });
    const preDeadline = computePreScanDeadline({
      t0,
      totalBudgetMs,
      hasDueTfs: true,
    });
    assert.equal(scanDeadline, t0 + totalBudgetMs - TAIL_RESERVE_SERVERLESS_MS);
    assert.equal(preDeadline, t0 + 2_000);
    assert.equal(scanDeadline - preDeadline, 4_000);
    assert.equal(canStartChartScan({ now: preDeadline, deadline: scanDeadline, hasDueTfs: true }), true);
    assert.equal(
      canStartChartScan({ now: scanDeadline - SCAN_MIN_REMAINING_MS, deadline: scanDeadline, hasDueTfs: true }),
      false,
    );
    assert.equal(canStartChartScan({ now: t0 + 1_000, deadline: scanDeadline, hasDueTfs: false }), false);
    assert.equal(computePreScanDeadline({ t0, totalBudgetMs, hasDueTfs: false }), scanDeadline);
  });

  it("clamps remainingTimeoutMs strictly inside the active deadline", () => {
    const deadline = 10_000;
    assert.equal(remainingTimeoutMs({ now: 2_000, deadline, maxMs: 2_500, minGuardMs: 80 }), 2_500);
    assert.equal(remainingTimeoutMs({ now: 9_200, deadline, maxMs: 2_500, minGuardMs: 80 }), 720);
    assert.equal(remainingTimeoutMs({ now: 9_920, deadline, maxMs: 2_500, minGuardMs: 80 }), 0);
    assert.equal(remainingTimeoutMs({ now: 11_000, deadline, maxMs: 2_500 }), 0);
  });

  it("always allows the first coin worker and halts subsequent workers past guard", () => {
    const deadline = 10_000;
    assert.equal(canLaunchScanWorker({ tried: 0, now: 9_800, deadline }), true);
    assert.equal(canLaunchScanWorker({ tried: 1, now: 9_200, deadline, guardMs: 450 }), true);
    assert.equal(canLaunchScanWorker({ tried: 1, now: 9_550, deadline, guardMs: 450 }), false);
    assert.equal(canLaunchScanWorker({ tried: 4, now: 9_600, deadline, guardMs: 450 }), false);
  });

  it("splits pending order keys ahead of deduplicated watch keys", () => {
    const { pendingKeys, watchKeys } = splitQueueKlineKeys({
      pendingOrders: [{ symbol: "BTCUSDT", timeframe: "15m", indicator: "ketex" }],
      watchOrders: [
        { symbol: "BTCUSDT", timeframe: "15m", indicator: "ketex" },
        { symbol: "ETHUSDT", timeframe: "5m", indicator: "APEX_1R" },
      ],
    });
    assert.ok(pendingKeys.includes("BTCUSDT|15m"));
    assert.ok(pendingKeys.includes("BTCUSDT|1h"));
    assert.ok(pendingKeys.includes("BTCUSDT|4h"));
    assert.equal(watchKeys.some((k) => k.startsWith("BTCUSDT|")), false);
    assert.ok(watchKeys.includes("ETHUSDT|5m"));
  });

  it("reuses fresh matching-book DB universe and rejects stale, mismatched, or fallback sets", () => {
    const now = 10_000_000;
    assert.equal(
      shouldReuseDbUniverse({
        force: false,
        storedVenue: "aster",
        bookVenue: "aster",
        rowCount: 120,
        isFallback: false,
        latestUpdatedAtMs: now - 60_000,
        nowMs: now,
        ttlMs: 1_800_000,
      }),
      true,
    );
    assert.equal(
      shouldReuseDbUniverse({
        force: false,
        storedVenue: "hyperliquid",
        bookVenue: "aster",
        rowCount: 120,
        isFallback: false,
        latestUpdatedAtMs: now - 60_000,
        nowMs: now,
        ttlMs: 1_800_000,
      }),
      false,
    );
    assert.equal(
      shouldReuseDbUniverse({
        force: false,
        storedVenue: "aster",
        bookVenue: "aster",
        rowCount: 10,
        isFallback: true,
        latestUpdatedAtMs: now - 60_000,
        nowMs: now,
        ttlMs: 1_800_000,
      }),
      false,
    );
  });
});
