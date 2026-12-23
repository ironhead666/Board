import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { OperationalArea, ShiftCode, UserRole } from '../src/types.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'tspm2.db');
export const db = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuffer = Buffer.from(keyHex, 'hex');
  const derivedBuffer = crypto.scryptSync(password, salt, 64);
  if (keyBuffer.length !== derivedBuffer.length) return false;
  return crypto.timingSafeEqual(keyBuffer, derivedBuffer);
}

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(baseIso: string, delta: number): string {
  const d = new Date(`${baseIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT UNIQUE COLLATE NOCASE,
      full_name TEXT NOT NULL,
      password_hash TEXT,
      role TEXT NOT NULL CHECK(role IN ('Admin', 'Manager', 'User PIC', 'User View Only')),
      areas_json TEXT NOT NULL DEFAULT '[]',
      is_active INTEGER NOT NULL DEFAULT 1,
      preferred_lang TEXT NOT NULL DEFAULT 'id',
      last_login_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_reset_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS daily_kpis (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      shift TEXT NOT NULL CHECK(shift IN ('Shift 1', 'Shift 2', 'Shift 3')),
      area TEXT NOT NULL CHECK(area IN ('Cigarette', 'Filter', 'Primary')),
      machine_code TEXT NOT NULL,
      machine_name TEXT NOT NULL,
      plan_qty REAL NOT NULL,
      actual_qty REAL NOT NULL,
      effective_time_min REAL NOT NULL,
      scheduled_time_min REAL NOT NULL,
      scan_rate_pct REAL NOT NULL,
      reject_rate_pct REAL NOT NULL DEFAULT 0,
      reject_target_pct REAL NOT NULL DEFAULT 0,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(date, shift, area, machine_code)
    );

    CREATE TABLE IF NOT EXISTS ipm_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      zone_code TEXT NOT NULL,
      zone_name TEXT NOT NULL,
      trap_type TEXT NOT NULL,
      beetle_count INTEGER NOT NULL,
      beetle_limit INTEGER NOT NULL,
      humidity_pct REAL NOT NULL,
      sanitation_status TEXT NOT NULL CHECK(sanitation_status IN ('Clean', 'Needs Attention')),
      notes TEXT NOT NULL DEFAULT '',
      inspected_by TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(date, zone_code)
    );

    CREATE TABLE IF NOT EXISTS actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action_code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      source TEXT NOT NULL,
      area TEXT NOT NULL CHECK(area IN ('Cigarette', 'Filter', 'Primary', 'IPM')),
      pic_username TEXT NOT NULL,
      pic_name TEXT NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('Open', 'In Progress', 'Pending Verification', 'Verified Closed')),
      closure_notes TEXT NOT NULL DEFAULT '',
      verified_by TEXT,
      verified_at TEXT,
      verification_comment TEXT NOT NULL DEFAULT '',
      source_ref_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS production_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL,
      shift TEXT NOT NULL CHECK(shift IN ('Shift 1', 'Shift 2', 'Shift 3')),
      area TEXT NOT NULL CHECK(area IN ('Cigarette', 'Filter', 'Primary')),
      line_code TEXT NOT NULL,
      sku_code TEXT NOT NULL,
      sku_name TEXT NOT NULL,
      plan_qty REAL NOT NULL,
      actual_qty REAL NOT NULL,
      shipment_qty REAL NOT NULL,
      unit TEXT NOT NULL DEFAULT 'Cases',
      approval_status TEXT NOT NULL DEFAULT 'Approved' CHECK(approval_status IN ('Approved', 'Pending Approval', 'Rejected')),
      last_edited_by TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(date, shift, line_code, sku_code)
    );

    CREATE TABLE IF NOT EXISTS plan_edit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER NOT NULL REFERENCES production_plans(id) ON DELETE CASCADE,
      field_name TEXT NOT NULL CHECK(field_name IN ('planQty', 'actualQty', 'shipmentQty')),
      old_value REAL NOT NULL,
      new_value REAL NOT NULL,
      reason TEXT NOT NULL,
      edited_by TEXT NOT NULL,
      edited_by_name TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending', 'Approved', 'Rejected')),
      reviewed_by TEXT,
      reviewed_at TEXT,
      review_comment TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS data_quality_findings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      finding_code TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      severity TEXT NOT NULL CHECK(severity IN ('High', 'Medium', 'Low')),
      area TEXT NOT NULL CHECK(area IN ('Cigarette', 'Filter', 'Primary', 'IPM')),
      record_ref TEXT NOT NULL,
      date TEXT NOT NULL,
      description_id TEXT NOT NULL,
      description_en TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open', 'Action Linked', 'Resolved')),
      linked_action_id INTEGER,
      detected_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS import_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      batch_code TEXT NOT NULL UNIQUE,
      import_type TEXT NOT NULL CHECK(import_type IN ('production_plan', 'daily_kpi', 'scan_rate_raw', 'cigarette_qtm', 'filter_qtm')),
      file_name TEXT NOT NULL,
      row_count INTEGER NOT NULL,
      inserted_count INTEGER NOT NULL,
      updated_count INTEGER NOT NULL,
      snapshot_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Committed' CHECK(status IN ('Committed', 'Rolled Back')),
      uploaded_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      rolled_back_by TEXT,
      rolled_back_at TEXT
    );

    CREATE TABLE IF NOT EXISTS qtm_measurements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      area TEXT NOT NULL CHECK(area IN ('Cigarette', 'Filter')),
      workcenter TEXT NOT NULL,
      workdate TEXT NOT NULL,
      shift TEXT NOT NULL CHECK(shift IN ('Shift 1', 'Shift 2', 'Shift 3')),
      equipment_id TEXT NOT NULL,
      equipment_name TEXT NOT NULL,
      material_id TEXT NOT NULL,
      material_name TEXT NOT NULL,
      order_id TEXT NOT NULL,
      lot_id TEXT NOT NULL,
      seq INTEGER NOT NULL DEFAULT 1,
      measur_id TEXT NOT NULL DEFAULT '',
      measurer TEXT NOT NULL DEFAULT '',
      measurement_qtm TEXT NOT NULL DEFAULT 'QTM1',
      weight_avg REAL,
      circum_avg REAL,
      vent_avg REAL,
      round_avg REAL,
      rpd_avg REAL,
      hard_avg REAL,
      bad_rate_weight TEXT NOT NULL DEFAULT 'Good',
      bad_rate_circum TEXT NOT NULL DEFAULT 'Good',
      bad_rate_vent TEXT NOT NULL DEFAULT 'Good',
      bad_rate_round TEXT NOT NULL DEFAULT 'Good',
      bad_rate_rpd TEXT NOT NULL DEFAULT 'Good',
      bad_rate_hard TEXT NOT NULL DEFAULT 'Good',
      overall_result TEXT NOT NULL DEFAULT 'Good' CHECK(overall_result IN ('Good', 'Bad')),
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(area, workdate, shift, equipment_id, order_id, lot_id, seq)
    );

    CREATE TABLE IF NOT EXISTS scan_rate_matrix (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      date TEXT NOT NULL UNIQUE,
      total_pct REAL,
      cig_paper_pct REAL,
      filter_pct REAL,
      tip_paper_pct REAL,
      in_liner_pct REAL,
      in_frame_pct REAL,
      hard_pack_pct REAL,
      hard_carton_pct REAL,
      opp_film_pct REAL,
      data_value_pct REAL,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_chat_threads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ticket_code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      username TEXT NOT NULL,
      user_full_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      area TEXT NOT NULL CHECK(area IN ('Cigarette', 'Filter', 'Primary', 'IPM', 'System')),
      category TEXT NOT NULL CHECK(category IN ('Bug / Error', 'Data Correction', 'Access & Account', 'Feature / UI', 'Other')),
      priority TEXT NOT NULL DEFAULT 'Normal' CHECK(priority IN ('Low', 'Normal', 'Urgent')),
      subject TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Open' CHECK(status IN ('Open', 'In Progress', 'Resolved', 'Closed')),
      last_message_preview TEXT NOT NULL DEFAULT '',
      last_message_at TEXT NOT NULL,
      unread_for_admin INTEGER NOT NULL DEFAULT 0,
      unread_for_user INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS admin_chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      thread_id INTEGER NOT NULL REFERENCES admin_chat_threads(id) ON DELETE CASCADE,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sender_username TEXT NOT NULL,
      sender_name TEXT NOT NULL,
      sender_role TEXT NOT NULL,
      is_admin_reply INTEGER NOT NULL DEFAULT 0,
      body TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_threads_user_id ON admin_chat_threads(user_id);
    CREATE INDEX IF NOT EXISTS idx_chat_messages_thread_id ON admin_chat_messages(thread_id);
  `);

  // Migrate existing users table if email column still enforces NOT NULL
  const usersTableDef = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'")
    .get() as { sql?: string } | undefined;
  if (usersTableDef?.sql && /email\s+TEXT\s+NOT\s+NULL/i.test(usersTableDef.sql)) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      PRAGMA legacy_alter_table = ON;
      ALTER TABLE users RENAME TO users_old;
      CREATE TABLE users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE COLLATE NOCASE,
        email TEXT UNIQUE COLLATE NOCASE,
        full_name TEXT NOT NULL,
        password_hash TEXT,
        role TEXT NOT NULL CHECK(role IN ('Admin', 'Manager', 'User PIC', 'User View Only')),
        areas_json TEXT NOT NULL DEFAULT '[]',
        is_active INTEGER NOT NULL DEFAULT 1,
        preferred_lang TEXT NOT NULL DEFAULT 'id',
        last_login_at TEXT,
        created_at TEXT NOT NULL
      );
      INSERT INTO users (
        id, username, email, full_name, password_hash, role,
        areas_json, is_active, preferred_lang, last_login_at, created_at
      )
      SELECT
        id, username, NULLIF(TRIM(email), ''), full_name, password_hash, role,
        areas_json, is_active, preferred_lang, last_login_at, created_at
      FROM users_old;
      DROP TABLE users_old;
      PRAGMA legacy_alter_table = OFF;
      PRAGMA foreign_keys = ON;
    `);
  }

  // Repair child tables if an earlier ALTER TABLE rewrite pointed their foreign keys to users_old
  const brokenRefs = db
    .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND sql LIKE '%users_old%'")
    .all() as Array<{ name: string; sql: string }>;
  if (brokenRefs.length > 0) {
    db.exec('PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = ON;');
    for (const tbl of brokenRefs) {
      const fixedSql = tbl.sql.replace(/REFERENCES\s+["']?users_old["']?/gi, 'REFERENCES users');
      const tmpName = `${tbl.name}_repair_old`;
      db.exec(`
        ALTER TABLE ${tbl.name} RENAME TO ${tmpName};
        ${fixedSql};
        INSERT INTO ${tbl.name} SELECT * FROM ${tmpName};
        DROP TABLE ${tmpName};
      `);
    }
    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_chat_threads_user_id ON admin_chat_threads(user_id);
      CREATE INDEX IF NOT EXISTS idx_chat_messages_thread_id ON admin_chat_messages(thread_id);
      PRAGMA legacy_alter_table = OFF;
      PRAGMA foreign_keys = ON;
    `);
  }

  // Migrate existing import_batches table if it still has the old 2-type CHECK constraint
  const tableDef = db
    .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'import_batches'")
    .get() as { sql?: string } | undefined;
  if (tableDef?.sql && !tableDef.sql.includes('scan_rate_raw')) {
    db.exec(`
      PRAGMA foreign_keys = OFF;
      ALTER TABLE import_batches RENAME TO import_batches_old;
      CREATE TABLE import_batches (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        batch_code TEXT NOT NULL UNIQUE,
        import_type TEXT NOT NULL CHECK(import_type IN ('production_plan', 'daily_kpi', 'scan_rate_raw', 'cigarette_qtm', 'filter_qtm')),
        file_name TEXT NOT NULL,
        row_count INTEGER NOT NULL,
        inserted_count INTEGER NOT NULL,
        updated_count INTEGER NOT NULL,
        snapshot_json TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Committed' CHECK(status IN ('Committed', 'Rolled Back')),
        uploaded_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        rolled_back_by TEXT,
        rolled_back_at TEXT
      );
      INSERT INTO import_batches SELECT * FROM import_batches_old;
      DROP TABLE import_batches_old;
      PRAGMA foreign_keys = ON;
    `);
  }

  seedInitialData();
}

function seedInitialData(): void {
  const now = new Date().toISOString();
  const today = getTodayIso();
  const yesterday = addDaysIso(today, -1);
  const twoDaysAgo = addDaysIso(today, -2);
  const tomorrow = addDaysIso(today, 1);

  // 1. Ensure primary Admin accounts exist (no hardcoded passwords in source)
  const envAdminPass = process.env.ADMIN_INITIAL_PASSWORD?.trim();
  const allAreasJson = JSON.stringify(['Cigarette', 'Filter', 'Primary', 'IPM'] as OperationalArea[]);

  const existingDwil = db
    .prepare('SELECT id, password_hash FROM users WHERE email = ?')
    .get('dwilpras@gmail.com') as { id: number; password_hash: string | null } | undefined;

  if (!existingDwil) {
    db.prepare(`
      INSERT INTO users (username, email, full_name, password_hash, role, areas_json, is_active, preferred_lang, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 'id', ?)
    `).run(
      'dwilpras',
      'dwilpras@gmail.com',
      'Dwi Prasetyo (Admin)',
      envAdminPass ? hashPassword(envAdminPass) : null,
      'Admin' as UserRole,
      allAreasJson,
      now
    );
  } else if (envAdminPass) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      hashPassword(envAdminPass),
      existingDwil.id
    );
  }

  const existingGenericAdmin = db
    .prepare('SELECT id, password_hash FROM users WHERE username = ?')
    .get('admin') as { id: number; password_hash: string | null } | undefined;

  if (!existingGenericAdmin) {
    db.prepare(`
      INSERT INTO users (username, email, full_name, password_hash, role, areas_json, is_active, preferred_lang, created_at)
      VALUES (?, NULL, ?, ?, ?, ?, 1, 'id', ?)
    `).run(
      'admin',
      'Administrator',
      envAdminPass ? hashPassword(envAdminPass) : null,
      'Admin' as UserRole,
      allAreasJson,
      now
    );
  } else if (envAdminPass) {
    db.prepare('UPDATE users SET password_hash = ?, is_active = 1, role = ? WHERE id = ?').run(
      hashPassword(envAdminPass),
      'Admin' as UserRole,
      existingGenericAdmin.id
    );
  }

  // Seed operational KPI, IPM, Production Plan, Data Quality, and Action records ONLY if empty
  const kpiCount = (db.prepare('SELECT COUNT(*) as c FROM daily_kpis').get() as { c: number }).c;
  if (kpiCount === 0) {
    const insertKpi = db.prepare(`
      INSERT INTO daily_kpis (
        date, shift, area, machine_code, machine_name,
        plan_qty, actual_qty, effective_time_min, scheduled_time_min,
        scan_rate_pct, reject_rate_pct, reject_target_pct, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const kpiSeed: Array<[string, ShiftCode, 'Cigarette' | 'Filter' | 'Primary', string, string, number, number, number, number, number, number, number]> = [
      // Today - Cigarette
      [today, 'Shift 1', 'Cigarette', 'CIG-L01', 'Maker-Packer Line 01', 1250000, 1212500, 412, 480, 99.4, 0.9, 1.2],
      [today, 'Shift 1', 'Cigarette', 'CIG-L02', 'Maker-Packer Line 02', 1100000, 1138000, 428, 480, 102.8, 1.1, 1.2],
      [today, 'Shift 2', 'Cigarette', 'CIG-L01', 'Maker-Packer Line 01', 1250000, 1187500, 398, 480, 98.7, 1.0, 1.2],
      [today, 'Shift 2', 'Cigarette', 'CIG-L03', 'Maker-Packer Line 03', 980000, 940800, 386, 480, 97.9, 1.3, 1.2],
      // Today - Filter (with per-machine reject targets for Green/Yellow/Red!)
      [today, 'Shift 1', 'Filter', 'FLT-M01', 'Filter Rod Maker 01', 2400000, 2352000, 422, 480, 99.8, 0.85, 1.20], // Green (<= 1.20)
      [today, 'Shift 1', 'Filter', 'FLT-M02', 'Filter Rod Maker 02', 2200000, 2068000, 390, 480, 99.1, 1.32, 1.20], // Yellow (>1.20 and <=1.38)
      [today, 'Shift 2', 'Filter', 'FLT-M03', 'Filter Rod Maker 03', 2100000, 1890000, 355, 480, 101.4, 1.84, 1.40], // Red (>1.61) + scan rate >100% warning
      [today, 'Shift 2', 'Filter', 'FLT-M04', 'Filter Rod Maker 04', 2300000, 2277000, 434, 480, 99.5, 0.92, 1.10], // Green
      // Today - Primary
      [today, 'Shift 1', 'Primary', 'PRM-L01', 'Primary Processing Line A', 48000, 46800, 430, 480, 100.0, 0.4, 0.8],
      [today, 'Shift 2', 'Primary', 'PRM-L02', 'Primary Processing Line B', 46000, 43240, 402, 480, 99.2, 0.6, 0.8],
      // Yesterday data for trend & historical comparison
      [yesterday, 'Shift 1', 'Cigarette', 'CIG-L01', 'Maker-Packer Line 01', 1250000, 1200000, 405, 480, 99.1, 1.0, 1.2],
      [yesterday, 'Shift 1', 'Filter', 'FLT-M01', 'Filter Rod Maker 01', 2400000, 2328000, 415, 480, 99.6, 1.05, 1.20],
      [yesterday, 'Shift 1', 'Primary', 'PRM-L01', 'Primary Processing Line A', 48000, 47100, 436, 480, 99.9, 0.35, 0.8]
    ];

    for (const row of kpiSeed) {
      insertKpi.run(...row, 'dwilpras', now);
    }
  }

  const ipmCount = (db.prepare('SELECT COUNT(*) as c FROM ipm_records').get() as { c: number }).c;
  if (ipmCount === 0) {
    const insertIpm = db.prepare(`
      INSERT INTO ipm_records (
        date, zone_code, zone_name, trap_type, beetle_count, beetle_limit,
        humidity_pct, sanitation_status, notes, inspected_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertIpm.run(today, 'IPM-Z01', 'Primary Leaf Warehouse A', 'Pheromone Trap P-01', 2, 5, 56.4, 'Clean', 'Kondisi perangkap normal dan segel utuh.', 'dwilpras', now);
    insertIpm.run(today, 'IPM-Z02', 'Blending & Conditioning Hall', 'Pheromone Trap P-04', 8, 5, 61.2, 'Needs Attention', 'Temuan Lasioderma serricorne melebihi batas (8 ekor vs batas 5).', 'dwilpras', now);
    insertIpm.run(today, 'IPM-Z03', 'Finished Goods Tobacco Vault', 'UV Light Trap L-02', 1, 3, 54.0, 'Clean', 'Tidak ada aktivitas kumbang tembakau signifikan.', 'dwilpras', now);
    insertIpm.run(yesterday, 'IPM-Z01', 'Primary Leaf Warehouse A', 'Pheromone Trap P-01', 3, 5, 57.1, 'Clean', 'Pemeriksaan harian selesai.', 'dwilpras', now);
    insertIpm.run(yesterday, 'IPM-Z02', 'Blending & Conditioning Hall', 'Pheromone Trap P-04', 4, 5, 59.8, 'Clean', 'Monitoring intensif pasca pembersihan.', 'dwilpras', now);
  }

  const actionCount = (db.prepare('SELECT COUNT(*) as c FROM actions').get() as { c: number }).c;
  if (actionCount === 0) {
    const insertAction = db.prepare(`
      INSERT INTO actions (
        action_code, title, description, source, area, pic_username, pic_name,
        due_date, status, closure_notes, source_ref_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertAction.run(
      'ACT-2026-001',
      'Investigasi lonjakan beetle di IPM-Z02 (8/5)',
      'Temuan otomatis: jumlah beetle pada Pheromone Trap P-04 (Blending & Conditioning Hall) mencapai 8 ekor, melewati batas maksimal 5 ekor. Lakukan fogging lokal & inspeksi palet.',
      'IPM Auto-Trigger',
      'IPM',
      'dwilpras',
      'PIC Area IPM',
      addDaysIso(today, 2),
      'Open',
      '',
      'IPM:IPM-Z02:' + today,
      now,
      now
    );

    insertAction.run(
      'ACT-2026-002',
      'Kalibrasi sensor tekanan Filter Rod Maker 03',
      'Reject rate FLT-M03 mencapai 1.84% (target 1.40%). Lakukan pengecekan glue nozzle dan tension roller.',
      'Daily Meeting',
      'Filter',
      'dwilpras',
      'PIC Area Filter',
      yesterday, // Past due date and not Verified Closed -> Overdue!
      'Pending Verification',
      'Glue nozzle telah dibersihkan dan dikalibrasi ulang pada Shift 2.',
      'KPI:FLT-M03',
      twoDaysAgo,
      now
    );

    insertAction.run(
      'ACT-2026-003',
      'Audit scanner barcode Packer CIG-L02',
      'Scan rate tercatat 102.8% (>100%). Periksa double-trigger pada sensor konveyor outfeed.',
      'Data Quality',
      'Cigarette',
      'dwilpras',
      'PIC Area Cigarette',
      tomorrow,
      'In Progress',
      'Teknisi instrumentasi sedang memeriksa sensor optik konveyor.',
      'DQ-001',
      yesterday,
      now
    );
  }

  const planCount = (db.prepare('SELECT COUNT(*) as c FROM production_plans').get() as { c: number }).c;
  if (planCount === 0) {
    const insertPlan = db.prepare(`
      INSERT INTO production_plans (
        date, shift, area, line_code, sku_code, sku_name,
        plan_qty, actual_qty, shipment_qty, unit, approval_status, last_edited_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertPlan.run(today, 'Shift 1', 'Cigarette', 'CIG-L01', 'SKU-KRT-16', 'Kretek Filter Gold 16s', 1250, 1212, 1180, 'Cases', 'Approved', 'dwilpras', now);
    insertPlan.run(today, 'Shift 1', 'Cigarette', 'CIG-L02', 'SKU-MLD-12', 'Mild Menthol 12s', 1100, 1138, 1190, 'Cases', 'Pending Approval', 'dwilpras', now);
    insertPlan.run(today, 'Shift 1', 'Filter', 'FLT-M01', 'FLT-AC-108', 'Acetate Rod 108mm', 2400, 2352, 2300, 'Trays', 'Approved', 'dwilpras', now);
    insertPlan.run(today, 'Shift 2', 'Filter', 'FLT-M03', 'FLT-CH-120', 'Charcoal Rod 120mm', 2100, 1890, 1850, 'Trays', 'Approved', 'dwilpras', now);
    insertPlan.run(today, 'Shift 1', 'Primary', 'PRM-L01', 'BLD-JAVA-01', 'Java Virginia Blend Cut', 48, 46.8, 45, 'Tons', 'Approved', 'dwilpras', now);

    // Seed one pending edit log for Manager approval demonstration
    const pendingPlan = db.prepare("SELECT id FROM production_plans WHERE sku_code = 'SKU-MLD-12'").get() as { id: number } | undefined;
    if (pendingPlan) {
      db.prepare(`
        INSERT INTO plan_edit_logs (
          plan_id, field_name, old_value, new_value, reason, edited_by, edited_by_name, status, created_at
        ) VALUES (?, 'planQty', 1050, 1100, 'Penyesuaian permintaan pengiriman regional Jawa Timur', 'dwilpras', 'PIC Area Cigarette', 'Pending', ?)
      `).run(pendingPlan.id, now);
    }
  }

  const dqCount = (db.prepare('SELECT COUNT(*) as c FROM data_quality_findings').get() as { c: number }).c;
  if (dqCount === 0) {
    const insertDq = db.prepare(`
      INSERT INTO data_quality_findings (
        finding_code, category, severity, area, record_ref, date,
        description_id, description_en, status, detected_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertDq.run(
      'DQ-2026-001',
      'Scan Rate Anomaly',
      'High',
      'Cigarette',
      'CIG-L02 / Shift 1',
      today,
      'Scan rate terukur 102.8% (di atas 100%). Kemungkinan double-scan pada barcode konveyor outfeed.',
      'Measured scan rate is 102.8% (above 100%). Possible double-scan at outfeed conveyor barcode reader.',
      'Action Linked',
      now
    );

    insertDq.run(
      'DQ-2026-002',
      'Shipment Exceeds Output',
      'Medium',
      'Cigarette',
      'SKU-MLD-12 / CIG-L02',
      today,
      'Qty Shipment (1,190 Cases) melebihi Actual Shift (1,138 Cases). Pastikan sumber stok buffer tercatat.',
      'Shipment Qty (1,190 Cases) exceeds Shift Actual (1,138 Cases). Verify buffer stock source is documented.',
      'Open',
      now
    );

    insertDq.run(
      'DQ-2026-003',
      'Reject Spike',
      'High',
      'Filter',
      'FLT-M03 / Shift 2',
      today,
      'Reject rate Filter 1.84% melewati ambang merah (target 1.40%).',
      'Filter reject rate 1.84% crossed red threshold (target 1.40%).',
      'Action Linked',
      now
    );
  }

  const qtmCount = (db.prepare('SELECT COUNT(*) as c FROM qtm_measurements').get() as { c: number }).c;
  if (qtmCount === 0) {
    const insertQtm = db.prepare(`
      INSERT INTO qtm_measurements (
        area, workcenter, workdate, shift, equipment_id, equipment_name,
        material_id, material_name, order_id, lot_id, seq, measur_id, measurer, measurement_qtm,
        weight_avg, circum_avg, vent_avg, round_avg, rpd_avg, hard_avg,
        bad_rate_weight, bad_rate_circum, bad_rate_vent, bad_rate_round, bad_rate_rpd, bad_rate_hard,
        overall_result, updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertQtm.run(
      'Cigarette', 'Ringkasen', today, 'Shift 1', '210', 'Cigarette Prod. Machine 10',
      '8000014941', 'ESSE CHANGE DOUBLE ASIA PACIFIC(9MG,30)', 'ODG1001P0001', 'ODG1001P0001P0000001',
      1, 'NM20178004', 'Operator QTM', 'QTM01',
      373.4, 17.09, 73.85, null, 95.3, null,
      'Good', 'Good', 'Good', 'Good', 'Good', 'Good', 'Good', 'dwilpras', now
    );
    insertQtm.run(
      'Cigarette', 'Ringkasen', today, 'Shift 1', '211', 'Cigarette Prod. Machine 11',
      '8000014941', 'ESSE CHANGE DOUBLE ASIA PACIFIC(9MG,30)', 'ODG1001P0002', 'ODG1001P0002P0000001',
      1, 'NM20231211', 'Operator QTM', 'QTM10',
      370.1, 17.03, 71.28, null, 101.2, null,
      'Good', 'Good', 'Good', 'Good', 'Good', 'Good', 'Good', 'dwilpras', now
    );
    insertQtm.run(
      'Cigarette', 'Ringkasen', today, 'Shift 2', '213', 'Cigarette Prod. Machine 13',
      '8000270540', 'ESSE CH OB CHANGE(8MG)GLOBAL ASIA PACIF', 'ODG1001P0004', 'ODG1001P0004P0000001',
      1, 'NM20240175', 'Operator QTM', 'QTM10',
      368.9, 17.04, 79.68, null, 99.7, null,
      'Good', 'Good', 'Bad', 'Good', 'Good', 'Good', 'Bad', 'dwilpras', now
    );

    insertQtm.run(
      'Filter', 'Summers', today, 'Shift 1', 'F1', 'Filter 1 Line',
      '1000052068', 'FILTER(NON FLAVORED,MONOCHROME,108,ECTS)', 'DG81126/R01', 'DG81126/R011TP1020001',
      1, 'NM20000088', 'Operator QTM', 'QTM1',
      419.7, 16.70, null, 97.89, 597.3, 98.4,
      'Good', 'Good', 'Good', 'Good', 'Good', 'Good', 'Good', 'dwilpras', now
    );
    insertQtm.run(
      'Filter', 'Summers', today, 'Shift 1', 'F1', 'Filter 1 Line',
      '1000052068', 'FILTER(NON FLAVORED,MONOCHROME,108,ECTS)', 'DG81126/R01', 'DG81126/R011TP1020001',
      2, 'NM20000088', 'Operator QTM', 'QTM1',
      419.6, 16.65, null, 96.26, 618.1, 97.9,
      'Good', 'Good', 'Good', 'Good', 'Good', 'Good', 'Good', 'dwilpras', now
    );
  }

  const scanCount = (db.prepare('SELECT COUNT(*) as c FROM scan_rate_matrix').get() as { c: number }).c;
  if (scanCount === 0) {
    const insertScan = db.prepare(`
      INSERT INTO scan_rate_matrix (
        date, total_pct, cig_paper_pct, filter_pct, tip_paper_pct,
        in_liner_pct, in_frame_pct, hard_pack_pct, hard_carton_pct, opp_film_pct, data_value_pct,
        updated_by, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertScan.run(today, 95.48, 88.83, 99.76, 93.91, 88.28, 77.64, 115.67, 104.33, 99.20, 95.48, 'dwilpras', now);
    insertScan.run(yesterday, 102.43, 75.95, 81.58, 70.51, 107.80, -121.82, -136.98, 122.94, 98.10, 102.43, 'dwilpras', now);
    insertScan.run(twoDaysAgo, 85.13, 88.64, 57.23, 91.54, 82.62, 82.47, 89.86, 103.62, 94.50, 85.13, 'dwilpras', now);
  }
}

export function mapUserRow(row: Record<string, unknown>) {
  return {
    id: row.id as number,
    username: row.username as string,
    email: (row.email as string | null) ?? null,
    fullName: row.full_name as string,
    role: row.role as UserRole,
    areas: JSON.parse((row.areas_json as string) || '[]') as OperationalArea[],
    isActive: Boolean(row.is_active),
    preferredLang: (row.preferred_lang as 'id' | 'en' | 'ko') || 'id',
    lastLoginAt: (row.last_login_at as string | null) ?? null,
    createdAt: row.created_at as string,
  };
}
