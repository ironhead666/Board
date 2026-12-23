import React from 'react';
import {
  AlertTriangle,
  Bug,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Gauge,
  ScanLine,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import { pickLang, translations } from '../i18n';
import type {
  ActionItem,
  DailyKpiRecord,
  DataQualityFinding,
  IpmRecord,
  Language,
  QtmMeasurementRecord,
} from '../types';

export type TVDetailTarget =
  | { kind: 'machine'; record: DailyKpiRecord }
  | { kind: 'ipm'; record: IpmRecord }
  | { kind: 'qtm'; record: QtmMeasurementRecord }
  | { kind: 'action'; record: ActionItem }
  | { kind: 'finding'; record: DataQualityFinding }
  | null;

interface TVDetailDrawerProps {
  target: TVDetailTarget;
  lang: Language;
  relatedActions: ActionItem[];
  onClose: () => void;
  onSelectAction: (action: ActionItem) => void;
  onFilterByArea?: (area: 'Cigarette' | 'Filter' | 'Primary') => void;
}

export const TVDetailDrawer: React.FC<TVDetailDrawerProps> = ({
  target,
  lang,
  relatedActions,
  onClose,
  onSelectAction,
  onFilterByArea,
}) => {
  if (!target) return null;
  const t = translations[lang];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
    >
      <div
        className="absolute inset-0 bg-slate-950/70 backdrop-blur-[2px]"
        onClick={onClose}
      />

      <aside className="relative z-10 w-full max-w-lg h-full bg-slate-900 border-l border-slate-700 shadow-2xl flex flex-col text-slate-100 select-text">
        <div className="ktng-ribbon-bar h-[3px] w-full shrink-0" aria-hidden="true" />

        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-800 flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <div className="text-[11px] font-mono uppercase tracking-wider text-blue-400">
              {target.kind === 'machine' && `${target.record.area} · ${target.record.machineCode}`}
              {target.kind === 'ipm' && `IPM · ${target.record.zoneCode}`}
              {target.kind === 'qtm' && `QTM ${target.record.area} · ${target.record.equipmentId}`}
              {target.kind === 'action' && `${target.record.actionCode} · ${target.record.area}`}
              {target.kind === 'finding' && `${target.record.findingCode} · ${target.record.area}`}
            </div>
            <h3 className="text-lg font-bold text-white mt-0.5 leading-snug">
              {target.kind === 'machine' && target.record.machineName}
              {target.kind === 'ipm' && target.record.zoneName}
              {target.kind === 'qtm' && target.record.equipmentName}
              {target.kind === 'action' && target.record.title}
              {target.kind === 'finding' && target.record.category}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
            aria-label={pickLang(lang, 'Tutup detail', 'Close detail', '상세 닫기')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Drawer Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {target.kind === 'machine' && (() => {
            const k = target.record;
            const gap = k.actualQty - k.planQty;
            const attColor =
              k.volumeAttainmentPct >= 98
                ? 'text-emerald-400'
                : k.volumeAttainmentPct >= 92
                ? 'text-amber-400'
                : 'text-red-400';
            const barColor =
              k.volumeAttainmentPct >= 98
                ? 'bg-emerald-500'
                : k.volumeAttainmentPct >= 92
                ? 'bg-amber-500'
                : 'bg-red-500';
            const areaActions = relatedActions.filter((a) => a.area === k.area && a.status !== 'Verified Closed');

            return (
              <>
                <div className="flex items-center gap-3 text-xs text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" />
                    {k.date}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-200 font-medium">{k.shift}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {pickLang(lang, 'Diperbarui oleh', 'Updated by', '업데이트')}: {k.updatedBy}
                  </span>
                </div>

                {/* Big KPI Tiles */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
                    <div className="text-xs text-slate-400 flex items-center gap-1.5">
                      <Gauge className="w-3.5 h-3.5" />
                      {t.volumeAttainment}
                    </div>
                    <div className={`text-3xl font-bold font-mono tabular-nums mt-1 ${attColor}`}>
                      {k.volumeAttainmentPct.toFixed(1)}%
                    </div>
                    <div className="h-2 bg-slate-800 rounded-full overflow-hidden mt-3">
                      <div
                        className={`h-full rounded-full ${barColor}`}
                        style={{ width: `${Math.min(100, Math.max(2, k.volumeAttainmentPct))}%` }}
                      />
                    </div>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
                    <div className="text-xs text-slate-400">{t.oeeLabel}</div>
                    <div className="text-3xl font-bold font-mono tabular-nums text-white mt-1">
                      {k.oeePct.toFixed(1)}%
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 mt-3">
                      {k.effectiveTimeMin} / {k.scheduledTimeMin} min
                    </div>
                  </div>
                </div>

                {/* Plan vs Actual */}
                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2.5">
                  <div className="text-xs font-semibold text-slate-300">
                    {pickLang(lang, 'Produksi (Plan vs Actual)', 'Production (Plan vs Actual)', '생산 실적 (계획 대비)')}
                  </div>
                  <div className="grid grid-cols-3 gap-3 text-sm font-mono tabular-nums">
                    <div>
                      <div className="text-[11px] text-slate-500">Plan</div>
                      <div className="text-white font-semibold mt-0.5">{k.planQty.toLocaleString()}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Actual</div>
                      <div className="text-white font-semibold mt-0.5">{k.actualQty.toLocaleString()}</div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-500">Gap</div>
                      <div className={`font-semibold mt-0.5 ${gap >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {gap >= 0 ? '+' : ''}
                        {gap.toLocaleString()}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Scan & Reject */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
                    <div className="text-xs text-slate-400 flex items-center gap-1.5">
                      <ScanLine className="w-3.5 h-3.5" />
                      {t.scanRateLabel}
                    </div>
                    <div
                      className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                        k.scanRateWarning ? 'text-amber-400' : 'text-white'
                      }`}
                    >
                      {k.scanRatePct.toFixed(1)}%
                    </div>
                    {k.scanRateWarning && (
                      <div className="text-[11px] text-amber-400 mt-1 flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3" />
                        &gt;100% alert
                      </div>
                    )}
                  </div>

                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
                    <div className="text-xs text-slate-400">{t.rejectRateFilter}</div>
                    <div
                      className={`text-2xl font-bold font-mono tabular-nums mt-1 ${
                        k.rejectStatus === 'red'
                          ? 'text-red-400'
                          : k.rejectStatus === 'yellow'
                          ? 'text-amber-400'
                          : k.rejectStatus === 'green'
                          ? 'text-emerald-400'
                          : 'text-slate-200'
                      }`}
                    >
                      {k.rejectRatePct.toFixed(2)}%
                    </div>
                    <div className="text-[11px] font-mono text-slate-400 mt-1">
                      Target: {k.rejectTargetPct.toFixed(2)}%
                    </div>
                  </div>
                </div>

                {onFilterByArea && (
                  <button
                    type="button"
                    onClick={() => {
                      onFilterByArea(k.area);
                      onClose();
                    }}
                    className="w-full py-2.5 px-4 text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-lg transition-colors"
                  >
                    {pickLang(
                      lang,
                      `Filter semua mesin area ${k.area}`,
                      `Filter all machines in ${k.area}`,
                      `${k.area} 구역 전체 설비 보기`
                    )}
                  </button>
                )}

                {/* Related open actions */}
                <div className="space-y-2.5 pt-2 border-t border-slate-800">
                  <div className="text-xs font-semibold text-slate-300 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Wrench className="w-3.5 h-3.5 text-slate-400" />
                      {pickLang(lang, `Aksi Terbuka (${k.area})`, `Open Actions (${k.area})`, `진행 중 액션 (${k.area})`)}
                    </span>
                    <span className="font-mono text-slate-400">{areaActions.length}</span>
                  </div>
                  {areaActions.length === 0 ? (
                    <div className="text-xs text-slate-500">
                      {pickLang(lang, 'Tidak ada aksi terbuka pada area ini.', 'No open actions for this area.', '이 구역의 미완료 액션이 없습니다.')}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {areaActions.slice(0, 4).map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => onSelectAction(a)}
                          className="w-full text-left p-3 rounded-lg bg-slate-950 border border-slate-800 hover:border-slate-600 transition-colors"
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-mono text-blue-400">{a.actionCode}</span>
                            <span className={a.isOverdue ? 'text-red-400 font-semibold' : 'text-slate-400'}>
                              {a.isOverdue ? t.overdueTag : a.dueDate}
                            </span>
                          </div>
                          <div className="text-xs text-slate-100 font-medium mt-1">{a.title}</div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            );
          })()}

          {target.kind === 'ipm' && (() => {
            const z = target.record;
            return (
              <>
                <div
                  className={`p-4 rounded-xl border flex items-center justify-between ${
                    z.exceedsLimit
                      ? 'bg-red-950/40 border-red-800 text-red-200'
                      : 'bg-emerald-950/30 border-emerald-800/70 text-emerald-200'
                  }`}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    {z.exceedsLimit ? <AlertTriangle className="w-5 h-5" /> : <CheckCircle2 className="w-5 h-5" />}
                    <span>{z.exceedsLimit ? t.beetleExceeded : t.beetleNormal}</span>
                  </div>
                  <div className="font-mono tabular-nums text-2xl font-bold">
                    {z.beetleCount} <span className="text-sm font-normal opacity-75">/ {z.beetleLimit}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5">
                    <div className="text-slate-400">{pickLang(lang, 'Jenis Trap', 'Trap Type', '트랩 유형')}</div>
                    <div className="text-white font-semibold mt-1">{z.trapType}</div>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5">
                    <div className="text-slate-400">{pickLang(lang, 'Kelembaban', 'Humidity', '습도')}</div>
                    <div className="text-white font-semibold font-mono mt-1">{z.humidityPct.toFixed(1)}%</div>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5">
                    <div className="text-slate-400">{pickLang(lang, 'Sanitasi', 'Sanitation', '위생 상태')}</div>
                    <div className="text-white font-semibold mt-1">{z.sanitationStatus}</div>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5">
                    <div className="text-slate-400">{pickLang(lang, 'Inspektur', 'Inspector', '점검자')}</div>
                    <div className="text-white font-semibold mt-1">{z.inspectedBy}</div>
                  </div>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
                  <div className="text-xs text-slate-400 flex items-center gap-1.5 mb-1.5">
                    <Bug className="w-3.5 h-3.5" />
                    {pickLang(lang, 'Catatan Inspeksi', 'Inspection Notes', '점검 메모')}
                  </div>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    {z.notes || pickLang(lang, 'Tidak ada catatan tambahan.', 'No additional notes.', '추가 메모가 없습니다.')}
                  </p>
                </div>
              </>
            );
          })()}

          {target.kind === 'qtm' && (() => {
            const q = target.record;
            const metrics: Array<{ label: string; avg: number | null; bad: string }> = [
              { label: 'Weight', avg: q.weightAvg, bad: q.badRateWeight },
              { label: 'Circum', avg: q.circumAvg, bad: q.badRateCircum },
              { label: 'Vent', avg: q.ventAvg, bad: q.badRateVent },
              { label: 'Round', avg: q.roundAvg, bad: q.badRateRound },
              { label: 'RPD', avg: q.rpdAvg, bad: q.badRateRpd },
              { label: 'Hard', avg: q.hardAvg, bad: q.badRateHard },
            ];
            return (
              <>
                <div
                  className={`p-4 rounded-xl border flex items-center justify-between ${
                    q.overallResult === 'Bad'
                      ? 'bg-red-950/40 border-red-800 text-red-300'
                      : 'bg-emerald-950/30 border-emerald-800/70 text-emerald-300'
                  }`}
                >
                  <span className="text-sm font-semibold">
                    {pickLang(lang, 'Hasil Keseluruhan', 'Overall Result', '종합 판정')}
                  </span>
                  <span className="text-xl font-bold font-mono">{q.overallResult}</span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs bg-slate-950 border border-slate-800 rounded-xl p-4">
                  <div>
                    <div className="text-slate-400">Order / Seq</div>
                    <div className="text-white font-mono mt-0.5">{q.orderId} #{q.seq}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Lot ID</div>
                    <div className="text-white font-mono mt-0.5">{q.lotId}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Material</div>
                    <div className="text-white mt-0.5 truncate">{q.materialName}</div>
                  </div>
                  <div>
                    <div className="text-slate-400">Measurer · Shift</div>
                    <div className="text-white mt-0.5">{q.measurer} · {q.shift}</div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  {metrics.map((m) => {
                    const hasBad = m.bad && m.bad !== '0%' && m.bad !== '0' && m.bad !== '-';
                    return (
                      <div key={m.label} className="bg-slate-950 border border-slate-800 rounded-xl p-3.5">
                        <div className="text-xs text-slate-400">{m.label}</div>
                        <div className="text-xl font-bold font-mono tabular-nums text-white mt-0.5">
                          {m.avg !== null ? m.avg.toFixed(2) : '-'}
                        </div>
                        <div className={`text-[11px] font-mono mt-1 ${hasBad ? 'text-red-400' : 'text-slate-500'}`}>
                          Bad: {m.bad || '-'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            );
          })()}

          {target.kind === 'action' && (() => {
            const a = target.record;
            return (
              <>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span
                    className={`px-2.5 py-1 rounded-md font-semibold ${
                      a.isOverdue
                        ? 'bg-red-950/60 text-red-300 border border-red-800'
                        : a.status === 'Verified Closed'
                        ? 'bg-emerald-950/50 text-emerald-300 border border-emerald-800'
                        : a.status === 'Pending Verification'
                        ? 'bg-amber-950/50 text-amber-300 border border-amber-800'
                        : 'bg-slate-800 text-slate-200 border border-slate-700'
                    }`}
                  >
                    {a.isOverdue ? t.overdueTag : a.status}
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-slate-950 border border-slate-800 text-slate-300">
                    {a.source}
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-slate-950 border border-slate-800 font-mono text-slate-300">
                    Due: {a.dueDate}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5">
                    <div className="text-slate-400">PIC</div>
                    <div className="text-white font-semibold mt-1">{a.picName}</div>
                    <div className="text-slate-500 font-mono mt-0.5">{a.picUsername}</div>
                  </div>
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-3.5">
                    <div className="text-slate-400">Area</div>
                    <div className="text-white font-semibold mt-1">{a.area}</div>
                    <div className="text-slate-500 mt-0.5">{a.sourceRefId || '-'}</div>
                  </div>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
                  <div className="text-xs text-slate-400 flex items-center gap-1.5 mb-1.5">
                    <ClipboardList className="w-3.5 h-3.5" />
                    {pickLang(lang, 'Deskripsi', 'Description', '상세 내용')}
                  </div>
                  <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {a.description || '-'}
                  </p>
                </div>

                {a.closureNotes && (
                  <div className="bg-slate-950 border border-slate-800 rounded-xl p-4">
                    <div className="text-xs text-slate-400 mb-1.5">
                      {pickLang(lang, 'Catatan Penyelesaian', 'Closure Notes', '조치 완료 메모')}
                    </div>
                    <p className="text-sm text-slate-200 leading-relaxed">{a.closureNotes}</p>
                  </div>
                )}

                {a.verifiedBy && (
                  <div className="bg-emerald-950/20 border border-emerald-800/50 rounded-xl p-4 text-xs">
                    <div className="text-emerald-300 font-semibold">
                      {pickLang(lang, 'Diverifikasi oleh', 'Verified by', '검증자')}: {a.verifiedBy}
                    </div>
                    {a.verificationComment && (
                      <p className="text-slate-200 mt-1">{a.verificationComment}</p>
                    )}
                  </div>
                )}
              </>
            );
          })()}

          {target.kind === 'finding' && (() => {
            const f = target.record;
            return (
              <>
                <div className="flex items-center gap-2 text-xs">
                  <span
                    className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1 ${
                      f.severity === 'High'
                        ? 'bg-red-950/60 text-red-300 border border-red-800'
                        : 'bg-amber-950/50 text-amber-300 border border-amber-800'
                    }`}
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    {f.severity}
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-slate-950 border border-slate-800 font-mono text-slate-300">
                    {f.date}
                  </span>
                  <span className="px-2.5 py-1 rounded-md bg-slate-950 border border-slate-800 text-slate-300">
                    {f.status}
                  </span>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2">
                  <div className="text-xs text-slate-400">
                    {pickLang(lang, 'Referensi Data', 'Record Reference', '참조 데이터')}
                  </div>
                  <div className="font-mono text-sm text-white">{f.recordRef}</div>
                </div>

                <div className="bg-slate-950 border border-slate-800 rounded-xl p-4 space-y-2">
                  <div className="text-xs text-slate-400">
                    {pickLang(lang, 'Detail Temuan', 'Finding Detail', '이슈 상세')}
                  </div>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    {lang === 'id' ? f.descriptionId : f.descriptionEn}
                  </p>
                </div>
              </>
            );
          })()}
        </div>
      </aside>
    </div>
  );
};
