import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  Calendar,
  CheckCircle2,
  Lock,
  Plus,
  ShieldAlert,
  X,
} from 'lucide-react';
import { apiFetch } from '../api';
import { pickLang, translations } from '../i18n';
import type {
  ActionItem,
  DailyKpiRecord,
  IpmRecord,
  Language,
  OperationalArea,
  QtmMeasurementRecord,
  ScanRateMatrixRecord,
  ShiftCode,
  UserProfile,
} from '../types';

interface DailyMeetingResponse {
  date: string;
  today: string;
  shift: string;
  kpis: DailyKpiRecord[];
  ipm: IpmRecord[];
  qtmMeasurements: QtmMeasurementRecord[];
  scanRateMatrix: ScanRateMatrixRecord[];
  summaries: Array<{
    area: 'Cigarette' | 'Filter' | 'Primary';
    machineCount: number;
    totalPlan: number;
    totalActual: number;
    volumeAttainmentPct: number;
    oeePct: number;
    avgScanRatePct: number;
    scanWarnings: number;
    avgRejectRatePct: number;
  }>;
  actionSummary: {
    openActions: number;
    overdueActions: number;
    pendingVerification: number;
    pendingPlanEdits: number;
  };
}

interface DailyMeetingViewProps {
  lang: Language;
  user: UserProfile;
  onNavigateTab: (tab: 'actions' | 'plan') => void;
}

export const DailyMeetingView: React.FC<DailyMeetingViewProps> = ({ lang, user, onNavigateTab }) => {
  const t = translations[lang];
  const [selectedDate, setSelectedDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [selectedShift, setSelectedShift] = useState<'ALL' | ShiftCode>('ALL');
  const [activePillar, setActivePillar] = useState<'ALL' | OperationalArea>('ALL');
  const [data, setData] = useState<DailyMeetingResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // KPI Entry Modal State
  const [showKpiModal, setShowKpiModal] = useState(false);
  const [kpiForm, setKpiForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    shift: 'Shift 1' as ShiftCode,
    area: (user.areas.find((a) => a !== 'IPM') || 'Cigarette') as 'Cigarette' | 'Filter' | 'Primary',
    machineCode: 'CIG-L01',
    machineName: 'Maker-Packer Line 01',
    planQty: 1250000,
    actualQty: 1200000,
    effectiveTimeMin: 410,
    scheduledTimeMin: 480,
    scanRatePct: 99.4,
    rejectRatePct: 0.9,
    rejectTargetPct: 1.2,
  });

  // IPM Entry Modal State
  const [showIpmModal, setShowIpmModal] = useState(false);
  const [ipmForm, setIpmForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    zoneCode: 'IPM-Z01',
    zoneName: 'Primary Leaf Warehouse A',
    trapType: 'Pheromone Trap P-01',
    beetleCount: 2,
    beetleLimit: 5,
    humidityPct: 56.0,
    sanitationStatus: 'Clean' as 'Clean' | 'Needs Attention',
    notes: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<DailyMeetingResponse>(
        `/api/dashboard/daily-meeting?date=${encodeURIComponent(selectedDate)}&shift=${encodeURIComponent(selectedShift)}`
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat dashboard');
    } finally {
      setLoading(false);
    }
  }, [selectedDate, selectedShift]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const canEditArea = (area: OperationalArea): boolean => {
    if (user.role === 'User View Only') return false;
    if (user.role === 'Admin' || user.role === 'Manager') return true;
    return user.areas.includes(area);
  };

  const canInputAnyProductionArea =
    user.role !== 'User View Only' &&
    (['Cigarette', 'Filter', 'Primary'] as const).some((a) => canEditArea(a));

  const today = data?.today || new Date().toISOString().slice(0, 10);
  const isPastDate = selectedDate < today;
  const canEditIpmForSelectedDate =
    user.role === 'Manager' ||
    user.role === 'Admin' ||
    (user.role === 'User PIC' && user.areas.includes('IPM') && !isPastDate);

  const openKpiEditModal = (row?: DailyKpiRecord) => {
    if (row) {
      setKpiForm({
        date: row.date,
        shift: row.shift,
        area: row.area,
        machineCode: row.machineCode,
        machineName: row.machineName,
        planQty: row.planQty,
        actualQty: row.actualQty,
        effectiveTimeMin: row.effectiveTimeMin,
        scheduledTimeMin: row.scheduledTimeMin,
        scanRatePct: row.scanRatePct,
        rejectRatePct: row.rejectRatePct,
        rejectTargetPct: row.rejectTargetPct,
      });
    } else {
      const defaultArea = (user.areas.find((a) => a !== 'IPM') || 'Cigarette') as 'Cigarette' | 'Filter' | 'Primary';
      setKpiForm((prev) => ({
        ...prev,
        date: selectedDate,
        area: user.role === 'User PIC' ? defaultArea : prev.area,
      }));
    }
    setShowKpiModal(true);
  };

  const openIpmEditModal = (row?: IpmRecord) => {
    if (row) {
      setIpmForm({
        date: row.date,
        zoneCode: row.zoneCode,
        zoneName: row.zoneName,
        trapType: row.trapType,
        beetleCount: row.beetleCount,
        beetleLimit: row.beetleLimit,
        humidityPct: row.humidityPct,
        sanitationStatus: row.sanitationStatus,
        notes: row.notes,
      });
    } else {
      setIpmForm((prev) => ({ ...prev, date: selectedDate }));
    }
    setShowIpmModal(true);
  };

  const handleSaveKpi = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiFetch('/api/kpi/entry', {
        method: 'POST',
        body: JSON.stringify(kpiForm),
      });
      setShowKpiModal(false);
      setNotice(pickLang(lang, 'Data KPI shift berhasil disimpan.', 'Shift KPI record saved.', '교대 KPI 데이터가 저장되었습니다.'));
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan KPI');
    }
  };

  const handleSaveIpm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ record: IpmRecord; autoActionCreated: ActionItem | null }>('/api/ipm/entry', {
        method: 'POST',
        body: JSON.stringify(ipmForm),
      });
      setShowIpmModal(false);
      if (res.autoActionCreated) {
        setNotice(
          pickLang(
            lang,
            `Inspeksi IPM disimpan. Temuan beetle (${ipmForm.beetleCount}/${ipmForm.beetleLimit}) melebihi batas — Aksi ${res.autoActionCreated.actionCode} otomatis dibuat!`,
            `IPM inspection saved. Beetle count (${ipmForm.beetleCount}/${ipmForm.beetleLimit}) exceeded threshold — Action ${res.autoActionCreated.actionCode} created automatically!`,
            `IPM 점검이 저장되었습니다. 해충 수(${ipmForm.beetleCount}/${ipmForm.beetleLimit})가 기준치를 초과하여 조치 ${res.autoActionCreated.actionCode}이(가) 자동 생성되었습니다!`
          )
        );
      } else {
        setNotice(pickLang(lang, 'Data inspeksi IPM berhasil disimpan.', 'IPM inspection record saved.', 'IPM 점검 데이터가 저장되었습니다.'));
      }
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan IPM');
    }
  };

  const renderRejectBadge = (row: DailyKpiRecord) => {
    if (row.area !== 'Filter' || !row.rejectStatus) {
      return <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">{row.rejectRatePct.toFixed(2)}%</span>;
    }

    const styles = {
      green: 'text-emerald-800 bg-emerald-50 border-emerald-200 dark:text-emerald-300 dark:bg-emerald-950/40 dark:border-emerald-800/70',
      yellow: 'text-amber-800 bg-amber-50 border-amber-200 dark:text-amber-300 dark:bg-amber-950/40 dark:border-amber-800/70',
      red: 'text-red-800 bg-red-50 border-red-200 dark:text-red-300 dark:bg-red-950/40 dark:border-red-800/70',
    }[row.rejectStatus];

    const labels = {
      green: t.statusGreen,
      yellow: t.statusYellow,
      red: t.statusRed,
    }[row.rejectStatus];

    return (
      <div className="flex flex-col items-end gap-0.5">
        <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-xs font-medium rounded border ${styles}`}>
          <span className="font-mono tabular-nums">{row.rejectRatePct.toFixed(2)}%</span>
          <span>·</span>
          <span>{labels}</span>
        </span>
        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {t.rejectTarget}: {row.rejectTargetPct.toFixed(2)}%
        </span>
      </div>
    );
  };

  const filteredKpis = (data?.kpis || []).filter((k) =>
    activePillar === 'ALL' ? true : k.area === activePillar
  );

  const showProductionTables = activePillar === 'ALL' || activePillar !== 'IPM';
  const showIpmTable = activePillar === 'ALL' || activePillar === 'IPM';

  return (
    <div className="space-y-6">
      {/* Page Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{t.dmTitle}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.dmSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Date Picker */}
          <label className="flex items-center gap-2 px-3 py-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-700 dark:text-slate-300">
            <Calendar className="w-4 h-4 text-slate-500 dark:text-slate-400" />
            <span className="font-medium">{t.filterDate}:</span>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="font-mono bg-transparent focus:outline-none text-slate-900 dark:text-slate-100"
            />
          </label>

          {/* Shift Filter */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
            {(['ALL', 'Shift 1', 'Shift 2', 'Shift 3'] as const).map((sh) => (
              <button
                key={sh}
                type="button"
                onClick={() => setSelectedShift(sh)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  selectedShift === sh
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {sh === 'ALL' ? t.allShifts : sh}
              </button>
            ))}
          </div>

          {canInputAnyProductionArea && (
            <button
              type="button"
              onClick={() => openKpiEditModal()}
              className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t.inputAreaData}</span>
            </button>
          )}

          {canEditIpmForSelectedDate && (
            <button
              type="button"
              onClick={() => openIpmEditModal()}
              className="px-3.5 py-2 bg-blue-700 hover:bg-blue-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border dark:border-slate-700 text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Bug className="w-3.5 h-3.5" />
              <span>{t.inputIpmData}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-xs text-red-800 dark:text-red-300 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-red-600 hover:text-red-900 dark:text-red-400 dark:hover:text-red-200">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notice && (
        <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-900 dark:text-emerald-300 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>{notice}</span>
          </div>
          <button type="button" onClick={() => setNotice(null)} className="text-emerald-700 hover:text-emerald-900 dark:text-emerald-400 dark:hover:text-emerald-200">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 4-Column Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {data?.summaries.map((sum) => {
          const accentTop =
            sum.area === 'Cigarette'
              ? 'border-t-2 border-t-[#0099d8]'
              : sum.area === 'Filter'
              ? 'border-t-2 border-t-[#74b92c]'
              : 'border-t-2 border-t-[#f5931e]';
          return (
          <div key={sum.area} className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 ${accentTop} rounded-xl p-5 space-y-3`}>
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm">{sum.area}</span>
              <span className="font-mono tabular-nums">{sum.machineCount} line</span>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.volumeAttainment}</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {sum.volumeAttainmentPct.toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.oeeLabel}</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {sum.oeePct.toFixed(1)}%
                </div>
              </div>
            </div>
            <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400">
              <span>
                {t.scanRateLabel}:{' '}
                <strong className={`font-mono tabular-nums ${sum.scanWarnings > 0 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'}`}>
                  {sum.avgScanRatePct.toFixed(1)}%
                </strong>
              </span>
              {sum.area === 'Filter' && (
                <span>
                  Reject:{' '}
                  <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{sum.avgRejectRatePct.toFixed(2)}%</strong>
                </span>
              )}
              {sum.scanWarnings > 0 && (
                <span className="text-amber-700 dark:text-amber-400 font-medium flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>&gt;100%</span>
                </span>
              )}
            </div>
          </div>
          );
        })}

        {/* Action & Governance Summary Card */}
        {data && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 border-t-2 border-t-[#ee5a24] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold text-slate-900 dark:text-slate-100 text-sm">Action & Governance</span>
              <span>KT&amp;G</span>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-1 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => onNavigateTab('actions')}
                className="text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded p-1 -m-1 transition-colors"
              >
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.overdueStat}</div>
                <div className={`text-xl font-bold font-mono tabular-nums mt-0.5 ${data.actionSummary.overdueActions > 0 ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'}`}>
                  {data.actionSummary.overdueActions}
                </div>
              </button>
              <button
                type="button"
                onClick={() => onNavigateTab('actions')}
                className="text-left hover:bg-slate-50 dark:hover:bg-slate-800/60 rounded p-1 -m-1 transition-colors"
              >
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{t.pendingVerifyStat}</div>
                <div className="text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-0.5">
                  {data.actionSummary.pendingVerification}
                </div>
              </button>
            </div>
            <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-100 dark:border-slate-800 text-slate-600 dark:text-slate-400">
              <button type="button" onClick={() => onNavigateTab('actions')} className="hover:underline">
                {t.openActionsStat}: <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-200">{data.actionSummary.openActions}</strong>
              </button>
              <button type="button" onClick={() => onNavigateTab('plan')} className="hover:underline">
                Plan Pending: <strong className="font-mono tabular-nums text-slate-900 dark:text-slate-200">{data.actionSummary.pendingPlanEdits}</strong>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Pillar Filter Tabs */}
      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 w-fit">
        {(['ALL', 'Cigarette', 'Filter', 'Primary', 'IPM'] as const).map((pillar) => (
          <button
            key={pillar}
            type="button"
            onClick={() => setActivePillar(pillar)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activePillar === pillar
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
            }`}
          >
            {pillar === 'ALL' ? pickLang(lang, 'Semua Pilar', 'All Pillars', '전체 영역') : pillar}
          </button>
        ))}
      </div>

      {/* Production KPI Table (Cigarette, Filter, Primary) */}
      {showProductionTables && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Cigarette · Filter · Primary
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {t.volumeAttainment}: {t.volumeFormula} · {t.oeeLabel}: {t.oeeFormula} · {t.scanRateLabel}: raw (&gt;100% alert)
              </p>
            </div>
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">{t.loading}</div>
          ) : filteredKpis.length === 0 ? (
            <div className="p-10 text-center space-y-2">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {pickLang(
                  lang,
                  'Belum ada data KPI untuk tanggal dan filter shift yang dipilih.',
                  'No KPI records found for the selected date and shift filter.',
                  '선택한 날짜 및 교대 필터에 해당하는 KPI 데이터가 없습니다.'
                )}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    <th className="py-3 px-4">Area</th>
                    <th className="py-3 px-4">{t.machineCol}</th>
                    <th className="py-3 px-4">{t.shiftCol}</th>
                    <th className="py-3 px-4 text-right">{t.planActualCol}</th>
                    <th className="py-3 px-4 text-right">{t.volumeAttainment}</th>
                    <th className="py-3 px-4 text-right">{t.effectiveSchedCol}</th>
                    <th className="py-3 px-4 text-right">{t.oeeLabel}</th>
                    <th className="py-3 px-4 text-right">{t.scanRateLabel}</th>
                    <th className="py-3 px-4 text-right">{t.rejectRateFilter}</th>
                    <th className="py-3 px-4 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {filteredKpis.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors">
                      <td className="py-3 px-4 font-medium text-slate-900 dark:text-slate-100">{row.area}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{row.machineName}</div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{row.machineCode}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300 whitespace-nowrap">{row.shift}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        <div>{row.actualQty.toLocaleString()}</div>
                        <div className="text-[11px] text-slate-400 dark:text-slate-500">/ {row.planQty.toLocaleString()}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {row.volumeAttainmentPct.toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {row.effectiveTimeMin} / {row.scheduledTimeMin}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {row.oeePct.toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex flex-col items-end">
                          <span
                            className={`font-mono tabular-nums font-semibold ${
                              row.scanRateWarning ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {row.scanRatePct.toFixed(1)}%
                          </span>
                          {row.scanRateWarning && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">
                              <AlertTriangle className="w-3 h-3" />
                              <span>{t.scanRateWarningText}</span>
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">{renderRejectBadge(row)}</td>
                      <td className="py-3 px-4 text-right">
                        {canEditArea(row.area) && (
                          <button
                            type="button"
                            onClick={() => openKpiEditModal(row)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
                          >
                            {t.edit}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Raw Material Scan Rate Matrix (Raw values as-is, alerts for >100% or <0%) */}
      {(activePillar === 'ALL' || activePillar === 'Cigarette') && (data?.scanRateMatrix.length || 0) > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {pickLang(lang, 'Matriks Scan Rate Material Harian', 'Daily Material Scan Rate Matrix', '일일 자재 스캔율 매트릭스')}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {pickLang(
                  lang,
                  'Nilai tampil apa adanya tanpa pemotongan · Peringatan otomatis jika di atas 100% atau bernilai negatif.',
                  'Raw values displayed without capping · Automatic alerts for values above 100% or negative.',
                  '원본 값 그대로 표시(제한 없음) · 100% 초과 또는 음수 시 자동 경고 표시.'
                )}
              </p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-3">Date</th>
                  <th className="py-2.5 px-3 text-right">Total</th>
                  <th className="py-2.5 px-3 text-right">CIG. PAPER</th>
                  <th className="py-2.5 px-3 text-right">FILTER</th>
                  <th className="py-2.5 px-3 text-right">TIP PAPER</th>
                  <th className="py-2.5 px-3 text-right">IN. LINER</th>
                  <th className="py-2.5 px-3 text-right">IN. FRAME</th>
                  <th className="py-2.5 px-3 text-right">HARD PACK</th>
                  <th className="py-2.5 px-3 text-right">HARD CARTON</th>
                  <th className="py-2.5 px-3 text-right">OPP FILM</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {data?.scanRateMatrix.map((row) => {
                  const renderCell = (val: number | null) => {
                    if (val === null) return <span className="text-slate-300 dark:text-slate-600">-</span>;
                    if (val < 0) {
                      return (
                        <span className="font-mono tabular-nums font-semibold text-red-700 dark:text-red-400" title="Negative anomaly">
                          {val.toFixed(2)}% (Neg)
                        </span>
                      );
                    }
                    if (val > 100) {
                      return (
                        <span className="font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-400" title="Above 100%">
                          {val.toFixed(2)}% (!&gt;100)
                        </span>
                      );
                    }
                    return <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">{val.toFixed(2)}%</span>;
                  };

                  return (
                    <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                      <td className="py-2.5 px-3 font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">{row.date}</td>
                      <td className="py-2.5 px-3 text-right font-semibold">{renderCell(row.totalPct)}</td>
                      <td className="py-2.5 px-3 text-right">{renderCell(row.cigPaperPct)}</td>
                      <td className="py-2.5 px-3 text-right">{renderCell(row.filterPct)}</td>
                      <td className="py-2.5 px-3 text-right">{renderCell(row.tipPaperPct)}</td>
                      <td className="py-2.5 px-3 text-right">{renderCell(row.inLinerPct)}</td>
                      <td className="py-2.5 px-3 text-right">{renderCell(row.inFramePct)}</td>
                      <td className="py-2.5 px-3 text-right">{renderCell(row.hardPackPct)}</td>
                      <td className="py-2.5 px-3 text-right">{renderCell(row.hardCartonPct)}</td>
                      <td className="py-2.5 px-3 text-right">{renderCell(row.oppFilmPct)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* QTM Physical Measurement Summary (Cigarette & Filter) */}
      {(activePillar === 'ALL' || activePillar === 'Cigarette' || activePillar === 'Filter') &&
        (data?.qtmMeasurements.filter((q) => activePillar === 'ALL' || q.area === activePillar).length || 0) > 0 && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {pickLang(
                  lang,
                  'Ringkasan Pengukuran Fisik QTM (Cigarette & Filter)',
                  'QTM Physical Measurement Summary (Cigarette & Filter)',
                  'QTM 물리적 측정 요약 (담배 및 필터)'
                )}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {pickLang(
                  lang,
                  'Data hasil impor QTM per Workcenter, Equipment, Order/Lot, dan status Bad Rate.',
                  'Imported QTM physical test metrics by Workcenter, Equipment, Order/Lot, and Bad Rate result.',
                  '작업장, 설비, 오더/로트 및 불량률(Bad Rate) 결과별 가져온 QTM 물리적 시험 지표.'
                )}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    <th className="py-2.5 px-4">Area · Workcenter</th>
                    <th className="py-2.5 px-4">Equipment · Shift</th>
                    <th className="py-2.5 px-4">Material · Order / Lot</th>
                    <th className="py-2.5 px-4">QTM</th>
                    <th className="py-2.5 px-4 text-right">Weight Avg</th>
                    <th className="py-2.5 px-4 text-right">Circum Avg</th>
                    <th className="py-2.5 px-4 text-right">Vent / Round</th>
                    <th className="py-2.5 px-4 text-right">RPD Avg</th>
                    <th className="py-2.5 px-4">Bad Rate Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {data?.qtmMeasurements
                    .filter((q) => activePillar === 'ALL' || q.area === activePillar)
                    .map((q) => (
                      <tr key={q.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{q.area}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">{q.workcenter}</div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900 dark:text-slate-100">{q.equipmentName}</div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            ID {q.equipmentId} · {q.shift}
                          </div>
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="text-slate-900 dark:text-slate-100 truncate max-w-xs" title={q.materialName}>
                            {q.materialName || q.materialId}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            {q.orderId} · {q.lotId} (#{q.seq})
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-mono text-slate-700 dark:text-slate-300">{q.measurementQtm}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {q.weightAvg !== null ? q.weightAvg.toFixed(1) : '-'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {q.circumAvg !== null ? q.circumAvg.toFixed(2) : '-'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {q.area === 'Cigarette'
                            ? q.ventAvg !== null
                              ? `${q.ventAvg.toFixed(2)}`
                              : '-'
                            : q.roundAvg !== null
                            ? `${q.roundAvg.toFixed(2)}`
                            : '-'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {q.rpdAvg !== null ? q.rpdAvg.toFixed(1) : '-'}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          {q.overallResult === 'Bad' ? (
                            <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-semibold">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              <span>Bad</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Good</span>
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

      {/* IPM Section */}
      {showIpmTable && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{t.ipmTitle}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{t.ipmDesc}</p>
            </div>

            {isPastDate && user.role === 'User PIC' && (
              <div className="flex items-center gap-1.5 text-xs text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 px-3 py-1.5 rounded-lg">
                <Lock className="w-3.5 h-3.5" />
                <span>{t.pastDayIpmLocked}</span>
              </div>
            )}
          </div>

          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">{t.loading}</div>
          ) : !data?.ipm.length ? (
            <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-400">
              {pickLang(
                lang,
                'Belum ada catatan inspeksi IPM untuk tanggal ini.',
                'No IPM inspection records for this date.',
                '이 날짜에 등록된 IPM 점검 기록이 없습니다.'
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    <th className="py-3 px-4">{t.zoneCol}</th>
                    <th className="py-3 px-4 text-right">{t.beetleCol}</th>
                    <th className="py-3 px-4 text-right">{t.humidityCol}</th>
                    <th className="py-3 px-4">{t.sanitationCol}</th>
                    <th className="py-3 px-4">{t.inspectedByCol}</th>
                    <th className="py-3 px-4 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {data.ipm.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{row.zoneName}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono">{row.zoneCode}</span> · {row.trapType}
                        </div>
                        {row.notes && <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">{row.notes}</div>}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        <span className={`font-semibold ${row.exceedsLimit ? 'text-red-700 dark:text-red-400' : 'text-slate-900 dark:text-slate-100'}`}>
                          {row.beetleCount}
                        </span>
                        <span className="text-slate-400 dark:text-slate-500"> / {row.beetleLimit}</span>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {row.humidityPct.toFixed(1)}%
                      </td>
                      <td className="py-3 px-4">
                        {row.exceedsLimit ? (
                          <div className="inline-flex items-center gap-1.5 text-red-700 dark:text-red-400 font-medium">
                            <ShieldAlert className="w-4 h-4 shrink-0" />
                            <span>{t.beetleExceeded}</span>
                            {row.linkedActionId && (
                              <button
                                type="button"
                                onClick={() => onNavigateTab('actions')}
                                className="underline text-blue-700 dark:text-blue-400 ml-1"
                              >
                                (#{row.linkedActionId})
                              </button>
                            )}
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>{t.beetleNormal}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-slate-700 dark:text-slate-300 font-mono">{row.inspectedBy}</td>
                      <td className="py-3 px-4 text-right">
                        {canEditIpmForSelectedDate && (
                          <button
                            type="button"
                            onClick={() => openIpmEditModal(row)}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
                          >
                            {t.edit}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* KPI Entry Modal */}
      {showKpiModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 dark:bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{t.inputAreaData}</h3>
              <button type="button" onClick={() => setShowKpiModal(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveKpi} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">{t.filterDate}</label>
                  <input
                    type="date"
                    required
                    value={kpiForm.date}
                    onChange={(e) => setKpiForm({ ...kpiForm, date: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">{t.shiftCol}</label>
                  <select
                    value={kpiForm.shift}
                    onChange={(e) => setKpiForm({ ...kpiForm, shift: e.target.value as ShiftCode })}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="Shift 1">Shift 1</option>
                    <option value="Shift 2">Shift 2</option>
                    <option value="Shift 3">Shift 3</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Area</label>
                  <select
                    value={kpiForm.area}
                    onChange={(e) => setKpiForm({ ...kpiForm, area: e.target.value as 'Cigarette' | 'Filter' | 'Primary' })}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {(['Cigarette', 'Filter', 'Primary'] as const)
                      .filter((a) => canEditArea(a))
                      .map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Machine Code</label>
                  <input
                    type="text"
                    required
                    value={kpiForm.machineCode}
                    onChange={(e) => setKpiForm({ ...kpiForm, machineCode: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Machine Name</label>
                  <input
                    type="text"
                    required
                    value={kpiForm.machineName}
                    onChange={(e) => setKpiForm({ ...kpiForm, machineName: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Plan Qty</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={kpiForm.planQty}
                    onChange={(e) => setKpiForm({ ...kpiForm, planQty: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Actual Qty</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    value={kpiForm.actualQty}
                    onChange={(e) => setKpiForm({ ...kpiForm, actualQty: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Effective (min)</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={kpiForm.effectiveTimeMin}
                    onChange={(e) => setKpiForm({ ...kpiForm, effectiveTimeMin: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Scheduled (min)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={kpiForm.scheduledTimeMin}
                    onChange={(e) => setKpiForm({ ...kpiForm, scheduledTimeMin: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Scan Rate (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    required
                    value={kpiForm.scanRatePct}
                    onChange={(e) => setKpiForm({ ...kpiForm, scanRatePct: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Reject Rate (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={kpiForm.rejectRatePct}
                    onChange={(e) => setKpiForm({ ...kpiForm, rejectRatePct: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Reject Target (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={kpiForm.rejectTargetPct}
                    onChange={(e) => setKpiForm({ ...kpiForm, rejectTargetPct: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowKpiModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 dark:hover:bg-blue-500"
                >
                  {t.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* IPM Inspection Modal */}
      {showIpmModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 dark:bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{t.inputIpmData}</h3>
              <button type="button" onClick={() => setShowIpmModal(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveIpm} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">{t.filterDate}</label>
                  <input
                    type="date"
                    required
                    value={ipmForm.date}
                    max={user.role === 'User PIC' ? today : undefined}
                    min={user.role === 'User PIC' ? today : undefined}
                    onChange={(e) => setIpmForm({ ...ipmForm, date: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Zone Code</label>
                  <input
                    type="text"
                    required
                    value={ipmForm.zoneCode}
                    onChange={(e) => setIpmForm({ ...ipmForm, zoneCode: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Zone Name</label>
                  <input
                    type="text"
                    required
                    value={ipmForm.zoneName}
                    onChange={(e) => setIpmForm({ ...ipmForm, zoneName: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Trap Type</label>
                  <input
                    type="text"
                    required
                    value={ipmForm.trapType}
                    onChange={(e) => setIpmForm({ ...ipmForm, trapType: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Beetle Count</label>
                  <input
                    type="number"
                    min="0"
                    required
                    value={ipmForm.beetleCount}
                    onChange={(e) => setIpmForm({ ...ipmForm, beetleCount: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Beetle Limit</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={ipmForm.beetleLimit}
                    onChange={(e) => setIpmForm({ ...ipmForm, beetleLimit: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Humidity (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    required
                    value={ipmForm.humidityPct}
                    onChange={(e) => setIpmForm({ ...ipmForm, humidityPct: Number(e.target.value) })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
              </div>

              {ipmForm.beetleCount > ipmForm.beetleLimit && (
                <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-red-800 dark:text-red-300">
                  {pickLang(
                    lang,
                    'Peringatan: Jumlah beetle melebihi batas. Sistem akan otomatis membuat Action di Action Tracker.',
                    'Alert: Beetle count exceeds limit. System will automatically create an Action in Action Tracker.',
                    '경고: 해충 수가 기준치를 초과했습니다. 액션 트래커에 조치가 자동으로 생성됩니다.'
                  )}
                </div>
              )}

              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={ipmForm.notes}
                  onChange={(e) => setIpmForm({ ...ipmForm, notes: e.target.value })}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowIpmModal(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
                >
                  {t.save}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
