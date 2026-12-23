import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  RotateCcw,
  Upload,
  XCircle,
} from 'lucide-react';
import { apiFetch, downloadAuthorizedFile } from '../api';
import { pickLang, translations } from '../i18n';
import type { ImportBatch, ImportDataType, ImportPreviewResponse, Language } from '../types';

interface ExcelImporterViewProps {
  lang: Language;
}

export const ExcelImporterView: React.FC<ExcelImporterViewProps> = ({ lang }) => {
  const t = translations[lang];
  const [importType, setImportType] = useState<ImportDataType>('production_plan');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResponse | null>(null);
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadBatches = useCallback(async () => {
    try {
      const res = await apiFetch<{ batches: ImportBatch[] }>('/api/imports/batches');
      setBatches(res.batches);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat import');
    }
  }, []);

  useEffect(() => {
    loadBatches();
  }, [loadBatches]);

  const handleUploadPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError(pickLang(lang, 'Pilih file Excel terlebih dahulu.', 'Please select an Excel file first.', '먼저 Excel 파일을 선택하세요.'));
      return;
    }
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const formData = new FormData();
      formData.append('importType', importType);
      formData.append('file', file);
      const res = await apiFetch<ImportPreviewResponse>('/api/imports/preview', {
        method: 'POST',
        body: formData,
      });
      setPreview(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memproses preview file');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!preview || preview.validCount === 0) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ batchCode: string; insertedCount: number; updatedCount: number }>(
        '/api/imports/confirm',
        {
          method: 'POST',
          body: JSON.stringify({
            importType: preview.importType,
            fileName: preview.fileName,
            rows: preview.rows,
          }),
        }
      );
      setNotice(
        pickLang(
          lang,
          `Batch ${res.batchCode} tersimpan (${res.insertedCount} baru, ${res.updatedCount} diperbarui).`,
          `Batch ${res.batchCode} committed (${res.insertedCount} inserted, ${res.updatedCount} updated).`,
          `배치 ${res.batchCode}이(가) 저장되었습니다 (신규 ${res.insertedCount}건, 수정 ${res.updatedCount}건).`
        )
      );
      setPreview(null);
      setFile(null);
      await loadBatches();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan batch');
    } finally {
      setLoading(false);
    }
  };

  const handleRollback = async (batch: ImportBatch) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await apiFetch(`/api/imports/batches/${batch.id}/rollback`, { method: 'POST' });
      setNotice(
        pickLang(
          lang,
          `Batch ${batch.batchCode} berhasil di-rollback ke kondisi sebelumnya.`,
          `Batch ${batch.batchCode} rolled back to previous state.`,
          `배치 ${batch.batchCode}이(가) 이전 상태로 롤백되었습니다.`
        )
      );
      await loadBatches();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal melakukan rollback');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">{t.impTitle}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.impSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={async () => {
              setError(null);
              try {
                await downloadAuthorizedFile(`/api/imports/template/${importType}`, `TSPM2_${importType}_Template.xlsx`);
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Gagal mengunduh template');
              }
            }}
            className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>
              {pickLang(lang, 'Unduh Template', 'Download Template', '템플릿 다운로드')}: {importType}
            </span>
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-xs text-red-700 dark:text-red-300">{error}</div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-xs text-emerald-800 dark:text-emerald-300">{notice}</div>
      )}

      {/* Step 1: Upload Form */}
      <form onSubmit={handleUploadPreview} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">{t.importTypeLabel}</label>
            <select
              value={importType}
              onChange={(e) => {
                setImportType(e.target.value as ImportDataType);
                setPreview(null);
              }}
              className="w-full px-3 py-2 text-xs border border-slate-300 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100"
            >
              <option value="production_plan">Production Plan & Shipment</option>
              <option value="daily_kpi">Daily Meeting KPI (Cigarette / Filter / Primary)</option>
              <option value="scan_rate_raw">Raw Material Scan Rate Matrix (Total, CIG. PAPER, HARD PACK...)</option>
              <option value="cigarette_qtm">Cigarette Physical Measurement (QTM Summary + Bad Rate)</option>
              <option value="filter_qtm">Filter Physical Measurement (QTM Summary + Bad Rate)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              File Excel (.xlsx, .xls, .csv)
            </label>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => {
                setFile(e.target.files?.[0] || null);
                setPreview(null);
              }}
              className="w-full text-xs text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-950 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-medium file:bg-slate-100 file:text-slate-800 hover:file:bg-slate-200 dark:file:bg-slate-800 dark:file:text-slate-200 dark:hover:file:bg-slate-700 border border-slate-200 dark:border-slate-700 rounded-lg"
            />
          </div>

          <div>
            <button
              type="submit"
              disabled={loading || !file}
              className="w-full md:w-auto px-4 py-2.5 bg-slate-900 hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg inline-flex items-center justify-center gap-2"
            >
              <Upload className="w-4 h-4" />
              <span>{t.uploadPreviewBtn}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Step 2: Preview & Validation Results */}
      {preview && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <FileSpreadsheet className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <span>{preview.fileName}</span>
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Total: {preview.totalRows} · Valid: {preview.validCount} · Warning: {preview.warningCount} · Error:{' '}
                {preview.errorCount}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPreview(null)}
                className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                disabled={loading || preview.validCount === 0}
                onClick={handleConfirmImport}
                className="px-4 py-2 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 disabled:opacity-50 rounded-lg"
              >
                {t.confirmImportBtn} ({preview.validCount})
              </button>
            </div>
          </div>

          <div className="overflow-x-auto max-h-96">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  <th className="py-2.5 px-4">#</th>
                  <th className="py-2.5 px-4">Validasi</th>
                  <th className="py-2.5 px-4">Tanggal · Shift · Area</th>
                  <th className="py-2.5 px-4">Identitas Baris</th>
                  <th className="py-2.5 px-4 text-right">Nilai Utama</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {preview.rows.map((r) => (
                  <tr key={r.rowIndex} className={r.isValid ? 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40' : 'bg-red-50/40 dark:bg-red-950/25'}>
                    <td className="py-2.5 px-4 font-mono text-slate-500 dark:text-slate-400">{r.rowIndex}</td>
                    <td className="py-2.5 px-4">
                      {!r.isValid ? (
                        <div className="text-red-700 dark:text-red-400 space-y-0.5">
                          <div className="inline-flex items-center gap-1 font-semibold">
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Error</span>
                          </div>
                          <div>{r.errors.join('; ')}</div>
                        </div>
                      ) : r.warnings.length > 0 ? (
                        <div className="text-amber-700 dark:text-amber-400 space-y-0.5">
                          <div className="inline-flex items-center gap-1 font-semibold">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>Warning</span>
                          </div>
                          <div>{r.warnings.join('; ')}</div>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Valid</span>
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-700 dark:text-slate-300">
                      {preview.importType === 'scan_rate_raw'
                        ? String(r.data.date || '-')
                        : preview.importType === 'cigarette_qtm' || preview.importType === 'filter_qtm'
                        ? `${String(r.data.workdate || '-')} · ${String(r.data.shift || '-')} · ${String(r.data.area || '-')}`
                        : `${String(r.data.date || '-')} · ${String(r.data.shift || '-')} · ${String(r.data.area || '-')}`}
                    </td>
                    <td className="py-2.5 px-4 text-slate-800 dark:text-slate-200">
                      {preview.importType === 'production_plan'
                        ? `${r.data.line_code} / ${r.data.sku_code} (${r.data.sku_name})`
                        : preview.importType === 'daily_kpi'
                        ? `${r.data.machine_code} (${r.data.machine_name})`
                        : preview.importType === 'scan_rate_raw'
                        ? `Total ${r.data.total_pct ?? '-'}% · CIG.PAPER ${r.data.cig_paper_pct ?? '-'}% · FILTER ${r.data.filter_pct ?? '-'}%`
                        : `${r.data.workcenter} · Eq ${r.data.equipment_id} · ${r.data.order_id} (#${r.data.seq})`}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {preview.importType === 'production_plan'
                        ? `Plan ${r.data.plan_qty} · Act ${r.data.actual_qty} · Ship ${r.data.shipment_qty}`
                        : preview.importType === 'daily_kpi'
                        ? `Plan ${r.data.plan_qty} · Act ${r.data.actual_qty} · Scan ${r.data.scan_rate_pct}%`
                        : preview.importType === 'scan_rate_raw'
                        ? `H.Pack ${r.data.hard_pack_pct ?? '-'}% · H.Carton ${r.data.hard_carton_pct ?? '-'}%`
                        : `Wt ${r.data.weight_avg ?? '-'} · Circ ${r.data.circum_avg ?? '-'} · ${r.data.overall_result}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Step 3: Batch History & Rollback */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{t.batchHistoryTitle}</h2>
        </div>
        {batches.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            {pickLang(lang, 'Belum ada riwayat batch import.', 'No committed import batches yet.', '아직 저장된 가져오기 배치 기록이 없습니다.')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                  <th className="py-3 px-4">Batch ID</th>
                  <th className="py-3 px-4">File & Tipe</th>
                  <th className="py-3 px-4 text-right">Baris (Baru / Update)</th>
                  <th className="py-3 px-4">Uploader</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {batches.map((b) => (
                  <tr key={b.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100">{b.batchCode}</td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{b.fileName}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">{b.importType}</div>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {b.rowCount} ({b.insertedCount} / {b.updatedCount})
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">{b.uploadedBy}</td>
                    <td className="py-3 px-4">
                      {b.status === 'Committed' ? (
                        <span className="text-emerald-700 dark:text-emerald-400 font-medium">Committed</span>
                      ) : (
                        <span className="text-slate-500 dark:text-slate-400 font-medium">
                          Rolled Back ({b.rolledBackBy})
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {b.status === 'Committed' && (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => handleRollback(b)}
                          className="px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-300 border border-red-300 dark:border-red-800 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md inline-flex items-center gap-1"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{t.rollbackBtn}</span>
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
    </div>
  );
};
