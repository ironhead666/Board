import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, Monitor, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { apiFetch } from '../api';
import { pickLang, translations } from '../i18n';
import type { AnalyticsPayload, Language, ShiftCode } from '../types';

const KTNG_BLUE = '#0099d8';
const KTNG_GREEN = '#74b92c';
const KTNG_AMBER = '#f5931e';
const KTNG_ORANGE = '#ee5a24';
const KTNG_CHARCOAL = '#4e4c47';
const KTNG_SLATE = '#64748b';

const ACTION_COLORS: Record<string, string> = {
  Overdue: '#ef4444',
  Open: KTNG_BLUE,
  'In Progress': KTNG_AMBER,
  'Pending Verification': '#a855f7',
  'Verified Closed': KTNG_GREEN,
};

interface AnalyticsDashboardViewProps {
  lang: Language;
  theme?: 'light' | 'dark';
  /** Render compact broadcast layout designed to fit cleanly inside the TV wallboard */
  tvMode?: boolean;
  /** Optional externally-controlled filters (used by TVMonitorView filter strip) */
  externalArea?: 'ALL' | 'Cigarette' | 'Filter' | 'Primary';
  externalShift?: 'ALL' | ShiftCode;
  refreshSignal?: number;
  onAreaChange?: (area: 'ALL' | 'Cigarette' | 'Filter' | 'Primary') => void;
  onOpenTv?: () => void;
  onInspectArea?: (area: 'Cigarette' | 'Filter' | 'Primary') => void;
  onSelectActionFilter?: (filter: 'ALL' | 'Overdue' | 'Pending Verification' | 'Open') => void;
}

function formatCompact(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toLocaleString();
}

export const AnalyticsDashboardView: React.FC<AnalyticsDashboardViewProps> = ({
  lang,
  theme,
  tvMode = false,
  externalArea,
  externalShift,
  refreshSignal = 0,
  onAreaChange,
  onOpenTv,
  onInspectArea,
  onSelectActionFilter,
}) => {
  const t = translations[lang];
  const [localArea, setLocalArea] = useState<'ALL' | 'Cigarette' | 'Filter' | 'Primary'>('ALL');
  const [localShift, setLocalShift] = useState<'ALL' | ShiftCode>('ALL');
  const [compareMode, setCompareMode] = useState<'area' | 'shift'>('area');
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const area = externalArea ?? localArea;
  const shift = externalShift ?? localShift;

  const setArea = (next: 'ALL' | 'Cigarette' | 'Filter' | 'Primary') => {
    if (onAreaChange) onAreaChange(next);
    else setLocalArea(next);
  };

  const fetchAnalytics = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setRefreshing(true);
      setError(null);
      try {
        const res = await apiFetch<AnalyticsPayload>(
          `/api/dashboard/analytics?area=${encodeURIComponent(area)}&shift=${encodeURIComponent(shift)}`
        );
        setData(res);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load analytics';
        console.error('Failed to load analytics:', err);
        setError(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [area, shift]
  );

  useEffect(() => {
    fetchAnalytics(false);
  }, [fetchAnalytics]);

  useEffect(() => {
    if (refreshSignal > 0) {
      fetchAnalytics(true);
    }
  }, [refreshSignal, fetchAnalytics]);

  const isDark =
    tvMode ||
    (theme
      ? theme === 'dark'
      : typeof document !== 'undefined' && document.documentElement.classList.contains('dark'));

  const axisColor = isDark ? '#94a3b8' : '#64748b';
  const gridColor = isDark ? '#1e293b' : '#e2e8f0';
  const tooltipStyle: React.CSSProperties = {
    backgroundColor: isDark ? '#0f172a' : '#ffffff',
    border: `1px solid ${isDark ? '#334155' : '#cbd5e1'}`,
    borderRadius: '8px',
    fontSize: '12px',
    color: isDark ? '#f1f5f9' : '#0f172a',
    boxShadow: '0 8px 24px rgba(0,0,0,0.22)',
  };

  const actionPieData = useMemo(() => {
    return (data?.actionStatusBreakdown || []).filter((item) => item.count > 0);
  }, [data]);

  const totalActionsInPie = useMemo(
    () => actionPieData.reduce((s, d) => s + d.count, 0),
    [actionPieData]
  );

  const compareData = useMemo(() => {
    if (!data) return [];
    if (compareMode === 'area') {
      return data.areaBreakdown.map((a) => ({
        name: a.area,
        attainment: a.attainmentPct,
        oee: a.oeePct,
        scan: a.avgScanPct,
        planQty: a.planQty,
        actualQty: a.actualQty,
      }));
    }
    return data.shiftBreakdown.map((s) => ({
      name: s.shift.replace('Shift ', 'S'),
      attainment: s.attainmentPct,
      oee: s.oeePct,
      scan: s.avgScanPct,
      planQty: s.planQty,
      actualQty: s.actualQty,
    }));
  }, [data, compareMode]);

  const topGapMachines = useMemo(() => {
    return (data?.machineRanking || []).slice(0, tvMode ? 6 : 10).map((m) => ({
      label: m.machineCode,
      name: m.machineName,
      area: m.area,
      gap: m.volumeGap,
      attainment: m.attainmentPct,
      oee: m.oeePct,
    }));
  }, [data, tvMode]);

  const scanChartData = useMemo(() => {
    return (data?.scanTrend || []).map((s) => ({
      ...s,
      shortDate: s.date.slice(5),
    }));
  }, [data]);

  const trendChartData = useMemo(() => {
    return (data?.dailyTrend || []).map((d) => ({
      ...d,
      shortDate: d.date.slice(5),
    }));
  }, [data]);

  if (loading && !data) {
    return (
      <div
        className={`flex items-center justify-center py-20 text-sm ${
          tvMode ? 'text-slate-400 flex-1' : 'text-slate-500 dark:text-slate-400'
        }`}
      >
        {t.loading}
      </div>
    );
  }

  if (!data) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-3 py-16 px-4 text-center ${
          tvMode ? 'text-slate-300 flex-1' : 'text-slate-700 dark:text-slate-300'
        }`}
      >
        <div className="text-sm font-medium">
          {error ||
            pickLang(
              lang,
              'Gagal memuat data analisa.',
              'Failed to load analytics data.',
              '분석 데이터를 불러오지 못했습니다.'
            )}
        </div>
        <button
          type="button"
          onClick={() => fetchAnalytics(false)}
          className="px-4 py-2 text-xs font-medium rounded-lg bg-[#0099d8] hover:bg-[#0082b8] text-white transition-colors"
        >
          {pickLang(lang, 'Coba Lagi', 'Retry', '다시 시도')}
        </button>
      </div>
    );
  }

  const ov = data.overview;
  const attStatus =
    ov.volumeAttainmentPct >= 98
      ? 'text-emerald-600 dark:text-emerald-400'
      : ov.volumeAttainmentPct >= 92
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-red-600 dark:text-red-400';

  const cardBase = tvMode
    ? 'bg-slate-900 border border-slate-800 rounded-xl'
    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs';

  const headingText = tvMode ? 'text-white' : 'text-slate-900 dark:text-slate-100';
  const mutedText = tvMode ? 'text-slate-400' : 'text-slate-500 dark:text-slate-400';

  // Compact broadcast layout for TV wallboard (fits cleanly inside 100vh without clipping)
  if (tvMode) {
    return (
      <div className="flex-1 flex flex-col gap-3.5 min-h-0 overflow-hidden">
        {/* Compact Headline Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5 shrink-0">
          <div className={`${cardBase} px-4 py-3 relative overflow-hidden`}>
            <div className="h-[2px] w-full absolute top-0 left-0 bg-[#0099d8]" />
            <div className="text-[11px] text-slate-400 flex items-center justify-between">
              <span>{t.volumeAttainment}</span>
              <span className="font-mono">{data.availableDates.length}d</span>
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-1">
              <span
                className={`text-3xl font-bold font-mono tabular-nums ${
                  ov.volumeAttainmentPct >= 98
                    ? 'text-emerald-400'
                    : ov.volumeAttainmentPct >= 92
                    ? 'text-amber-400'
                    : 'text-red-400'
                }`}
              >
                {ov.volumeAttainmentPct.toFixed(1)}%
              </span>
              <span className={`text-xs font-mono tabular-nums ${ov.volumeGap >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                {ov.volumeGap >= 0 ? '+' : ''}
                {formatCompact(ov.volumeGap)}
              </span>
            </div>
          </div>

          <div className={`${cardBase} px-4 py-3 relative overflow-hidden`}>
            <div className="h-[2px] w-full absolute top-0 left-0 bg-[#74b92c]" />
            <div className="text-[11px] text-slate-400 flex items-center justify-between">
              <span>{t.oeeLabel}</span>
              <span className="font-mono">{ov.machineCount} {pickLang(lang, 'mesin', 'lines', '설비')}</span>
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-1">
              <span className="text-3xl font-bold font-mono tabular-nums text-white">
                {ov.oeePct.toFixed(1)}%
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                {formatCompact(ov.totalActual)} / {formatCompact(ov.totalPlan)}
              </span>
            </div>
          </div>

          <div className={`${cardBase} px-4 py-3 relative overflow-hidden`}>
            <div className="h-[2px] w-full absolute top-0 left-0 bg-[#f5931e]" />
            <div className="text-[11px] text-slate-400 flex items-center justify-between">
              <span>{t.scanRateLabel}</span>
              <span className={`font-mono ${ov.scanWarnings > 0 ? 'text-amber-400' : 'text-slate-400'}`}>
                {ov.scanWarnings} &gt;100%
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-1">
              <span
                className={`text-3xl font-bold font-mono tabular-nums ${
                  ov.avgScanRatePct > 100 ? 'text-amber-400' : 'text-white'
                }`}
              >
                {ov.avgScanRatePct.toFixed(1)}%
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                Reject {ov.avgRejectRatePct.toFixed(2)}%
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onSelectActionFilter?.(ov.overdueActions > 0 ? 'Overdue' : 'ALL')}
            className={`${cardBase} px-4 py-3 relative overflow-hidden text-left hover:border-blue-500/60 transition-colors cursor-pointer`}
          >
            <div className="h-[2px] w-full absolute top-0 left-0 bg-[#ee5a24]" />
            <div className="text-[11px] text-slate-400 flex items-center justify-between">
              <span>{pickLang(lang, 'Kualitas & Aksi', 'Quality & Actions', '품질 및 액션')}</span>
              <span className="font-mono text-red-400">{ov.overdueActions} overdue</span>
            </div>
            <div className="flex items-baseline justify-between gap-2 mt-1">
              <span className="text-3xl font-bold font-mono tabular-nums text-white">
                {ov.qtmPassRatePct.toFixed(0)}%
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                QTM {ov.qtmGood}/{ov.qtmGood + ov.qtmBad} · IPM {ov.ipmAlerts}
              </span>
            </div>
          </button>
        </div>

        {/* Main Charts Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 flex-1 min-h-0">
          {/* Area / Shift Attainment & OEE Chart */}
          <div className={`${cardBase} lg:col-span-5 p-4 flex flex-col min-h-0`}>
            <div className="flex items-center justify-between gap-2 pb-2 shrink-0">
              <div>
                <h2 className="text-sm font-bold text-white">
                  {compareMode === 'area'
                    ? pickLang(lang, 'Attainment & OEE per Area', 'Attainment & OEE by Area', '구역별 달성률 및 OEE')
                    : pickLang(lang, 'Attainment & OEE per Shift', 'Attainment & OEE by Shift', '교대조별 달성률 및 OEE')}
                </h2>
              </div>
              <div className="flex items-center gap-0.5 p-0.5 bg-slate-950 border border-slate-800 rounded-lg text-[11px]">
                <button
                  type="button"
                  onClick={() => setCompareMode('area')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    compareMode === 'area' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Area
                </button>
                <button
                  type="button"
                  onClick={() => setCompareMode('shift')}
                  className={`px-2 py-0.5 rounded transition-colors ${
                    compareMode === 'shift' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Shift
                </button>
              </div>
            </div>
            <div className="flex-1 min-h-[160px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={compareData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }} barGap={6}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="name" tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 110]} tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <ReferenceLine y={98} stroke={KTNG_GREEN} strokeDasharray="4 4" strokeOpacity={0.7} />
                  <ReferenceLine y={85} stroke={KTNG_AMBER} strokeDasharray="4 4" strokeOpacity={0.6} />
                  <Bar
                    dataKey="attainment"
                    name={t.volumeAttainment}
                    fill={KTNG_BLUE}
                    radius={[4, 4, 0, 0]}
                    onClick={(entry) => {
                      if (compareMode === 'area' && entry?.name && onInspectArea) {
                        onInspectArea(entry.name as 'Cigarette' | 'Filter' | 'Primary');
                      }
                    }}
                    className="cursor-pointer"
                  />
                  <Bar dataKey="oee" name={t.oeeLabel} fill={KTNG_GREEN} radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="pt-2 flex items-center gap-4 text-[11px] text-slate-400 shrink-0">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#0099d8]" />
                {t.volumeAttainment}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#74b92c]" />
                {t.oeeLabel}
              </span>
              <span className="ml-auto font-mono text-[10px]">Target 98% / 85%</span>
            </div>
          </div>

          {/* Machine Gap Ranking */}
          <div className={`${cardBase} lg:col-span-4 p-4 flex flex-col min-h-0`}>
            <div className="flex items-center justify-between pb-2 shrink-0">
              <h2 className="text-sm font-bold text-white">
                {pickLang(lang, 'Gap Volume per Mesin', 'Machine Volume Gap', '설비별 생산량 편차')}
              </h2>
              <span className="text-[11px] font-mono text-slate-400">Actual − Plan</span>
            </div>
            <div className="flex-1 min-h-[160px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={topGapMachines}
                  layout="vertical"
                  margin={{ top: 4, right: 16, left: 6, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                  <XAxis type="number" tick={{ fill: axisColor, fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={formatCompact} />
                  <YAxis
                    type="category"
                    dataKey="label"
                    width={62}
                    tick={{ fill: '#e2e8f0', fontSize: 11, fontFamily: 'JetBrains Mono' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(val: unknown) => [Number(val).toLocaleString(), 'Gap']}
                  />
                  <ReferenceLine x={0} stroke="#475569" />
                  <Bar dataKey="gap" radius={[0, 4, 4, 0]}>
                    {topGapMachines.map((entry) => (
                      <Cell key={entry.label} fill={entry.gap >= 0 ? KTNG_GREEN : KTNG_ORANGE} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Action Status Donut */}
          <div className={`${cardBase} lg:col-span-3 p-4 flex flex-col min-h-0`}>
            <div className="flex items-center justify-between pb-2 shrink-0">
              <h2 className="text-sm font-bold text-white">
                {pickLang(lang, 'Status Aksi', 'Action Status', '액션 현황')}
              </h2>
              <span className="text-[11px] font-mono text-slate-400">{totalActionsInPie} total</span>
            </div>
            <div className="flex-1 min-h-[130px] relative">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={actionPieData.length ? actionPieData : [{ key: 'Empty', count: 1 }]}
                    dataKey="count"
                    nameKey="key"
                    innerRadius="58%"
                    outerRadius="85%"
                    paddingAngle={2}
                    stroke="none"
                  >
                    {(actionPieData.length ? actionPieData : [{ key: 'Empty', count: 1 }]).map((item) => (
                      <Cell
                        key={item.key}
                        fill={ACTION_COLORS[item.key] || '#334155'}
                      />
                    ))}
                  </Pie>
                  <Tooltip contentStyle={tooltipStyle} />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-2xl font-bold font-mono tabular-nums text-white">
                  {ov.openActions}
                </span>
                <span className="text-[10px] text-slate-400">Open</span>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1 text-[11px] shrink-0">
              {actionPieData.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    if (item.key === 'Overdue') onSelectActionFilter?.('Overdue');
                    else if (item.key === 'Pending Verification') onSelectActionFilter?.('Pending Verification');
                    else onSelectActionFilter?.('Open');
                  }}
                  className="flex items-center gap-1.5 text-slate-300 hover:text-white truncate text-left"
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: ACTION_COLORS[item.key] || KTNG_SLATE }}
                  />
                  <span className="truncate">{item.key}</span>
                  <span className="font-mono ml-auto text-white">{item.count}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom Trend Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 h-[195px] shrink-0">
          {/* Plan vs Actual Daily Trend */}
          <div className={`${cardBase} lg:col-span-6 p-4 flex flex-col min-h-0`}>
            <div className="flex items-center justify-between pb-1.5 shrink-0">
              <h2 className="text-sm font-bold text-white">
                {pickLang(lang, 'Tren Plan vs Actual Harian', 'Daily Plan vs Actual Trend', '일별 계획 대비 실적 추이')}
              </h2>
              <span className="text-[11px] text-slate-400 font-mono">{trendChartData.length}d</span>
            </div>
            <div className="flex-1 min-h-0">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={trendChartData} margin={{ top: 6, right: 8, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="shortDate" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis yAxisId="vol" tick={{ fill: axisColor, fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={formatCompact} />
                  <YAxis yAxisId="pct" orientation="right" domain={[0, 115]} tick={{ fill: axisColor, fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <Bar yAxisId="vol" dataKey="planQty" name="Plan" fill={KTNG_CHARCOAL} radius={[3, 3, 0, 0]} maxBarSize={36} />
                  <Bar yAxisId="vol" dataKey="actualQty" name="Actual" fill={KTNG_BLUE} radius={[3, 3, 0, 0]} maxBarSize={36} />
                  <Line yAxisId="pct" type="monotone" dataKey="attainmentPct" name={t.volumeAttainment} stroke={KTNG_GREEN} strokeWidth={2.5} dot={{ r: 3 }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Scan Rate Material Trend */}
          <div className={`${cardBase} lg:col-span-6 p-4 flex flex-col min-h-0`}>
            <div className="flex items-center justify-between pb-1.5 shrink-0">
              <h2 className="text-sm font-bold text-white">
                {pickLang(lang, 'Tren Scan Rate Material', 'Material Scan Rate Trend', '자재 스캔율 추이')}
              </h2>
              <span className="text-[11px] font-mono text-amber-400">Limit 0% – 100%</span>
            </div>
            <div className="flex-1 min-h-0">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={scanChartData} margin={{ top: 6, right: 8, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                  <XAxis dataKey="shortDate" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: axisColor, fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={tooltipStyle} />
                  <ReferenceLine y={100} stroke={KTNG_AMBER} strokeDasharray="4 4" />
                  <ReferenceLine y={0} stroke="#ef4444" strokeDasharray="4 4" />
                  <Line type="monotone" dataKey="totalPct" name="Total" stroke={KTNG_BLUE} strokeWidth={2.5} dot={{ r: 3 }} connectNulls />
                  <Line type="monotone" dataKey="cigPaperPct" name="CIG. Paper" stroke={KTNG_GREEN} strokeWidth={2} dot={{ r: 2.5 }} connectNulls />
                  <Line type="monotone" dataKey="filterPct" name="Filter" stroke={KTNG_AMBER} strokeWidth={2} dot={{ r: 2.5 }} connectNulls />
                  <Line type="monotone" dataKey="oppFilmPct" name="OPP Film" stroke={KTNG_ORANGE} strokeWidth={2} dot={{ r: 2.5 }} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Full Executive Analytics Workspace Layout (Light & Dark aware)
  return (
    <div className="space-y-6">
      {/* Header & Interactive Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h1 className={`text-2xl font-bold tracking-tight ${headingText}`}>
            {pickLang(lang, 'Analisa Kinerja Produksi', 'Production Performance Analytics', '생산 성과 분석')}
          </h1>
          <p className={`text-xs mt-1 ${mutedText}`}>
            {data.availableDates.length > 0
              ? `${data.availableDates[0]} — ${data.availableDates[data.availableDates.length - 1]}`
              : '-'}
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>
              {ov.recordCount} {pickLang(lang, 'catatan shift', 'shift records', '교대 기록')}
            </span>
            <span className="mx-1.5" aria-hidden="true">·</span>
            <span>
              {ov.machineCount} {pickLang(lang, 'mesin aktif', 'active machines', '가동 설비')}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
            {(['ALL', 'Cigarette', 'Filter', 'Primary'] as const).map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setArea(a)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  area === a
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {a === 'ALL' ? pickLang(lang, 'Semua Area', 'All Areas', '전체') : a}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg">
            {(['ALL', 'Shift 1', 'Shift 2', 'Shift 3'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setLocalShift(s)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  shift === s
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {s === 'ALL' ? pickLang(lang, 'Semua Shift', 'All Shifts', '전체 교대') : s.replace('Shift ', 'S')}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => fetchAnalytics(true)}
            className="p-2 text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg transition-colors"
            title={pickLang(lang, 'Muat ulang', 'Refresh', '새로고침')}
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          </button>

          {onOpenTv && (
            <button
              type="button"
              onClick={onOpenTv}
              className="px-3 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Monitor className="w-3.5 h-3.5" />
              <span>{pickLang(lang, 'Tampilkan di TV', 'Show on TV', 'TV로 보기')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Row 1: 4 Executive Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className={`${cardBase} p-5 relative overflow-hidden`}>
          <div className="h-[2.5px] w-full absolute top-0 left-0 bg-[#0099d8]" />
          <div className={`text-xs font-medium ${mutedText}`}>{t.volumeAttainment}</div>
          <div className={`text-3xl font-bold font-mono tabular-nums mt-2 ${attStatus}`}>
            {ov.volumeAttainmentPct.toFixed(1)}%
          </div>
          <div className={`text-xs mt-2 flex items-center gap-1.5 font-mono tabular-nums ${mutedText}`}>
            {ov.volumeGap >= 0 ? (
              <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
            ) : (
              <TrendingDown className="w-3.5 h-3.5 text-red-500" />
            )}
            <span className={ov.volumeGap >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
              {ov.volumeGap >= 0 ? '+' : ''}
              {ov.volumeGap.toLocaleString()}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formatCompact(ov.totalActual)} / {formatCompact(ov.totalPlan)}</span>
          </div>
        </div>

        <div className={`${cardBase} p-5 relative overflow-hidden`}>
          <div className="h-[2.5px] w-full absolute top-0 left-0 bg-[#74b92c]" />
          <div className={`text-xs font-medium ${mutedText}`}>{t.oeeLabel}</div>
          <div className={`text-3xl font-bold font-mono tabular-nums mt-2 ${headingText}`}>
            {ov.oeePct.toFixed(1)}%
          </div>
          <div className={`text-xs mt-2 ${mutedText}`}>
            Target ≥ 85.0% · {ov.machineCount} {pickLang(lang, 'mesin', 'machines', '설비')}
          </div>
        </div>

        <div className={`${cardBase} p-5 relative overflow-hidden`}>
          <div className="h-[2.5px] w-full absolute top-0 left-0 bg-[#f5931e]" />
          <div className={`text-xs font-medium ${mutedText}`}>{t.scanRateLabel}</div>
          <div
            className={`text-3xl font-bold font-mono tabular-nums mt-2 ${
              ov.avgScanRatePct > 100 ? 'text-amber-600 dark:text-amber-400' : headingText
            }`}
          >
            {ov.avgScanRatePct.toFixed(1)}%
          </div>
          <div className={`text-xs mt-2 flex items-center gap-1.5 ${mutedText}`}>
            {ov.scanWarnings > 0 && <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />}
            <span>
              {ov.scanWarnings} {pickLang(lang, 'anomali (>100%)', 'alerts (>100%)', '이상치 (>100%)')}
            </span>
            <span aria-hidden="true">·</span>
            <span>Reject {ov.avgRejectRatePct.toFixed(2)}%</span>
          </div>
        </div>

        <div className={`${cardBase} p-5 relative overflow-hidden`}>
          <div className="h-[2.5px] w-full absolute top-0 left-0 bg-[#ee5a24]" />
          <div className={`text-xs font-medium ${mutedText}`}>
            {pickLang(lang, 'QTM Pass Rate & Aksi', 'QTM Pass Rate & Actions', 'QTM 합격률 및 액션')}
          </div>
          <div className={`text-3xl font-bold font-mono tabular-nums mt-2 ${headingText}`}>
            {ov.qtmPassRatePct.toFixed(1)}%
          </div>
          <div className={`text-xs mt-2 font-mono tabular-nums ${mutedText}`}>
            QTM {ov.qtmGood}/{ov.qtmGood + ov.qtmBad} · IPM {ov.ipmAlerts} · Overdue {ov.overdueActions}
          </div>
        </div>
      </div>

      {/* Row 2: Daily Plan vs Actual Trend + Area/Shift Comparison */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className={`${cardBase} xl:col-span-7 p-6`}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className={`text-base font-bold ${headingText}`}>
                {pickLang(lang, 'Tren Plan vs Actual & Attainment', 'Daily Plan vs Actual & Attainment', '일별 계획 대비 실적 및 달성률')}
              </h2>
              <p className={`text-xs mt-0.5 ${mutedText}`}>
                {pickLang(lang, 'Agregasi volume produksi harian beserta garis pencapaian (%)', 'Aggregated daily production volume with attainment line (%)', '일별 생산량 합계 및 달성률 추이(%)')}
              </p>
            </div>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={trendChartData} margin={{ top: 8, right: 12, left: -8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="date" tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis yAxisId="vol" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={formatCompact} />
                <YAxis yAxisId="pct" orientation="right" domain={[0, 115]} tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar yAxisId="vol" dataKey="planQty" name="Plan" fill={isDark ? '#475569' : '#cbd5e1'} radius={[4, 4, 0, 0]} maxBarSize={48} />
                <Bar yAxisId="vol" dataKey="actualQty" name="Actual" fill={KTNG_BLUE} radius={[4, 4, 0, 0]} maxBarSize={48} />
                <Line yAxisId="pct" type="monotone" dataKey="attainmentPct" name={t.volumeAttainment} stroke={KTNG_GREEN} strokeWidth={2.5} dot={{ r: 4 }} />
                <Line yAxisId="pct" type="monotone" dataKey="oeePct" name={t.oeeLabel} stroke={KTNG_AMBER} strokeWidth={2} strokeDasharray="5 3" dot={{ r: 3 }} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className={`${cardBase} xl:col-span-5 p-6 flex flex-col`}>
          <div className="flex items-center justify-between gap-3 mb-4">
            <div>
              <h2 className={`text-base font-bold ${headingText}`}>
                {compareMode === 'area'
                  ? pickLang(lang, 'Perbandingan Area', 'Area Comparison', '구역별 비교')
                  : pickLang(lang, 'Perbandingan Shift', 'Shift Comparison', '교대조별 비교')}
              </h2>
              <p className={`text-xs mt-0.5 ${mutedText}`}>
                {t.volumeAttainment} · {t.oeeLabel}
              </p>
            </div>
            <div className="flex items-center gap-0.5 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
              <button
                type="button"
                onClick={() => setCompareMode('area')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  compareMode === 'area'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Area
              </button>
              <button
                type="button"
                onClick={() => setCompareMode('shift')}
                className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                  compareMode === 'shift'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Shift
              </button>
            </div>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={compareData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }} barGap={6}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="name" tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
                <YAxis domain={[0, 110]} tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <ReferenceLine y={98} stroke={KTNG_GREEN} strokeDasharray="4 4" />
                <ReferenceLine y={85} stroke={KTNG_AMBER} strokeDasharray="4 4" />
                <Bar dataKey="attainment" name={t.volumeAttainment} fill={KTNG_BLUE} radius={[4, 4, 0, 0]} />
                <Bar dataKey="oee" name={t.oeeLabel} fill={KTNG_GREEN} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Row 3: Machine Bottleneck Gap + Action Status Donut + IPM Health */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className={`${cardBase} xl:col-span-5 p-6`}>
          <div className="flex items-center justify-between mb-4">
            <h2 className={`text-base font-bold ${headingText}`}>
              {pickLang(lang, 'Analisa Gap Volume per Mesin', 'Machine Volume Gap Analysis', '설비별 생산량 편차 분석')}
            </h2>
            <span className={`text-xs font-mono ${mutedText}`}>Actual − Plan</span>
          </div>
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={topGapMachines} layout="vertical" margin={{ top: 4, right: 20, left: 8, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                <XAxis type="number" tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={formatCompact} />
                <YAxis type="category" dataKey="label" width={66} tick={{ fill: axisColor, fontSize: 11, fontFamily: 'JetBrains Mono' }} axisLine={false} tickLine={false} />
                <Tooltip contentStyle={tooltipStyle} formatter={(val: unknown) => [Number(val).toLocaleString(), 'Gap']} />
                <ReferenceLine x={0} stroke={isDark ? '#475569' : '#94a3b8'} />
                <Bar dataKey="gap" radius={[0, 4, 4, 0]}>
                  {topGapMachines.map((entry) => (
                    <Cell key={entry.label} fill={entry.gap >= 0 ? KTNG_GREEN : KTNG_ORANGE} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className={`${cardBase} xl:col-span-3 p-6 flex flex-col`}>
          <div className="flex items-center justify-between mb-2">
            <h2 className={`text-base font-bold ${headingText}`}>
              {pickLang(lang, 'Distribusi Aksi', 'Action Breakdown', '액션 분포')}
            </h2>
            <span className={`text-xs font-mono ${mutedText}`}>{totalActionsInPie}</span>
          </div>
          <div className="h-52 relative">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={actionPieData.length ? actionPieData : [{ key: 'Empty', count: 1 }]}
                  dataKey="count"
                  nameKey="key"
                  innerRadius="60%"
                  outerRadius="86%"
                  paddingAngle={2}
                  stroke="none"
                >
                  {(actionPieData.length ? actionPieData : [{ key: 'Empty', count: 1 }]).map((item) => (
                    <Cell key={item.key} fill={ACTION_COLORS[item.key] || '#cbd5e1'} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} />
              </PieChart>
            </ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <span className={`text-2xl font-bold font-mono tabular-nums ${headingText}`}>{ov.openActions}</span>
              <span className={`text-[11px] ${mutedText}`}>Open</span>
            </div>
          </div>
          <div className="space-y-1.5 text-xs pt-2">
            {actionPieData.map((item) => (
              <div key={item.key} className="flex items-center justify-between">
                <span className={`inline-flex items-center gap-2 ${mutedText}`}>
                  <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: ACTION_COLORS[item.key] || KTNG_SLATE }} />
                  {item.key}
                </span>
                <span className={`font-mono font-semibold tabular-nums ${headingText}`}>{item.count}</span>
              </div>
            ))}
          </div>
        </div>

        <div className={`${cardBase} xl:col-span-4 p-6 flex flex-col`}>
          <div className="flex items-center justify-between mb-4">
            <h2 className={`text-base font-bold ${headingText}`}>
              {pickLang(lang, 'Status IPM Zona Terbaru', 'Latest IPM Zone Status', '최신 IPM 구역 현황')}
            </h2>
            <span className={`text-xs font-mono ${mutedText}`}>{ov.ipmAlerts} alert</span>
          </div>
          <div className="space-y-3.5 flex-1">
            {data.ipmZones.map((z) => {
              const pct = Math.min(100, z.beetleLimit > 0 ? (z.beetleCount / z.beetleLimit) * 100 : 0);
              return (
                <div key={z.zoneCode} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <div className="truncate pr-2">
                      <span className={`font-semibold ${headingText}`}>{z.zoneName}</span>
                      <span className={`ml-1.5 font-mono ${mutedText}`}>RH {z.humidityPct.toFixed(0)}%</span>
                    </div>
                    <span className={`font-mono tabular-nums font-bold shrink-0 ${z.exceedsLimit ? 'text-red-500' : 'text-emerald-600 dark:text-emerald-400'}`}>
                      {z.beetleCount} / {z.beetleLimit}
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full ${z.exceedsLimit ? 'bg-red-500' : 'bg-[#74b92c]'}`}
                      style={{ width: `${Math.max(4, pct)}%` }}
                    />
                  </div>
                </div>
              );
            })}
            {data.ipmZones.length === 0 && (
              <div className={`text-xs py-6 text-center ${mutedText}`}>-</div>
            )}
          </div>
        </div>
      </div>

      {/* Row 4: Material Scan Rate Trend */}
      <div className={`${cardBase} p-6`}>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className={`text-base font-bold ${headingText}`}>
              {pickLang(lang, 'Tren Scan Rate Material Harian', 'Daily Material Scan Rate Trend', '일별 자재 스캔율 추이')}
            </h2>
            <p className={`text-xs mt-0.5 ${mutedText}`}>
              {pickLang(
                lang,
                'Garis putus-putus menandai batas normal 0% hingga 100%',
                'Dashed reference lines mark the valid 0% to 100% range',
                '점선은 정상 범위(0%–100%) 기준선입니다'
              )}
            </p>
          </div>
        </div>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={scanChartData} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
              <XAxis dataKey="date" tick={{ fill: axisColor, fontSize: 12 }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fill: axisColor, fontSize: 11 }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} />
              <ReferenceLine y={100} stroke={KTNG_AMBER} strokeDasharray="4 4" label={{ value: '100%', fill: KTNG_AMBER, fontSize: 11, position: 'right' }} />
              <ReferenceLine y={0} stroke="#ef4444" strokeDasharray="4 4" label={{ value: '0%', fill: '#ef4444', fontSize: 11, position: 'right' }} />
              <Line type="monotone" dataKey="totalPct" name="Total" stroke={KTNG_BLUE} strokeWidth={2.5} dot={{ r: 3.5 }} connectNulls />
              <Line type="monotone" dataKey="cigPaperPct" name="CIG. Paper" stroke={KTNG_GREEN} strokeWidth={2} dot={{ r: 3 }} connectNulls />
              <Line type="monotone" dataKey="filterPct" name="Filter" stroke={KTNG_AMBER} strokeWidth={2} dot={{ r: 3 }} connectNulls />
              <Line type="monotone" dataKey="tipPaperPct" name="Tip Paper" stroke="#8b5cf6" strokeWidth={2} dot={{ r: 3 }} connectNulls />
              <Line type="monotone" dataKey="hardPackPct" name="Hard Pack" stroke="#06b6d4" strokeWidth={2} dot={{ r: 3 }} connectNulls />
              <Line type="monotone" dataKey="oppFilmPct" name="OPP Film" stroke={KTNG_ORANGE} strokeWidth={2} dot={{ r: 3 }} connectNulls />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
};
