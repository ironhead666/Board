import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Edit3, FileWarning, History, X } from 'lucide-react';
import { apiFetch } from '../api';
import { pickLang, translations } from '../i18n';
import type {
  DataQualityFinding,
  Language,
  PlanEditLog,
  ProductionPlanRecord,
  UserProfile,
} from '../types';

interface ProductionPlanViewProps {
  lang: Language;
  user: UserProfile;
  onActionCreated: () => void;
}

export const ProductionPlanView: React.FC<ProductionPlanViewProps> = ({ lang, user, onActionCreated }) => {
  const t = translations[lang];
  const [subTab, setSubTab] = useState<'plans' | 'approvals' | 'dq'>('plans');
  const [plans, setPlans] = useState<ProductionPlanRecord[]>([]);
  const [editLogs, setEditLogs] = useState<PlanEditLog[]>([]);
  const [findings, setFindings] = useState<DataQualityFinding[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Edit Request Modal
  const [editingPlan, setEditingPlan] = useState<ProductionPlanRecord | null>(null);
  const [editField, setEditField] = useState<'planQty' | 'actualQty' | 'shipmentQty'>('planQty');
  const [editValue, setEditValue] = useState<number>(0);
  const [editReason, setEditReason] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        plans: ProductionPlanRecord[];
        editLogs: PlanEditLog[];
        findings: DataQualityFinding[];
      }>('/api/production-plan');
      setPlans(res.plans);
      setEditLogs(res.editLogs);
      setFindings(res.findings);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat Production Plan');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const canEditPlan = (row: ProductionPlanRecord) => {
    if (user.role === 'User View Only') return false;
    if (user.role === 'Admin' || user.role === 'Manager') return true;
    return user.areas.includes(row.area);
  };

  const handleRequestEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;
    setError(null);
    try {
      await apiFetch(`/api/production-plan/${editingPlan.id}/request-edit`, {
        method: 'POST',
        body: JSON.stringify({
          fieldName: editField,
          newValue: editValue,
          reason: editReason,
        }),
      });
      setEditingPlan(null);
      setEditReason('');
      setNotice(
        pickLang(
          lang,
          'Permintaan edit tercatat dan menunggu persetujuan Manager.',
          'Edit logged and awaiting Manager approval.',
          '수정 요청이 기록되었으며 관리자 승인을 기다리고 있습니다.'
        )
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengajukan edit');
    }
  };

  const handleReviewEdit = async (editId: number, decision: 'Approved' | 'Rejected') => {
    setError(null);
    try {
      await apiFetch(`/api/production-plan/edits/${editId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, comment: decision === 'Approved' ? 'Disetujui Manager' : 'Ditolak Manager' }),
      });
      setNotice(
        decision === 'Approved'
          ? pickLang(
              lang,
              'Perubahan disetujui dan nilai Production Plan diperbarui.',
              'Change approved and Production Plan updated.',
              '변경 사항이 승인되어 생산 계획이 업데이트되었습니다.'
            )
          : pickLang(lang, 'Perubahan ditolak.', 'Change rejected.', '변경 사항이 반려되었습니다.')
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses persetujuan');
    }
  };

  const handleCreateDqAction = async (dqId: number) => {
    setError(null);
    try {
      await apiFetch(`/api/data-quality/${dqId}/create-action`, { method: 'POST' });
      setNotice(
        pickLang(
          lang,
          'Aksi tindak lanjut berhasil dibuat di Action Tracker.',
          'Follow-up action created.',
          '액션 트래커에 후속 조치가 생성되었습니다.'
        )
      );
      await loadData();
      onActionCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat aksi');
    }
  };

  const pendingLogsCount = editLogs.filter((l) => l.status === 'Pending').length;
  const openDqCount = findings.filter((f) => f.status === 'Open').length;

  return (
    <div className="space-y-6">
      <div className="pb-5 border-b border-slate-200 dark:border-slate-800">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{t.planTitle}</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.planSubtitle}</p>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 w-fit">
        <button
          type="button"
          onClick={() => setSubTab('plans')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
            subTab === 'plans'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          {t.tabPlanTable} (<span className="font-mono tabular-nums">{plans.length}</span>)
        </button>
        <button
          type="button"
          onClick={() => setSubTab('approvals')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 ${
            subTab === 'approvals'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>{t.tabEditApprovals}</span>
          {pendingLogsCount > 0 && (
            <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400 font-semibold">({pendingLogsCount})</span>
          )}
        </button>
        <button
          type="button"
          onClick={() => setSubTab('dq')}
          className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap flex items-center gap-1.5 ${
            subTab === 'dq'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
          }`}
        >
          <FileWarning className="w-3.5 h-3.5" />
          <span>{t.tabDataQuality}</span>
          {openDqCount > 0 && (
            <span className="font-mono tabular-nums text-red-700 dark:text-red-400 font-semibold">({openDqCount})</span>
          )}
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-300">{error}</div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-800 dark:text-emerald-300">{notice}</div>
      )}

      {subTab === 'plans' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {loading ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">{t.loading}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                    <th className="py-3 px-4">Tanggal & Shift</th>
                    <th className="py-3 px-4">Area & Line</th>
                    <th className="py-3 px-4">SKU</th>
                    <th className="py-3 px-4 text-right">Plan</th>
                    <th className="py-3 px-4 text-right">Actual</th>
                    <th className="py-3 px-4 text-right">Shipment</th>
                    <th className="py-3 px-4 text-right">Attainment</th>
                    <th className="py-3 px-4">Status Approval</th>
                    <th className="py-3 px-4 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {plans.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-slate-900 dark:text-slate-100">{p.date}</div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">{p.shift}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{p.area}</div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{p.lineCode}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900 dark:text-slate-100">{p.skuName}</div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">{p.skuCode} · {p.unit}</div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {p.planQty.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {p.actualQty.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {p.shipmentQty.toLocaleString()}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {p.attainmentPct.toFixed(1)}%
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        {p.approvalStatus === 'Approved' ? (
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Approved</span>
                          </span>
                        ) : p.approvalStatus === 'Pending Approval' ? (
                          <span className="text-amber-700 dark:text-amber-400 font-medium">Pending Approval</span>
                        ) : (
                          <span className="text-red-700 dark:text-red-400 font-medium">Rejected</span>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {canEditPlan(p) && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPlan(p);
                              setEditField('planQty');
                              setEditValue(p.planQty);
                              setEditReason('');
                            }}
                            className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md inline-flex items-center gap-1"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>{t.requestEditBtn}</span>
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

      {subTab === 'approvals' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-4">SKU & Line</th>
                  <th className="py-3 px-4">Field</th>
                  <th className="py-3 px-4 text-right">Perubahan Nilai</th>
                  <th className="py-3 px-4">Alasan & Editor</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Aksi Manager</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {editLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-4">
                      <div className="font-mono font-medium text-slate-900 dark:text-slate-100">{log.skuCode}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {log.lineCode} · {log.date} · {log.shift}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{log.fieldName}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">
                      <span className="text-slate-400 dark:text-slate-500 line-through mr-1.5">{log.oldValue.toLocaleString()}</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{log.newValue.toLocaleString()}</span>
                    </td>
                    <td className="py-3 px-4 max-w-sm">
                      <div className="text-slate-900 dark:text-slate-100">{log.reason}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {log.editedByName} (<span className="font-mono">{log.editedBy}</span>)
                      </div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap font-medium">
                      {log.status === 'Pending' ? (
                        <span className="text-amber-700 dark:text-amber-400">Pending</span>
                      ) : log.status === 'Approved' ? (
                        <span className="text-emerald-700 dark:text-emerald-400">Approved ({log.reviewedBy})</span>
                      ) : (
                        <span className="text-red-700 dark:text-red-400">Rejected ({log.reviewedBy})</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                      {user.role === 'Manager' && log.status === 'Pending' && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleReviewEdit(log.id, 'Approved')}
                            className="px-2.5 py-1 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 rounded-md"
                          >
                            {t.approveBtn}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReviewEdit(log.id, 'Rejected')}
                            className="px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300 border border-red-300 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md"
                          >
                            {t.rejectBtn}
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {subTab === 'dq' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-4">Kode & Kategori</th>
                  <th className="py-3 px-4">Area & Referensi</th>
                  <th className="py-3 px-4">Temuan Kualitas Data</th>
                  <th className="py-3 px-4">Severity</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {findings.map((f) => (
                  <tr key={f.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{f.findingCode}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{f.category}</div>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{f.area}</div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {f.recordRef} · {f.date}
                      </div>
                    </td>
                    <td className="py-3 px-4 max-w-md text-slate-700 dark:text-slate-300">
                      {lang === 'id' ? f.descriptionId : f.descriptionEn}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          f.severity === 'High' ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5" />
                        <span>{f.severity}</span>
                      </span>
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap text-slate-700 dark:text-slate-300 font-medium">{f.status}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {f.status === 'Open' &&
                        user.role !== 'User View Only' &&
                        (user.role !== 'User PIC' || user.areas.includes(f.area)) && (
                          <button
                            type="button"
                            onClick={() => handleCreateDqAction(f.id)}
                            className="px-2.5 py-1 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-md"
                          >
                            {t.createDqActionBtn}
                          </button>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Request Edit Modal */}
      {editingPlan && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 dark:bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.requestEditBtn} · {editingPlan.skuCode}
              </h3>
              <button type="button" onClick={() => setEditingPlan(null)} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleRequestEdit} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Field yang Diubah</label>
                <select
                  value={editField}
                  onChange={(e) => {
                    const f = e.target.value as 'planQty' | 'actualQty' | 'shipmentQty';
                    setEditField(f);
                    setEditValue(editingPlan[f]);
                  }}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="planQty">Plan Qty (Saat ini: {editingPlan.planQty})</option>
                  <option value="actualQty">Actual Qty (Saat ini: {editingPlan.actualQty})</option>
                  <option value="shipmentQty">Shipment Qty (Saat ini: {editingPlan.shipmentQty})</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Nilai Baru</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  value={editValue}
                  onChange={(e) => setEditValue(Number(e.target.value))}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Alasan Perubahan (Wajib untuk Audit & Persetujuan Manager)</label>
                <textarea
                  rows={3}
                  required
                  minLength={3}
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingPlan(null)}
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
    </div>
  );
};
