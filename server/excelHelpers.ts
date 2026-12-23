import * as XLSX from 'xlsx';
import type { ImportDataType, ImportPreviewRow, ShiftCode } from '../src/types.ts';

export function normalizeHeaderKey(h: unknown): string {
  return String(h ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function parseFlexibleDate(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number' && val > 20000 && val < 90000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed) {
      return `${parsed.y}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const s = String(val).trim();
  if (!s) return '';

  // Already YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;

  // YYYY/MM/DD
  const ymdSlash = s.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (ymdSlash) {
    return `${ymdSlash[1]}-${ymdSlash[2].padStart(2, '0')}-${ymdSlash[3].padStart(2, '0')}`;
  }

  // MM/DD/YYYY or DD/MM/YYYY
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const a = Number(dmy[1]);
    const b = Number(dmy[2]);
    const y = dmy[3];
    // If first part > 12, it must be DD/MM/YYYY
    if (a > 12 && b <= 12) {
      return `${y}-${String(b).padStart(2, '0')}-${String(a).padStart(2, '0')}`;
    }
    // Otherwise treat as MM/DD/YYYY (standard US Excel export in Scan Rate sheet)
    if (a >= 1 && a <= 12 && b >= 1 && b <= 31) {
      return `${y}-${String(a).padStart(2, '0')}-${String(b).padStart(2, '0')}`;
    }
  }

  return '';
}

export function parseShiftValue(val: unknown): ShiftCode | '' {
  const s = String(val ?? '').trim();
  if (s === '1' || s.toLowerCase() === 'shift 1' || s.toLowerCase() === 's1') return 'Shift 1';
  if (s === '2' || s.toLowerCase() === 'shift 2' || s.toLowerCase() === 's2') return 'Shift 2';
  if (s === '3' || s.toLowerCase() === 'shift 3' || s.toLowerCase() === 's3') return 'Shift 3';
  return '';
}

export function parseRawPct(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || s === '-' || s.toLowerCase() === 'null' || s.toLowerCase() === 'n/a') return null;
  const hasPct = s.includes('%');
  const cleaned = s.replace(/%/g, '').replace(/,/g, '').trim();
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return null;
  // If raw string did NOT contain '%', keep as-is (e.g. 95.48 -> 95.48; 115.67 -> 115.67)
  // Note: sheet_to_json with raw:false renders Excel % cells as "95.48%" automatically
  return hasPct ? Number(num.toFixed(2)) : Number(num.toFixed(2));
}

export function parseNumOrNull(val: unknown): number | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim();
  if (!s || s === '-' || s.toLowerCase() === 'none') return null;
  const num = Number(s.replace(/,/g, ''));
  return Number.isFinite(num) ? num : null;
}

/**
 * Finds the true column-header row in multi-row merged Excel headers
 * (e.g. skipping "Shift Information" / "Physical Measurement Summary Data" row 0)
 */
export function extractNormalizedRows(sheet: XLSX.WorkSheet, importType: ImportDataType): Array<Record<string, string>> {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: '',
  });

  if (matrix.length === 0) return [];

  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(6, matrix.length); i++) {
    const rowKeys = (matrix[i] || []).map(normalizeHeaderKey);
    if (importType === 'scan_rate_raw' && rowKeys.includes('date') && (rowKeys.includes('cig_paper') || rowKeys.includes('total'))) {
      headerRowIdx = i;
      break;
    }
    if ((importType === 'cigarette_qtm' || importType === 'filter_qtm') && (rowKeys.includes('workdate') || rowKeys.includes('equipment_id') || rowKeys.includes('workcenter'))) {
      headerRowIdx = i;
      break;
    }
    if (importType === 'production_plan' && rowKeys.includes('sku_code') && rowKeys.includes('line_code')) {
      headerRowIdx = i;
      break;
    }
    if (importType === 'daily_kpi' && rowKeys.includes('machine_code')) {
      headerRowIdx = i;
      break;
    }
  }

  const rawHeaders = (matrix[headerRowIdx] || []).map((cell, colIdx) => {
    const k = normalizeHeaderKey(cell);
    return k || `col_${colIdx}`;
  });

  // Deduplicate repeated column names just in case (e.g. standard, standard_2)
  const seen = new Map<string, number>();
  const headers = rawHeaders.map((h) => {
    const count = seen.get(h) || 0;
    seen.set(h, count + 1);
    return count === 0 ? h : `${h}_${count + 1}`;
  });

  const result: Array<Record<string, string>> = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rowArr = matrix[r] || [];
    const hasAnyValue = rowArr.some((c) => String(c ?? '').trim() !== '');
    if (!hasAnyValue) continue;

    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = String(rowArr[c] ?? '').trim();
    }
    result.push(obj);
  }

  return result;
}

export function validateScanRateRow(raw: Record<string, string>, rowIndex: number, seenDates: Set<string>): ImportPreviewRow {
  const errors: string[] = [];
  const warnings: string[] = [];

  const dateVal = parseFlexibleDate(raw.date);
  if (!dateVal) {
    errors.push('Format tanggal tidak valid (gunakan YYYY-MM-DD atau MM/DD/YYYY)');
  } else if (seenDates.has(dateVal)) {
    errors.push(`Duplikat tanggal ${dateVal} dalam file`);
  }
  if (dateVal) seenDates.add(dateVal);

  const fields = {
    date: dateVal,
    total_pct: parseRawPct(raw.total),
    cig_paper_pct: parseRawPct(raw.cig_paper),
    filter_pct: parseRawPct(raw.filter),
    tip_paper_pct: parseRawPct(raw.tip_paper),
    in_liner_pct: parseRawPct(raw.in_liner),
    in_frame_pct: parseRawPct(raw.in_frame),
    hard_pack_pct: parseRawPct(raw.hard_pack),
    hard_carton_pct: parseRawPct(raw.hard_carton),
    opp_film_pct: parseRawPct(raw.opp_film),
    data_value_pct: parseRawPct(raw.data_value),
  };

  const numericValues = Object.entries(fields).filter(([k, v]) => k !== 'date' && v !== null) as Array<[string, number]>;
  if (numericValues.length === 0) {
    warnings.push('Baris tanggal kosong (tidak ada produksi / libur)');
  }

  const above100 = numericValues.filter(([, v]) => v > 100);
  const below0 = numericValues.filter(([, v]) => v < 0);
  if (above100.length > 0) {
    warnings.push(
      `Scan Rate > 100%: ${above100.map(([k, v]) => `${k.replace('_pct', '').toUpperCase()} ${v}%`).join(', ')}`
    );
  }
  if (below0.length > 0) {
    warnings.push(
      `Nilai negatif terdeteksi: ${below0.map(([k, v]) => `${k.replace('_pct', '').toUpperCase()} ${v}%`).join(', ')}`
    );
  }

  return {
    rowIndex,
    data: fields,
    errors,
    warnings,
    isValid: errors.length === 0,
  };
}

export function validateQtmRow(
  raw: Record<string, string>,
  rowIndex: number,
  area: 'Cigarette' | 'Filter',
  seenKeys: Set<string>
): ImportPreviewRow {
  const errors: string[] = [];
  const warnings: string[] = [];

  const workdate = parseFlexibleDate(raw.workdate || raw.date_index || raw.date);
  if (!workdate) errors.push('Workdate tidak valid');

  const shift = parseShiftValue(raw.shift);
  if (!shift) errors.push('Shift harus 1, 2, 3, atau Shift 1/2/3');

  const workcenter = (raw.workcenter || '').trim();
  const equipmentId = (raw.equipment_id || '').trim().toUpperCase();
  const equipmentName = (raw.equipment_name || '').trim();
  const materialId = (raw.material_id || '').trim();
  const materialName = (raw.material_name || '').trim();
  const orderId = (raw.order_id || '').trim().toUpperCase();
  const lotId = (raw.lot_id || '').trim().toUpperCase();
  const seq = Number(raw.seq || 1) || 1;

  if (!workcenter) errors.push('Workcenter wajib diisi');
  if (!equipmentId) errors.push('Equipment ID wajib diisi');
  if (!orderId) errors.push('Order ID wajib diisi');
  if (!lotId) errors.push('Lot ID wajib diisi');

  const badWeight = raw.bad_rate_weight || 'Good';
  const badCircum = raw.bad_rate_circum || 'Good';
  const badVent = raw.bad_rate_vent || 'Good';
  const badRound = raw.bad_rate_round || 'Good';
  const badRpd = raw.bad_rate_rpd || 'Good';
  const badHard = raw.bad_rate_hard || 'Good';
  const badOverallRaw = raw.bad_rate_overall || '';

  const anyBad = [badWeight, badCircum, badVent, badRound, badRpd, badHard, badOverallRaw].some(
    (s) => s.trim().toLowerCase() === 'bad'
  );
  const overallResult: 'Good' | 'Bad' = anyBad ? 'Bad' : 'Good';

  if (overallResult === 'Bad') {
    warnings.push('Terdeteksi hasil QTM Bad Rate (akan masuk Temuan Kualitas Data)');
  }

  const dupKey = `${area}|${workdate}|${shift}|${equipmentId}|${orderId}|${lotId}|${seq}`;
  if (seenKeys.has(dupKey)) {
    errors.push('Duplikat kombinasi Workdate + Shift + Equipment + Order + Lot + Seq');
  }
  seenKeys.add(dupKey);

  const normalized = {
    area,
    workcenter,
    workdate,
    shift,
    equipment_id: equipmentId,
    equipment_name: equipmentName || equipmentId,
    material_id: materialId,
    material_name: materialName,
    order_id: orderId,
    lot_id: lotId,
    seq,
    measur_id: raw.measur_id || '',
    measurer: raw.measurer || '',
    measurement_qtm: raw.measurement_qtm || 'QTM1',
    weight_avg: parseNumOrNull(raw.average),
    circum_avg: parseNumOrNull(raw.average2),
    vent_avg: area === 'Cigarette' ? parseNumOrNull(raw.average3) : null,
    round_avg: area === 'Filter' ? parseNumOrNull(raw.average_round) : null,
    rpd_avg: area === 'Cigarette' ? parseNumOrNull(raw.average4) : parseNumOrNull(raw.average3),
    hard_avg: area === 'Filter' ? parseNumOrNull(raw.average4) : null,
    bad_rate_weight: badWeight || 'Good',
    bad_rate_circum: badCircum || 'Good',
    bad_rate_vent: badVent || 'Good',
    bad_rate_round: badRound || 'Good',
    bad_rate_rpd: badRpd || 'Good',
    bad_rate_hard: badHard || 'Good',
    overall_result: overallResult,
  };

  return {
    rowIndex,
    data: normalized,
    errors,
    warnings,
    isValid: errors.length === 0,
  };
}
