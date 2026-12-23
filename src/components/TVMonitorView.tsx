import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  Bug,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Globe,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Search,
  ShieldAlert,
  WifiOff,
  X,
} from 'lucide-react';
import { apiFetch } from '../api';
import { pickLang, translations } from '../i18n';
import { AnalyticsDashboardView } from './AnalyticsDashboardView';
import { TVDetailDrawer, type TVDetailTarget } from './TVDetailDrawer';
import type {
  ActionItem,
  DailyKpiRecord,
  DataQualityFinding,
  IpmRecord,
  Language,
  PlanEditLog,
  QtmMeasurementRecord,
  ScanRateMatrixRecord,
  ShiftCode,
} from '../types';

interface DailyMeetingPayload {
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

interface TVMonitorViewProps {
  lang: Language;
  onChangeLang: (lang: Language) => void;
  onExit: () => void;
}

type SlideIndex = 0 | 1 | 2 | 3 | 4;

const SLIDE_DURATION_MS = 18000;

function detectActiveShift(dateObj: Date): ShiftCode {
  const hour = dateObj.getHours();
  if (hour >= 7 && hour < 15) return 'Shift 1';
  if (hour >= 15 && hour < 23) return 'Shift 2';
  return 'Shift 3';
}

function getLocalIsoDate(dateObj: Date): string {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const TVMonitorView: React.FC<TVMonitorViewProps> = ({ lang, onChangeLang, onExit }) => {
  const t = translations[lang];
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [now, setNow] = useState<Date>(() => new Date());
  const [monitorDate, setMonitorDate] = useState<string>(() => new Date().toISOString().slice(0, 10));
  const [shiftFilter, setShiftFilter] = useState<'ALL' | ShiftCode>('ALL');
  const [areaFilter, setAreaFilter] = useState<'ALL' | 'Cigarette' | 'Filter' | 'Primary'>('ALL');
  const [machineSearch, setMachineSearch] = useState('');
  const [sortField, setSortField] = useState<
    'area' | 'machine' | 'actual' | 'attainment' | 'oee' | 'scan' | 'reject'
  >('area');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [qtmFilter, setQtmFilter] = useState<'ALL' | 'Bad' | 'Good'>('ALL');
  const [scanOnlyAnomalies, setScanOnlyAnomalies] = useState(false);
  const [actionFilter, setActionFilter] = useState<'ALL' | 'Overdue' | 'Pending Verification' | 'Open'>('ALL');
  const [detailTarget, setDetailTarget] = useState<TVDetailTarget>(null);
  const [activeSlide, setActiveSlide] = useState<SlideIndex>(0);
  const [isAutoRotate, setIsAutoRotate] = useState(true);
  const [refreshSec, setRefreshSec] = useState<15 | 30 | 60>(30);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [slideProgress, setSlideProgress] = useState(0);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  // Subtle burn-in protection pixel offset (0, ±1px) updated every 4 minutes
  const [pixelShift, setPixelShift] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Data state
  const [dm, setDm] = useState<DailyMeetingPayload | null>(null);
  const [actions, setActions] = useState<ActionItem[]>([]);
  const [findings, setFindings] = useState<DataQualityFinding[]>([]);
  const [editLogs, setEditLogs] = useState<PlanEditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [connectionLost, setConnectionLost] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const shiftMonitorDate = useCallback((deltaDays: number) => {
    setMonitorDate((prev) => {
      const d = new Date(`${prev}T12:00:00Z`);
      d.setUTCDate(d.getUTCDate() + deltaDays);
      return d.toISOString().slice(0, 10);
    });
  }, []);

  const handleSortToggle = useCallback(
    (field: typeof sortField) => {
      if (sortField === field) {
        setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
      } else {
        setSortField(field);
        setSortDir(field === 'area' || field === 'machine' ? 'asc' : 'desc');
      }
    },
    [sortField]
  );

  const fetchAll = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      setIsRefreshing(true);
      try {
        const [dmRes, actRes, planRes] = await Promise.all([
          apiFetch<DailyMeetingPayload>(
            `/api/dashboard/daily-meeting?date=${encodeURIComponent(monitorDate)}&shift=${encodeURIComponent(
              shiftFilter
            )}`
          ),
          apiFetch<{ actions: ActionItem[]; today: string }>('/api/actions'),
          apiFetch<{ editLogs: PlanEditLog[]; findings: DataQualityFinding[] }>('/api/production-plan'),
        ]);
        setDm(dmRes);
        setActions(actRes.actions);
        setEditLogs(planRes.editLogs);
        setFindings(planRes.findings);
        setConnectionLost(false);
        setLastUpdated(new Date());
      } catch (err) {
        console.error('Wallboard refresh failed:', err);
        setConnectionLost(true);
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    [monitorDate, shiftFilter]
  );

  // Initial & date-change fetch
  useEffect(() => {
    fetchAll(false);
  }, [fetchAll]);

  // Background polling timer
  useEffect(() => {
    const id = window.setInterval(() => {
      fetchAll(true);
    }, refreshSec * 1000);
    return () => window.clearInterval(id);
  }, [fetchAll, refreshSec]);

  // Live clock + midnight date rollover check
  useEffect(() => {
    const tick = window.setInterval(() => {
      const current = new Date();
      setNow(current);
      const serverIso = current.toISOString().slice(0, 10);
      if (serverIso !== monitorDate && getLocalIsoDate(current) === monitorDate) {
        return;
      }
      if (serverIso > monitorDate) {
        setMonitorDate(serverIso);
      }
    }, 1000);
    return () => window.clearInterval(tick);
  }, [monitorDate]);

  // Subtle burn-in pixel shift every 4 minutes
  useEffect(() => {
    const offsets = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
      { x: -1, y: 0 },
      { x: -1, y: -1 },
    ];
    let idx = 0;
    const shiftId = window.setInterval(() => {
      idx = (idx + 1) % offsets.length;
      setPixelShift(offsets[idx]);
    }, 240000);
    return () => window.clearInterval(shiftId);
  }, []);

  // Screen Wake Lock API for always-on displays
  useEffect(() => {
    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    async function requestLock() {
      try {
        if ('wakeLock' in navigator && navigator.wakeLock) {
          const lock = await navigator.wakeLock.request('screen');
          if (cancelled) {
            await lock.release();
            return;
          }
          sentinel = lock;
          setWakeLockActive(true);
          lock.addEventListener('release', () => {
            if (!cancelled) setWakeLockActive(false);
          });
        }
      } catch {
        setWakeLockActive(false);
      }
    }

    requestLock();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        requestLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
      if (sentinel) {
        sentinel.release().catch(() => {});
      }
    };
  }, []);

  // Auto-rotate slide timer with progress bar (temporarily pauses while inspecting a detail drawer)
  useEffect(() => {
    if (!isAutoRotate || detailTarget !== null) {
      setSlideProgress(0);
      return;
    }
    const stepMs = 200;
    let elapsed = 0;
    setSlideProgress(0);
    const id = window.setInterval(() => {
      elapsed += stepMs;
      if (elapsed >= SLIDE_DURATION_MS) {
        elapsed = 0;
        setSlideProgress(0);
        setActiveSlide((prev) => ((prev + 1) % 5) as SlideIndex);
      } else {
        setSlideProgress((elapsed / SLIDE_DURATION_MS) * 100);
      }
    }, stepMs);
    return () => window.clearInterval(id);
  }, [isAutoRotate, activeSlide, detailTarget]);

  // Fullscreen sync
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await (containerRef.current || document.documentElement).requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore if fullscreen is blocked by embed policy
    }
  }, []);

  // Keyboard navigation for wallboard remote / kiosk
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'Escape') {
        if (detailTarget !== null) {
          setDetailTarget(null);
        } else if (!document.fullscreenElement) {
          onExit();
        }
        return;
      }
      if (e.key === 'ArrowRight') {
        setActiveSlide((p) => ((p + 1) % 5) as SlideIndex);
      } else if (e.key === 'ArrowLeft') {
        setActiveSlide((p) => ((p + 4) % 5) as SlideIndex);
      } else if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4' || e.key === '5') {
        setActiveSlide((Number(e.key) - 1) as SlideIndex);
      } else if (e.key === ' ') {
        e.preventDefault();
        setIsAutoRotate((v) => !v);
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [toggleFullscreen, onExit, detailTarget]);

  const activeShift = detectActiveShift(now);
  const timeLocale = lang === 'ko' ? 'ko-KR' : lang === 'id' ? 'id-ID' : 'en-GB';
  const dateLocale = lang === 'ko' ? 'ko-KR' : lang === 'id' ? 'id-ID' : 'en-US';
  const formattedClock = now.toLocaleTimeString(timeLocale, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const formattedDate = now.toLocaleDateString(dateLocale, {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const priorityAlerts = useMemo(() => {
    const items: Array<{
      id: string;
      level: 'red' | 'amber';
      category: string;
      text: string;
      ref: string;
      onClick: () => void;
    }> = [];

    for (const ipm of dm?.ipm || []) {
      if (ipm.exceedsLimit) {
        items.push({
          id: `ipm-${ipm.id}`,
          level: 'red',
          category: 'IPM Beetle',
          text: `${ipm.zoneName}: ${ipm.beetleCount} / ${ipm.beetleLimit}`,
          ref: ipm.zoneCode,
          onClick: () => setDetailTarget({ kind: 'ipm', record: ipm }),
        });
      }
    }

    for (const act of actions) {
      if (act.isOverdue) {
        items.push({
          id: `act-${act.id}`,
          level: 'red',
          category: 'Overdue',
          text: act.title,
          ref: `${act.actionCode} · ${act.dueDate}`,
          onClick: () => setDetailTarget({ kind: 'action', record: act }),
        });
      }
    }

    for (const kpi of dm?.kpis || []) {
      if (areaFilter !== 'ALL' && kpi.area !== areaFilter) continue;
      if (kpi.rejectStatus === 'red') {
        items.push({
          id: `rej-${kpi.id}`,
          level: 'red',
          category: 'Filter Reject',
          text: `${kpi.machineName} ${kpi.rejectRatePct.toFixed(2)}% (target ${kpi.rejectTargetPct.toFixed(2)}%)`,
          ref: `${kpi.machineCode} · ${kpi.shift}`,
          onClick: () => setDetailTarget({ kind: 'machine', record: kpi }),
        });
      } else if (kpi.scanRateWarning) {
        items.push({
          id: `scan-${kpi.id}`,
          level: 'amber',
          category: 'Scan Rate',
          text: `${kpi.machineName} ${kpi.scanRatePct.toFixed(1)}% (>100%)`,
          ref: `${kpi.machineCode} · ${kpi.shift}`,
          onClick: () => setDetailTarget({ kind: 'machine', record: kpi }),
        });
      }
    }

    for (const q of dm?.qtmMeasurements || []) {
      if (q.overallResult === 'Bad') {
        items.push({
          id: `qtm-${q.id}`,
          level: 'red',
          category: `QTM ${q.area}`,
          text: `${q.equipmentName} — Lot ${q.lotId}`,
          ref: `${q.orderId} #${q.seq}`,
          onClick: () => setDetailTarget({ kind: 'qtm', record: q }),
        });
      }
    }

    for (const row of (dm?.scanRateMatrix || []).slice(0, 3)) {
      if (row.hasNegative) {
        items.push({
          id: `smat-neg-${row.id}`,
          level: 'red',
          category: 'Scan Negatif',
          text: `${row.date}: ${pickLang(
            lang,
            'Komponen bernilai negatif terdeteksi',
            'Negative component scan rate detected',
            '음수 구성품 스캔율이 감지되었습니다'
          )}`,
          ref: 'Scan Matrix',
          onClick: () => {
            setScanOnlyAnomalies(true);
            setActiveSlide(3);
          },
        });
      }
    }

    return items.slice(0, 8);
  }, [dm, actions, lang, areaFilter]);

  const slides: Array<{ id: SlideIndex; label: string }> = [
    { id: 0, label: `01. ${t.tvSlideOverview}` },
    { id: 1, label: `02. ${pickLang(lang, 'Analisa', 'Analytics', '분석')}` },
    { id: 2, label: `03. ${t.tvSlideMachines}` },
    { id: 3, label: `04. ${t.tvSlideQuality}` },
    { id: 4, label: `05. ${t.tvSlideActions}` },
  ];

  const ipmAlertsCount = (dm?.ipm || []).filter((i) => i.exceedsLimit).length;
  const qtmGoodCount = (dm?.qtmMeasurements || []).filter((q) => q.overallResult === 'Good').length;
  const qtmBadCount = (dm?.qtmMeasurements || []).filter((q) => q.overallResult === 'Bad').length;
  const filteredQtmList = useMemo(() => {
    const base = dm?.qtmMeasurements || [];
    if (qtmFilter === 'ALL') return base;
    return base.filter((q) => q.overallResult === qtmFilter);
  }, [dm, qtmFilter]);

  const filteredScanRows = useMemo(() => {
    const base = (dm?.scanRateMatrix || []).slice(0, 14);
    if (!scanOnlyAnomalies) return base;
    return base.filter((r) => r.hasAbove100 || r.hasNegative);
  }, [dm, scanOnlyAnomalies]);

  const openFindings = findings.filter((f) => f.status === 'Open');
  const pendingLogs = editLogs.filter((l) => l.status === 'Pending');
  const overdueActionsList = actions.filter((a) => a.isOverdue);
  const filteredActionsList = useMemo(() => {
    let list = [...actions];
    if (areaFilter !== 'ALL') {
      list = list.filter((a) => a.area === areaFilter);
    }
    if (actionFilter === 'Overdue') {
      list = list.filter((a) => a.isOverdue);
    } else if (actionFilter === 'Pending Verification') {
      list = list.filter((a) => a.status === 'Pending Verification');
    } else if (actionFilter === 'Open') {
      list = list.filter((a) => a.status === 'Open' || a.status === 'In Progress');
    }
    return list.sort((a, b) => Number(b.isOverdue) - Number(a.isOverdue) || a.dueDate.localeCompare(b.dueDate));
  }, [actions, areaFilter, actionFilter]);

  const sortedKpis = useMemo(() => {
    const areaOrder = { Cigarette: 0, Filter: 1, Primary: 2 };
    const query = machineSearch.trim().toLowerCase();
    const list = (dm?.kpis || []).filter((k) => {
      if (areaFilter !== 'ALL' && k.area !== areaFilter) return false;
      if (query) {
        return (
          k.machineCode.toLowerCase().includes(query) ||
          k.machineName.toLowerCase().includes(query) ||
          k.area.toLowerCase().includes(query)
        );
      }
      return true;
    });

    const mult = sortDir === 'asc' ? 1 : -1;
    return list.sort((a, b) => {
      switch (sortField) {
        case 'machine':
          return mult * a.machineCode.localeCompare(b.machineCode);
        case 'actual':
          return mult * (a.actualQty - b.actualQty);
        case 'attainment':
          return mult * (a.volumeAttainmentPct - b.volumeAttainmentPct);
        case 'oee':
          return mult * (a.oeePct - b.oeePct);
        case 'scan':
          return mult * (a.scanRatePct - b.scanRatePct);
        case 'reject':
          return mult * (a.rejectRatePct - b.rejectRatePct);
        case 'area':
        default:
          return (
            mult *
            (areaOrder[a.area] - areaOrder[b.area] ||
              a.shift.localeCompare(b.shift) ||
              a.machineCode.localeCompare(b.machineCode))
          );
      }
    });
  }, [dm, areaFilter, machineSearch, sortField, sortDir]);

  const todayIso = dm?.today || new Date().toISOString().slice(0, 10);

  return (
    <div
      ref={containerRef}
      className="h-screen w-screen overflow-hidden bg-slate-950 text-slate-100 flex flex-col select-none"
    >
      {/* Top Broadcast Header */}
      <header className="relative h-16 px-5 bg-slate-900/95 border-b border-slate-800 flex items-center justify-between gap-4 shrink-0">
        <div className="ktng-ribbon-bar h-[2.5px] w-full absolute top-0 left-0 right-0 opacity-90" aria-hidden="true" />
        {/* Left: Brand & Live Clock */}
        <div className="flex items-center gap-4 min-w-0">
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="bg-white rounded-md px-2 py-1 shadow-sm shrink-0">
              <img
                src="/assets/aistudio/5._LOGO_KT_G_ce9f7e36.jpg"
                alt="KT&G"
                className="h-5 w-auto object-contain block"
              />
            </div>
            <span className="h-4 w-px bg-slate-700 shrink-0" aria-hidden="true" />
            <span className="text-sm font-bold tracking-tight text-white whitespace-nowrap">
              {t.appTitle}
            </span>
          </div>

          <div className="hidden md:flex items-center gap-2.5 text-xs text-slate-400 border-l border-slate-800 pl-4 whitespace-nowrap">
            <Clock className="w-3.5 h-3.5 text-slate-500" />
            <span className="font-mono tabular-nums text-sm font-semibold text-slate-100">
              {formattedClock}
            </span>
            <span aria-hidden="true">·</span>
            <span>{formattedDate}</span>
            <span aria-hidden="true">·</span>
            <span className="text-blue-400 font-medium">{activeShift}</span>
          </div>
        </div>

        {/* Center: Slide Selector */}
        <nav className="hidden lg:flex items-center gap-0.5 p-1 bg-slate-950 border border-slate-800 rounded-lg">
          {slides.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setActiveSlide(s.id)}
              className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeSlide === s.id
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900'
              }`}
            >
              {s.label}
            </button>
          ))}
        </nav>

        {/* Right: Always-on Controls */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsAutoRotate((v) => !v)}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors flex items-center gap-1.5 whitespace-nowrap ${
              isAutoRotate
                ? 'bg-slate-800 border-slate-700 text-emerald-400'
                : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-white'
            }`}
            title={isAutoRotate ? t.tvAutoRotate : t.tvPaused}
          >
            {isAutoRotate ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">{isAutoRotate ? t.tvAutoRotate : t.tvPaused}</span>
          </button>

          <select
            aria-label={t.tvRefreshEvery}
            value={refreshSec}
            onChange={(e) => setRefreshSec(Number(e.target.value) as 15 | 30 | 60)}
            className="px-2 py-1.5 text-xs font-mono bg-slate-950 text-slate-200 border border-slate-800 rounded-lg focus:outline-none"
          >
            <option value={15}>15s</option>
            <option value={30}>30s</option>
            <option value={60}>60s</option>
          </select>

          <button
            type="button"
            onClick={() => fetchAll(true)}
            className="p-1.5 text-slate-300 hover:text-white bg-slate-950 border border-slate-800 rounded-lg transition-colors"
            title={t.tvRefreshEvery}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
          </button>

          <div className="hidden sm:flex items-center gap-0.5 p-0.5 bg-slate-950 border border-slate-800 rounded-lg">
            <Globe className="w-3 h-3 text-slate-500 ml-1 mr-0.5" />
            <button
              type="button"
              onClick={() => onChangeLang('id')}
              className={`px-1.5 py-1 text-[11px] font-medium rounded ${
                lang === 'id' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              ID
            </button>
            <button
              type="button"
              onClick={() => onChangeLang('en')}
              className={`px-1.5 py-1 text-[11px] font-medium rounded ${
                lang === 'en' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => onChangeLang('ko')}
              className={`px-1.5 py-1 text-[11px] font-medium rounded ${
                lang === 'ko' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              KO
            </button>
          </div>

          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-1.5 text-slate-300 hover:text-white bg-slate-950 border border-slate-800 rounded-lg transition-colors"
            title={isFullscreen ? t.tvExitFullscreen : t.tvFullscreen}
          >
            {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            onClick={onExit}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:text-white bg-slate-950 border border-slate-800 hover:border-slate-700 rounded-lg flex items-center gap-1 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{t.tvExitMode}</span>
          </button>
        </div>

        {/* Auto-rotation progress hairline */}
        {isAutoRotate && detailTarget === null && (
          <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-slate-800/80 overflow-hidden">
            <div
              className="ktng-ribbon-bar h-full transition-[width] duration-200 ease-linear"
              style={{ width: `${slideProgress}%` }}
            />
          </div>
        )}
      </header>

      {/* Interactive Filter Strip (Date, Shift, Area) */}
      <div className="px-5 py-2 bg-slate-900/70 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2.5 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          {/* Date Selector */}
          <div className="flex items-center bg-slate-950 border border-slate-800 rounded-lg overflow-hidden">
            <button
              type="button"
              onClick={() => shiftMonitorDate(-1)}
              className="px-1.5 py-1 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              aria-label={pickLang(lang, 'Hari sebelumnya', 'Previous day', '이전 날짜')}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <input
              type="date"
              value={monitorDate}
              onChange={(e) => e.target.value && setMonitorDate(e.target.value)}
              className="bg-transparent text-slate-100 font-mono text-[11px] px-1.5 py-1 focus:outline-none [color-scheme:dark]"
            />
            <button
              type="button"
              onClick={() => shiftMonitorDate(1)}
              className="px-1.5 py-1 text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              aria-label={pickLang(lang, 'Hari berikutnya', 'Next day', '다음 날짜')}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {monitorDate !== todayIso && (
            <button
              type="button"
              onClick={() => setMonitorDate(todayIso)}
              className="px-2 py-1 rounded-md bg-blue-600/20 border border-blue-500/40 text-blue-300 hover:bg-blue-600/30 font-medium text-[11px] transition-colors"
            >
              {t.tvTodayLabel}
            </button>
          )}

          <span className="h-4 w-px bg-slate-800 hidden sm:inline-block" aria-hidden="true" />

          {/* Shift Filter */}
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-950 border border-slate-800 rounded-lg">
            {(['ALL', 'Shift 1', 'Shift 2', 'Shift 3'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setShiftFilter(s)}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                  shiftFilter === s
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {s === 'ALL' ? pickLang(lang, 'Semua Shift', 'All Shifts', '전체 교대') : s.replace('Shift ', 'S')}
              </button>
            ))}
          </div>

          <span className="h-4 w-px bg-slate-800 hidden sm:inline-block" aria-hidden="true" />

          {/* Area Filter */}
          <div className="flex items-center gap-0.5 p-0.5 bg-slate-950 border border-slate-800 rounded-lg">
            {(['ALL', 'Cigarette', 'Filter', 'Primary'] as const).map((area) => (
              <button
                key={area}
                type="button"
                onClick={() => setAreaFilter(area)}
                className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                  areaFilter === area
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {area === 'ALL' ? pickLang(lang, 'Semua Area', 'All Areas', '전체 구역') : area}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-slate-400">
          {(areaFilter !== 'ALL' || shiftFilter !== 'ALL' || machineSearch) && (
            <button
              type="button"
              onClick={() => {
                setAreaFilter('ALL');
                setShiftFilter('ALL');
                setMachineSearch('');
                setActionFilter('ALL');
              }}
              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center gap-1 transition-colors"
            >
              <X className="w-3 h-3" />
              {pickLang(lang, 'Reset Filter', 'Reset', '초기화')}
            </button>
          )}
          <span className="hidden lg:inline">
            {pickLang(
              lang,
              'Klik kartu/baris untuk detail · Tombol 1–5 pindah slide',
              'Click any card/row for details · Keys 1–5 switch slides',
              '카드/행 클릭 시 상세 보기 · 숫자 1–5 슬라이드 이동'
            )}
          </span>
        </div>
      </div>

      {/* Connection Warning Banner */}
      {connectionLost && (
        <div className="px-6 py-2 bg-red-950/90 border-b border-red-800 text-xs text-red-200 flex items-center justify-center gap-2 shrink-0">
          <WifiOff className="w-4 h-4" />
          <span>{t.tvConnectionLost}</span>
        </div>
      )}

      {/* Main Wallboard Canvas */}
      <main
        className="flex-1 overflow-hidden p-5 lg:p-6 flex flex-col transition-transform duration-1000"
        style={{ transform: `translate(${pixelShift.x}px, ${pixelShift.y}px)` }}
      >
        {loading && !dm ? (
          <div className="flex-1 flex items-center justify-center text-slate-400 text-base">
            {t.loading}
          </div>
        ) : (
          <>
            {/* SLIDE 0: EXECUTIVE OVERVIEW */}
            {activeSlide === 0 && dm && (
              <div className="flex-1 flex flex-col gap-5 min-h-0">
                {/* Row 1: 4 Hero Pillars (clickable to drill into area / actions) */}
                <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 shrink-0">
                  {dm.summaries.map((sum) => {
                    const attColor =
                      sum.volumeAttainmentPct >= 98
                        ? 'text-emerald-400'
                        : sum.volumeAttainmentPct >= 92
                        ? 'text-amber-400'
                        : 'text-red-400';
                    const oeeColor =
                      sum.oeePct >= 85
                        ? 'text-emerald-400'
                        : sum.oeePct >= 75
                        ? 'text-amber-400'
                        : 'text-red-400';
                    const isSelected = areaFilter === sum.area;

                    return (
                      <button
                        key={sum.area}
                        type="button"
                        onClick={() => {
                          setAreaFilter(sum.area);
                          setActiveSlide(2);
                        }}
                        className={`text-left bg-slate-900 border rounded-xl p-5 flex flex-col justify-between gap-4 transition-all hover:border-blue-500/70 hover:bg-slate-900/80 cursor-pointer ${
                          isSelected ? 'border-blue-500 ring-1 ring-blue-500/40' : 'border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs text-slate-400 w-full">
                          <span className="text-lg font-bold text-white tracking-tight">{sum.area}</span>
                          <span className="font-mono tabular-nums">{sum.machineCount} line</span>
                        </div>

                        <div className="grid grid-cols-2 gap-4 w-full">
                          <div>
                            <div className="text-xs text-slate-400">{t.volumeAttainment}</div>
                            <div className={`text-4xl font-bold font-mono tabular-nums mt-1 ${attColor}`}>
                              {sum.volumeAttainmentPct.toFixed(1)}%
                            </div>
                          </div>
                          <div>
                            <div className="text-xs text-slate-400">{t.oeeLabel}</div>
                            <div className={`text-4xl font-bold font-mono tabular-nums mt-1 ${oeeColor}`}>
                              {sum.oeePct.toFixed(1)}%
                            </div>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-300 w-full">
                          <span>
                            {t.scanRateLabel}:{' '}
                            <strong
                              className={`font-mono tabular-nums ${
                                sum.scanWarnings > 0 ? 'text-amber-400' : 'text-slate-100'
                              }`}
                            >
                              {sum.avgScanRatePct.toFixed(1)}%
                            </strong>
                            {sum.scanWarnings > 0 && ' (>100%)'}
                          </span>
                          {sum.area === 'Filter' && (
                            <span>
                              Reject:{' '}
                              <strong className="font-mono tabular-nums text-white">
                                {sum.avgRejectRatePct.toFixed(2)}%
                              </strong>
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}

                  {/* 4th Block: IPM & Action Governance (clickable to jump to Slide 3) */}
                  <button
                    type="button"
                    onClick={() => {
                      setActionFilter(dm.actionSummary.overdueActions > 0 ? 'Overdue' : 'ALL');
                      setActiveSlide(4);
                    }}
                    className="text-left bg-slate-900 border border-slate-800 hover:border-blue-500/70 rounded-xl p-5 flex flex-col justify-between gap-4 transition-all cursor-pointer"
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400 w-full">
                      <span className="text-lg font-bold text-white tracking-tight">IPM &amp; Actions</span>
                      <span>{dm.date}</span>
                    </div>

                    <div className="grid grid-cols-2 gap-4 w-full">
                      <div>
                        <div className="text-xs text-slate-400">{t.overdueStat}</div>
                        <div
                          className={`text-4xl font-bold font-mono tabular-nums mt-1 ${
                            dm.actionSummary.overdueActions > 0 ? 'text-red-400' : 'text-emerald-400'
                          }`}
                        >
                          {dm.actionSummary.overdueActions}
                        </div>
                      </div>
                      <div>
                        <div className="text-xs text-slate-400">IPM Alert</div>
                        <div
                          className={`text-4xl font-bold font-mono tabular-nums mt-1 ${
                            ipmAlertsCount > 0 ? 'text-red-400' : 'text-emerald-400'
                          }`}
                        >
                          {ipmAlertsCount}
                        </div>
                      </div>
                    </div>

                    <div className="pt-3 border-t border-slate-800 flex items-center justify-between text-xs text-slate-300 w-full">
                      <span>
                        {t.openActionsStat}:{' '}
                        <strong className="font-mono tabular-nums text-white">
                          {dm.actionSummary.openActions}
                        </strong>
                      </span>
                      <span>
                        Plan Pending:{' '}
                        <strong className="font-mono tabular-nums text-amber-400">
                          {dm.actionSummary.pendingPlanEdits}
                        </strong>
                      </span>
                    </div>
                  </button>
                </div>

                {/* Row 2: Machine Attainment Bars + Priority Alerts */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0">
                  {/* Left: Attainment Bar Board */}
                  <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col min-h-0">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-800 shrink-0">
                      <h2 className="text-base font-semibold text-white">{t.tvAllMachines}</h2>
                      <button
                        type="button"
                        onClick={() => setActiveSlide(2)}
                        className="text-xs text-blue-400 hover:text-blue-300 font-medium transition-colors"
                      >
                        {pickLang(lang, 'Lihat Tabel Lengkap →', 'Full Table →', '전체 표 보기 →')}
                      </button>
                    </div>

                    <div className="flex-1 overflow-auto flex flex-col justify-between gap-1.5 pt-2">
                      {sortedKpis.slice(0, 8).map((k) => {
                        const clampedWidth = Math.min(100, Math.max(4, k.volumeAttainmentPct));
                        const barColor =
                          k.volumeAttainmentPct >= 98
                            ? 'bg-emerald-500'
                            : k.volumeAttainmentPct >= 92
                            ? 'bg-amber-500'
                            : 'bg-red-500';
                        return (
                          <button
                            key={k.id}
                            type="button"
                            onClick={() => setDetailTarget({ kind: 'machine', record: k })}
                            className="w-full text-left grid grid-cols-12 items-center gap-3 text-sm px-2 py-1.5 rounded-lg hover:bg-slate-800/70 transition-colors cursor-pointer"
                          >
                            <div className="col-span-4 truncate">
                              <span className="font-semibold text-white">{k.machineCode}</span>
                              <span className="text-slate-400 text-xs ml-2">
                                {k.area} · {k.shift}
                              </span>
                            </div>
                            <div className="col-span-5 h-3 bg-slate-800 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${barColor}`}
                                style={{ width: `${clampedWidth}%` }}
                              />
                            </div>
                            <div className="col-span-3 text-right font-mono tabular-nums text-xs">
                              <span className="text-white font-semibold">
                                {k.volumeAttainmentPct.toFixed(1)}%
                              </span>
                              <span className="text-slate-500 mx-1.5">/</span>
                              <span className="text-slate-300">{k.oeePct.toFixed(1)}%</span>
                            </div>
                          </button>
                        );
                      })}
                      {sortedKpis.length === 0 && (
                        <div className="flex-1 flex items-center justify-center text-xs text-slate-500">
                          {pickLang(lang, 'Tidak ada data mesin untuk filter ini.', 'No machine data for this filter.', '선택한 조건의 설비 데이터가 없습니다.')}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right: Priority Alerts Feed */}
                  <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col min-h-0">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-800 shrink-0">
                      <h2 className="text-base font-semibold text-white">{t.tvPriorityAlerts}</h2>
                      <span className="font-mono tabular-nums text-xs text-slate-400">
                        {priorityAlerts.length}
                      </span>
                    </div>

                    {priorityAlerts.length === 0 ? (
                      <div className="flex-1 flex flex-col items-center justify-center gap-2 text-emerald-400 text-sm">
                        <CheckCircle2 className="w-8 h-8" />
                        <span>{t.tvNoAlerts}</span>
                      </div>
                    ) : (
                      <div className="flex-1 overflow-auto divide-y divide-slate-800 pt-1">
                        {priorityAlerts.slice(0, 6).map((al) => (
                          <button
                            key={al.id}
                            type="button"
                            onClick={al.onClick}
                            className="w-full text-left py-2.5 px-2 -mx-2 rounded-lg hover:bg-slate-800/70 transition-colors flex items-start justify-between gap-3 cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div
                                className={`text-xs font-semibold ${
                                  al.level === 'red' ? 'text-red-400' : 'text-amber-400'
                                }`}
                              >
                                {al.category}
                              </div>
                              <div className="text-sm text-slate-100 truncate mt-0.5">{al.text}</div>
                            </div>
                            <span className="text-xs font-mono text-slate-400 shrink-0">{al.ref}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Row 3: Latest Scan Rate Snapshot (clickable to jump to Slide 2 matrix) */}
                {dm.scanRateMatrix.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveSlide(3)}
                    className="w-full text-left bg-slate-900 border border-slate-800 hover:border-blue-500/60 rounded-xl px-5 py-3.5 flex items-center justify-between gap-4 overflow-x-auto shrink-0 transition-colors cursor-pointer"
                  >
                    <div className="shrink-0">
                      <div className="text-xs font-semibold text-white">Scan Rate Matrix</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {dm.scanRateMatrix[0].date}
                      </div>
                    </div>
                    <div className="flex items-center gap-6 text-xs">
                      {[
                        ['Total', dm.scanRateMatrix[0].totalPct],
                        ['CIG. PAPER', dm.scanRateMatrix[0].cigPaperPct],
                        ['FILTER', dm.scanRateMatrix[0].filterPct],
                        ['TIP PAPER', dm.scanRateMatrix[0].tipPaperPct],
                        ['IN. LINER', dm.scanRateMatrix[0].inLinerPct],
                        ['IN. FRAME', dm.scanRateMatrix[0].inFramePct],
                        ['HARD PACK', dm.scanRateMatrix[0].hardPackPct],
                        ['HARD CARTON', dm.scanRateMatrix[0].hardCartonPct],
                        ['OPP FILM', dm.scanRateMatrix[0].oppFilmPct],
                      ].map(([label, rawVal]) => {
                        const val = rawVal as number | null;
                        const colorClass =
                          val === null
                            ? 'text-slate-500'
                            : val < 0
                            ? 'text-red-400'
                            : val > 100
                            ? 'text-amber-400'
                            : 'text-emerald-400';
                        return (
                          <div key={String(label)} className="text-right shrink-0">
                            <div className="text-[10px] text-slate-400">{label}</div>
                            <div className={`text-sm font-mono tabular-nums font-semibold ${colorClass}`}>
                              {val !== null ? `${val.toFixed(1)}%` : '-'}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </button>
                )}
              </div>
            )}

            {/* SLIDE 1: VISUAL ANALYTICS (Broadcast Recharts Dashboard) */}
            {activeSlide === 1 && (
              <AnalyticsDashboardView
                lang={lang}
                tvMode
                externalArea={areaFilter}
                externalShift={shiftFilter}
                refreshSignal={lastUpdated ? lastUpdated.getTime() : 0}
                onAreaChange={setAreaFilter}
                onInspectArea={(area) => {
                  setAreaFilter(area);
                  setActiveSlide(2);
                }}
                onSelectActionFilter={(filter) => {
                  setActionFilter(filter);
                  setActiveSlide(4);
                }}
              />
            )}

            {/* SLIDE 2: MACHINES & SHIFT KPIs (Sortable, searchable, click row for detail) */}
            {activeSlide === 2 && dm && (
              <div className="flex-1 bg-slate-900 border border-slate-800 rounded-xl flex flex-col overflow-hidden min-h-0">
                <div className="px-6 py-3.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
                  <div>
                    <h2 className="text-xl font-bold text-white">
                      {areaFilter === 'ALL' ? 'Cigarette · Filter · Primary' : areaFilter}
                    </h2>
                    <p className="text-xs text-slate-400 mt-0.5">
                      {sortedKpis.length}{' '}
                      {pickLang(lang, 'baris mesin ditampilkan', 'machine rows shown', '개 설비 행 표시')} ·{' '}
                      {t.volumeAttainment} · {t.oeeLabel} · {t.scanRateLabel}
                    </p>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={machineSearch}
                        onChange={(e) => setMachineSearch(e.target.value)}
                        placeholder={pickLang(lang, 'Cari kode / mesin...', 'Search code / machine...', '설비명/코드 검색...')}
                        className="pl-8 pr-7 py-1.5 w-48 sm:w-56 text-xs bg-slate-950 border border-slate-800 focus:border-blue-500 rounded-lg text-slate-100 placeholder:text-slate-500 focus:outline-none"
                      />
                      {machineSearch && (
                        <button
                          type="button"
                          onClick={() => setMachineSearch('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
                          aria-label="Clear search"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="font-mono text-xs text-slate-400 hidden sm:block">{dm.date}</div>
                  </div>
                </div>

                <div className="flex-1 overflow-auto">
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-950/95 border-b border-slate-800 text-xs font-semibold text-slate-400">
                      <tr>
                        <th className="py-3 px-5">
                          <button
                            type="button"
                            onClick={() => handleSortToggle('area')}
                            className="inline-flex items-center gap-1 hover:text-white transition-colors"
                          >
                            Area <ArrowUpDown className="w-3 h-3 opacity-60" />
                          </button>
                        </th>
                        <th className="py-3 px-5">
                          <button
                            type="button"
                            onClick={() => handleSortToggle('machine')}
                            className="inline-flex items-center gap-1 hover:text-white transition-colors"
                          >
                            {t.machineCol} <ArrowUpDown className="w-3 h-3 opacity-60" />
                          </button>
                        </th>
                        <th className="py-3 px-5">{t.shiftCol}</th>
                        <th className="py-3 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => handleSortToggle('actual')}
                            className="inline-flex items-center gap-1 hover:text-white transition-colors ml-auto"
                          >
                            {t.planActualCol} <ArrowUpDown className="w-3 h-3 opacity-60" />
                          </button>
                        </th>
                        <th className="py-3 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => handleSortToggle('attainment')}
                            className="inline-flex items-center gap-1 hover:text-white transition-colors ml-auto"
                          >
                            {t.volumeAttainment} <ArrowUpDown className="w-3 h-3 opacity-60" />
                          </button>
                        </th>
                        <th className="py-3 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => handleSortToggle('oee')}
                            className="inline-flex items-center gap-1 hover:text-white transition-colors ml-auto"
                          >
                            {t.oeeLabel} <ArrowUpDown className="w-3 h-3 opacity-60" />
                          </button>
                        </th>
                        <th className="py-3 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => handleSortToggle('scan')}
                            className="inline-flex items-center gap-1 hover:text-white transition-colors ml-auto"
                          >
                            {t.scanRateLabel} <ArrowUpDown className="w-3 h-3 opacity-60" />
                          </button>
                        </th>
                        <th className="py-3 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => handleSortToggle('reject')}
                            className="inline-flex items-center gap-1 hover:text-white transition-colors ml-auto"
                          >
                            {t.rejectRateFilter} <ArrowUpDown className="w-3 h-3 opacity-60" />
                          </button>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800 text-sm">
                      {sortedKpis.map((row) => (
                        <tr
                          key={row.id}
                          onClick={() => setDetailTarget({ kind: 'machine', record: row })}
                          className="hover:bg-slate-800/60 transition-colors cursor-pointer"
                        >
                          <td className="py-3.5 px-5 font-semibold text-slate-200">{row.area}</td>
                          <td className="py-3.5 px-5">
                            <div className="font-semibold text-white">{row.machineName}</div>
                            <div className="text-xs font-mono text-slate-400">{row.machineCode}</div>
                          </td>
                          <td className="py-3.5 px-5 text-slate-300 whitespace-nowrap">{row.shift}</td>
                          <td className="py-3.5 px-5 text-right font-mono tabular-nums">
                            <span className="text-white font-semibold">{row.actualQty.toLocaleString()}</span>
                            <span className="text-slate-500 text-xs block">/ {row.planQty.toLocaleString()}</span>
                          </td>
                          <td
                            className={`py-3.5 px-5 text-right font-mono tabular-nums text-lg font-bold ${
                              row.volumeAttainmentPct >= 98
                                ? 'text-emerald-400'
                                : row.volumeAttainmentPct >= 92
                                ? 'text-amber-400'
                                : 'text-red-400'
                            }`}
                          >
                            {row.volumeAttainmentPct.toFixed(1)}%
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono tabular-nums text-lg font-bold text-slate-100">
                            {row.oeePct.toFixed(1)}%
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono tabular-nums">
                            <span
                              className={`font-bold text-base ${
                                row.scanRateWarning ? 'text-amber-400' : 'text-slate-200'
                              }`}
                            >
                              {row.scanRatePct.toFixed(1)}%
                            </span>
                            {row.scanRateWarning && (
                              <span className="block text-[11px] text-amber-400">&gt;100% alert</span>
                            )}
                          </td>
                          <td className="py-3.5 px-5 text-right font-mono tabular-nums">
                            {row.area === 'Filter' && row.rejectStatus ? (
                              <div>
                                <span
                                  className={`font-bold text-base ${
                                    row.rejectStatus === 'green'
                                      ? 'text-emerald-400'
                                      : row.rejectStatus === 'yellow'
                                      ? 'text-amber-400'
                                      : 'text-red-400'
                                  }`}
                                >
                                  {row.rejectRatePct.toFixed(2)}%
                                </span>
                                <span className="block text-[11px] text-slate-400">
                                  {row.rejectStatus === 'green'
                                    ? t.statusGreen
                                    : row.rejectStatus === 'yellow'
                                    ? t.statusYellow
                                    : t.statusRed}{' '}
                                  · Target {row.rejectTargetPct.toFixed(2)}%
                                </span>
                              </div>
                            ) : (
                              <span className="text-slate-400">{row.rejectRatePct.toFixed(2)}%</span>
                            )}
                          </td>
                        </tr>
                      ))}
                      {sortedKpis.length === 0 && (
                        <tr>
                          <td colSpan={8} className="py-12 text-center text-sm text-slate-500">
                            {pickLang(
                              lang,
                              'Tidak ada mesin yang sesuai filter atau pencarian.',
                              'No machines match the current filter or search.',
                              '검색 조건에 맞는 설비가 없습니다.'
                            )}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* SLIDE 3: IPM, QTM & SCAN RATE MATRIX (Interactive click-to-inspect & filters) */}
            {activeSlide === 3 && dm && (
              <div className="flex-1 flex flex-col gap-4 min-h-0">
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 shrink-0">
                  {/* IPM Zones */}
                  <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col gap-3">
                    <div className="flex items-center justify-between pb-2.5 border-b border-slate-800">
                      <h2 className="text-base font-bold text-white flex items-center gap-2">
                        <Bug className="w-4 h-4 text-slate-400" />
                        <span>{t.ipmTitle}</span>
                      </h2>
                      <span className="text-xs font-mono text-slate-400">{dm.date}</span>
                    </div>
                    <div className="space-y-2.5 max-h-60 overflow-auto pr-1">
                      {dm.ipm.map((zone) => (
                        <button
                          key={zone.id}
                          type="button"
                          onClick={() => setDetailTarget({ kind: 'ipm', record: zone })}
                          className={`w-full text-left p-3.5 rounded-lg border flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                            zone.exceedsLimit
                              ? 'bg-red-950/30 border-red-800/80 hover:border-red-500'
                              : 'bg-slate-950/60 border-slate-800 hover:border-blue-500/60'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-semibold text-white truncate">{zone.zoneName}</div>
                            <div className="text-xs text-slate-400">
                              <span className="font-mono">{zone.zoneCode}</span> · RH {zone.humidityPct.toFixed(1)}% ·{' '}
                              {zone.exceedsLimit ? (
                                <span className="text-red-400 font-medium">{t.beetleExceeded}</span>
                              ) : (
                                <span className="text-emerald-400">{t.beetleNormal}</span>
                              )}
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0">
                            <span
                              className={`text-2xl font-bold ${
                                zone.exceedsLimit ? 'text-red-400' : 'text-emerald-400'
                              }`}
                            >
                              {zone.beetleCount}
                            </span>
                            <span className="text-sm text-slate-500"> / {zone.beetleLimit}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* QTM Summary */}
                  <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col gap-3 overflow-hidden">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
                      <h2 className="text-base font-bold text-white">QTM Physical Measurement</h2>
                      <div className="flex items-center gap-1 p-0.5 bg-slate-950 border border-slate-800 rounded-lg text-[11px] font-mono tabular-nums">
                        <button
                          type="button"
                          onClick={() => setQtmFilter('ALL')}
                          className={`px-2 py-0.5 rounded transition-colors ${
                            qtmFilter === 'ALL' ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-white'
                          }`}
                        >
                          All ({dm.qtmMeasurements.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setQtmFilter('Good')}
                          className={`px-2 py-0.5 rounded transition-colors ${
                            qtmFilter === 'Good'
                              ? 'bg-emerald-700 text-white'
                              : 'text-emerald-400 hover:text-emerald-300'
                          }`}
                        >
                          {t.tvGoodLabel} ({qtmGoodCount})
                        </button>
                        <button
                          type="button"
                          onClick={() => setQtmFilter('Bad')}
                          className={`px-2 py-0.5 rounded transition-colors ${
                            qtmFilter === 'Bad'
                              ? 'bg-red-700 text-white'
                              : 'text-red-400 hover:text-red-300'
                          }`}
                        >
                          {t.tvBadLabel} ({qtmBadCount})
                        </button>
                      </div>
                    </div>

                    <div className="overflow-auto max-h-60">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead className="sticky top-0 bg-slate-900 border-b border-slate-800 text-slate-400">
                          <tr>
                            <th className="py-2 pr-3">Area · Eq</th>
                            <th className="py-2 px-3">Order / Lot</th>
                            <th className="py-2 px-3 text-right">Weight</th>
                            <th className="py-2 px-3 text-right">Circum</th>
                            <th className="py-2 px-3 text-right">RPD</th>
                            <th className="py-2 pl-3 text-right">Result</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {filteredQtmList.slice(0, 10).map((q) => (
                            <tr
                              key={q.id}
                              onClick={() => setDetailTarget({ kind: 'qtm', record: q })}
                              className="hover:bg-slate-800/60 transition-colors cursor-pointer"
                            >
                              <td className="py-2.5 pr-3">
                                <span className="font-semibold text-white">{q.area}</span>
                                <span className="text-slate-400 font-mono ml-1.5">{q.equipmentId}</span>
                              </td>
                              <td className="py-2.5 px-3 font-mono text-slate-300 truncate max-w-[180px]">
                                {q.orderId} #{q.seq}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                                {q.weightAvg !== null ? q.weightAvg.toFixed(1) : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                                {q.circumAvg !== null ? q.circumAvg.toFixed(2) : '-'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-200">
                                {q.rpdAvg !== null ? q.rpdAvg.toFixed(1) : '-'}
                              </td>
                              <td className="py-2.5 pl-3 text-right font-semibold">
                                {q.overallResult === 'Bad' ? (
                                  <span className="text-red-400 inline-flex items-center gap-1">
                                    <AlertTriangle className="w-3.5 h-3.5" />
                                    Bad
                                  </span>
                                ) : (
                                  <span className="text-emerald-400">Good</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* Multi-day Scan Rate Matrix */}
                <div className="flex-1 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col min-h-0">
                  <div className="px-5 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 shrink-0">
                    <h2 className="text-base font-bold text-white">Daily Material Scan Rate Matrix</h2>
                    <div className="flex items-center gap-3 text-xs">
                      <span className="text-slate-400 hidden sm:inline">
                        Amber: &gt;100% · Red: Negative (&lt;0%)
                      </span>
                      <button
                        type="button"
                        onClick={() => setScanOnlyAnomalies((v) => !v)}
                        className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors ${
                          scanOnlyAnomalies
                            ? 'bg-amber-500/20 border-amber-500/50 text-amber-300'
                            : 'bg-slate-950 border-slate-800 text-slate-300 hover:text-white'
                        }`}
                      >
                        {pickLang(
                          lang,
                          scanOnlyAnomalies ? 'Anomali Saja: AKTIF' : 'Tampilkan Anomali Saja',
                          scanOnlyAnomalies ? 'Anomalies Only: ON' : 'Anomalies Only',
                          scanOnlyAnomalies ? '이상치만 보기: 켜짐' : '이상치만 보기'
                        )}
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 overflow-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead className="sticky top-0 bg-slate-950 border-b border-slate-800 text-slate-400">
                        <tr>
                          <th className="py-2.5 px-4">Date</th>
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
                      <tbody className="divide-y divide-slate-800 font-mono tabular-nums">
                        {filteredScanRows.map((row) => {
                          const cell = (val: number | null) => {
                            if (val === null) return <span className="text-slate-600">-</span>;
                            if (val < 0)
                              return <span className="text-red-400 font-bold">{val.toFixed(2)}% (Neg)</span>;
                            if (val > 100)
                              return <span className="text-amber-400 font-bold">{val.toFixed(2)}%</span>;
                            return <span className="text-slate-200">{val.toFixed(2)}%</span>;
                          };
                          return (
                            <tr
                              key={row.id}
                              onClick={() => setMonitorDate(row.date)}
                              title={pickLang(lang, 'Klik untuk memantau tanggal ini', 'Click to view this date', '이 날짜로 전환')}
                              className="hover:bg-slate-800/60 transition-colors cursor-pointer"
                            >
                              <td className="py-2.5 px-4 text-white font-semibold">{row.date}</td>
                              <td className="py-2.5 px-3 text-right">{cell(row.totalPct)}</td>
                              <td className="py-2.5 px-3 text-right">{cell(row.cigPaperPct)}</td>
                              <td className="py-2.5 px-3 text-right">{cell(row.filterPct)}</td>
                              <td className="py-2.5 px-3 text-right">{cell(row.tipPaperPct)}</td>
                              <td className="py-2.5 px-3 text-right">{cell(row.inLinerPct)}</td>
                              <td className="py-2.5 px-3 text-right">{cell(row.inFramePct)}</td>
                              <td className="py-2.5 px-3 text-right">{cell(row.hardPackPct)}</td>
                              <td className="py-2.5 px-3 text-right">{cell(row.hardCartonPct)}</td>
                              <td className="py-2.5 px-3 text-right">{cell(row.oppFilmPct)}</td>
                            </tr>
                          );
                        })}
                        {filteredScanRows.length === 0 && (
                          <tr>
                            <td colSpan={10} className="py-8 text-center text-slate-500 font-sans">
                              {pickLang(
                                lang,
                                'Tidak ada anomali scan rate pada rentang ini.',
                                'No scan rate anomalies found.',
                                '이상치가 없습니다.'
                              )}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* SLIDE 4: ACTIONS & DATA QUALITY (Interactive status filter cards + click row for detail) */}
            {activeSlide === 4 && (
              <div className="flex-1 flex flex-col gap-4 min-h-0">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 shrink-0">
                  <button
                    type="button"
                    onClick={() => setActionFilter((prev) => (prev === 'Overdue' ? 'ALL' : 'Overdue'))}
                    className={`text-left bg-slate-900 border rounded-xl p-4 transition-all cursor-pointer ${
                      actionFilter === 'Overdue'
                        ? 'border-red-500 ring-1 ring-red-500/40'
                        : 'border-slate-800 hover:border-red-500/50'
                    }`}
                  >
                    <div className="text-xs text-slate-400">{t.overdueStat}</div>
                    <div
                      className={`text-4xl font-bold font-mono tabular-nums mt-1 ${
                        overdueActionsList.length > 0 ? 'text-red-400' : 'text-emerald-400'
                      }`}
                    >
                      {overdueActionsList.length}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setActionFilter((prev) =>
                        prev === 'Pending Verification' ? 'ALL' : 'Pending Verification'
                      )
                    }
                    className={`text-left bg-slate-900 border rounded-xl p-4 transition-all cursor-pointer ${
                      actionFilter === 'Pending Verification'
                        ? 'border-amber-500 ring-1 ring-amber-500/40'
                        : 'border-slate-800 hover:border-amber-500/50'
                    }`}
                  >
                    <div className="text-xs text-slate-400">{t.pendingVerifyStat}</div>
                    <div className="text-4xl font-bold font-mono tabular-nums text-amber-400 mt-1">
                      {actions.filter((a) => a.status === 'Pending Verification').length}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActionFilter((prev) => (prev === 'Open' ? 'ALL' : 'Open'))}
                    className={`text-left bg-slate-900 border rounded-xl p-4 transition-all cursor-pointer ${
                      actionFilter === 'Open'
                        ? 'border-blue-500 ring-1 ring-blue-500/40'
                        : 'border-slate-800 hover:border-blue-500/50'
                    }`}
                  >
                    <div className="text-xs text-slate-400">{t.openActionsStat}</div>
                    <div className="text-4xl font-bold font-mono tabular-nums text-white mt-1">
                      {actions.filter((a) => a.status === 'Open' || a.status === 'In Progress').length}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActionFilter('ALL')}
                    className={`text-left bg-slate-900 border rounded-xl p-4 transition-all cursor-pointer ${
                      actionFilter === 'ALL'
                        ? 'border-blue-500/60'
                        : 'border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="text-xs text-slate-400">
                      {t.tabDataQuality} · {t.pendingPlanStat}
                    </div>
                    <div className="text-4xl font-bold font-mono tabular-nums text-blue-400 mt-1">
                      {openFindings.length}
                      <span className="text-xl text-slate-500 font-normal"> / {pendingLogs.length}</span>
                    </div>
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0">
                  {/* Action Tracker Board */}
                  <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col min-h-0">
                    <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between shrink-0">
                      <h2 className="text-base font-bold text-white flex items-center gap-2">
                        <span>{t.actTitle}</span>
                        {actionFilter !== 'ALL' && (
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-blue-600/20 text-blue-300 border border-blue-500/30">
                            {actionFilter}
                          </span>
                        )}
                      </h2>
                      <span className="text-xs text-slate-400 font-mono">
                        {filteredActionsList.length} / {actions.length}
                      </span>
                    </div>
                    <div className="flex-1 overflow-auto divide-y divide-slate-800">
                      {filteredActionsList.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => setDetailTarget({ kind: 'action', record: a })}
                          className="w-full text-left px-5 py-3 flex items-start justify-between gap-4 hover:bg-slate-800/60 transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 text-xs text-slate-400">
                              <span className="font-mono font-semibold text-slate-200">{a.actionCode}</span>
                              <span>·</span>
                              <span>{a.area}</span>
                              <span>·</span>
                              <span>{a.picName}</span>
                            </div>
                            <div className="text-sm font-medium text-white mt-0.5 truncate">{a.title}</div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="font-mono tabular-nums text-xs text-slate-300">{a.dueDate}</div>
                            <div
                              className={`text-xs font-semibold mt-0.5 ${
                                a.isOverdue
                                  ? 'text-red-400'
                                  : a.status === 'Verified Closed'
                                  ? 'text-emerald-400'
                                  : a.status === 'Pending Verification'
                                  ? 'text-amber-400'
                                  : 'text-slate-300'
                              }`}
                            >
                              {a.isOverdue ? t.overdueTag : a.status}
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Data Quality & Pending Plan Edits */}
                  <div className="lg:col-span-5 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden flex flex-col min-h-0">
                    <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between shrink-0">
                      <h2 className="text-base font-bold text-white flex items-center gap-2">
                        <ShieldAlert className="w-4 h-4 text-amber-400" />
                        <span>{t.tabDataQuality}</span>
                      </h2>
                    </div>
                    <div className="flex-1 overflow-auto divide-y divide-slate-800">
                      {openFindings.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setDetailTarget({ kind: 'finding', record: f })}
                          className="w-full text-left px-5 py-3 space-y-0.5 hover:bg-slate-800/60 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono text-slate-300">{f.findingCode} · {f.category}</span>
                            <span
                              className={`font-semibold ${
                                f.severity === 'High' ? 'text-red-400' : 'text-amber-400'
                              }`}
                            >
                              {f.severity}
                            </span>
                          </div>
                          <div className="text-xs text-slate-200 leading-relaxed">
                            {lang === 'id' ? f.descriptionId : f.descriptionEn}
                          </div>
                        </button>
                      ))}
                      {pendingLogs.map((l) => (
                        <div key={`pl-${l.id}`} className="px-5 py-3 space-y-0.5 bg-slate-950/40">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-mono text-blue-400">Plan Edit Pending · {l.skuCode}</span>
                            <span className="font-mono text-slate-300">
                              {l.oldValue} → {l.newValue}
                            </span>
                          </div>
                          <div className="text-xs text-slate-300">{l.reason}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>

      {/* Subtle Bottom Footer Controls */}
      <footer className="h-10 px-5 bg-slate-900/90 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
        <div className="flex items-center gap-3">
          <span>{t.tvTitle}</span>
          <span aria-hidden="true">·</span>
          <span>
            {t.tvLastUpdate}:{' '}
            <strong className="font-mono tabular-nums text-slate-200">
              {lastUpdated
                ? lastUpdated.toLocaleTimeString(timeLocale, {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                    hour12: false,
                  })
                : '-'}
            </strong>
          </span>
          {wakeLockActive && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-400">{t.tvWakeLockOn}</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden sm:flex items-center gap-1 mr-2">
            {slides.map((s) => (
              <button
                key={`dot-${s.id}`}
                type="button"
                onClick={() => setActiveSlide(s.id)}
                title={s.label}
                aria-label={s.label}
                className={`h-2 rounded-full transition-all ${
                  activeSlide === s.id
                    ? 'w-6 bg-blue-500'
                    : 'w-2 bg-slate-700 hover:bg-slate-500'
                }`}
              />
            ))}
          </div>
          <button
            type="button"
            onClick={() => setActiveSlide((p) => ((p + 4) % 5) as SlideIndex)}
            className="p-1 hover:text-white transition-colors"
            aria-label="Previous slide"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-mono tabular-nums text-slate-200">
            {activeSlide + 1} / 5
          </span>
          <button
            type="button"
            onClick={() => setActiveSlide((p) => ((p + 1) % 5) as SlideIndex)}
            className="p-1 hover:text-white transition-colors"
            aria-label="Next slide"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </footer>

      {/* Interactive Slide-Over Inspection Drawer */}
      <TVDetailDrawer
        target={detailTarget}
        lang={lang}
        relatedActions={actions}
        onClose={() => setDetailTarget(null)}
        onSelectAction={(act) => setDetailTarget({ kind: 'action', record: act })}
        onFilterByArea={(area) => {
          setAreaFilter(area);
          setActiveSlide(2);
        }}
      />
    </div>
  );
};
