import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { apiFetch } from '../api';
import { pickLang, translations } from '../i18n';
import type { ActionItem, Language, OperationalArea, UserProfile } from '../types';

interface ActionTrackerViewProps {
  lang: Language;
  user: UserProfile;
}

export const ActionTrackerView: React.FC<ActionTrackerViewProps> = ({ lang, user }) => {
  const t = translations[lang];
  const [actions, setActions] = useState<ActionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [areaFilter, setAreaFilter] = useState<'ALL' | OperationalArea>('ALL');
  const [onlyOverdue, setOnlyOverdue] = useState(false);
  const [search, setSearch] = useState('');

  // Create modal
  const [showCreate, setShowCreate] = useState(false);
  const [createForm, setCreateForm] = useState({
    title: '',
    description: '',
    area: (user.areas[0] || 'Cigarette') as OperationalArea,
    dueDate: new Date().toISOString().slice(0, 10),
    picName: user.fullName,
  });

  // Update progress modal
  const [editingAction, setEditingAction] = useState<ActionItem | null>(null);
  const [updateStatus, setUpdateStatus] = useState<ActionItem['status']>('In Progress');
  const [closureNotes, setClosureNotes] = useState('');

  // Manager verify modal
  const [verifyingAction, setVerifyingAction] = useState<ActionItem | null>(null);
  const [verifyComment, setVerifyComment] = useState('');

  const loadActions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ actions: ActionItem[] }>('/api/actions');
      setActions(res.actions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat actions');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadActions();
  }, [loadActions]);

  const canCreate = user.role !== 'User View Only';
  const canUpdateAction = (item: ActionItem) => {
    if (user.role === 'User View Only') return false;
    if (user.role === 'Admin' || user.role === 'Manager') return true;
    return user.areas.includes(item.area);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiFetch('/api/actions', {
        method: 'POST',
        body: JSON.stringify(createForm),
      });
      setShowCreate(false);
      setCreateForm({
        title: '',
        description: '',
        area: (user.areas[0] || 'Cigarette') as OperationalArea,
        dueDate: new Date().toISOString().slice(0, 10),
        picName: user.fullName,
      });
      await loadActions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat aksi');
    }
  };

  const handleUpdateProgress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAction) return;
    setError(null);
    try {
      await apiFetch(`/api/actions/${editingAction.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: updateStatus, closureNotes }),
      });
      setEditingAction(null);
      await loadActions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal update aksi');
    }
  };

  const handleVerify = async (decision: 'verify' | 'reject') => {
    if (!verifyingAction) return;
    setError(null);
    try {
      await apiFetch(`/api/actions/${verifyingAction.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ decision, comment: verifyComment }),
      });
      setVerifyingAction(null);
      setVerifyComment('');
      await loadActions();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memverifikasi aksi');
    }
  };

  const filtered = actions.filter((a) => {
    if (areaFilter !== 'ALL' && a.area !== areaFilter) return false;
    if (onlyOverdue && !a.isOverdue) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        a.actionCode.toLowerCase().includes(q) ||
        a.title.toLowerCase().includes(q) ||
        a.picName.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const overdueCount = actions.filter((a) => a.isOverdue).length;
  const pendingVerifyCount = actions.filter((a) => a.status === 'Pending Verification').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{t.actTitle}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.actSubtitle}</p>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>{t.newActionBtn}</span>
          </button>
        )}
      </div>

      {/* Filters & Counts */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={pickLang(lang, 'Cari kode, judul, atau PIC...', 'Search code, title, or PIC...', '코드, 제목 또는 담당자 검색...')}
              className="pl-9 pr-3 py-2 text-xs bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-200 dark:border-slate-700 rounded-lg w-60 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg border border-slate-200 dark:border-slate-700">
            {(['ALL', 'Cigarette', 'Filter', 'Primary', 'IPM'] as const).map((area) => (
              <button
                key={area}
                type="button"
                onClick={() => setAreaFilter(area)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  areaFilter === area
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {area === 'ALL' ? t.allAreas : area}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setOnlyOverdue((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              onlyOverdue
                ? 'bg-red-50 text-red-800 border-red-300 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-700 dark:hover:bg-slate-800'
            }`}
          >
            {t.onlyOverdue} (<span className="font-mono tabular-nums">{overdueCount}</span>)
          </button>
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400">
          {t.pendingVerifyStat}: <strong className="font-mono tabular-nums text-amber-700 dark:text-amber-400">{pendingVerifyCount}</strong>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-300">{error}</div>
      )}

      {/* Actions Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">{t.loading}</div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-600 dark:text-slate-400">
            {pickLang(lang, 'Tidak ada aksi yang sesuai dengan filter.', 'No actions match your filters.', '필터와 일치하는 조치가 없습니다.')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-4">ID & {t.sourceLabel}</th>
                  <th className="py-3 px-4">Aksi & Catatan</th>
                  <th className="py-3 px-4">Area</th>
                  <th className="py-3 px-4">{t.picLabel}</th>
                  <th className="py-3 px-4">{t.dueDateLabel}</th>
                  <th className="py-3 px-4">{t.statusLabel}</th>
                  <th className="py-3 px-4 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition-colors">
                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">{item.actionCode}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{item.source}</div>
                    </td>
                    <td className="py-3.5 px-4 align-top max-w-md">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{item.title}</div>
                      {item.description && <div className="text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">{item.description}</div>}
                      {item.closureNotes && (
                        <div className="mt-1.5 text-[11px] text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 rounded px-2.5 py-1.5">
                          <span className="font-semibold">Closure Note:</span> {item.closureNotes}
                        </div>
                      )}
                      {item.verifiedBy && (
                        <div className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                          {t.verifiedByLabel}: <span className="font-mono">{item.verifiedBy}</span>
                          {item.verificationComment ? ` — "${item.verificationComment}"` : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 align-top font-medium text-slate-800 dark:text-slate-200">{item.area}</td>
                    <td className="py-3.5 px-4 align-top text-slate-700 dark:text-slate-300">{item.picName}</td>
                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100">{item.dueDate}</div>
                      {item.isOverdue && (
                        <div className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 dark:text-red-400 mt-0.5">
                          <AlertCircle className="w-3.5 h-3.5" />
                          <span>{t.overdueTag}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3.5 px-4 align-top whitespace-nowrap">
                      {item.status === 'Verified Closed' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Verified Closed</span>
                        </span>
                      ) : item.status === 'Pending Verification' ? (
                        <span className="text-amber-700 dark:text-amber-400 font-medium">Pending Verification</span>
                      ) : (
                        <span className="text-slate-700 dark:text-slate-300 font-medium">{item.status}</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4 align-top text-right whitespace-nowrap space-x-2">
                      {canUpdateAction(item) && item.status !== 'Verified Closed' && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingAction(item);
                            setUpdateStatus(item.status === 'Open' ? 'In Progress' : item.status);
                            setClosureNotes(item.closureNotes || '');
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md"
                        >
                          {t.updateProgressBtn}
                        </button>
                      )}
                      {user.role === 'Manager' && item.status !== 'Verified Closed' && (
                        <button
                          type="button"
                          onClick={() => {
                            setVerifyingAction(item);
                            setVerifyComment('');
                          }}
                          className="px-2.5 py-1 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 rounded-md inline-flex items-center gap-1"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          <span>{t.verifyClosureBtn}</span>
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

      {/* Create Action Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 dark:bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">{t.newActionBtn}</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Judul Aksi</label>
                <input
                  type="text"
                  required
                  value={createForm.title}
                  onChange={(e) => setCreateForm({ ...createForm, title: e.target.value })}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Area</label>
                  <select
                    value={createForm.area}
                    onChange={(e) => setCreateForm({ ...createForm, area: e.target.value as OperationalArea })}
                    className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    {(['Cigarette', 'Filter', 'Primary', 'IPM'] as OperationalArea[])
                      .filter((a) => user.role !== 'User PIC' || user.areas.includes(a))
                      .map((a) => (
                        <option key={a} value={a}>
                          {a}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">{t.dueDateLabel}</label>
                  <input
                    type="date"
                    required
                    value={createForm.dueDate}
                    onChange={(e) => setCreateForm({ ...createForm, dueDate: e.target.value })}
                    className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Deskripsi</label>
                <textarea
                  rows={3}
                  value={createForm.description}
                  onChange={(e) => setCreateForm({ ...createForm, description: e.target.value })}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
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

      {/* Update Progress Modal */}
      {editingAction && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 dark:bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.updateProgressBtn} · {editingAction.actionCode}
              </h3>
              <button type="button" onClick={() => setEditingAction(null)} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUpdateProgress} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">{t.statusLabel}</label>
                <select
                  value={updateStatus}
                  onChange={(e) => setUpdateStatus(e.target.value as ActionItem['status'])}
                  className="w-full px-3 py-2 border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="Open">Open</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Pending Verification">Pending Verification (Ajukan Penutupan)</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Bukti / Catatan Penyelesaian</label>
                <textarea
                  rows={3}
                  value={closureNotes}
                  onChange={(e) => setClosureNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setEditingAction(null)}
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

      {/* Manager Verification Modal */}
      {verifyingAction && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 dark:bg-slate-950/80 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {t.verifyClosureBtn} · {verifyingAction.actionCode}
              </h3>
              <button type="button" onClick={() => setVerifyingAction(null)} className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400 space-y-2">
              <div className="font-medium text-slate-900 dark:text-slate-100">{verifyingAction.title}</div>
              <div>
                {verifyingAction.closureNotes ||
                  pickLang(lang, 'Belum ada catatan penutupan dari PIC.', 'No closure notes submitted yet.', '아직 제출된 완료 메모가 없습니다.')}
              </div>
            </div>
            <div className="text-xs">
              <label className="block font-medium text-slate-700 dark:text-slate-300 mb-1">Komentar Manager</label>
              <textarea
                rows={2}
                value={verifyComment}
                onChange={(e) => setVerifyComment(e.target.value)}
                className="w-full px-3 py-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => handleVerify('reject')}
                className="px-4 py-2 text-xs font-medium text-red-700 dark:text-red-300 border border-red-300 dark:border-red-800 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40"
              >
                {t.rejectBtn}
              </button>
              <button
                type="button"
                onClick={() => handleVerify('verify')}
                className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
              >
                {t.approveBtn} & Verified Closed
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
