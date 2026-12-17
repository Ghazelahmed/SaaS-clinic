import 'server-only';
import ExcelJS from 'exceljs';
import { db } from './supabase';
import {
  BACKUP_FORMAT, BACKUP_TABLES, BACKUP_VERSION, CLINIC_SHEET, INFO_SHEET, RESTORABLE_CLINIC_FIELDS,
  checkInfo, fromCell, toCell, type TableSpec,
} from './backup-format';

/** A problem with the file or the data it holds. Shown to the admin as-is. */
export class BackupError extends Error {}

const PAGE = 1000;
const CHUNK = 500;

type Row = Record<string, unknown>;

/** Reads every row of a table, a page at a time, so large clinics are not cut off at 1000 rows. */
async function fetchAll(table: string, key: string[], scope: (q: any) => any): Promise<Row[]> {
  const rows: Row[] = [];
  for (let from = 0; ; from += PAGE) {
    let q = scope(db().from(table).select('*'));
    for (const k of key) q = q.order(k, { ascending: true });
    const { data, error } = await q.range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not read ${table}: ${error.message}`);
    rows.push(...((data ?? []) as Row[]));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

async function clinicDepartmentIds(clinicId: string): Promise<string[]> {
  const { data, error } = await db().from('departments').select('id').eq('clinic_id', clinicId);
  if (error) throw error;
  return (data ?? []).map((r) => r.id as string);
}

function addSheet(wb: ExcelJS.Workbook, name: string, rows: Row[]) {
  const sheet = wb.addWorksheet(name);
  if (rows.length === 0) return;
  const columns = Object.keys(rows[0]);
  sheet.addRow(columns);
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  for (const r of rows) sheet.addRow(columns.map((c) => toCell(r[c])));
}

/** Reads one sheet into objects. The first row is the header. Blank rows are skipped. */
function readSheet(sheet: ExcelJS.Worksheet, json: string[] = []): Row[] {
  const header: string[] = [];
  const out: Row[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) {
      row.eachCell({ includeEmpty: false }, (cell, col) => { header[col - 1] = String(cell.value ?? '').trim(); });
      return;
    }
    const obj: Row = {};
    let any = false;
    header.forEach((name, i) => {
      if (!name) return;
      const value = fromCell(row.getCell(i + 1).value, name, json);
      if (value !== null) any = true;
      obj[name] = value;
    });
    if (any) out.push(obj);
  });
  return out;
}

/** Builds the Excel backup of one clinic: every table the app keeps, one sheet each. */
export async function buildBackup(clinicId: string): Promise<{ buffer: Buffer; filename: string; rows: number }> {
  const { data: clinic, error } = await db().from('clinics').select('*').eq('id', clinicId).single();
  if (error || !clinic) throw new BackupError('Clinic not found.');

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Clinic console';
  wb.created = new Date();
  const exportedAt = new Date().toISOString();

  const info = wb.addWorksheet(INFO_SHEET);
  info.addRows([
    ['format', BACKUP_FORMAT],
    ['version', BACKUP_VERSION],
    ['clinic_id', clinicId],
    ['clinic_slug', clinic.slug],
    ['clinic_name', clinic.name],
    ['exported_at', exportedAt],
  ]);

  addSheet(wb, CLINIC_SHEET, [clinic as Row]);
  let total = 1;

  const departmentIds = await clinicDepartmentIds(clinicId);
  for (const spec of BACKUP_TABLES) {
    let rows: Row[] = [];
    if (spec.scopedByDepartment) {
      if (departmentIds.length > 0) {
        rows = await fetchAll(spec.table, spec.key, (q) => q.in('department_id', departmentIds));
      }
    } else {
      rows = await fetchAll(spec.table, spec.key, (q) => q.eq('clinic_id', clinicId));
    }
    addSheet(wb, spec.table, rows);
    total += rows.length;
  }

  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  const day = exportedAt.slice(0, 10);
  return { buffer, filename: `clinic-backup-${clinic.slug}-${day}.xlsx`, rows: total };
}

export type RestoreReport = { clinic: boolean; tables: Record<string, number> };

/**
 * Adds and updates rows from a backup file into the clinic. Nothing is deleted.
 * Rows are matched by id. Login accounts (staff) are not restored: staff sign in again
 * after a restore. Tables run in order, so a failure stops the restore; rows that were
 * already written stay, and the admin can run the same file again safely.
 */
export async function restoreBackup(clinicId: string, data: ArrayBuffer): Promise<RestoreReport> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data);
  } catch {
    throw new BackupError('This file could not be opened. Use the Excel file made by the Backup button.');
  }

  const infoSheet = wb.getWorksheet(INFO_SHEET);
  // The info sheet is key/value pairs, one per row, so it is read cell by cell.
  const pairs: Record<string, unknown> | null = infoSheet ? {} : null;
  infoSheet?.eachRow((row) => {
    const key = row.getCell(1).value;
    if (typeof key === 'string' && pairs) pairs[key] = row.getCell(2).value;
  });
  const problem = checkInfo(pairs);
  if (problem) throw new BackupError(problem);

  const report: RestoreReport = { clinic: false, tables: {} };

  const clinicSheet = wb.getWorksheet(CLINIC_SHEET);
  const clinicRow = clinicSheet ? readSheet(clinicSheet, ['settings'])[0] : undefined;
  if (clinicRow) {
    const patch: Row = {};
    for (const f of RESTORABLE_CLINIC_FIELDS) if (f in clinicRow) patch[f] = clinicRow[f];
    if (Object.keys(patch).length > 0) {
      const { error } = await db().from('clinics').update(patch).eq('id', clinicId);
      if (error) throw new BackupError(`Could not restore the clinic details: ${error.message}`);
      report.clinic = true;
    }
  }

  for (const spec of BACKUP_TABLES) {
    const sheet = wb.getWorksheet(spec.table);
    if (!sheet) continue;
    const rows = readSheet(sheet, spec.json);
    if (rows.length === 0) continue;
    await checkNoForeignRows(spec, rows, clinicId);
    const prepared = rows.map((r) => prepare(spec, r, clinicId));
    for (let i = 0; i < prepared.length; i += CHUNK) {
      const chunk = prepared.slice(i, i + CHUNK);
      const { error } = await db().from(spec.table).upsert(chunk, { onConflict: spec.key.join(',') });
      if (error) throw new BackupError(`Restore stopped at ${spec.table}: ${error.message}. Rows before it were saved.`);
    }
    report.tables[spec.table] = prepared.length;
  }
  return report;
}

/** Points a row at this clinic and clears login references that may not exist here. */
function prepare(spec: TableSpec, row: Row, clinicId: string): Row {
  const out: Row = { ...row };
  if (!spec.scopedByDepartment) out.clinic_id = clinicId;
  for (const c of spec.userColumns ?? []) out[c] = null;
  return out;
}

/**
 * Stops the restore if a row in the file has the same id as a row that belongs to another clinic
 * in this database. Upserting it would silently move that clinic's data into this one.
 */
async function checkNoForeignRows(spec: TableSpec, rows: Row[], clinicId: string) {
  if (spec.scopedByDepartment || spec.key.join() !== 'id') return;
  const ids = rows.map((r) => String(r.id)).filter(Boolean);
  for (let i = 0; i < ids.length; i += CHUNK) {
    const { data, error } = await db()
      .from(spec.table).select('id').in('id', ids.slice(i, i + CHUNK)).neq('clinic_id', clinicId).limit(1);
    if (error) throw new BackupError(`Could not check ${spec.table}: ${error.message}`);
    if (data && data.length > 0) {
      throw new BackupError(`Restore stopped: some ${spec.table} in this file belong to a different clinic in this database. Nothing from that table was changed.`);
    }
  }
}
