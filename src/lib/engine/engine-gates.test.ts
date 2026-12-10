import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clearTfSideForSide,
  countArmed,
  countSidesArmed,
  isEngineOn,
  isSideOn,
  parseEngineGates,
  parseMarginMode,
  parseSideGates,
  parseTfSideGates,
  scanNames,
  serializeEngineGates,
  setAllEngines,
  setAllSides,
  setEngineCol,
  setEngineGate,
  setEngineRow,
  setSideGate,
  setTfSideGate,
} from "./engine-gates.ts";
import { SCAN_RULE } from "./types.ts";

describe("engine gates", () => {
  it("empty / missing means every engine stays on", () => {
    assert.deepEqual(parseEngineGates(null), {});
    assert.deepEqual(parseEngineGates(""), {});
    assert.deepEqual(parseEngineGates("{}"), {});
    assert.equal(isEngineOn({}, "APEX_1R", "5m"), true);
    assert.deepEqual(scanNames("15m", {}), SCAN_RULE["15m"]);
    assert.equal(countArmed({}).on, 40);
  });

  it("mutes one indicator on one timeframe and keeps SCAN_RULE order", () => {
    const gates = setEngineGate({}, "APEX_2R", "15m", false);
    assert.equal(isEngineOn(gates, "APEX_2R", "15m"), false);
    assert.equal(isEngineOn(gates, "APEX_2R", "5m"), true);
    assert.equal(isEngineOn(gates, "APEX_1R", "15m"), true);
    const names = scanNames("15m", gates);
    assert.equal(names.includes("APEX_2R"), false);
    assert.deepEqual(names, SCAN_RULE["15m"].filter((n) => n !== "APEX_2R"));
  });

  it("row / column / all-off mute without inventing unknown keys", () => {
    const row = setEngineRow({}, "halcyon-aegis", false);
    for (const tf of ["5m", "15m", "1h", "4h"] as const) {
      assert.equal(isEngineOn(row, "halcyon-aegis", tf), false);
      assert.equal(isEngineOn(row, "APEX_1R", tf), true);
    }
    const col = setEngineCol({}, "4h", false);
    assert.equal(isEngineOn(col, "ketex", "4h"), false);
    assert.equal(isEngineOn(col, "ketex", "1h"), true);
    const off = setAllEngines(false);
    assert.equal(countArmed(off).on, 0);
    assert.deepEqual(scanNames("5m", off), []);
  });

  it("round-trips compact JSON and ignores junk keys", () => {
    const gates = setEngineGate(setEngineGate({}, "halcyon-orion", "1h", false), "T 1.2", "5m", false);
    const raw = serializeEngineGates(gates);
    assert.equal(raw.includes("true"), false);
    const again = parseEngineGates(raw);
    assert.equal(isEngineOn(again, "halcyon-orion", "1h"), false);
    assert.equal(isEngineOn(again, "T 1.2", "5m"), false);
    assert.equal(isEngineOn(again, "T 1.2", "15m"), true);
    const junk = parseEngineGates('{"NOPE":{"5m":false},"APEX_1R":{"9m":false,"5m":"off","15m":false}}');
    assert.equal(isEngineOn(junk, "APEX_1R", "5m"), true);
    assert.equal(isEngineOn(junk, "APEX_1R", "15m"), false);
  });

  it("empty sides means every long and short stays on", () => {
    assert.deepEqual(parseSideGates(null), {});
    assert.deepEqual(parseSideGates("{}"), {});
    assert.equal(isSideOn({}, "APEX_1R", "long"), true);
    assert.equal(isSideOn({}, "APEX_1R", "short"), true);
    assert.equal(countSidesArmed({}).longOn, 10);
    assert.equal(countSidesArmed({}).shortOn, 10);
  });

  it("mutes one engine short without touching its long or other engines", () => {
    const sides = setSideGate({}, "APEX_2R", "short", false);
    assert.equal(isSideOn(sides, "APEX_2R", "short"), false);
    assert.equal(isSideOn(sides, "APEX_2R", "long"), true);
    assert.equal(isSideOn(sides, "APEX_1R", "short"), true);
  });

  it("all-long / all-short bulk mute keeps the other side", () => {
    const noShort = setAllSides({}, "short", false);
    assert.equal(countSidesArmed(noShort).shortOn, 0);
    assert.equal(countSidesArmed(noShort).longOn, 10);
    assert.equal(isSideOn(noShort, "ketex", "short"), false);
    assert.equal(isSideOn(noShort, "ketex", "long"), true);
    const noLong = setAllSides(noShort, "long", false);
    assert.equal(countSidesArmed(noLong).longOn, 0);
    const back = setAllSides(noLong, "short", true);
    assert.equal(isSideOn(back, "SHETEX", "short"), true);
    assert.equal(isSideOn(back, "SHETEX", "long"), false);
  });

  it("round-trips sides next to timeframe mutes and ignores junk", () => {
    const gates = setEngineGate({}, "halcyon-vesper", "5m", false);
    const sides = setSideGate({}, "T1", "long", false);
    const raw = serializeEngineGates(gates, sides);
    assert.equal(raw.includes("true"), false);
    assert.equal(parseEngineGates(raw)["halcyon-vesper"]?.["5m"], false);
    assert.equal(isSideOn(parseSideGates(raw), "T1", "long"), false);
    assert.equal(isSideOn(parseSideGates(raw), "T1", "short"), true);
    assert.equal(isEngineOn(parseEngineGates(raw), "T1", "5m"), true);
    const junk = parseSideGates('{"_sides":{"NOPE":{"long":false},"APEX_1R":{"long":false,"mid":false,"short":"off"}}}');
    assert.equal(isSideOn(junk, "APEX_1R", "long"), false);
    assert.equal(isSideOn(junk, "APEX_1R", "short"), true);
    assert.equal(isSideOn(junk, "NOPE", "long"), true);
  });

  it("mutes a single timeframe side for one engine without muting other timeframes or the other side", () => {
    const tfSides = setTfSideGate({}, "APEX_1R", "15m", "short", false);
    assert.equal(isSideOn({}, "APEX_1R", "short", "15m", tfSides), false);
    assert.equal(isSideOn({}, "APEX_1R", "long", "15m", tfSides), true);
    assert.equal(isSideOn({}, "APEX_1R", "short", "5m", tfSides), true);
    assert.equal(isSideOn({}, "APEX_1R", "short", "1h", tfSides), true);
    assert.equal(isSideOn({}, "APEX_2R", "short", "15m", tfSides), true);

    const engineSides = setSideGate({}, "APEX_2R", "long", false);
    assert.equal(isSideOn(engineSides, "APEX_2R", "long", "15m", tfSides), false);
    assert.equal(isSideOn(engineSides, "APEX_2R", "short", "15m", tfSides), true);

    const cleared = clearTfSideForSide(tfSides, "short", "APEX_1R");
    assert.equal(isSideOn({}, "APEX_1R", "short", "15m", cleared), true);
  });

  it("round-trips per-timeframe sides in compact JSON and ignores invalid entries", () => {
    const gates = setEngineGate({}, "halcyon-aegis", "4h", false);
    const sides = setSideGate({}, "T 1.2", "long", false);
    const tfSides = setTfSideGate(setTfSideGate({}, "APEX_1R5", "15m", "short", false), "ketex", "1h", "long", false);
    const raw = serializeEngineGates(gates, sides, tfSides);
    assert.equal(raw.includes("true"), false);

    const parsedGates = parseEngineGates(raw);
    const parsedSides = parseSideGates(raw);
    const parsedTfSides = parseTfSideGates(raw);

    assert.equal(isEngineOn(parsedGates, "halcyon-aegis", "4h"), false);
    assert.equal(isEngineOn(parsedGates, "APEX_1R5", "15m"), true);
    assert.equal(isSideOn(parsedSides, "T 1.2", "long", "15m", parsedTfSides), false);
    assert.equal(isSideOn(parsedSides, "APEX_1R5", "short", "15m", parsedTfSides), false);
    assert.equal(isSideOn(parsedSides, "APEX_1R5", "long", "15m", parsedTfSides), true);
    assert.equal(isSideOn(parsedSides, "APEX_1R5", "short", "5m", parsedTfSides), true);
    assert.equal(isSideOn(parsedSides, "ketex", "long", "1h", parsedTfSides), false);

    const junk = parseTfSideGates(
      '{"_tfSides":{"NOPE":{"15m":{"short":false}},"APEX_1R":{"9m":{"short":false},"15m":{"short":false,"long":"bad"}}}}',
    );
    assert.equal(isSideOn({}, "APEX_1R", "short", "15m", junk), false);
    assert.equal(isSideOn({}, "APEX_1R", "long", "15m", junk), true);
    assert.equal(isSideOn({}, "NOPE", "short", "15m", junk), true);
  });

  it("parses margin_mode with safe defaults", () => {
    assert.equal(parseMarginMode(null), "cross");
    assert.equal(parseMarginMode("cross"), "cross");
    assert.equal(parseMarginMode("isolated"), "isolated");
    assert.equal(parseMarginMode("weird"), "cross");
  });
});
