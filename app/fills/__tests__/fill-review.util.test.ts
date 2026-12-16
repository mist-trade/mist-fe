import {
  alignFillTimeTo1dIso,
  alignFillTimeTo5mBucketIso,
  buildActiveFillPriceLines,
  buildDecisionMarkerCommands,
  buildFillMarkerCommands,
  formatLiToYuan,
  liToYuanNumber,
  mergeReplayDataset,
  resolveFillAlignedBarIso,
} from "../fill-review.util";

describe("fill-review.util", () => {
  it("converts Li integer strings/bigints to Yuan formatted to 3 decimals", () => {
    expect(liToYuanNumber("3851")).toBe(3.851);
    expect(liToYuanNumber(BigInt(3700))).toBe(3.7);
    expect(formatLiToYuan("3851", 3)).toBe("3.851");
    expect(formatLiToYuan("12340", 2)).toBe("12.34");
    expect(formatLiToYuan(null)).toBe("-");
  });

  it("aligns 5m fillTime down to its Asia/Shanghai 5-minute bucket", () => {
    // 09:33:42 CST -> 09:30:00 CST (01:30:00Z)
    expect(alignFillTimeTo5mBucketIso("2026-12-10T01:33:42.000Z")).toBe(
      "2026-12-10T01:30:00.000Z"
    );
    // 13:05:00 CST -> 13:05:00 CST (05:05:00Z)
    expect(alignFillTimeTo5mBucketIso("2026-12-10T05:05:00.000Z")).toBe(
      "2026-12-10T05:05:00.000Z"
    );
    // 14:59:59 CST -> 14:55:00 CST (06:55:00Z)
    expect(alignFillTimeTo5mBucketIso("2026-12-10T06:59:59.000Z")).toBe(
      "2026-12-10T06:55:00.000Z"
    );
  });

  it("aligns 1d fill to Shanghai tradingDay midnight and falls back to right-edge 5m bar if present", () => {
    expect(
      alignFillTimeTo1dIso("2026-12-10", "2026-12-10T02:15:00.000Z")
    ).toBe("2026-12-09T16:00:00.000Z");

    const rightLabeledBars = [{ time: "2026-12-10T01:35:00.000Z" }];
    expect(
      resolveFillAlignedBarIso(
        { tradingDay: "2026-12-10", fillTime: "2026-12-10T01:33:42.000Z" },
        "5m",
        rightLabeledBars
      )
    ).toBe("2026-12-10T01:35:00.000Z");
  });

  it("builds red B / green S markers and entry/defense horizontal price lines", () => {
    const fills = [
      {
        id: "1",
        tradingDay: "2026-12-10",
        fillTime: "2026-12-10T01:33:00.000Z",
        side: "BUY" as const,
        price: 3.851,
        shares: 1000,
        reason: "一买",
        strategyId: "etf-a",
        portfolioId: "default",
        entryAnchors: {
          entryPrice: 3.85,
          defensePrice: 3.695,
          entryLowPrice: null,
          atr0: null,
          originPluginId: "chan",
        },
      },
      {
        id: "2",
        tradingDay: "2026-12-11",
        fillTime: "2026-12-11T06:32:00.000Z",
        side: "SELL" as const,
        price: 3.92,
        shares: 1000,
        reason: "止盈",
        strategyId: "etf-a",
        portfolioId: "default",
        entryAnchors: null,
      },
    ];

    const markers = buildFillMarkerCommands(fills, "1d", []);
    expect(markers[0]).toMatchObject({
      text: "B",
      position: "below",
      color: "#EF4444",
    });
    expect(markers[1]).toMatchObject({
      text: "S",
      position: "above",
      color: "#22C55E",
    });

    const lines = buildActiveFillPriceLines(fills, "1", 3);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({
      price: 3.85,
      title: "入场成本 3.850",
    });
    expect(lines[1]).toMatchObject({
      price: 3.695,
      title: "防守止损 3.695",
    });
  });

  it("converts decisions to gray markers, merges replay missing bars, and builds Diff overlay markers", () => {
    const liveFallback = {
      schemaVersion: 1,
      source: "live" as const,
      securityCode: "510300",
      securityName: "沪深300ETF",
      isEtf: true,
      pricePrecision: 3 as const,
      period: "1d" as const,
      bars: [
        { time: "2026-12-09T16:00:00.000Z", open: 3.8, high: 3.9, low: 3.79, close: 3.85, volume: 1000, amount: 3850 },
      ],
      fills: [],
      decisions: [],
    };
    const replayRaw = {
      schemaVersion: 1,
      source: "replay" as const,
      meta: { securityCode: "510300", isEtf: true, period: "1d" },
      fills: [
        {
          id: "r1",
          tradingDay: "2026-12-10",
          fillTime: "2026-12-10T01:35:00.000Z",
          side: "BUY" as const,
          price: 3.851,
          shares: 1000,
          reason: "回放买入",
          strategyId: "etf-core",
          portfolioId: "default",
          entryAnchors: null,
        },
      ],
      decisions: [
        {
          id: "d1",
          tradingDay: "2026-12-10",
          time: "2026-12-10T02:00:00.000Z",
          side: "BUY" as const,
          status: "SKIP" as const,
          reason: "资金不足",
        },
      ],
    };

    const merged = mergeReplayDataset(replayRaw, liveFallback, "1d");
    expect(merged.bars).toHaveLength(1);
    expect(merged.pricePrecision).toBe(3);
    expect(merged.decisions).toHaveLength(1);

    const decisionCmds = buildDecisionMarkerCommands(merged.decisions ?? [], "1d", merged.bars);
    expect(decisionCmds[0]).toMatchObject({
      layer: "decision_markers",
      color: "#9CA3AF",
      text: "SKIP:资金不足",
    });

    const diffCmds = buildFillMarkerCommands(merged.fills, "1d", merged.bars, "diff");
    expect(diffCmds[0]).toMatchObject({
      layer: "diff_fill_markers",
      text: "R-B",
      color: "#F59E0B",
    });
  });
});
