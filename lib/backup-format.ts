/**
 * Backup file layout, shared by the export and the restore. Pure functions only,
 * so they can be unit tested without a database.
 *
 * One Excel workbook: a `_info` sheet plus one sheet per table. Each sheet's first
 * row holds the column names and every other row is one database row. Excel keeps
 * numbers and true/false values as they are, and JSON columns are stored as text.
 */

export const BACKUP_FORMAT = 'clinic-backup';
export const BACKUP_VERSION = 1;

export type TableSpec = {
  table: string;
  /** Columns that give a stable order and identify a row when restoring. */
  key: string[];
  /** Columns holding JSON text in the file. */
  json?: string[];
  /** Columns that point at login accounts. Cleared on restore, since those accounts may not exist in the target project. */
  userColumns?: string[];
  /** Rows belong to the clinic through department_id, not clinic_id. */
  scopedByDepartment?: boolean;
};

/** Parents come before children, so restoring in this order never breaks a foreign key. */
export const BACKUP_TABLES: TableSpec[] = [
  { table: 'departments', key: ['id'] },
  { table: 'doctors', key: ['id'], json: ['working_hours'] },
  { table: 'services', key: ['id'] },
  { table: 'doctor_absences', key: ['id'] },
  { table: 'appointments', key: ['id'] },
  { table: 'payments', key: ['id'], userColumns: ['recorded_by'] },
  { table: 'queue_tickets', key: ['id'] },
  { table: 'queue_counters', key: ['department_id', 'issued_on'], scopedByDepartment: true },
  { table: 'waitlist', key: ['id'] },
  { table: 'expenses', key: ['id'], userColumns: ['created_by'] },
  { table: 'cash_closes', key: ['id'], userColumns: ['cashier_id'] },
  { table: 'audit_log', key: ['id'], userColumns: ['actor_id'] },
  { table: 'notification_logs', key: ['id'] },
  { table: 'calendar_feeds', key: ['id'] },
];

/** Columns of the clinic row that a restore may change. The id and slug never change. */
export const RESTORABLE_CLINIC_FIELDS = ['name', 'logo_url', 'timezone', 'phone', 'settings', 'currency'] as const;

export const INFO_SHEET = '_info';
export const CLINIC_SHEET = 'clinic';

/** Turns one database value into something Excel can store. */
export function toCell(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') return JSON.stringify(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  return String(value);
}

/** Reads one cell from a file back into a value. Empty cells become null. */
export function fromCell(raw: unknown, column: string, json: string[] = []): unknown {
  let value = raw;
  if (value && typeof value === 'object') {
    const o = value as { text?: unknown; result?: unknown; richText?: { text: string }[]; hyperlink?: string; getTime?: unknown };
    if (o.richText) value = o.richText.map((r) => r.text).join('');
    else if ('text' in o && o.text !== undefined) value = o.text;
    else if ('result' in o && o.result !== undefined) value = o.result;
    if (value instanceof Date) value = value.toISOString();
  }
  if (value === null || value === undefined || value === '') return null;
  if (json.includes(column) && typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      throw new Error(`The value in column "${column}" is not valid JSON.`);
    }
  }
  return value;
}

/**
 * Checks the `_info` sheet of an uploaded file. Returns an error message, or null when the file is usable.
 * The clinic slug is not checked on purpose: a clinic may be renamed or moved to a new project, and the data
 * is always attached to the clinic the admin is signed in to.
 */
export function checkInfo(info: Record<string, unknown> | null): string | null {
  if (!info || info.format !== BACKUP_FORMAT) return 'This file is not a clinic backup.';
  if (typeof info.version !== 'number' || info.version > BACKUP_VERSION) {
    return 'This backup was made by a newer version of the app. Update the app first.';
  }
  return null;
}
