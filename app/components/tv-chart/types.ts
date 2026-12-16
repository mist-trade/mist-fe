import type { UTCTimestamp } from "lightweight-charts";
import type { IFetchK } from "@/app/api/types";
import type { VisualCommandVo } from "@/app/api/client";

export interface ChartKLine {
  time: UTCTimestamp;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface OhlcHoverVo {
  time: string | number | Date;
  timeLabel: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  amount?: number;
  isUp: boolean;
}

export interface ChartPriceLine {
  price: number;
  color: string;
  title?: string;
  lineStyle?: "solid" | "dashed" | "dotted";
  lineWidth?: 1 | 2 | 3 | 4;
}

export interface TradingViewChartProps {
  k: IFetchK[];
  commands?: VisualCommandVo[];
  height?: number;
  subChartType?: "volume" | "macd" | "none";
  className?: string;
  onSignalClick?: (signal: unknown) => void;
  focusedSignalTime?: string | null;
  pricePrecision?: 2 | 3;
  priceLines?: ChartPriceLine[];
  /** 笔折线自定义颜色（默认 #FACC15） */
  biColor?: string;
  /** 笔折线线宽（默认 1） */
  biWidth?: number;
  /** 是否在图表左上角展示随十字线联动的 OHLCVA 悬浮图例，默认开启 */
  showOhlcLegend?: boolean;
  /** 十字线悬浮的 OHLC 回调，供外层在图表外渲染固定信息条 */
  onOhlcHover?: (data: OhlcHoverVo | null) => void;
  /** 数据更新时是否自动适应视口大小，推演复盘单步推进时建议设为 false */
  autoFitOnUpdate?: boolean;
  /** 是否处于单步推演/复盘模式：开启时自动按标准 K 线间距稳定锚定最新推进游标，杜绝空屏与忽大忽小 */
  replayMode?: boolean;
}

export interface TradingViewLineChartProps {
  data: Array<{ time: string; value: number }>;
  height?: number;
  color?: string;
  areaColor?: string;
  title?: string;
  valueFormatter?: (val: number) => string;
}
