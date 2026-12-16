import 'server-only';
import { db } from './supabase';

/** How many of the newest visits the ledger reads. Keeps the page fast for large clinics. */
const LEDGER_VISIT_LIMIT = 3000;

export interface LedgerVisit {
  id: string;
  starts_at: string;
  doctor: string;
  department: string;
  service: string;
  status: string;
  /** Price after discount. */
  owed_cents: number;
  paid_cents: number;
  /** owed minus paid. Negative means the clinic owes the patient. */
  balance_cents: number;
  /** Other doctors in the same department who saw this patient. */
  other_doctors: string[];
}

export interface LedgerPatient {
  phone: string;
  name: string;
  visits: number;
  owed_cents: number;
  paid_cents: number;
  /** Positive: the patient owes the clinic. Negative: the clinic owes the patient. */
  balance_cents: number;
  history: LedgerVisit[];
}

/**
 * Groups visits by patient phone and works out what each patient has paid and still owes.
 * Canceled visits are left out. Refunds are negative payments, so they are already counted.
 * Admin-only data: the route using this must check the caller is an owner or admin.
 */
export async function buildPatientLedger(clinicId: string, onlyPhone?: string): Promise<LedgerPatient[]> {
  const base = db()
    .from('appointments')
    .select('id, doctor_id, service_id, patient_name, patient_phone, status, starts_at, discount_cents')
    .eq('clinic_id', clinicId)
    .neq('status', 'canceled')
    .order('starts_at', { ascending: false })
    .limit(LEDGER_VISIT_LIMIT);
  // A single patient's visits, for the patient's own balance view.
  const { data: apps, error: appErr } = await (onlyPhone ? base.eq('patient_phone', onlyPhone) : base);
  if (appErr) throw appErr;
  const visits = apps ?? [];

  const [doctorsRes, servicesRes, deptsRes, paymentsRes] = await Promise.all([
    db().from('doctors').select('id, full_name, department_id').eq('clinic_id', clinicId),
    db().from('services').select('id, name, department_id, price_cents').eq('clinic_id', clinicId),
    db().from('departments').select('id, name').eq('clinic_id', clinicId),
    db().from('payments').select('appointment_id, amount_cents').eq('clinic_id', clinicId),
  ]);
  for (const r of [doctorsRes, servicesRes, deptsRes, paymentsRes]) if (r.error) throw r.error;

  const doctors = new Map((doctorsRes.data ?? []).map((d) => [d.id, d]));
  const services = new Map((servicesRes.data ?? []).map((s) => [s.id, s]));
  const depts = new Map((deptsRes.data ?? []).map((d) => [d.id, d.name]));

  const paid = new Map<string, number>();
  for (const p of paymentsRes.data ?? []) {
    paid.set(p.appointment_id, (paid.get(p.appointment_id) ?? 0) + p.amount_cents);
  }

  // Each patient's visits, built with their final owed and paid amounts.
  type VisitRow = (typeof visits)[number];
  const byPhone = new Map<string, { name: string; rows: VisitRow[] }>();
  for (const v of visits) {
    const entry = byPhone.get(v.patient_phone) ?? { name: v.patient_name, rows: [] as VisitRow[] };
    entry.rows.push(v);
    byPhone.set(v.patient_phone, entry);
  }

  const patients: LedgerPatient[] = [];
  for (const [phone, entry] of byPhone) {
    // Visits sorted oldest first so the history reads top to bottom in time order.
    const ordered = [...entry.rows].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    const history: LedgerVisit[] = ordered.map((v) => {
      const svc = services.get(v.service_id);
      const doc = doctors.get(v.doctor_id);
      const deptId = svc?.department_id ?? doc?.department_id ?? '';
      // Other doctors who saw this patient in the same department, on other visits.
      const others = new Set<string>();
      for (const o of ordered) {
        if (o.id === v.id || o.doctor_id === v.doctor_id) continue;
        const oSvc = services.get(o.service_id);
        const oDoc = doctors.get(o.doctor_id);
        const oDept = oSvc?.department_id ?? oDoc?.department_id ?? '';
        if (oDept === deptId && oDoc) others.add(oDoc.full_name);
      }
      // A no-show is not billed. Any payment made on it still counts as paid.
      const owed = v.status === 'no_show' ? 0 : Math.max(0, (svc?.price_cents ?? 0) - (v.discount_cents ?? 0));
      const paidCents = paid.get(v.id) ?? 0;
      return {
        id: v.id,
        starts_at: v.starts_at,
        doctor: doc?.full_name ?? '—',
        department: depts.get(deptId) ?? '—',
        service: svc?.name ?? '—',
        status: v.status,
        owed_cents: owed,
        paid_cents: paidCents,
        balance_cents: owed - paidCents,
        other_doctors: [...others].sort(),
      };
    });

    const owedTotal = history.reduce((s, h) => s + h.owed_cents, 0);
    const paidTotal = history.reduce((s, h) => s + h.paid_cents, 0);
    patients.push({
      phone,
      name: entry.name,
      visits: history.length,
      owed_cents: owedTotal,
      paid_cents: paidTotal,
      balance_cents: owedTotal - paidTotal,
      history: history.reverse(),
    });
  }

  // Patients who owe the most come first.
  return patients.sort((a, b) => b.balance_cents - a.balance_cents || a.name.localeCompare(b.name));
}
