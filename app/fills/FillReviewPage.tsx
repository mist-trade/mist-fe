"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Alert, Button, Card, Empty, Segmented, Select, Space, Spin, Switch, Table, Tag, Typography } from "antd";
import type { ColumnsType } from "antd/es/table";
import {
  fetchFillReviewStrategies,
  fetchStrategyFillReview,
  type FillReviewItemVo,
  type FillReviewPayloadVo,
  type FillReviewStrategyVo,
} from "@/app/api/client";
import type { IFetchK } from "@/app/api/types";
import TradingViewChart from "@/app/components/tv-chart/TradingViewChart";
import { formatShanghaiDate, formatShanghaiDateTime, formatShanghaiTime } from "@/app/lib/time";
import {
  buildActiveFillPriceLines,
  buildDecisionMarkerCommands,
  buildFillMarkerCommands,
  formatReviewPrice,
  mergeReplayDataset,
  resolveFillAlignedBarIso,
  type FillReviewDataset,
} from "./fill-review.util";

type ReviewMode = "live" | "replay" | "diff";
type TableRow = FillReviewItemVo & { _rowKind?: "fill" | "decision"; _decisionStatus?: string; _origin?: "live" | "replay" };

function getDefaultDateRange(period: "1d" | "5m") {
  const now = new Date();
  const days = period === "5m" ? 15 : 180;
  return {
    startDate: formatShanghaiDate(new Date(now.getTime() - days * 86400_000)),
    endDate: formatShanghaiDate(now),
  };
}

export default function FillReviewPage() {
  const [mode, setMode] = useState<ReviewMode>("live");
  const [strategies, setStrategies] = useState<FillReviewStrategyVo[]>([]);
  const [strategyId, setStrategyId] = useState<number | null>(null);
  const [securityCode, setSecurityCode] = useState("");
  const [period, setPeriod] = useState<"1d" | "5m">("1d");
  const [dateRange, setDateRange] = useState(() => getDefaultDateRange("1d"));
  const [liveReview, setLiveReview] = useState<FillReviewPayloadVo | null>(null);
  const [replayFiles, setReplayFiles] = useState<string[]>([]);
  const [selectedReplayFile, setSelectedReplayFile] = useState<string>("");
  const [replayDataset, setReplayDataset] = useState<FillReviewDataset | null>(null);
  const [showDecisions, setShowDecisions] = useState(false);
  const [selectedFillId, setSelectedFillId] = useState<string | null>(null);
  const [focusedTime, setFocusedTime] = useState<string | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingReview, setLoadingReview] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReplayFiles = useCallback(async () => {
    try {
      const res = await fetch("/api/local-replays");
      if (!res.ok) return;
      const list = (await res.json()) as string[];
      setReplayFiles(Array.isArray(list) ? list : []);
      if (list.length > 0 && !selectedReplayFile) setSelectedReplayFile(list[0]);
    } catch { /* ignore */ }
  }, [selectedReplayFile]);

  useEffect(() => {
    let active = true;
    fetchFillReviewStrategies()
      .then((list) => {
        if (!active) return;
        setStrategies(list);
        if (list[0]) {
          setStrategyId(list[0].definitionId);
          setSecurityCode(list[0].securities[0]?.code ?? "");
        }
      })
      .catch((err: unknown) => {
        if (active && mode === "live") setError(err instanceof Error ? err.message : "加载活跃策略列表失败");
      })
      .finally(() => { if (active) setLoadingList(false); });
    void loadReplayFiles();
    return () => { active = false; };
  }, [loadReplayFiles, mode]);

  useEffect(() => {
    if (mode === "live" || !selectedReplayFile) {
      if (mode === "live") setReplayDataset(null);
      return;
    }
    let active = true;
    fetch(`/api/local-replays?file=${encodeURIComponent(selectedReplayFile)}`)
      .then(async (res) => {
        if (!res.ok) throw new Error(`读取回放文件失败 (${res.status})`);
        return (await res.json()) as FillReviewDataset;
      })
      .then((data) => { if (active) { setReplayDataset(data); setError(null); } })
      .catch((err: unknown) => { if (active) setError(err instanceof Error ? err.message : "读取回放文件失败"); });
    return () => { active = false; };
  }, [mode, selectedReplayFile]);

  const currentStrategy = useMemo(() => strategies.find((s) => s.definitionId === strategyId) ?? null, [strategies, strategyId]);

  const loadLiveReview = useCallback(async () => {
    if (!securityCode) return;
    if (mode === "replay" && replayDataset?.bars && replayDataset.bars.length > 0) return;
    setLoadingReview(true);
    setError(null);
    try {
      const payload = await fetchStrategyFillReview({
        strategyId: currentStrategy && !currentStrategy.isPortfolioAssembly ? currentStrategy.strategyId : undefined,
        portfolioId: currentStrategy?.portfolioId,
        securityCode,
        period,
        startDate: dateRange.startDate || undefined,
        endDate: dateRange.endDate || undefined,
      });
      setLiveReview(payload);
      setSelectedFillId(null);
      setFocusedTime(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "加载复盘数据失败");
    } finally {
      setLoadingReview(false);
    }
  }, [mode, replayDataset, currentStrategy, securityCode, period, dateRange.startDate, dateRange.endDate]);

  useEffect(() => { void loadLiveReview(); }, [loadLiveReview]);

  const activeDataset = useMemo<FillReviewPayloadVo | null>(() => {
    if (mode === "replay" && replayDataset) return mergeReplayDataset(replayDataset, liveReview, period);
    return liveReview;
  }, [mode, replayDataset, liveReview, period]);

  const activePeriod = activeDataset?.period ?? period;
  const precision: 2 | 3 = activeDataset?.pricePrecision ?? 2;
  const chartK = useMemo<IFetchK[]>(() => (activeDataset ? activeDataset.bars.map((b, idx) => ({
    id: idx + 1, symbol: activeDataset.securityCode, time: b.time, open: b.open, high: b.high, low: b.low, close: b.close,
    volume: b.volume ?? undefined, amount: b.amount ?? 0,
  })) : []), [activeDataset]);

  const markerCommands = useMemo(() => {
    if (!activeDataset) return [];
    const cmds = [...buildFillMarkerCommands(activeDataset.fills, activePeriod, activeDataset.bars, "live")];
    if (mode === "diff" && replayDataset) {
      cmds.push(...buildFillMarkerCommands(replayDataset.fills ?? [], activePeriod, activeDataset.bars, "diff"));
    }
    if (showDecisions) {
      const decisions = mode === "diff" ? [...(activeDataset.decisions ?? []), ...(replayDataset?.decisions ?? [])] : (activeDataset.decisions ?? []);
      cmds.push(...buildDecisionMarkerCommands(decisions, activePeriod, activeDataset.bars));
    }
    return cmds;
  }, [activeDataset, activePeriod, mode, replayDataset, showDecisions]);

  const priceLines = useMemo(
    () => (activeDataset ? buildActiveFillPriceLines(activeDataset.fills, selectedFillId, precision) : []),
    [activeDataset, selectedFillId, precision]
  );

  const tableRows = useMemo<TableRow[]>(() => {
    const base: TableRow[] = (activeDataset?.fills ?? []).map((f) => ({ ...f, _rowKind: "fill", _origin: mode === "replay" ? "replay" : "live" }));
    if (mode === "diff" && replayDataset) {
      base.push(...(replayDataset.fills ?? []).map((f, i) => ({ ...f, id: `diff_${f.id}_${i}`, _rowKind: "fill" as const, _origin: "replay" as const })));
    }
    if (showDecisions) {
      const decs = mode === "diff" ? [...(activeDataset?.decisions ?? []), ...(replayDataset?.decisions ?? [])] : (activeDataset?.decisions ?? []);
      base.push(...decs.map((d, i) => ({
        id: `dec_${d.id ?? i}`, tradingDay: d.tradingDay, fillTime: d.time, side: d.side ?? "BUY",
        price: d.price ?? 0, shares: 0, reason: d.reason ?? "-", strategyId: d.strategyId ?? "-", portfolioId: "-",
        entryAnchors: null, _rowKind: "decision" as const, _decisionStatus: d.status,
      })));
    }
    return base.sort((a, b) => a.fillTime.localeCompare(b.fillTime));
  }, [activeDataset, mode, replayDataset, showDecisions]);

  const columns: ColumnsType<TableRow> = [
    { title: "交易日", dataIndex: "tradingDay", width: 105 },
    { title: "成交/决策时间", dataIndex: "fillTime", width: 165, render: (v: string) => formatShanghaiDateTime(v) },
    {
      title: "方向", dataIndex: "side", width: 88,
      render: (side: "BUY" | "SELL", r) => r._rowKind === "decision"
        ? <Tag color="default">{r._decisionStatus ?? "DECISION"}</Tag>
        : <Tag color={r._origin === "replay" && mode === "diff" ? "orange" : side === "BUY" ? "red" : "green"}>{r._origin === "replay" && mode === "diff" ? (side === "BUY" ? "R-B" : "R-S") : side === "BUY" ? "买 B" : "卖 S"}</Tag>,
    },
    { title: "价格", dataIndex: "price", width: 90, align: "right", render: (v: number) => (v > 0 ? formatReviewPrice(v, precision) : "-") },
    { title: "股数", dataIndex: "shares", width: 80, align: "right", render: (v: number, r) => (r._rowKind === "decision" ? "-" : v) },
    { title: "入场/防守线", key: "anchors", width: 155, render: (_, r) => r.entryAnchors ? `${formatReviewPrice(r.entryAnchors.entryPrice, precision)} / ${formatReviewPrice(r.entryAnchors.defensePrice, precision)}` : "-" },
    {
      title: "流水线时间", key: "pipeline", width: 195,
      render: (_, r) => r.pipeline ? `${r.pipeline.signalTime ? formatShanghaiTime(r.pipeline.signalTime) : "-"} → ${r.pipeline.alertSentAt ? formatShanghaiTime(r.pipeline.alertSentAt) : "-"}` : "-",
    },
    { title: "原因 / 拦截说明", dataIndex: "reason", ellipsis: true },
    { title: "策略归属", dataIndex: "strategyId", width: 140, ellipsis: true },
  ];

  return (
    <div className="p-4 max-w-[1440px] mx-auto space-y-4">
      <Card size="small">
        <Space wrap size="middle">
          <Segmented
            value={mode}
            onChange={(val) => setMode(val as ReviewMode)}
            options={[{ label: "实盘 Live", value: "live" }, { label: "本地回放 Replay", value: "replay" }, { label: "叠图对比 Diff", value: "diff" }]}
          />
          {mode !== "live" && (
            <Space size="small">
              <Select
                style={{ minWidth: 210 }}
                placeholder="选择本地回放 JSON"
                value={selectedReplayFile || undefined}
                onChange={setSelectedReplayFile}
                options={replayFiles.map((f) => ({ label: f, value: f }))}
              />
              <Button size="small" onClick={() => void loadReplayFiles()}>刷新文件</Button>
            </Space>
          )}
          <Select
            style={{ minWidth: 220 }} loading={loadingList} placeholder="选择活跃组合策略"
            value={strategyId ?? undefined}
            onChange={(defId: number) => {
              setStrategyId(defId);
              setSecurityCode(strategies.find((s) => s.definitionId === defId)?.securities[0]?.code ?? "");
            }}
            options={strategies.map((s) => ({ label: `${s.name} (${s.portfolioId})`, value: s.definitionId }))}
          />
          <Segmented
            value={period}
            onChange={(val) => { const p = val as "1d" | "5m"; setPeriod(p); setDateRange(getDefaultDateRange(p)); }}
            options={[{ label: "日线 1d", value: "1d" }, { label: "5分钟 5m", value: "5m" }]}
          />
          <Space size="small">
            <input type="date" aria-label="开始日期" className="px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-transparent" value={dateRange.startDate} onChange={(e) => setDateRange((prev) => ({ ...prev, startDate: e.target.value }))} />
            <span className="text-xs text-zinc-400">至</span>
            <input type="date" aria-label="结束日期" className="px-2 py-1 text-xs rounded border border-zinc-300 dark:border-zinc-700 bg-transparent" value={dateRange.endDate} onChange={(e) => setDateRange((prev) => ({ ...prev, endDate: e.target.value }))} />
            <Button size="small" onClick={() => void loadLiveReview()}>刷新</Button>
          </Space>
          <Space size="small">
            <Switch size="small" checked={showDecisions} onChange={setShowDecisions} />
            <Typography.Text className="text-xs">显示流水线决策 (SKIP/PENDING/BLOCKED)</Typography.Text>
          </Space>
        </Space>
        {currentStrategy && currentStrategy.securities.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Typography.Text type="secondary" className="text-xs">组合标的:</Typography.Text>
            {currentStrategy.securities.map((sec) => (
              <Tag key={sec.code} color={sec.code === securityCode ? "blue" : "default"} className="cursor-pointer select-none" onClick={() => setSecurityCode(sec.code)}>
                {sec.code} {sec.name} ({sec.source}){sec.isEtf ? " · ETF" : ""}
              </Tag>
            ))}
          </div>
        )}
      </Card>
      {error && <Alert type="error" showIcon message={error} />}
      <Card
        size="small"
        title={activeDataset ? `${activeDataset.securityCode} ${activeDataset.securityName} · ${activePeriod.toUpperCase()} (${mode.toUpperCase()})` : "K线与买卖点主图"}
        extra={<Space size="small">{priceLines.map((line) => <Tag key={line.title} color={line.color === "#3B82F6" ? "blue" : "gold"}>{line.title}</Tag>)}</Space>}
      >
        <Spin spinning={loadingReview}>
          {chartK.length > 0 ? (
            <TradingViewChart k={chartK} commands={markerCommands} height={480} pricePrecision={precision} priceLines={priceLines} focusedSignalTime={focusedTime} />
          ) : (
            <div className="h-[480px] flex items-center justify-center"><Empty description={loadingReview ? "加载中..." : "暂无 K 线数据"} /></div>
          )}
        </Spin>
      </Card>
      <Card
        size="small"
        title={`成交与流水线记录 (${tableRows.length})`}
        extra={selectedFillId ? <Button size="small" onClick={() => setSelectedFillId(null)}>重置为最新持仓锚点</Button> : <Typography.Text type="secondary" className="text-xs">点击行可定位主图并高亮入场/防守止损线</Typography.Text>}
      >
        <Table<TableRow>
          rowKey="id" size="small" loading={loadingReview} columns={columns} dataSource={tableRows}
          pagination={{ pageSize: 20, showSizeChanger: false }}
          rowClassName={(r) => (r.id === selectedFillId ? "bg-blue-500/10 cursor-pointer" : "cursor-pointer")}
          onRow={(record) => ({
            onClick: () => {
              if (record._rowKind !== "decision") setSelectedFillId(record.id);
              if (activeDataset) {
                const aligned = resolveFillAlignedBarIso(record, activePeriod, activeDataset.bars);
                if (aligned) setFocusedTime(aligned);
              }
            },
          })}
        />
      </Card>
    </div>
  );
}
