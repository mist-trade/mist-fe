import type {
  FillReviewBarVo,
  FillReviewDecisionVo,
  FillReviewItemVo,
  FillReviewPayloadVo,
  VisualCommandVo,
} from "@/app/api/client";
import type { ChartPriceLine } from "@/app/components/tv-chart/types";
import { formatShanghaiDate, getShanghaiDateParts, parseShanghaiDateTimeToIso, toUTCTimestamp } from "@/app/lib/time";

export interface FillReviewDataset {
  schemaVersion: number;
  source: "live" | "replay";
  meta?: Record<string, unknown>;
  securityCode?: string;
  securityName?: string;
  isEtf?: boolean;
  pricePrecision?: 2 | 3;
  period?: "1d" | "5m";
  bars?: FillReviewBarVo[];
  fills: FillReviewItemVo[];
  decisions?: FillReviewDecisionVo[];
}

export function liToYuanNumber(li: bigint | number | string): number {
  const num = typeof li === "bigint" ? Number(li) : Number(li);
  return Number.isFinite(num) ? Number((num / 1000).toFixed(3)) : NaN;
}

export function formatLiToYuan(li: bigint | number | string | null | undefined, precision: 2 | 3 = 3): string {
  if (li === null || li === undefined || li === "") return "-";
  const yuan = liToYuanNumber(li);
  return Number.isFinite(yuan) ? yuan.toFixed(precision) : "-";
}

export function formatReviewPrice(price: number | null | undefined, precision: 2 | 3 = 2): string {
  return price !== null && price !== undefined && Number.isFinite(price) ? price.toFixed(precision) : "-";
}

export function alignFillTimeTo1dIso(tradingDay: string, fillTime?: string | Date): string {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(tradingDay) ? tradingDay : formatShanghaiDate(fillTime);
  return day && day !== "-" ? parseShanghaiDateTimeToIso(`${day}T00:00:00`) : "";
}

export function alignFillTimeTo5mBucketIso(fillTime: string | Date): string {
  const d = fillTime instanceof Date ? fillTime : new Date(fillTime);
  if (Number.isNaN(d.getTime())) return "";
  const parts = getShanghaiDateParts(d);
  const mm = String(Math.floor(parts.minute / 5) * 5).padStart(2, "0");
  const hh = String(parts.hour).padStart(2, "0");
  return parseShanghaiDateTimeToIso(`${parts.formattedDate}T${hh}:${mm}:00`);
}

export function resolveFillAlignedBarIso(
  fill: Pick<FillReviewItemVo, "tradingDay" | "fillTime">,
  period: "1d" | "5m",
  bars: readonly Pick<FillReviewBarVo, "time">[]
): string {
  if (period === "1d") return alignFillTimeTo1dIso(fill.tradingDay, fill.fillTime);
  const bucketStartIso = alignFillTimeTo5mBucketIso(fill.fillTime);
  if (!bucketStartIso || bars.length === 0) return bucketStartIso;
  const barSet = new Set(bars.map((b) => toUTCTimestamp(b.time) as number));
  const startTs = toUTCTimestamp(bucketStartIso) as number;
  if (barSet.has(startTs)) return bucketStartIso;
  if (barSet.has(startTs + 300)) return new Date((startTs + 300) * 1000).toISOString();
  return bucketStartIso;
}

export function mergeReplayDataset(
  replay: FillReviewDataset,
  liveFallback: FillReviewPayloadVo | null,
  fallbackPeriod: "1d" | "5m"
): FillReviewPayloadVo {
  const meta = replay.meta ?? {};
  const isEtf = replay.isEtf ?? (typeof meta.isEtf === "boolean" ? meta.isEtf : liveFallback?.isEtf ?? false);
  const pricePrecision = replay.pricePrecision ?? (isEtf ? 3 : liveFallback?.pricePrecision ?? 2);
  return {
    schemaVersion: replay.schemaVersion ?? 1,
    source: "replay",
    meta: replay.meta,
    securityCode: replay.securityCode ?? (typeof meta.securityCode === "string" ? meta.securityCode : liveFallback?.securityCode ?? ""),
    securityName: replay.securityName ?? (typeof meta.securityName === "string" ? meta.securityName : liveFallback?.securityName ?? ""),
    isEtf,
    pricePrecision,
    period: replay.period ?? (meta.period === "5m" || meta.period === "1d" ? meta.period : fallbackPeriod),
    bars: replay.bars && replay.bars.length > 0 ? replay.bars : liveFallback?.bars ?? [],
    fills: replay.fills ?? [],
    decisions: replay.decisions ?? [],
  };
}

export function buildFillMarkerCommands(
  fills: readonly FillReviewItemVo[],
  period: "1d" | "5m",
  bars: readonly FillReviewBarVo[],
  variant: "live" | "diff" = "live"
): VisualCommandVo[] {
  return fills.map((fill) => {
    const isBuy = fill.side === "BUY";
    return {
      id: `${variant}_fill_${fill.id}`,
      type: "text",
      layer: variant === "diff" ? "diff_fill_markers" : "fill_markers",
      time: resolveFillAlignedBarIso(fill, period, bars),
      price: fill.price,
      text: variant === "diff" ? (isBuy ? "R-B" : "R-S") : isBuy ? "B" : "S",
      position: isBuy ? "below" : "above",
      color: variant === "diff" ? (isBuy ? "#F59E0B" : "#06B6D4") : isBuy ? "#EF4444" : "#22C55E",
    };
  });
}

export function buildDecisionMarkerCommands(
  decisions: readonly FillReviewDecisionVo[],
  period: "1d" | "5m",
  bars: readonly FillReviewBarVo[]
): VisualCommandVo[] {
  return decisions.map((d, idx) => {
    const isSell = d.side === "SELL";
    const reasonTag = d.reason ? `:${d.reason.slice(0, 8)}` : "";
    return {
      id: `decision_${d.id ?? idx}`,
      type: "text",
      layer: "decision_markers",
      time: resolveFillAlignedBarIso({ tradingDay: d.tradingDay, fillTime: d.time }, period, bars),
      price: d.price,
      text: `${d.status}${reasonTag}`,
      position: isSell ? "above" : "below",
      color: "#9CA3AF",
    };
  });
}

export function buildActiveFillPriceLines(
  fills: readonly FillReviewItemVo[],
  selectedFillId: string | null,
  precision: 2 | 3
): ChartPriceLine[] {
  const target =
    (selectedFillId ? fills.find((f) => f.id === selectedFillId) : undefined) ??
    [...fills].reverse().find((f) => f.side === "BUY" && f.entryAnchors) ??
    [...fills].reverse().find((f) => f.entryAnchors !== null);
  if (!target?.entryAnchors) return [];
  const lines: ChartPriceLine[] = [];
  const { entryPrice, defensePrice } = target.entryAnchors;
  if (Number.isFinite(entryPrice)) {
    lines.push({ price: entryPrice, color: "#3B82F6", lineStyle: "dashed", lineWidth: 2, title: `入场成本 ${formatReviewPrice(entryPrice, precision)}` });
  }
  if (defensePrice !== null && Number.isFinite(defensePrice)) {
    lines.push({ price: defensePrice, color: "#F59E0B", lineStyle: "dashed", lineWidth: 2, title: `防守止损 ${formatReviewPrice(defensePrice, precision)}` });
  }
  return lines;
}
