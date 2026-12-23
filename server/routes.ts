import type { Express, Response } from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import type {
  ActionItem,
  DailyKpiRecord,
  DataQualityFinding,
  ImportBatch,
  ImportDataType,
  ImportPreviewResponse,
  ImportPreviewRow,
  IpmRecord,
  OperationalArea,
  PlanEditLog,
  ProductionPlanRecord,
  QtmMeasurementRecord,
  ScanRateMatrixRecord,
  ShiftCode,
} from '../src/types.ts';
import { type AuthenticatedRequest, hasAreaAccess, requireAuth, requireRole } from './auth.ts';
import { db, getTodayIso } from './db.ts';
import {
  extractNormalizedRows,
  parseFlexibleDate,
  parseRawPct,
  parseShiftValue,
  validateQtmRow,
  validateScanRateRow,
} from './excelHelpers.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
});

function addDays(dateIso: string, delta: number): string {
  const d = new Date(`${dateIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function mapKpiRow(row: Record<string, unknown>): DailyKpiRecord {
  const planQty = Number(row.plan_qty);
  const actualQty = Number(row.actual_qty);
  const eff = Number(row.effective_time_min);
  const sched = Number(row.scheduled_time_min);
  const scanRate = Number(row.scan_rate_pct);
  const rejectRate = Number(row.reject_rate_pct);
  const rejectTarget = Number(row.reject_target_pct);
  const area = row.area as 'Cigarette' | 'Filter' | 'Primary';

  const volumeAttainmentPct = planQty > 0 ? Number(((actualQty / planQty) * 100).toFixed(1)) : 0;
  const oeePct = sched > 0 ? Number(((eff / sched) * 100).toFixed(1)) : 0;

  let rejectStatus: 'green' | 'yellow' | 'red' | null = null;
  if (area === 'Filter' && rejectTarget > 0) {
    if (rejectRate <= rejectTarget) {
      rejectStatus = 'green';
    } else if (rejectRate <= rejectTarget * 1.15) {
      rejectStatus = 'yellow';
    } else {
      rejectStatus = 'red';
    }
  }

  return {
    id: row.id as number,
    date: row.date as string,
    shift: row.shift as ShiftCode,
    area,
    machineCode: row.machine_code as string,
    machineName: row.machine_name as string,
    planQty,
    actualQty,
    effectiveTimeMin: eff,
    scheduledTimeMin: sched,
    scanRatePct: scanRate,
    rejectRatePct: rejectRate,
    rejectTargetPct: rejectTarget,
    updatedBy: row.updated_by as string,
    updatedAt: row.updated_at as string,
    volumeAttainmentPct,
    oeePct,
    scanRateWarning: scanRate > 100,
    rejectStatus,
  };
}

function mapIpmRow(row: Record<string, unknown>): IpmRecord {
  const beetleCount = Number(row.beetle_count);
  const beetleLimit = Number(row.beetle_limit);
  const refId = `IPM:${row.zone_code}:${row.date}`;
  const linked = db
    .prepare('SELECT id FROM actions WHERE source_ref_id = ? ORDER BY id DESC LIMIT 1')
    .get(refId) as { id: number } | undefined;

  return {
    id: row.id as number,
    date: row.date as string,
    zoneCode: row.zone_code as string,
    zoneName: row.zone_name as string,
    trapType: row.trap_type as string,
    beetleCount,
    beetleLimit,
    humidityPct: Number(row.humidity_pct),
    sanitationStatus: row.sanitation_status as 'Clean' | 'Needs Attention',
    notes: (row.notes as string) || '',
    inspectedBy: row.inspected_by as string,
    updatedAt: row.updated_at as string,
    exceedsLimit: beetleCount > beetleLimit,
    linkedActionId: linked ? linked.id : null,
  };
}

function mapActionRow(row: Record<string, unknown>, today: string): ActionItem {
  const dueDate = row.due_date as string;
  const status = row.status as ActionItem['status'];
  const isOverdue = dueDate < today && status !== 'Verified Closed';
  return {
    id: row.id as number,
    actionCode: row.action_code as string,
    title: row.title as string,
    description: row.description as string,
    source: row.source as ActionItem['source'],
    area: row.area as OperationalArea,
    picUsername: row.pic_username as string,
    picName: row.pic_name as string,
    dueDate,
    status,
    closureNotes: (row.closure_notes as string) || '',
    verifiedBy: (row.verified_by as string | null) ?? null,
    verifiedAt: (row.verified_at as string | null) ?? null,
    verificationComment: (row.verification_comment as string) || '',
    sourceRefId: (row.source_ref_id as string | null) ?? null,
    createdAt: row.created_at as string,
    updatedAt: row.updated_at as string,
    isOverdue,
  };
}

function nextActionCode(): string {
  const row = db.prepare('SELECT COUNT(*) as c FROM actions').get() as { c: number };
  const year = new Date().getUTCFullYear();
  return `ACT-${year}-${String(row.c + 1).padStart(3, '0')}`;
}

function nextFindingCode(): string {
  const row = db.prepare('SELECT COUNT(*) as c FROM data_quality_findings').get() as { c: number };
  const year = new Date().getUTCFullYear();
  return `DQ-${year}-${String(row.c + 1).padStart(3, '0')}`;
}

function maybeCreateIpmBeetleAction(
  date: string,
  zoneCode: string,
  zoneName: string,
  trapType: string,
  beetleCount: number,
  beetleLimit: number,
  actorUsername: string,
  actorFullName: string
): ActionItem | null {
  if (beetleCount <= beetleLimit) return null;
  const refId = `IPM:${zoneCode}:${date}`;
  const existing = db
    .prepare("SELECT id FROM actions WHERE source_ref_id = ? AND status != 'Verified Closed'")
    .get(refId) as { id: number } | undefined;
  if (existing) return null;

  const now = new Date().toISOString();
  const dueDate = addDays(date, 2);
  const code = nextActionCode();
  const title = `Investigasi lonjakan beetle di ${zoneCode} (${beetleCount}/${beetleLimit})`;
  const desc = `Temuan otomatis IPM: jumlah beetle pada ${trapType} (${zoneName}) tanggal ${date} mencapai ${beetleCount} ekor, melebihi batas maksimal ${beetleLimit} ekor. Diperlukan sanitasi dan penelusuran sumber.`;

  const res = db
    .prepare(
      `INSERT INTO actions (
        action_code, title, description, source, area, pic_username, pic_name,
        due_date, status, closure_notes, source_ref_id, created_at, updated_at
      ) VALUES (?, ?, ?, 'IPM Auto-Trigger', 'IPM', ?, ?, ?, 'Open', '', ?, ?, ?)`
    )
    .run(code, title, desc, actorUsername, actorFullName, dueDate, refId, now, now);

  const inserted = db.prepare('SELECT * FROM actions WHERE id = ?').get(res.lastInsertRowid) as Record<string, unknown>;
  return mapActionRow(inserted, getTodayIso());
}

function syncDataQualityFindingsForDate(date: string): void {
  const now = new Date().toISOString();

  // Check Scan Rate > 100%
  const kpiRows = db.prepare('SELECT * FROM daily_kpis WHERE date = ?').all(date) as Array<Record<string, unknown>>;
  for (const r of kpiRows) {
    const scanRate = Number(r.scan_rate_pct);
    const ref = `${r.machine_code} / ${r.shift}`;
    if (scanRate > 100) {
      const exists = db
        .prepare("SELECT id FROM data_quality_findings WHERE category = 'Scan Rate Anomaly' AND record_ref = ? AND date = ?")
        .get(ref, date);
      if (!exists) {
        db.prepare(
          `INSERT INTO data_quality_findings (
            finding_code, category, severity, area, record_ref, date,
            description_id, description_en, status, detected_at
          ) VALUES (?, 'Scan Rate Anomaly', 'High', ?, ?, ?, ?, ?, 'Open', ?)`
        ).run(
          nextFindingCode(),
          r.area,
          ref,
          date,
          `Scan rate terukur ${scanRate}% (di atas 100%). Perlu verifikasi sensor konveyor.`,
          `Measured scan rate is ${scanRate}% (above 100%). Conveyor sensor verification required.`,
          now
        );
      }
    }

    if (r.area === 'Filter' && Number(r.reject_target_pct) > 0 && Number(r.reject_rate_pct) > Number(r.reject_target_pct) * 1.15) {
      const exists = db
        .prepare("SELECT id FROM data_quality_findings WHERE category = 'Reject Spike' AND record_ref = ? AND date = ?")
        .get(ref, date);
      if (!exists) {
        db.prepare(
          `INSERT INTO data_quality_findings (
            finding_code, category, severity, area, record_ref, date,
            description_id, description_en, status, detected_at
          ) VALUES (?, 'Reject Spike', 'High', 'Filter', ?, ?, ?, ?, 'Open', ?)`
        ).run(
          nextFindingCode(),
          ref,
          date,
          `Reject rate Filter ${r.reject_rate_pct}% melewati ambang merah (target ${r.reject_target_pct}%).`,
          `Filter reject rate ${r.reject_rate_pct}% exceeded red threshold (target ${r.reject_target_pct}%).`,
          now
        );
      }
    }
  }

  // Check Shipment > Actual
  const planRows = db.prepare('SELECT * FROM production_plans WHERE date = ?').all(date) as Array<Record<string, unknown>>;
  for (const p of planRows) {
    const ship = Number(p.shipment_qty);
    const actual = Number(p.actual_qty);
    const ref = `${p.sku_code} / ${p.line_code}`;
    if (ship > actual) {
      const exists = db
        .prepare("SELECT id FROM data_quality_findings WHERE category = 'Shipment Exceeds Output' AND record_ref = ? AND date = ?")
        .get(ref, date);
      if (!exists) {
        db.prepare(
          `INSERT INTO data_quality_findings (
            finding_code, category, severity, area, record_ref, date,
            description_id, description_en, status, detected_at
          ) VALUES (?, 'Shipment Exceeds Output', 'Medium', ?, ?, ?, ?, ?, 'Open', ?)`
        ).run(
          nextFindingCode(),
          p.area,
          ref,
          date,
          `Qty Shipment (${ship} ${p.unit}) melebihi Actual Shift (${actual} ${p.unit}).`,
          `Shipment Qty (${ship} ${p.unit}) exceeds Shift Actual (${actual} ${p.unit}).`,
          now
        );
      }
    }
  }

  // Check Scan Rate Matrix (>100% or <0%)
  const scanRow = db.prepare('SELECT * FROM scan_rate_matrix WHERE date = ?').get(date) as Record<string, unknown> | undefined;
  if (scanRow) {
    const cols: Array<[string, string]> = [
      ['total_pct', 'TOTAL'],
      ['cig_paper_pct', 'CIG. PAPER'],
      ['filter_pct', 'FILTER'],
      ['tip_paper_pct', 'TIP PAPER'],
      ['in_liner_pct', 'IN. LINER'],
      ['in_frame_pct', 'IN. FRAME'],
      ['hard_pack_pct', 'HARD PACK'],
      ['hard_carton_pct', 'HARD CARTON'],
      ['opp_film_pct', 'OPP FILM'],
    ];
    for (const [col, label] of cols) {
      const rawVal = scanRow[col];
      if (rawVal === null || rawVal === undefined) continue;
      const val = Number(rawVal);
      if (val > 100) {
        const ref = `${label} / ${date}`;
        const exists = db
          .prepare("SELECT id FROM data_quality_findings WHERE category = 'Scan Rate Anomaly' AND record_ref = ? AND date = ?")
          .get(ref, date);
        if (!exists) {
          db.prepare(
            `INSERT INTO data_quality_findings (
              finding_code, category, severity, area, record_ref, date,
              description_id, description_en, status, detected_at
            ) VALUES (?, 'Scan Rate Anomaly', 'High', 'Cigarette', ?, ?, ?, ?, 'Open', ?)`
          ).run(
            nextFindingCode(),
            ref,
            date,
            `Scan rate komponen ${label} tercatat ${val}% (> 100%). Periksa pemindaian barcode material.`,
            `Component ${label} scan rate recorded at ${val}% (> 100%). Check material barcode scanning.`,
            now
          );
        }
      } else if (val < 0) {
        const ref = `${label} / ${date}`;
        const exists = db
          .prepare("SELECT id FROM data_quality_findings WHERE category = 'Negative Scan Rate' AND record_ref = ? AND date = ?")
          .get(ref, date);
        if (!exists) {
          db.prepare(
            `INSERT INTO data_quality_findings (
              finding_code, category, severity, area, record_ref, date,
              description_id, description_en, status, detected_at
            ) VALUES (?, 'Negative Scan Rate', 'High', 'Cigarette', ?, ?, ?, ?, 'Open', ?)`
          ).run(
            nextFindingCode(),
            ref,
            date,
            `Scan rate komponen ${label} bernilai negatif (${val}%). Periksa koreksi retur/stok SAP.`,
            `Component ${label} scan rate is negative (${val}%). Verify SAP return/stock adjustment.`,
            now
          );
        }
      }
    }
  }

  // Check QTM Bad Rate
  const badQtmRows = db
    .prepare("SELECT * FROM qtm_measurements WHERE workdate = ? AND overall_result = 'Bad'")
    .all(date) as Array<Record<string, unknown>>;
  for (const q of badQtmRows) {
    const ref = `${q.equipment_id} / ${q.order_id} #${q.seq}`;
    const exists = db
      .prepare("SELECT id FROM data_quality_findings WHERE category = 'QTM Bad Rate' AND record_ref = ? AND date = ?")
      .get(ref, date);
    if (!exists) {
      db.prepare(
        `INSERT INTO data_quality_findings (
          finding_code, category, severity, area, record_ref, date,
          description_id, description_en, status, detected_at
        ) VALUES (?, 'QTM Bad Rate', 'High', ?, ?, ?, ?, ?, 'Open', ?)`
      ).run(
        nextFindingCode(),
        q.area,
        ref,
        date,
        `Hasil QTM ${q.area} (${q.equipment_name}) berstatus Bad untuk Lot ${q.lot_id}.`,
        `QTM ${q.area} (${q.equipment_name}) flagged Bad for Lot ${q.lot_id}.`,
        now
      );
    }
  }
}

export function registerAppRoutes(app: Express): void {
  // 1. Dashboard Daily Meeting (Accessible to ALL authenticated users)
  app.get('/api/dashboard/daily-meeting', requireAuth, (req, res) => {
    const date = typeof req.query.date === 'string' && req.query.date ? req.query.date : getTodayIso();
    const shift = typeof req.query.shift === 'string' ? req.query.shift : 'ALL';
    const today = getTodayIso();

    const kpiParams: unknown[] = [date];
    let kpiQuery = 'SELECT * FROM daily_kpis WHERE date = ?';
    if (shift !== 'ALL' && ['Shift 1', 'Shift 2', 'Shift 3'].includes(shift)) {
      kpiQuery += ' AND shift = ?';
      kpiParams.push(shift);
    }
    kpiQuery += ' ORDER BY area ASC, shift ASC, machine_code ASC';

    const kpiRows = (db.prepare(kpiQuery).all(...kpiParams) as Array<Record<string, unknown>>).map(mapKpiRow);
    const ipmRows = (
      db.prepare('SELECT * FROM ipm_records WHERE date = ? ORDER BY zone_code ASC').all(date) as Array<
        Record<string, unknown>
      >
    ).map(mapIpmRow);

    const actionRows = (
      db.prepare('SELECT * FROM actions').all() as Array<Record<string, unknown>>
    ).map((r) => mapActionRow(r, today));

    const openActions = actionRows.filter((a) => a.status !== 'Verified Closed').length;
    const overdueActions = actionRows.filter((a) => a.isOverdue).length;
    const pendingVerification = actionRows.filter((a) => a.status === 'Pending Verification').length;

    const pendingPlanEdits = (
      db.prepare("SELECT COUNT(*) as c FROM plan_edit_logs WHERE status = 'Pending'").get() as { c: number }
    ).c;

    const areaSummaries = (['Cigarette', 'Filter', 'Primary'] as const).map((area) => {
      const items = kpiRows.filter((k) => k.area === area);
      const totalPlan = items.reduce((acc, i) => acc + i.planQty, 0);
      const totalActual = items.reduce((acc, i) => acc + i.actualQty, 0);
      const totalEff = items.reduce((acc, i) => acc + i.effectiveTimeMin, 0);
      const totalSched = items.reduce((acc, i) => acc + i.scheduledTimeMin, 0);
      const avgScan = items.length ? Number((items.reduce((acc, i) => acc + i.scanRatePct, 0) / items.length).toFixed(1)) : 0;
      const avgReject = items.length ? Number((items.reduce((acc, i) => acc + i.rejectRatePct, 0) / items.length).toFixed(2)) : 0;
      const scanWarnings = items.filter((i) => i.scanRateWarning).length;

      return {
        area,
        machineCount: items.length,
        totalPlan,
        totalActual,
        volumeAttainmentPct: totalPlan > 0 ? Number(((totalActual / totalPlan) * 100).toFixed(1)) : 0,
        oeePct: totalSched > 0 ? Number(((totalEff / totalSched) * 100).toFixed(1)) : 0,
        avgScanRatePct: avgScan,
        scanWarnings,
        avgRejectRatePct: avgReject,
      };
    });

    const qtmParams: unknown[] = [date];
    let qtmQuery = 'SELECT * FROM qtm_measurements WHERE workdate = ?';
    if (shift !== 'ALL' && ['Shift 1', 'Shift 2', 'Shift 3'].includes(shift)) {
      qtmQuery += ' AND shift = ?';
      qtmParams.push(shift);
    }
    qtmQuery += ' ORDER BY area ASC, shift ASC, equipment_id ASC, seq ASC';

    const qtmMeasurements: QtmMeasurementRecord[] = (
      db.prepare(qtmQuery).all(...qtmParams) as Array<Record<string, unknown>>
    ).map((q) => ({
      id: q.id as number,
      area: q.area as 'Cigarette' | 'Filter',
      workcenter: q.workcenter as string,
      workdate: q.workdate as string,
      shift: q.shift as ShiftCode,
      equipmentId: q.equipment_id as string,
      equipmentName: q.equipment_name as string,
      materialId: q.material_id as string,
      materialName: q.material_name as string,
      orderId: q.order_id as string,
      lotId: q.lot_id as string,
      seq: Number(q.seq),
      measurId: q.measur_id as string,
      measurer: q.measurer as string,
      measurementQtm: q.measurement_qtm as string,
      weightAvg: q.weight_avg !== null ? Number(q.weight_avg) : null,
      circumAvg: q.circum_avg !== null ? Number(q.circum_avg) : null,
      ventAvg: q.vent_avg !== null ? Number(q.vent_avg) : null,
      roundAvg: q.round_avg !== null ? Number(q.round_avg) : null,
      rpdAvg: q.rpd_avg !== null ? Number(q.rpd_avg) : null,
      hardAvg: q.hard_avg !== null ? Number(q.hard_avg) : null,
      badRateWeight: q.bad_rate_weight as string,
      badRateCircum: q.bad_rate_circum as string,
      badRateVent: q.bad_rate_vent as string,
      badRateRound: q.bad_rate_round as string,
      badRateRpd: q.bad_rate_rpd as string,
      badRateHard: q.bad_rate_hard as string,
      overallResult: q.overall_result as 'Good' | 'Bad',
      updatedBy: q.updated_by as string,
      updatedAt: q.updated_at as string,
    }));

    const scanRowsRaw = db
      .prepare('SELECT * FROM scan_rate_matrix ORDER BY date DESC LIMIT 15')
      .all() as Array<Record<string, unknown>>;

    const scanRateMatrix: ScanRateMatrixRecord[] = scanRowsRaw.map((s) => {
      const vals = [
        s.total_pct,
        s.cig_paper_pct,
        s.filter_pct,
        s.tip_paper_pct,
        s.in_liner_pct,
        s.in_frame_pct,
        s.hard_pack_pct,
        s.hard_carton_pct,
        s.opp_film_pct,
        s.data_value_pct,
      ]
        .filter((v) => v !== null && v !== undefined)
        .map(Number);

      return {
        id: s.id as number,
        date: s.date as string,
        totalPct: s.total_pct !== null ? Number(s.total_pct) : null,
        cigPaperPct: s.cig_paper_pct !== null ? Number(s.cig_paper_pct) : null,
        filterPct: s.filter_pct !== null ? Number(s.filter_pct) : null,
        tipPaperPct: s.tip_paper_pct !== null ? Number(s.tip_paper_pct) : null,
        inLinerPct: s.in_liner_pct !== null ? Number(s.in_liner_pct) : null,
        inFramePct: s.in_frame_pct !== null ? Number(s.in_frame_pct) : null,
        hardPackPct: s.hard_pack_pct !== null ? Number(s.hard_pack_pct) : null,
        hardCartonPct: s.hard_carton_pct !== null ? Number(s.hard_carton_pct) : null,
        oppFilmPct: s.opp_film_pct !== null ? Number(s.opp_film_pct) : null,
        dataValuePct: s.data_value_pct !== null ? Number(s.data_value_pct) : null,
        hasAbove100: vals.some((v) => v > 100),
        hasNegative: vals.some((v) => v < 0),
        updatedBy: s.updated_by as string,
        updatedAt: s.updated_at as string,
      };
    });

    res.json({
      date,
      today,
      shift,
      kpis: kpiRows,
      ipm: ipmRows,
      qtmMeasurements,
      scanRateMatrix,
      summaries: areaSummaries,
      actionSummary: {
        openActions,
        overdueActions,
        pendingVerification,
        pendingPlanEdits,
      },
    });
  });

  // 1b. Executive & TV Analytics Aggregation (Accessible to ALL authenticated users)
  app.get('/api/dashboard/analytics', requireAuth, (req, res) => {
    const rawArea = typeof req.query.area === 'string' ? req.query.area : 'ALL';
    const rawShift = typeof req.query.shift === 'string' ? req.query.shift : 'ALL';
    const areaFilter = (['Cigarette', 'Filter', 'Primary'].includes(rawArea) ? rawArea : 'ALL') as
      | 'ALL'
      | 'Cigarette'
      | 'Filter'
      | 'Primary';
    const shiftFilter = (['Shift 1', 'Shift 2', 'Shift 3'].includes(rawShift) ? rawShift : 'ALL') as
      | 'ALL'
      | ShiftCode;
    const today = getTodayIso();

    const availableDates = (
      db.prepare('SELECT DISTINCT date FROM daily_kpis ORDER BY date ASC').all() as Array<{ date: string }>
    ).map((r) => r.date);

    const kpiWhere: string[] = [];
    const kpiParams: unknown[] = [];
    if (areaFilter !== 'ALL') {
      kpiWhere.push('area = ?');
      kpiParams.push(areaFilter);
    }
    if (shiftFilter !== 'ALL') {
      kpiWhere.push('shift = ?');
      kpiParams.push(shiftFilter);
    }
    const whereSql = kpiWhere.length ? `WHERE ${kpiWhere.join(' AND ')}` : '';
    const allKpis = (
      db
        .prepare(`SELECT * FROM daily_kpis ${whereSql} ORDER BY date ASC, area ASC, shift ASC, machine_code ASC`)
        .all(...kpiParams) as Array<Record<string, unknown>>
    ).map(mapKpiRow);

    const sumPlan = allKpis.reduce((s, r) => s + r.planQty, 0);
    const sumActual = allKpis.reduce((s, r) => s + r.actualQty, 0);
    const sumEff = allKpis.reduce((s, r) => s + r.effectiveTimeMin, 0);
    const sumSched = allKpis.reduce((s, r) => s + r.scheduledTimeMin, 0);
    const avgScan = allKpis.length
      ? Number((allKpis.reduce((s, r) => s + r.scanRatePct, 0) / allKpis.length).toFixed(1))
      : 0;
    const avgReject = allKpis.length
      ? Number((allKpis.reduce((s, r) => s + r.rejectRatePct, 0) / allKpis.length).toFixed(2))
      : 0;
    const scanWarnings = allKpis.filter((r) => r.scanRateWarning).length;
    const uniqueMachines = new Set(allKpis.map((r) => r.machineCode)).size;

    // Daily trend
    const dateMap = new Map<string, typeof allKpis>();
    for (const row of allKpis) {
      const bucket = dateMap.get(row.date) || [];
      bucket.push(row);
      dateMap.set(row.date, bucket);
    }
    const dailyTrend = Array.from(dateMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, rows]) => {
        const p = rows.reduce((s, r) => s + r.planQty, 0);
        const a = rows.reduce((s, r) => s + r.actualQty, 0);
        const e = rows.reduce((s, r) => s + r.effectiveTimeMin, 0);
        const sc = rows.reduce((s, r) => s + r.scheduledTimeMin, 0);
        return {
          date,
          planQty: p,
          actualQty: a,
          attainmentPct: p > 0 ? Number(((a / p) * 100).toFixed(1)) : 0,
          oeePct: sc > 0 ? Number(((e / sc) * 100).toFixed(1)) : 0,
          avgScanPct: rows.length
            ? Number((rows.reduce((s, r) => s + r.scanRatePct, 0) / rows.length).toFixed(1))
            : 0,
          avgRejectPct: rows.length
            ? Number((rows.reduce((s, r) => s + r.rejectRatePct, 0) / rows.length).toFixed(2))
            : 0,
          recordCount: rows.length,
        };
      });

    // Area breakdown (respects shift filter so user can compare all areas cleanly)
    const shiftOnlySql = shiftFilter !== 'ALL' ? 'WHERE shift = ?' : '';
    const shiftOnlyParams = shiftFilter !== 'ALL' ? [shiftFilter] : [];
    const kpisForArea = (
      db.prepare(`SELECT * FROM daily_kpis ${shiftOnlySql}`).all(...shiftOnlyParams) as Array<Record<string, unknown>>
    ).map(mapKpiRow);

    const areaBreakdown = (['Cigarette', 'Filter', 'Primary'] as const).map((area) => {
      const rows = kpisForArea.filter((r) => r.area === area);
      const p = rows.reduce((s, r) => s + r.planQty, 0);
      const a = rows.reduce((s, r) => s + r.actualQty, 0);
      const e = rows.reduce((s, r) => s + r.effectiveTimeMin, 0);
      const sc = rows.reduce((s, r) => s + r.scheduledTimeMin, 0);
      return {
        area,
        planQty: p,
        actualQty: a,
        attainmentPct: p > 0 ? Number(((a / p) * 100).toFixed(1)) : 0,
        oeePct: sc > 0 ? Number(((e / sc) * 100).toFixed(1)) : 0,
        avgScanPct: rows.length
          ? Number((rows.reduce((s, r) => s + r.scanRatePct, 0) / rows.length).toFixed(1))
          : 0,
        avgRejectPct: rows.length
          ? Number((rows.reduce((s, r) => s + r.rejectRatePct, 0) / rows.length).toFixed(2))
          : 0,
        machineCount: new Set(rows.map((r) => r.machineCode)).size,
        scanWarnings: rows.filter((r) => r.scanRateWarning).length,
      };
    });

    // Shift breakdown (respects area filter)
    const areaOnlySql = areaFilter !== 'ALL' ? 'WHERE area = ?' : '';
    const areaOnlyParams = areaFilter !== 'ALL' ? [areaFilter] : [];
    const kpisForShift = (
      db.prepare(`SELECT * FROM daily_kpis ${areaOnlySql}`).all(...areaOnlyParams) as Array<Record<string, unknown>>
    ).map(mapKpiRow);

    const shiftBreakdown = (['Shift 1', 'Shift 2', 'Shift 3'] as const).map((shift) => {
      const rows = kpisForShift.filter((r) => r.shift === shift);
      const p = rows.reduce((s, r) => s + r.planQty, 0);
      const a = rows.reduce((s, r) => s + r.actualQty, 0);
      const e = rows.reduce((s, r) => s + r.effectiveTimeMin, 0);
      const sc = rows.reduce((s, r) => s + r.scheduledTimeMin, 0);
      return {
        shift,
        planQty: p,
        actualQty: a,
        attainmentPct: p > 0 ? Number(((a / p) * 100).toFixed(1)) : 0,
        oeePct: sc > 0 ? Number(((e / sc) * 100).toFixed(1)) : 0,
        avgScanPct: rows.length
          ? Number((rows.reduce((s, r) => s + r.scanRatePct, 0) / rows.length).toFixed(1))
          : 0,
        avgRejectPct: rows.length
          ? Number((rows.reduce((s, r) => s + r.rejectRatePct, 0) / rows.length).toFixed(2))
          : 0,
        recordCount: rows.length,
      };
    });

    // Machine ranking (worst shortfall first)
    const machineMap = new Map<string, typeof allKpis>();
    for (const row of allKpis) {
      const bucket = machineMap.get(row.machineCode) || [];
      bucket.push(row);
      machineMap.set(row.machineCode, bucket);
    }
    const machineRanking = Array.from(machineMap.entries())
      .map(([machineCode, rows]) => {
        const first = rows[0];
        const p = rows.reduce((s, r) => s + r.planQty, 0);
        const a = rows.reduce((s, r) => s + r.actualQty, 0);
        const e = rows.reduce((s, r) => s + r.effectiveTimeMin, 0);
        const sc = rows.reduce((s, r) => s + r.scheduledTimeMin, 0);
        const avgSc = Number((rows.reduce((s, r) => s + r.scanRatePct, 0) / rows.length).toFixed(1));
        const avgRj = Number((rows.reduce((s, r) => s + r.rejectRatePct, 0) / rows.length).toFixed(2));
        const avgTarget = rows.reduce((s, r) => s + r.rejectTargetPct, 0) / rows.length;
        const rejectStatus: 'green' | 'yellow' | 'red' | null =
          first.area === 'Filter'
            ? avgRj <= avgTarget
              ? 'green'
              : avgRj <= avgTarget * 1.15
              ? 'yellow'
              : 'red'
            : null;
        return {
          machineCode,
          machineName: first.machineName,
          area: first.area,
          totalPlan: p,
          totalActual: a,
          volumeGap: a - p,
          attainmentPct: p > 0 ? Number(((a / p) * 100).toFixed(1)) : 0,
          oeePct: sc > 0 ? Number(((e / sc) * 100).toFixed(1)) : 0,
          avgScanPct: avgSc,
          avgRejectPct: avgRj,
          rejectStatus,
          recordCount: rows.length,
        };
      })
      .sort((a, b) => a.volumeGap - b.volumeGap || a.attainmentPct - b.attainmentPct);

    // Scan rate trend (chronological)
    const scanRows = (
      db.prepare('SELECT * FROM scan_rate_matrix ORDER BY date DESC LIMIT 14').all() as Array<Record<string, unknown>>
    )
      .reverse()
      .map((s) => {
        const nums = [
          s.total_pct,
          s.cig_paper_pct,
          s.filter_pct,
          s.tip_paper_pct,
          s.hard_pack_pct,
          s.opp_film_pct,
        ]
          .filter((v) => v !== null && v !== undefined)
          .map(Number);
        return {
          date: s.date as string,
          totalPct: s.total_pct !== null ? Number(s.total_pct) : null,
          cigPaperPct: s.cig_paper_pct !== null ? Number(s.cig_paper_pct) : null,
          filterPct: s.filter_pct !== null ? Number(s.filter_pct) : null,
          tipPaperPct: s.tip_paper_pct !== null ? Number(s.tip_paper_pct) : null,
          hardPackPct: s.hard_pack_pct !== null ? Number(s.hard_pack_pct) : null,
          oppFilmPct: s.opp_film_pct !== null ? Number(s.opp_film_pct) : null,
          hasNegative: nums.some((v) => v < 0),
          hasAbove100: nums.some((v) => v > 100),
        };
      });

    // Latest IPM snapshot per zone
    const ipmAll = (
      db.prepare('SELECT * FROM ipm_records ORDER BY date DESC, id DESC').all() as Array<Record<string, unknown>>
    ).map(mapIpmRow);
    const seenZones = new Set<string>();
    const ipmZones = ipmAll
      .filter((z) => {
        if (seenZones.has(z.zoneCode)) return false;
        seenZones.add(z.zoneCode);
        return true;
      })
      .sort((a, b) => b.beetleCount - a.beetleCount)
      .map((z) => ({
        zoneCode: z.zoneCode,
        zoneName: z.zoneName,
        beetleCount: z.beetleCount,
        beetleLimit: z.beetleLimit,
        exceedsLimit: z.exceedsLimit,
        humidityPct: z.humidityPct,
        date: z.date,
      }));

    // QTM quality summary
    const qtmWhere: string[] = [];
    const qtmParams: unknown[] = [];
    if (areaFilter === 'Cigarette' || areaFilter === 'Filter') {
      qtmWhere.push('area = ?');
      qtmParams.push(areaFilter);
    }
    if (shiftFilter !== 'ALL') {
      qtmWhere.push('shift = ?');
      qtmParams.push(shiftFilter);
    }
    const qtmRows = db
      .prepare(`SELECT area, overall_result FROM qtm_measurements ${qtmWhere.length ? `WHERE ${qtmWhere.join(' AND ')}` : ''}`)
      .all(...qtmParams) as Array<{ area: 'Cigarette' | 'Filter'; overall_result: 'Good' | 'Bad' }>;
    const qtmGood = qtmRows.filter((q) => q.overall_result === 'Good').length;
    const qtmBad = qtmRows.filter((q) => q.overall_result === 'Bad').length;
    const qtmByArea = (['Cigarette', 'Filter'] as const).map((area) => ({
      area,
      good: qtmRows.filter((q) => q.area === area && q.overall_result === 'Good').length,
      bad: qtmRows.filter((q) => q.area === area && q.overall_result === 'Bad').length,
    }));

    // Actions summary
    const actionRowsAll = (
      db.prepare('SELECT * FROM actions').all() as Array<Record<string, unknown>>
    ).map((r) => mapActionRow(r, today));
    const actionRows =
      areaFilter === 'ALL' ? actionRowsAll : actionRowsAll.filter((a) => a.area === areaFilter);

    const overdueActions = actionRows.filter((a) => a.isOverdue).length;
    const openCount = actionRows.filter((a) => !a.isOverdue && a.status === 'Open').length;
    const inProgCount = actionRows.filter((a) => !a.isOverdue && a.status === 'In Progress').length;
    const pendingVerifyCount = actionRows.filter((a) => !a.isOverdue && a.status === 'Pending Verification').length;
    const verifiedCount = actionRows.filter((a) => a.status === 'Verified Closed').length;

    // Findings summary
    const openFindingsRows = db
      .prepare("SELECT severity FROM data_quality_findings WHERE status = 'Open'")
      .all() as Array<{ severity: 'High' | 'Medium' | 'Low' }>;
    const findingsBySeverity = (['High', 'Medium', 'Low'] as const).map((severity) => ({
      severity,
      count: openFindingsRows.filter((f) => f.severity === severity).length,
    }));

    res.json({
      filters: { area: areaFilter, shift: shiftFilter },
      availableDates,
      overview: {
        totalPlan: sumPlan,
        totalActual: sumActual,
        volumeGap: sumActual - sumPlan,
        volumeAttainmentPct: sumPlan > 0 ? Number(((sumActual / sumPlan) * 100).toFixed(1)) : 0,
        oeePct: sumSched > 0 ? Number(((sumEff / sumSched) * 100).toFixed(1)) : 0,
        avgScanRatePct: avgScan,
        scanWarnings,
        avgRejectRatePct: avgReject,
        machineCount: uniqueMachines,
        recordCount: allKpis.length,
        qtmGood,
        qtmBad,
        qtmPassRatePct: qtmGood + qtmBad > 0 ? Number(((qtmGood / (qtmGood + qtmBad)) * 100).toFixed(1)) : 100,
        ipmTotal: ipmZones.length,
        ipmAlerts: ipmZones.filter((z) => z.exceedsLimit).length,
        openActions: actionRows.filter((a) => a.status !== 'Verified Closed').length,
        overdueActions,
        pendingVerification: actionRows.filter((a) => a.status === 'Pending Verification').length,
        verifiedActions: verifiedCount,
        openFindings: openFindingsRows.length,
      },
      dailyTrend,
      areaBreakdown,
      shiftBreakdown,
      machineRanking,
      scanTrend: scanRows,
      ipmZones,
      qtmByArea,
      actionStatusBreakdown: [
        { key: 'Overdue', count: overdueActions },
        { key: 'Open', count: openCount },
        { key: 'In Progress', count: inProgCount },
        { key: 'Pending Verification', count: pendingVerifyCount },
        { key: 'Verified Closed', count: verifiedCount },
      ],
      findingsBySeverity,
      generatedAt: new Date().toISOString(),
    });
  });

  // 2. KPI Entry / Update (Cigarette, Filter, Primary)
  app.post('/api/kpi/entry', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    if (user.role === 'User View Only') {
      res.status(403).json({ error: 'User View Only tidak memiliki akses edit' });
      return;
    }

    const {
      date,
      shift,
      area,
      machineCode,
      machineName,
      planQty,
      actualQty,
      effectiveTimeMin,
      scheduledTimeMin,
      scanRatePct,
      rejectRatePct,
      rejectTargetPct,
    } = req.body as Partial<DailyKpiRecord>;

    if (!area || !['Cigarette', 'Filter', 'Primary'].includes(area)) {
      res.status(400).json({ error: 'Area KPI tidak valid' });
      return;
    }
    if (!hasAreaAccess(user, area)) {
      res.status(403).json({ error: `Anda hanya memiliki akses input untuk area: ${user.areas.join(', ') || 'None'}` });
      return;
    }
    if (!date || !shift || !machineCode || !machineName) {
      res.status(400).json({ error: 'Tanggal, shift, area, kode mesin, dan nama mesin wajib diisi' });
      return;
    }
    if (!['Shift 1', 'Shift 2', 'Shift 3'].includes(shift)) {
      res.status(400).json({ error: 'Shift harus Shift 1, Shift 2, atau Shift 3' });
      return;
    }

    const safePlan = Math.max(0, Number(planQty) || 0);
    const safeActual = Math.max(0, Number(actualQty) || 0);
    const safeEffMin = Math.max(0, Number(effectiveTimeMin) || 0);
    const safeSchedMin = Math.max(1, Number(scheduledTimeMin) || 480);
    const safeScan = Math.max(0, Number(scanRatePct) || 0);
    const safeReject = Math.max(0, Number(rejectRatePct) || 0);
    const safeRejectTarget = Math.max(0, Number(rejectTargetPct) || 1.2);

    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO daily_kpis (
        date, shift, area, machine_code, machine_name,
        plan_qty, actual_qty, effective_time_min, scheduled_time_min,
        scan_rate_pct, reject_rate_pct, reject_target_pct, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(date, shift, area, machine_code) DO UPDATE SET
        machine_name = excluded.machine_name,
        plan_qty = excluded.plan_qty,
        actual_qty = excluded.actual_qty,
        effective_time_min = excluded.effective_time_min,
        scheduled_time_min = excluded.scheduled_time_min,
        scan_rate_pct = excluded.scan_rate_pct,
        reject_rate_pct = excluded.reject_rate_pct,
        reject_target_pct = excluded.reject_target_pct,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at`
    ).run(
      date,
      shift,
      area,
      machineCode.trim().toUpperCase(),
      machineName.trim(),
      safePlan,
      safeActual,
      safeEffMin,
      safeSchedMin,
      safeScan,
      safeReject,
      safeRejectTarget,
      user.username,
      now
    );

    syncDataQualityFindingsForDate(date);

    const saved = db
      .prepare('SELECT * FROM daily_kpis WHERE date = ? AND shift = ? AND area = ? AND machine_code = ?')
      .get(date, shift, area, machineCode.trim().toUpperCase()) as Record<string, unknown>;

    res.json({ record: mapKpiRow(saved) });
  });

  // 3. IPM Entry / Edit (PIC = today & own IPM area only; Manager = can edit past days!)
  app.post('/api/ipm/entry', requireAuth, (req: AuthenticatedRequest, res: Response) => {
    const user = req.user!;
    if (user.role === 'User View Only') {
      res.status(403).json({ error: 'User View Only tidak memiliki akses edit' });
      return;
    }

    const {
      date,
      zoneCode,
      zoneName,
      trapType,
      beetleCount,
      beetleLimit,
      humidityPct,
      sanitationStatus,
      notes,
    } = req.body as Partial<IpmRecord>;

    if (user.role === 'User PIC' && !user.areas.includes('IPM')) {
      res.status(403).json({ error: 'Anda bukan PIC area IPM' });
      return;
    }

    if (!date || !zoneCode || !zoneName || !trapType) {
      res.status(400).json({ error: 'Tanggal, kode zona, nama zona, dan tipe perangkap wajib diisi' });
      return;
    }

    const today = getTodayIso();
    const isPastDay = date < today;

    if (user.role === 'User PIC' && isPastDay) {
      res.status(403).json({
        error: 'PIC hanya dapat mengisi/mengedit IPM hari berjalan. Edit IPM hari lewat hanya dapat dilakukan Manager.',
      });
      return;
    }

    const countNum = Math.max(0, Math.round(Number(beetleCount) || 0));
    const limitNum = Math.max(1, Math.round(Number(beetleLimit) || 5));
    const statusVal = countNum > limitNum ? 'Needs Attention' : sanitationStatus === 'Needs Attention' ? 'Needs Attention' : 'Clean';
    const now = new Date().toISOString();

    db.prepare(
      `INSERT INTO ipm_records (
        date, zone_code, zone_name, trap_type, beetle_count, beetle_limit,
        humidity_pct, sanitation_status, notes, inspected_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(date, zone_code) DO UPDATE SET
        zone_name = excluded.zone_name,
        trap_type = excluded.trap_type,
        beetle_count = excluded.beetle_count,
        beetle_limit = excluded.beetle_limit,
        humidity_pct = excluded.humidity_pct,
        sanitation_status = excluded.sanitation_status,
        notes = excluded.notes,
        inspected_by = excluded.inspected_by,
        updated_at = excluded.updated_at`
    ).run(
      date,
      zoneCode.trim().toUpperCase(),
      zoneName.trim(),
      trapType.trim(),
      countNum,
      limitNum,
      Number(humidityPct) || 55,
      statusVal,
      (notes || '').trim(),
      user.username,
      now
    );

    const autoActionCreated = maybeCreateIpmBeetleAction(
      date,
      zoneCode.trim().toUpperCase(),
      zoneName.trim(),
      trapType.trim(),
      countNum,
      limitNum,
      user.username,
      user.fullName
    );

    const saved = db
      .prepare('SELECT * FROM ipm_records WHERE date = ? AND zone_code = ?')
      .get(date, zoneCode.trim().toUpperCase()) as Record<string, unknown>;

    res.json({ record: mapIpmRow(saved), autoActionCreated });
  });

  // 4. Action Tracker Routes
  app.get('/api/actions', requireAuth, (_req, res) => {
    const today = getTodayIso();
    const rows = db.prepare('SELECT * FROM actions ORDER BY due_date ASC, id DESC').all() as Array<
      Record<string, unknown>
    >;
    res.json({ actions: rows.map((r) => mapActionRow(r, today)), today });
  });

  app.post('/api/actions', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    if (user.role === 'User View Only') {
      res.status(403).json({ error: 'User View Only tidak dapat membuat aksi' });
      return;
    }

    const { title, description, area, dueDate, picName, source } = req.body as Partial<ActionItem>;
    if (!title || !area || !dueDate) {
      res.status(400).json({ error: 'Judul, area, dan due date wajib diisi' });
      return;
    }
    if (!['Cigarette', 'Filter', 'Primary', 'IPM'].includes(area)) {
      res.status(400).json({ error: 'Area tidak valid. Pilih Cigarette, Filter, Primary, atau IPM.' });
      return;
    }

    if (user.role === 'User PIC' && !hasAreaAccess(user, area)) {
      res.status(403).json({ error: `PIC hanya dapat membuat aksi untuk area miliknya (${user.areas.join(', ')})` });
      return;
    }

    const now = new Date().toISOString();
    const code = nextActionCode();
    const result = db
      .prepare(
        `INSERT INTO actions (
          action_code, title, description, source, area, pic_username, pic_name,
          due_date, status, closure_notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Open', '', ?, ?)`
      )
      .run(
        code,
        title.trim(),
        (description || '').trim(),
        source || 'Manual',
        area,
        user.username,
        (picName || user.fullName).trim(),
        dueDate,
        now,
        now
      );

    const saved = db.prepare('SELECT * FROM actions WHERE id = ?').get(result.lastInsertRowid) as Record<string, unknown>;
    res.status(201).json({ action: mapActionRow(saved, getTodayIso()) });
  });

  app.patch('/api/actions/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    if (user.role === 'User View Only') {
      res.status(403).json({ error: 'User View Only tidak dapat mengubah aksi' });
      return;
    }

    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM actions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Aksi tidak ditemukan' });
      return;
    }

    const area = existing.area as OperationalArea;
    if (user.role === 'User PIC' && !hasAreaAccess(user, area)) {
      res.status(403).json({ error: `PIC hanya dapat mengupdate aksi di area miliknya (${user.areas.join(', ')})` });
      return;
    }

    const { status, closureNotes, dueDate, title, description } = req.body as {
      status?: ActionItem['status'];
      closureNotes?: string;
      dueDate?: string;
      title?: string;
      description?: string;
    };

    if (existing.status === 'Verified Closed') {
      res.status(409).json({ error: 'Aksi yang sudah Verified Closed tidak dapat diubah atau dibuka kembali' });
      return;
    }

    if (status === 'Verified Closed') {
      res.status(403).json({ error: 'Penutupan aksi harus diverifikasi oleh Manager melalui endpoint verifikasi' });
      return;
    }

    const allowedPicStatuses = ['Open', 'In Progress', 'Pending Verification'];
    if (status !== undefined && !allowedPicStatuses.includes(status)) {
      res.status(400).json({ error: 'Status aksi tidak valid' });
      return;
    }
    const nextStatus = status ?? (existing.status as string);
    const now = new Date().toISOString();

    db.prepare(
      `UPDATE actions SET
        title = COALESCE(NULLIF(?, ''), title),
        description = COALESCE(?, description),
        due_date = COALESCE(NULLIF(?, ''), due_date),
        status = ?,
        closure_notes = COALESCE(?, closure_notes),
        updated_at = ?
       WHERE id = ?`
    ).run(
      title?.trim() ?? '',
      description ?? existing.description,
      dueDate ?? '',
      nextStatus,
      closureNotes ?? existing.closure_notes,
      now,
      id
    );

    const updated = db.prepare('SELECT * FROM actions WHERE id = ?').get(id) as Record<string, unknown>;
    res.json({ action: mapActionRow(updated, getTodayIso()) });
  });

  // Manager-only Closure Verification
  app.post('/api/actions/:id/verify', requireAuth, requireRole('Manager'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM actions WHERE id = ?').get(id) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Aksi tidak ditemukan' });
      return;
    }

    const { decision, comment } = req.body as { decision?: 'verify' | 'reject'; comment?: string };
    if (decision !== 'verify' && decision !== 'reject') {
      res.status(400).json({ error: 'Keputusan harus verify atau reject' });
      return;
    }

    const now = new Date().toISOString();
    const nextStatus = decision === 'verify' ? 'Verified Closed' : 'In Progress';

    db.prepare(
      `UPDATE actions SET
        status = ?,
        verified_by = ?,
        verified_at = ?,
        verification_comment = ?,
        updated_at = ?
       WHERE id = ?`
    ).run(nextStatus, req.user!.username, now, (comment || '').trim(), now, id);

    const updated = db.prepare('SELECT * FROM actions WHERE id = ?').get(id) as Record<string, unknown>;
    res.json({ action: mapActionRow(updated, getTodayIso()) });
  });

  // 5. Production Plan & Shipment + Edit Approval + Data Quality Findings
  app.get('/api/production-plan', requireAuth, (_req, res) => {
    const planRows = db
      .prepare('SELECT * FROM production_plans ORDER BY date DESC, area ASC, shift ASC, line_code ASC')
      .all() as Array<Record<string, unknown>>;

    const plans: ProductionPlanRecord[] = planRows.map((r) => {
      const planQty = Number(r.plan_qty);
      const actualQty = Number(r.actual_qty);
      return {
        id: r.id as number,
        date: r.date as string,
        shift: r.shift as ShiftCode,
        area: r.area as 'Cigarette' | 'Filter' | 'Primary',
        lineCode: r.line_code as string,
        skuCode: r.sku_code as string,
        skuName: r.sku_name as string,
        planQty,
        actualQty,
        shipmentQty: Number(r.shipment_qty),
        unit: r.unit as string,
        approvalStatus: r.approval_status as ProductionPlanRecord['approvalStatus'],
        lastEditedBy: (r.last_edited_by as string | null) ?? null,
        updatedAt: r.updated_at as string,
        attainmentPct: planQty > 0 ? Number(((actualQty / planQty) * 100).toFixed(1)) : 0,
      };
    });

    const editLogsRows = db
      .prepare(
        `SELECT l.*, p.sku_code, p.line_code, p.date, p.shift
         FROM plan_edit_logs l
         JOIN production_plans p ON p.id = l.plan_id
         ORDER BY CASE WHEN l.status = 'Pending' THEN 0 ELSE 1 END, l.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const editLogs: PlanEditLog[] = editLogsRows.map((l) => ({
      id: l.id as number,
      planId: l.plan_id as number,
      skuCode: l.sku_code as string,
      lineCode: l.line_code as string,
      date: l.date as string,
      shift: l.shift as ShiftCode,
      fieldName: l.field_name as PlanEditLog['fieldName'],
      oldValue: Number(l.old_value),
      newValue: Number(l.new_value),
      reason: l.reason as string,
      editedBy: l.edited_by as string,
      editedByName: l.edited_by_name as string,
      status: l.status as PlanEditLog['status'],
      reviewedBy: (l.reviewed_by as string | null) ?? null,
      reviewedAt: (l.reviewed_at as string | null) ?? null,
      reviewComment: (l.review_comment as string) || '',
      createdAt: l.created_at as string,
    }));

    const dqRows = db
      .prepare('SELECT * FROM data_quality_findings ORDER BY id DESC')
      .all() as Array<Record<string, unknown>>;

    const findings: DataQualityFinding[] = dqRows.map((d) => ({
      id: d.id as number,
      findingCode: d.finding_code as string,
      category: d.category as DataQualityFinding['category'],
      severity: d.severity as DataQualityFinding['severity'],
      area: d.area as OperationalArea,
      recordRef: d.record_ref as string,
      date: d.date as string,
      descriptionId: d.description_id as string,
      descriptionEn: d.description_en as string,
      status: d.status as DataQualityFinding['status'],
      linkedActionId: (d.linked_action_id as number | null) ?? null,
      detectedAt: d.detected_at as string,
    }));

    res.json({ plans, editLogs, findings });
  });

  app.post('/api/production-plan/:id/request-edit', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    if (user.role === 'User View Only') {
      res.status(403).json({ error: 'User View Only tidak dapat mengedit Production Plan' });
      return;
    }

    const planId = Number(req.params.id);
    const plan = db.prepare('SELECT * FROM production_plans WHERE id = ?').get(planId) as
      | Record<string, unknown>
      | undefined;

    if (!plan) {
      res.status(404).json({ error: 'Data Production Plan tidak ditemukan' });
      return;
    }

    const area = plan.area as OperationalArea;
    if (user.role === 'User PIC' && !hasAreaAccess(user, area)) {
      res.status(403).json({ error: `PIC hanya dapat mengedit Production Plan area miliknya (${user.areas.join(', ')})` });
      return;
    }

    const { fieldName, newValue, reason } = req.body as {
      fieldName?: 'planQty' | 'actualQty' | 'shipmentQty';
      newValue?: number;
      reason?: string;
    };

    if (!fieldName || !['planQty', 'actualQty', 'shipmentQty'].includes(fieldName)) {
      res.status(400).json({ error: 'Field edit tidak valid' });
      return;
    }
    const parsedVal = Number(newValue);
    if (!Number.isFinite(parsedVal) || parsedVal < 0) {
      res.status(400).json({ error: 'Nilai baru harus angka >= 0' });
      return;
    }
    if (!reason || reason.trim().length < 3) {
      res.status(400).json({ error: 'Alasan perubahan wajib diisi untuk audit trail' });
      return;
    }

    const columnMap = {
      planQty: 'plan_qty',
      actualQty: 'actual_qty',
      shipmentQty: 'shipment_qty',
    } as const;
    const oldVal = Number(plan[columnMap[fieldName]]);
    const now = new Date().toISOString();

    const tx = db.transaction(() => {
      db.prepare(
        `INSERT INTO plan_edit_logs (
          plan_id, field_name, old_value, new_value, reason, edited_by, edited_by_name, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Pending', ?)`
      ).run(planId, fieldName, oldVal, parsedVal, reason.trim(), user.username, user.fullName, now);

      db.prepare("UPDATE production_plans SET approval_status = 'Pending Approval', last_edited_by = ?, updated_at = ? WHERE id = ?").run(
        user.username,
        now,
        planId
      );
    });
    tx();

    res.status(201).json({ ok: true });
  });

  // Manager-only approval of Production Plan edits
  app.post('/api/production-plan/edits/:editId/review', requireAuth, requireRole('Manager'), (req: AuthenticatedRequest, res) => {
    const editId = Number(req.params.editId);
    const editRow = db.prepare('SELECT * FROM plan_edit_logs WHERE id = ?').get(editId) as
      | Record<string, unknown>
      | undefined;

    if (!editRow) {
      res.status(404).json({ error: 'Log perubahan tidak ditemukan' });
      return;
    }
    if (editRow.status !== 'Pending') {
      res.status(409).json({ error: 'Permintaan perubahan ini sudah diproses sebelumnya' });
      return;
    }

    const { decision, comment } = req.body as { decision?: 'Approved' | 'Rejected'; comment?: string };
    if (decision !== 'Approved' && decision !== 'Rejected') {
      res.status(400).json({ error: 'Keputusan harus Approved atau Rejected' });
      return;
    }

    const columnMap: Record<string, string> = {
      planQty: 'plan_qty',
      actualQty: 'actual_qty',
      shipmentQty: 'shipment_qty',
    };
    const col = columnMap[editRow.field_name as string];
    const now = new Date().toISOString();
    const planId = editRow.plan_id as number;

    const tx = db.transaction(() => {
      db.prepare(
        `UPDATE plan_edit_logs SET status = ?, reviewed_by = ?, reviewed_at = ?, review_comment = ? WHERE id = ?`
      ).run(decision, req.user!.username, now, (comment || '').trim(), editId);

      if (decision === 'Approved' && col) {
        db.prepare(`UPDATE production_plans SET ${col} = ?, updated_at = ? WHERE id = ?`).run(
          Number(editRow.new_value),
          now,
          planId
        );
      }

      const remainingPending = (
        db.prepare("SELECT COUNT(*) as c FROM plan_edit_logs WHERE plan_id = ? AND status = 'Pending'").get(planId) as {
          c: number;
        }
      ).c;

      const nextPlanStatus = remainingPending > 0 ? 'Pending Approval' : decision === 'Approved' ? 'Approved' : 'Rejected';
      db.prepare('UPDATE production_plans SET approval_status = ?, updated_at = ? WHERE id = ?').run(
        nextPlanStatus,
        now,
        planId
      );
    });
    tx();

    const plan = db.prepare('SELECT date FROM production_plans WHERE id = ?').get(planId) as { date: string } | undefined;
    if (plan) {
      syncDataQualityFindingsForDate(plan.date);
    }

    res.json({ ok: true });
  });

  app.post('/api/data-quality/:id/create-action', requireAuth, (req: AuthenticatedRequest, res) => {
    const user = req.user!;
    if (user.role === 'User View Only') {
      res.status(403).json({ error: 'User View Only tidak dapat membuat aksi' });
      return;
    }

    const dqId = Number(req.params.id);
    const dq = db.prepare('SELECT * FROM data_quality_findings WHERE id = ?').get(dqId) as
      | Record<string, unknown>
      | undefined;
    if (!dq) {
      res.status(404).json({ error: 'Temuan kualitas data tidak ditemukan' });
      return;
    }

    const area = dq.area as OperationalArea;
    if (user.role === 'User PIC' && !hasAreaAccess(user, area)) {
      res.status(403).json({ error: `PIC hanya dapat menindaklanjuti temuan area miliknya (${user.areas.join(', ')})` });
      return;
    }

    if (dq.status !== 'Open') {
      res.status(409).json({ error: 'Temuan kualitas data ini sudah memiliki aksi tindak lanjut atau sudah selesai' });
      return;
    }

    const now = new Date().toISOString();
    const dueDate = addDays(getTodayIso(), 2);
    const code = nextActionCode();
    const title = `Tindak lanjut ${dq.finding_code}: ${dq.record_ref}`;

    let createdActionId = 0;
    const tx = db.transaction(() => {
      const insert = db
        .prepare(
          `INSERT INTO actions (
            action_code, title, description, source, area, pic_username, pic_name,
            due_date, status, closure_notes, source_ref_id, created_at, updated_at
          ) VALUES (?, ?, ?, 'Data Quality', ?, ?, ?, ?, 'Open', '', ?, ?, ?)`
        )
        .run(
          code,
          title,
          dq.description_id,
          area,
          user.username,
          user.fullName,
          dueDate,
          dq.finding_code,
          now,
          now
        );
      createdActionId = Number(insert.lastInsertRowid);
      db.prepare("UPDATE data_quality_findings SET status = 'Action Linked', linked_action_id = ? WHERE id = ?").run(
        createdActionId,
        dqId
      );
    });
    tx();

    res.status(201).json({ actionId: createdActionId });
  });

  // 6. Excel Importer (Templates, Upload + Preview + Validation, Confirm, Rollback)
  app.get('/api/imports/template/:type', requireAuth, (req, res) => {
    const type = req.params.type as ImportDataType;
    const today = getTodayIso();

    let rows: Array<Record<string, string | number>> = [];
    let sheetName = 'Template';
    let filename = 'tspm2_template.xlsx';

    if (type === 'production_plan') {
      sheetName = 'Production_Plan';
      filename = `TSPM2_Production_Plan_${today}.xlsx`;
      rows = [
        {
          date: today,
          shift: 'Shift 1',
          area: 'Cigarette',
          line_code: 'CIG-L01',
          sku_code: 'SKU-KRT-16',
          sku_name: 'Kretek Filter Gold 16s',
          plan_qty: 1300,
          actual_qty: 1260,
          shipment_qty: 1220,
          unit: 'Cases',
        },
        {
          date: today,
          shift: 'Shift 2',
          area: 'Filter',
          line_code: 'FLT-M02',
          sku_code: 'FLT-AC-108',
          sku_name: 'Acetate Rod 108mm',
          plan_qty: 2250,
          actual_qty: 2180,
          shipment_qty: 2150,
          unit: 'Trays',
        },
      ];
    } else if (type === 'daily_kpi') {
      sheetName = 'Daily_KPI';
      filename = `TSPM2_Daily_KPI_${today}.xlsx`;
      rows = [
        {
          date: today,
          shift: 'Shift 1',
          area: 'Cigarette',
          machine_code: 'CIG-L01',
          machine_name: 'Maker-Packer Line 01',
          plan_qty: 1250000,
          actual_qty: 1225000,
          effective_time_min: 420,
          scheduled_time_min: 480,
          scan_rate_pct: 99.6,
          reject_rate_pct: 0.9,
          reject_target_pct: 1.2,
        },
        {
          date: today,
          shift: 'Shift 1',
          area: 'Filter',
          machine_code: 'FLT-M01',
          machine_name: 'Filter Rod Maker 01',
          plan_qty: 2400000,
          actual_qty: 2360000,
          effective_time_min: 425,
          scheduled_time_min: 480,
          scan_rate_pct: 99.8,
          reject_rate_pct: 0.88,
          reject_target_pct: 1.2,
        },
      ];
    } else if (type === 'scan_rate_raw') {
      sheetName = 'Scan_Rate_Matrix';
      filename = `TSPM2_Scan_Rate_Matrix_${today}.xlsx`;
      rows = [
        {
          Date: today,
          Total: '95.48%',
          'CIG. PAPER': '88.83%',
          FILTER: '99.76%',
          'TIP PAPER': '93.91%',
          'IN. LINER': '88.28%',
          'IN. FRAME': '77.64%',
          'HARD PACK': '115.67%',
          'HARD CARTON': '104.33%',
          'OPP FILM': '99.20%',
          'Data Value': '95.48%',
        },
      ];
    } else if (type === 'cigarette_qtm') {
      sheetName = 'Cigarette_QTM';
      filename = `TSPM2_Cigarette_QTM_${today}.xlsx`;
      rows = [
        {
          Workcenter: 'Ringkasen',
          Workdate: today,
          Shift: 1,
          'Equipment ID': '210',
          'Equipment Name': 'Cigarette Prod. Machine 10',
          'Material ID': '8000014941',
          'Material Name': 'ESSE CHANGE DOUBLE ASIA PACIFIC(9MG,30)',
          'Order ID': 'ODG1001P0001',
          'Lot ID': 'ODG1001P0001P0000001',
          Seq: 1,
          'Measur ID': 'NM20178004',
          Measurer: 'Operator QTM',
          'Measurement QTM': 'QTM01',
          Average: 373.4,
          Average2: 17.09,
          Average3: 73.85,
          Average4: 95.3,
          'Bad Rate Weight': 'Good',
          'Bad Rate Circum': 'Good',
          'Bad Rate Vent': 'Good',
          'Bad Rate RPD': 'Good',
          'Bad Rate Overall': 'Good',
        },
      ];
    } else if (type === 'filter_qtm') {
      sheetName = 'Filter_QTM';
      filename = `TSPM2_Filter_QTM_${today}.xlsx`;
      rows = [
        {
          Workcenter: 'Summers',
          Workdate: today,
          Shift: 1,
          'Equipment ID': 'F1',
          'Equipment Name': 'Filter 1 Line',
          'Material ID': '1000052068',
          'Material Name': 'FILTER(NON FLAVORED,MONOCHROME,108,ECTS)',
          'Order ID': 'DG81126/R01',
          'Lot ID': 'DG81126/R011TP1020001',
          Seq: 1,
          'Measur ID': 'NM20000088',
          Measurer: 'Operator QTM',
          'Measurement QTM': 'QTM1',
          Average: 419.7,
          Average2: 16.70,
          'Average Round': 97.89,
          Average3: 597.3,
          Average4: 98.4,
          'Bad Rate Weight': 'Good',
          'Bad Rate Circum': 'Good',
          'Bad Rate Round': 'Good',
          'Bad Rate RPD': 'Good',
          'Bad Rate Hard': 'Good',
        },
      ];
    } else {
      res.status(400).json({ error: 'Unknown template type' });
      return;
    }

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  });

  app.post(
    '/api/imports/preview',
    requireAuth,
    requireRole('Admin'),
    upload.single('file'),
    (req, res) => {
      const importType = (req.body?.importType || 'production_plan') as ImportDataType;
      const allowedTypes: ImportDataType[] = [
        'production_plan',
        'daily_kpi',
        'scan_rate_raw',
        'cigarette_qtm',
        'filter_qtm',
      ];
      if (!allowedTypes.includes(importType)) {
        res.status(400).json({ error: 'Tipe import tidak valid' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'File Excel (.xlsx / .xls / .csv) wajib diunggah' });
        return;
      }

      try {
        const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
        const firstSheet = workbook.SheetNames[0];
        if (!firstSheet) {
          res.status(400).json({ error: 'Workbook tidak memiliki sheet data' });
          return;
        }
        const rawRows = extractNormalizedRows(workbook.Sheets[firstSheet], importType);

        if (rawRows.length === 0) {
          res.status(400).json({ error: 'Sheet Excel kosong atau header kolom tidak dikenali' });
          return;
        }

        const seenKeys = new Set<string>();
        const validatedRows: ImportPreviewRow[] = rawRows.map((raw, idx) => {
          if (importType === 'scan_rate_raw') {
            return validateScanRateRow(raw, idx + 1, seenKeys);
          }
          if (importType === 'cigarette_qtm') {
            return validateQtmRow(raw, idx + 1, 'Cigarette', seenKeys);
          }
          if (importType === 'filter_qtm') {
            return validateQtmRow(raw, idx + 1, 'Filter', seenKeys);
          }

          const errors: string[] = [];
          const warnings: string[] = [];
          const normalized: Record<string, string | number | null> = { ...raw };

          const dateVal = parseFlexibleDate(raw.date);
          if (!dateVal) {
            errors.push('Format tanggal harus YYYY-MM-DD');
          }
          normalized.date = dateVal;

          const shiftVal = parseShiftValue(raw.shift);
          if (!shiftVal) {
            errors.push('Shift harus Shift 1, Shift 2, atau Shift 3');
          }
          normalized.shift = shiftVal;

          const areaVal = String(raw.area || '');
          if (!['Cigarette', 'Filter', 'Primary'].includes(areaVal)) {
            errors.push('Area harus Cigarette, Filter, atau Primary');
          }

          if (importType === 'production_plan') {
            const lineCode = String(raw.line_code || '').toUpperCase();
            const skuCode = String(raw.sku_code || '').toUpperCase();
            const skuName = String(raw.sku_name || '');
            const planQty = Number(raw.plan_qty);
            const actualQty = Number(raw.actual_qty);
            const shipmentQty = Number(raw.shipment_qty);

            if (!lineCode) errors.push('line_code wajib diisi');
            if (!skuCode) errors.push('sku_code wajib diisi');
            if (!skuName) errors.push('sku_name wajib diisi');
            if (!Number.isFinite(planQty) || planQty < 0) errors.push('plan_qty harus angka >= 0');
            if (!Number.isFinite(actualQty) || actualQty < 0) errors.push('actual_qty harus angka >= 0');
            if (!Number.isFinite(shipmentQty) || shipmentQty < 0) errors.push('shipment_qty harus angka >= 0');

            if (Number.isFinite(shipmentQty) && Number.isFinite(actualQty) && shipmentQty > actualQty) {
              warnings.push('Shipment > Actual Shift (akan memicu temuan kualitas data)');
            }

            const dupKey = `${dateVal}|${shiftVal}|${lineCode}|${skuCode}`;
            if (seenKeys.has(dupKey)) {
              errors.push('Duplikat kombinasi date + shift + line_code + sku_code dalam file');
            }
            seenKeys.add(dupKey);

            normalized.line_code = lineCode;
            normalized.sku_code = skuCode;
            normalized.plan_qty = Number.isFinite(planQty) ? planQty : 0;
            normalized.actual_qty = Number.isFinite(actualQty) ? actualQty : 0;
            normalized.shipment_qty = Number.isFinite(shipmentQty) ? shipmentQty : 0;
            normalized.unit = String(raw.unit || 'Cases');
          } else {
            const machineCode = String(raw.machine_code || '').toUpperCase();
            const machineName = String(raw.machine_name || '');
            const planQty = Number(raw.plan_qty);
            const actualQty = Number(raw.actual_qty);
            const effMin = Number(raw.effective_time_min);
            const schedMin = Number(raw.scheduled_time_min);
            const scanRate = parseRawPct(raw.scan_rate_pct) ?? 0;
            const rejectRate = parseRawPct(raw.reject_rate_pct || '0') ?? 0;
            const rejectTarget = parseRawPct(raw.reject_target_pct || '1.2') ?? 1.2;

            if (!machineCode) errors.push('machine_code wajib diisi');
            if (!machineName) errors.push('machine_name wajib diisi');
            if (!Number.isFinite(planQty) || planQty <= 0) errors.push('plan_qty harus > 0');
            if (!Number.isFinite(actualQty) || actualQty < 0) errors.push('actual_qty harus >= 0');
            if (!Number.isFinite(effMin) || effMin < 0) errors.push('effective_time_min harus >= 0');
            if (!Number.isFinite(schedMin) || schedMin <= 0) errors.push('scheduled_time_min harus > 0');
            if (Number.isFinite(effMin) && Number.isFinite(schedMin) && effMin > schedMin) {
              warnings.push('Waktu efektif melebihi waktu terjadwal');
            }
            if (scanRate > 100) {
              warnings.push(`Scan Rate ${scanRate}% > 100% (peringatan anomali)`);
            }

            const dupKey = `${dateVal}|${shiftVal}|${areaVal}|${machineCode}`;
            if (seenKeys.has(dupKey)) {
              errors.push('Duplikat kombinasi date + shift + area + machine_code dalam file');
            }
            seenKeys.add(dupKey);

            normalized.machine_code = machineCode;
            normalized.plan_qty = Number.isFinite(planQty) ? planQty : 0;
            normalized.actual_qty = Number.isFinite(actualQty) ? actualQty : 0;
            normalized.effective_time_min = Number.isFinite(effMin) ? effMin : 0;
            normalized.scheduled_time_min = Number.isFinite(schedMin) ? schedMin : 480;
            normalized.scan_rate_pct = scanRate;
            normalized.reject_rate_pct = rejectRate;
            normalized.reject_target_pct = rejectTarget;
          }

          return {
            rowIndex: idx + 1,
            data: normalized,
            errors,
            warnings,
            isValid: errors.length === 0,
          };
        });

        const response: ImportPreviewResponse = {
          importType,
          fileName: req.file.originalname,
          totalRows: validatedRows.length,
          validCount: validatedRows.filter((r) => r.isValid).length,
          warningCount: validatedRows.filter((r) => r.warnings.length > 0).length,
          errorCount: validatedRows.filter((r) => !r.isValid).length,
          rows: validatedRows,
        };

        res.json(response);
      } catch (err) {
        console.error('Excel parse error:', err);
        res.status(400).json({ error: 'Gagal membaca file Excel. Pastikan format .xlsx/.xls/.csv valid.' });
      }
    }
  );

  app.post('/api/imports/confirm', requireAuth, requireRole('Admin'), (req: AuthenticatedRequest, res) => {
    const { importType, fileName, rows } = req.body as {
      importType?: ImportDataType;
      fileName?: string;
      rows?: ImportPreviewRow[];
    };

    if (!importType || !fileName || !Array.isArray(rows)) {
      res.status(400).json({ error: 'Data import tidak lengkap' });
      return;
    }

    const validRows = rows.filter((r) => r.isValid);
    if (validRows.length === 0) {
      res.status(400).json({ error: 'Tidak ada baris valid untuk dikonfirmasi' });
      return;
    }

    const now = new Date().toISOString();
    const countRow = db.prepare('SELECT COUNT(*) as c FROM import_batches').get() as { c: number };
    const batchCode = `IMP-${new Date().getUTCFullYear()}-${String(countRow.c + 1).padStart(3, '0')}`;

    const snapshot: {
      previousRows: Array<Record<string, unknown>>;
      insertedIds: number[];
    } = {
      previousRows: [],
      insertedIds: [],
    };

    let insertedCount = 0;
    let updatedCount = 0;
    const touchedDates = new Set<string>();

    const tx = db.transaction(() => {
      if (importType === 'production_plan') {
        for (const item of validRows) {
          const d = item.data;
          const date = String(d.date);
          const shift = String(d.shift);
          const lineCode = String(d.line_code);
          const skuCode = String(d.sku_code);
          touchedDates.add(date);

          const existing = db
            .prepare('SELECT * FROM production_plans WHERE date = ? AND shift = ? AND line_code = ? AND sku_code = ?')
            .get(date, shift, lineCode, skuCode) as Record<string, unknown> | undefined;

          if (existing) {
            snapshot.previousRows.push(existing);
            db.prepare(
              `UPDATE production_plans SET
                area = ?, sku_name = ?, plan_qty = ?, actual_qty = ?, shipment_qty = ?,
                unit = ?, approval_status = 'Approved', last_edited_by = ?, updated_at = ?
               WHERE id = ?`
            ).run(
              String(d.area),
              String(d.sku_name),
              Number(d.plan_qty),
              Number(d.actual_qty),
              Number(d.shipment_qty),
              String(d.unit || 'Cases'),
              req.user!.username,
              now,
              existing.id
            );
            updatedCount++;
          } else {
            const ins = db
              .prepare(
                `INSERT INTO production_plans (
                  date, shift, area, line_code, sku_code, sku_name,
                  plan_qty, actual_qty, shipment_qty, unit, approval_status, last_edited_by, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Approved', ?, ?)`
              )
              .run(
                date,
                shift,
                String(d.area),
                lineCode,
                skuCode,
                String(d.sku_name),
                Number(d.plan_qty),
                Number(d.actual_qty),
                Number(d.shipment_qty),
                String(d.unit || 'Cases'),
                req.user!.username,
                now
              );
            snapshot.insertedIds.push(Number(ins.lastInsertRowid));
            insertedCount++;
          }
        }
      } else if (importType === 'daily_kpi') {
        for (const item of validRows) {
          const d = item.data;
          const date = String(d.date);
          const shift = String(d.shift);
          const area = String(d.area);
          const machineCode = String(d.machine_code);
          touchedDates.add(date);

          const existing = db
            .prepare('SELECT * FROM daily_kpis WHERE date = ? AND shift = ? AND area = ? AND machine_code = ?')
            .get(date, shift, area, machineCode) as Record<string, unknown> | undefined;

          if (existing) {
            snapshot.previousRows.push(existing);
            db.prepare(
              `UPDATE daily_kpis SET
                machine_name = ?, plan_qty = ?, actual_qty = ?, effective_time_min = ?, scheduled_time_min = ?,
                scan_rate_pct = ?, reject_rate_pct = ?, reject_target_pct = ?, updated_by = ?, updated_at = ?
               WHERE id = ?`
            ).run(
              String(d.machine_name),
              Number(d.plan_qty),
              Number(d.actual_qty),
              Number(d.effective_time_min),
              Number(d.scheduled_time_min),
              Number(d.scan_rate_pct),
              Number(d.reject_rate_pct),
              Number(d.reject_target_pct),
              req.user!.username,
              now,
              existing.id
            );
            updatedCount++;
          } else {
            const ins = db
              .prepare(
                `INSERT INTO daily_kpis (
                  date, shift, area, machine_code, machine_name,
                  plan_qty, actual_qty, effective_time_min, scheduled_time_min,
                  scan_rate_pct, reject_rate_pct, reject_target_pct, updated_by, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .run(
                date,
                shift,
                area,
                machineCode,
                String(d.machine_name),
                Number(d.plan_qty),
                Number(d.actual_qty),
                Number(d.effective_time_min),
                Number(d.scheduled_time_min),
                Number(d.scan_rate_pct),
                Number(d.reject_rate_pct),
                Number(d.reject_target_pct),
                req.user!.username,
                now
              );
            snapshot.insertedIds.push(Number(ins.lastInsertRowid));
            insertedCount++;
          }
        }
      } else if (importType === 'scan_rate_raw') {
        for (const item of validRows) {
          const d = item.data;
          const date = String(d.date);
          touchedDates.add(date);

          const existing = db
            .prepare('SELECT * FROM scan_rate_matrix WHERE date = ?')
            .get(date) as Record<string, unknown> | undefined;

          if (existing) {
            snapshot.previousRows.push(existing);
            db.prepare(
              `UPDATE scan_rate_matrix SET
                total_pct = ?, cig_paper_pct = ?, filter_pct = ?, tip_paper_pct = ?,
                in_liner_pct = ?, in_frame_pct = ?, hard_pack_pct = ?, hard_carton_pct = ?,
                opp_film_pct = ?, data_value_pct = ?, updated_by = ?, updated_at = ?
               WHERE id = ?`
            ).run(
              d.total_pct,
              d.cig_paper_pct,
              d.filter_pct,
              d.tip_paper_pct,
              d.in_liner_pct,
              d.in_frame_pct,
              d.hard_pack_pct,
              d.hard_carton_pct,
              d.opp_film_pct,
              d.data_value_pct,
              req.user!.username,
              now,
              existing.id
            );
            updatedCount++;
          } else {
            const ins = db
              .prepare(
                `INSERT INTO scan_rate_matrix (
                  date, total_pct, cig_paper_pct, filter_pct, tip_paper_pct,
                  in_liner_pct, in_frame_pct, hard_pack_pct, hard_carton_pct,
                  opp_film_pct, data_value_pct, updated_by, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .run(
                date,
                d.total_pct,
                d.cig_paper_pct,
                d.filter_pct,
                d.tip_paper_pct,
                d.in_liner_pct,
                d.in_frame_pct,
                d.hard_pack_pct,
                d.hard_carton_pct,
                d.opp_film_pct,
                d.data_value_pct,
                req.user!.username,
                now
              );
            snapshot.insertedIds.push(Number(ins.lastInsertRowid));
            insertedCount++;
          }
        }
      } else {
        // cigarette_qtm or filter_qtm
        for (const item of validRows) {
          const d = item.data;
          const area = String(d.area);
          const workdate = String(d.workdate);
          const shift = String(d.shift);
          const equipmentId = String(d.equipment_id);
          const orderId = String(d.order_id);
          const lotId = String(d.lot_id);
          const seq = Number(d.seq || 1);
          touchedDates.add(workdate);

          const existing = db
            .prepare(
              `SELECT * FROM qtm_measurements
               WHERE area = ? AND workdate = ? AND shift = ? AND equipment_id = ? AND order_id = ? AND lot_id = ? AND seq = ?`
            )
            .get(area, workdate, shift, equipmentId, orderId, lotId, seq) as Record<string, unknown> | undefined;

          if (existing) {
            snapshot.previousRows.push(existing);
            db.prepare(
              `UPDATE qtm_measurements SET
                workcenter = ?, equipment_name = ?, material_id = ?, material_name = ?,
                measur_id = ?, measurer = ?, measurement_qtm = ?,
                weight_avg = ?, circum_avg = ?, vent_avg = ?, round_avg = ?, rpd_avg = ?, hard_avg = ?,
                bad_rate_weight = ?, bad_rate_circum = ?, bad_rate_vent = ?, bad_rate_round = ?, bad_rate_rpd = ?, bad_rate_hard = ?,
                overall_result = ?, updated_by = ?, updated_at = ?
               WHERE id = ?`
            ).run(
              String(d.workcenter),
              String(d.equipment_name),
              String(d.material_id || ''),
              String(d.material_name || ''),
              String(d.measur_id || ''),
              String(d.measurer || ''),
              String(d.measurement_qtm || 'QTM1'),
              d.weight_avg,
              d.circum_avg,
              d.vent_avg,
              d.round_avg,
              d.rpd_avg,
              d.hard_avg,
              String(d.bad_rate_weight || 'Good'),
              String(d.bad_rate_circum || 'Good'),
              String(d.bad_rate_vent || 'Good'),
              String(d.bad_rate_round || 'Good'),
              String(d.bad_rate_rpd || 'Good'),
              String(d.bad_rate_hard || 'Good'),
              String(d.overall_result || 'Good'),
              req.user!.username,
              now,
              existing.id
            );
            updatedCount++;
          } else {
            const ins = db
              .prepare(
                `INSERT INTO qtm_measurements (
                  area, workcenter, workdate, shift, equipment_id, equipment_name,
                  material_id, material_name, order_id, lot_id, seq, measur_id, measurer, measurement_qtm,
                  weight_avg, circum_avg, vent_avg, round_avg, rpd_avg, hard_avg,
                  bad_rate_weight, bad_rate_circum, bad_rate_vent, bad_rate_round, bad_rate_rpd, bad_rate_hard,
                  overall_result, updated_by, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .run(
                area,
                String(d.workcenter),
                workdate,
                shift,
                equipmentId,
                String(d.equipment_name),
                String(d.material_id || ''),
                String(d.material_name || ''),
                orderId,
                lotId,
                seq,
                String(d.measur_id || ''),
                String(d.measurer || ''),
                String(d.measurement_qtm || 'QTM1'),
                d.weight_avg,
                d.circum_avg,
                d.vent_avg,
                d.round_avg,
                d.rpd_avg,
                d.hard_avg,
                String(d.bad_rate_weight || 'Good'),
                String(d.bad_rate_circum || 'Good'),
                String(d.bad_rate_vent || 'Good'),
                String(d.bad_rate_round || 'Good'),
                String(d.bad_rate_rpd || 'Good'),
                String(d.bad_rate_hard || 'Good'),
                String(d.overall_result || 'Good'),
                req.user!.username,
                now
              );
            snapshot.insertedIds.push(Number(ins.lastInsertRowid));
            insertedCount++;
          }
        }
      }

      db.prepare(
        `INSERT INTO import_batches (
          batch_code, import_type, file_name, row_count, inserted_count, updated_count,
          snapshot_json, status, uploaded_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Committed', ?, ?)`
      ).run(
        batchCode,
        importType,
        fileName,
        validRows.length,
        insertedCount,
        updatedCount,
        JSON.stringify(snapshot),
        req.user!.username,
        now
      );
    });
    tx();

    for (const dt of touchedDates) {
      syncDataQualityFindingsForDate(dt);
    }

    res.status(201).json({ ok: true, batchCode, insertedCount, updatedCount });
  });

  app.get('/api/imports/batches', requireAuth, requireRole('Admin'), (_req, res) => {
    const rows = db
      .prepare('SELECT * FROM import_batches ORDER BY id DESC')
      .all() as Array<Record<string, unknown>>;

    const batches: ImportBatch[] = rows.map((b) => ({
      id: b.id as number,
      batchCode: b.batch_code as string,
      importType: b.import_type as ImportBatch['importType'],
      fileName: b.file_name as string,
      rowCount: Number(b.row_count),
      insertedCount: Number(b.inserted_count),
      updatedCount: Number(b.updated_count),
      status: b.status as ImportBatch['status'],
      uploadedBy: b.uploaded_by as string,
      createdAt: b.created_at as string,
      rolledBackBy: (b.rolled_back_by as string | null) ?? null,
      rolledBackAt: (b.rolled_back_at as string | null) ?? null,
    }));

    res.json({ batches });
  });

  app.post('/api/imports/batches/:id/rollback', requireAuth, requireRole('Admin'), (req: AuthenticatedRequest, res) => {
    const batchId = Number(req.params.id);
    const batch = db.prepare('SELECT * FROM import_batches WHERE id = ?').get(batchId) as
      | Record<string, unknown>
      | undefined;

    if (!batch) {
      res.status(404).json({ error: 'Batch import tidak ditemukan' });
      return;
    }
    if (batch.status === 'Rolled Back') {
      res.status(409).json({ error: 'Batch ini sudah di-rollback sebelumnya' });
      return;
    }

    const snapshot = JSON.parse(batch.snapshot_json as string) as {
      previousRows: Array<Record<string, unknown>>;
      insertedIds: number[];
    };
    const importType = batch.import_type as ImportDataType;
    const now = new Date().toISOString();

    const tableMap: Record<ImportDataType, string> = {
      production_plan: 'production_plans',
      daily_kpi: 'daily_kpis',
      scan_rate_raw: 'scan_rate_matrix',
      cigarette_qtm: 'qtm_measurements',
      filter_qtm: 'qtm_measurements',
    };
    const table = tableMap[importType];

    const tx = db.transaction(() => {
      for (const insertedId of snapshot.insertedIds) {
        db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(insertedId);
      }

      if (importType === 'production_plan') {
        const restoreStmt = db.prepare(
          `UPDATE production_plans SET
            area = ?, sku_name = ?, plan_qty = ?, actual_qty = ?, shipment_qty = ?,
            unit = ?, approval_status = ?, last_edited_by = ?, updated_at = ?
           WHERE id = ?`
        );
        for (const prev of snapshot.previousRows) {
          restoreStmt.run(
            prev.area,
            prev.sku_name,
            prev.plan_qty,
            prev.actual_qty,
            prev.shipment_qty,
            prev.unit,
            prev.approval_status,
            prev.last_edited_by,
            prev.updated_at,
            prev.id
          );
        }
      } else if (importType === 'daily_kpi') {
        const restoreStmt = db.prepare(
          `UPDATE daily_kpis SET
            machine_name = ?, plan_qty = ?, actual_qty = ?, effective_time_min = ?, scheduled_time_min = ?,
            scan_rate_pct = ?, reject_rate_pct = ?, reject_target_pct = ?, updated_by = ?, updated_at = ?
           WHERE id = ?`
        );
        for (const prev of snapshot.previousRows) {
          restoreStmt.run(
            prev.machine_name,
            prev.plan_qty,
            prev.actual_qty,
            prev.effective_time_min,
            prev.scheduled_time_min,
            prev.scan_rate_pct,
            prev.reject_rate_pct,
            prev.reject_target_pct,
            prev.updated_by,
            prev.updated_at,
            prev.id
          );
        }
      } else if (importType === 'scan_rate_raw') {
        const restoreStmt = db.prepare(
          `UPDATE scan_rate_matrix SET
            total_pct = ?, cig_paper_pct = ?, filter_pct = ?, tip_paper_pct = ?,
            in_liner_pct = ?, in_frame_pct = ?, hard_pack_pct = ?, hard_carton_pct = ?,
            opp_film_pct = ?, data_value_pct = ?, updated_by = ?, updated_at = ?
           WHERE id = ?`
        );
        for (const prev of snapshot.previousRows) {
          restoreStmt.run(
            prev.total_pct,
            prev.cig_paper_pct,
            prev.filter_pct,
            prev.tip_paper_pct,
            prev.in_liner_pct,
            prev.in_frame_pct,
            prev.hard_pack_pct,
            prev.hard_carton_pct,
            prev.opp_film_pct,
            prev.data_value_pct,
            prev.updated_by,
            prev.updated_at,
            prev.id
          );
        }
      } else {
        const restoreStmt = db.prepare(
          `UPDATE qtm_measurements SET
            workcenter = ?, equipment_name = ?, material_id = ?, material_name = ?,
            measur_id = ?, measurer = ?, measurement_qtm = ?,
            weight_avg = ?, circum_avg = ?, vent_avg = ?, round_avg = ?, rpd_avg = ?, hard_avg = ?,
            bad_rate_weight = ?, bad_rate_circum = ?, bad_rate_vent = ?, bad_rate_round = ?, bad_rate_rpd = ?, bad_rate_hard = ?,
            overall_result = ?, updated_by = ?, updated_at = ?
           WHERE id = ?`
        );
        for (const prev of snapshot.previousRows) {
          restoreStmt.run(
            prev.workcenter,
            prev.equipment_name,
            prev.material_id,
            prev.material_name,
            prev.measur_id,
            prev.measurer,
            prev.measurement_qtm,
            prev.weight_avg,
            prev.circum_avg,
            prev.vent_avg,
            prev.round_avg,
            prev.rpd_avg,
            prev.hard_avg,
            prev.bad_rate_weight,
            prev.bad_rate_circum,
            prev.bad_rate_vent,
            prev.bad_rate_round,
            prev.bad_rate_rpd,
            prev.bad_rate_hard,
            prev.overall_result,
            prev.updated_by,
            prev.updated_at,
            prev.id
          );
        }
      }

      db.prepare("UPDATE import_batches SET status = 'Rolled Back', rolled_back_by = ?, rolled_back_at = ? WHERE id = ?").run(
        req.user!.username,
        now,
        batchId
      );
    });
    tx();

    res.json({ ok: true });
  });
}
