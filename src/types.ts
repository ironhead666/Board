export type Language = 'id' | 'en' | 'ko';

export type UserRole = 'Admin' | 'Manager' | 'User PIC' | 'User View Only';

export type OperationalArea = 'Cigarette' | 'Filter' | 'Primary' | 'IPM';

export type ShiftCode = 'Shift 1' | 'Shift 2' | 'Shift 3';

export interface UserProfile {
  id: number;
  username: string;
  email: string | null;
  fullName: string;
  role: UserRole;
  areas: OperationalArea[];
  isActive: boolean;
  preferredLang: Language;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface DailyKpiRecord {
  id: number;
  date: string;
  shift: ShiftCode;
  area: 'Cigarette' | 'Filter' | 'Primary';
  machineCode: string;
  machineName: string;
  planQty: number;
  actualQty: number;
  effectiveTimeMin: number;
  scheduledTimeMin: number;
  scanRatePct: number;
  rejectRatePct: number;
  rejectTargetPct: number;
  updatedBy: string;
  updatedAt: string;
  // Computed fields returned by server
  volumeAttainmentPct: number;
  oeePct: number;
  scanRateWarning: boolean;
  rejectStatus: 'green' | 'yellow' | 'red' | null;
}

export interface IpmRecord {
  id: number;
  date: string;
  zoneCode: string;
  zoneName: string;
  trapType: string;
  beetleCount: number;
  beetleLimit: number;
  humidityPct: number;
  sanitationStatus: 'Clean' | 'Needs Attention';
  notes: string;
  inspectedBy: string;
  updatedAt: string;
  exceedsLimit: boolean;
  linkedActionId: number | null;
}

export interface ActionItem {
  id: number;
  actionCode: string;
  title: string;
  description: string;
  source: 'IPM Auto-Trigger' | 'Daily Meeting' | 'Production Plan' | 'Data Quality' | 'Manual';
  area: OperationalArea;
  picUsername: string;
  picName: string;
  dueDate: string;
  status: 'Open' | 'In Progress' | 'Pending Verification' | 'Verified Closed';
  closureNotes: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  verificationComment: string;
  sourceRefId: string | null;
  createdAt: string;
  updatedAt: string;
  isOverdue: boolean;
}

export interface ProductionPlanRecord {
  id: number;
  date: string;
  shift: ShiftCode;
  area: 'Cigarette' | 'Filter' | 'Primary';
  lineCode: string;
  skuCode: string;
  skuName: string;
  planQty: number;
  actualQty: number;
  shipmentQty: number;
  unit: string;
  approvalStatus: 'Approved' | 'Pending Approval' | 'Rejected';
  lastEditedBy: string | null;
  updatedAt: string;
  attainmentPct: number;
}

export interface PlanEditLog {
  id: number;
  planId: number;
  skuCode: string;
  lineCode: string;
  date: string;
  shift: ShiftCode;
  fieldName: 'planQty' | 'actualQty' | 'shipmentQty';
  oldValue: number;
  newValue: number;
  reason: string;
  editedBy: string;
  editedByName: string;
  status: 'Pending' | 'Approved' | 'Rejected';
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewComment: string;
  createdAt: string;
}

export type ImportDataType =
  | 'production_plan'
  | 'daily_kpi'
  | 'scan_rate_raw'
  | 'cigarette_qtm'
  | 'filter_qtm';

export interface QtmMeasurementRecord {
  id: number;
  area: 'Cigarette' | 'Filter';
  workcenter: string;
  workdate: string;
  shift: ShiftCode;
  equipmentId: string;
  equipmentName: string;
  materialId: string;
  materialName: string;
  orderId: string;
  lotId: string;
  seq: number;
  measurId: string;
  measurer: string;
  measurementQtm: string;
  weightAvg: number | null;
  circumAvg: number | null;
  ventAvg: number | null;
  roundAvg: number | null;
  rpdAvg: number | null;
  hardAvg: number | null;
  badRateWeight: string;
  badRateCircum: string;
  badRateVent: string;
  badRateRound: string;
  badRateRpd: string;
  badRateHard: string;
  overallResult: 'Good' | 'Bad';
  updatedBy: string;
  updatedAt: string;
}

export interface ScanRateMatrixRecord {
  id: number;
  date: string;
  totalPct: number | null;
  cigPaperPct: number | null;
  filterPct: number | null;
  tipPaperPct: number | null;
  inLinerPct: number | null;
  inFramePct: number | null;
  hardPackPct: number | null;
  hardCartonPct: number | null;
  oppFilmPct: number | null;
  dataValuePct: number | null;
  hasAbove100: boolean;
  hasNegative: boolean;
  updatedBy: string;
  updatedAt: string;
}

export interface DataQualityFinding {
  id: number;
  findingCode: string;
  category:
    | 'Scan Rate Anomaly'
    | 'Negative Scan Rate'
    | 'QTM Bad Rate'
    | 'Shipment Exceeds Output'
    | 'Missing Shift Data'
    | 'Reject Spike'
    | 'Duplicate Key';
  severity: 'High' | 'Medium' | 'Low';
  area: OperationalArea;
  recordRef: string;
  date: string;
  descriptionId: string;
  descriptionEn: string;
  status: 'Open' | 'Action Linked' | 'Resolved';
  linkedActionId: number | null;
  detectedAt: string;
}

export interface ImportBatch {
  id: number;
  batchCode: string;
  importType: ImportDataType;
  fileName: string;
  rowCount: number;
  insertedCount: number;
  updatedCount: number;
  status: 'Committed' | 'Rolled Back';
  uploadedBy: string;
  createdAt: string;
  rolledBackBy: string | null;
  rolledBackAt: string | null;
}

export interface ImportPreviewRow {
  rowIndex: number;
  data: Record<string, string | number | null>;
  errors: string[];
  warnings: string[];
  isValid: boolean;
}

export interface ImportPreviewResponse {
  importType: ImportDataType;
  fileName: string;
  totalRows: number;
  validCount: number;
  warningCount: number;
  errorCount: number;
  rows: ImportPreviewRow[];
}

export type AdminChatArea = OperationalArea | 'System';

export type AdminChatCategory =
  | 'Bug / Error'
  | 'Data Correction'
  | 'Access & Account'
  | 'Feature / UI'
  | 'Other';

export type AdminChatPriority = 'Low' | 'Normal' | 'Urgent';

export type AdminChatStatus = 'Open' | 'In Progress' | 'Resolved' | 'Closed';

export interface AdminChatThread {
  id: number;
  ticketCode: string;
  userId: number;
  username: string;
  userFullName: string;
  userRole: UserRole;
  area: AdminChatArea;
  category: AdminChatCategory;
  priority: AdminChatPriority;
  subject: string;
  status: AdminChatStatus;
  lastMessagePreview: string;
  lastMessageAt: string;
  unreadForAdmin: number;
  unreadForUser: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminChatMessage {
  id: number;
  threadId: number;
  senderId: number;
  senderUsername: string;
  senderName: string;
  senderRole: UserRole;
  isAdminReply: boolean;
  body: string;
  createdAt: string;
}

export interface AnalyticsPayload {
  filters: {
    area: 'ALL' | 'Cigarette' | 'Filter' | 'Primary';
    shift: 'ALL' | ShiftCode;
  };
  availableDates: string[];
  overview: {
    totalPlan: number;
    totalActual: number;
    volumeGap: number;
    volumeAttainmentPct: number;
    oeePct: number;
    avgScanRatePct: number;
    scanWarnings: number;
    avgRejectRatePct: number;
    machineCount: number;
    recordCount: number;
    qtmGood: number;
    qtmBad: number;
    qtmPassRatePct: number;
    ipmTotal: number;
    ipmAlerts: number;
    openActions: number;
    overdueActions: number;
    pendingVerification: number;
    verifiedActions: number;
    openFindings: number;
  };
  dailyTrend: Array<{
    date: string;
    planQty: number;
    actualQty: number;
    attainmentPct: number;
    oeePct: number;
    avgScanPct: number;
    avgRejectPct: number;
    recordCount: number;
  }>;
  areaBreakdown: Array<{
    area: 'Cigarette' | 'Filter' | 'Primary';
    planQty: number;
    actualQty: number;
    attainmentPct: number;
    oeePct: number;
    avgScanPct: number;
    avgRejectPct: number;
    machineCount: number;
    scanWarnings: number;
  }>;
  shiftBreakdown: Array<{
    shift: ShiftCode;
    planQty: number;
    actualQty: number;
    attainmentPct: number;
    oeePct: number;
    avgScanPct: number;
    avgRejectPct: number;
    recordCount: number;
  }>;
  machineRanking: Array<{
    machineCode: string;
    machineName: string;
    area: 'Cigarette' | 'Filter' | 'Primary';
    totalPlan: number;
    totalActual: number;
    volumeGap: number;
    attainmentPct: number;
    oeePct: number;
    avgScanPct: number;
    avgRejectPct: number;
    rejectStatus: 'green' | 'yellow' | 'red' | null;
    recordCount: number;
  }>;
  scanTrend: Array<{
    date: string;
    totalPct: number | null;
    cigPaperPct: number | null;
    filterPct: number | null;
    tipPaperPct: number | null;
    hardPackPct: number | null;
    oppFilmPct: number | null;
    hasNegative: boolean;
    hasAbove100: boolean;
  }>;
  ipmZones: Array<{
    zoneCode: string;
    zoneName: string;
    beetleCount: number;
    beetleLimit: number;
    exceedsLimit: boolean;
    humidityPct: number;
    date: string;
  }>;
  qtmByArea: Array<{
    area: 'Cigarette' | 'Filter';
    good: number;
    bad: number;
  }>;
  actionStatusBreakdown: Array<{
    key: 'Overdue' | 'Open' | 'In Progress' | 'Pending Verification' | 'Verified Closed';
    count: number;
  }>;
  findingsBySeverity: Array<{
    severity: 'High' | 'Medium' | 'Low';
    count: number;
  }>;
  generatedAt: string;
}
