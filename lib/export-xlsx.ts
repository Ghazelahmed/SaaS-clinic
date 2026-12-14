import 'server-only';
import ExcelJS from 'exceljs';
import type { buildDashboard } from './dashboard';

type Dashboard = Awaited<ReturnType<typeof buildDashboard>>;

const money = (cents: number) => Number((cents / 100).toFixed(2));

/** A real Excel workbook: summary, visits, doctors and expenses for one date range. */
export async function dashboardXlsx(data: Dashboard): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Clinic console';
  wb.created = new Date();

  const summary = wb.addWorksheet('Summary');
  summary.columns = [{ header: 'Item', key: 'item', width: 30 }, { header: `Amount (${data.currency})`, key: 'amount', width: 20 }];
  const t = data.totals;
  summary.addRows([
    { item: 'Period', amount: `${data.range.from} to ${data.range.to}` },
    { item: 'Visits', amount: t.visits },
    { item: 'Expected', amount: money(t.expected_cents) },
    { item: 'Collected', amount: money(t.collected_cents) },
    { item: 'Outstanding', amount: money(t.outstanding_cents) },
    { item: 'Expenses', amount: money(t.expenses_cents) },
    { item: 'Net (collected minus expenses)', amount: money(t.net_cents) },
  ]);
  summary.getRow(1).font = { bold: true };

  const visits = wb.addWorksheet('Visits');
  visits.columns = [
    { header: 'Date', key: 'date', width: 12 }, { header: 'Time', key: 'time', width: 8 },
    { header: 'Patient', key: 'patient', width: 26 }, { header: 'Phone', key: 'phone', width: 16 },
    { header: 'Doctor', key: 'doctor', width: 22 }, { header: 'Department', key: 'department', width: 18 },
    { header: 'Service', key: 'service', width: 20 }, { header: 'Status', key: 'status', width: 12 },
    { header: 'Source', key: 'source', width: 10 }, { header: 'Currency', key: 'currency', width: 10 },
    { header: 'Price', key: 'price', width: 12 }, { header: 'Paid', key: 'paid', width: 12 },
    { header: 'Outstanding', key: 'outstanding', width: 12 },
  ];
  visits.getRow(1).font = { bold: true };
  for (const v of data.visits) {
    visits.addRow({
      date: v.date, time: new Date(v.starts_at).toISOString().slice(11, 16), patient: v.patient_name, phone: v.patient_phone ?? '',
      doctor: v.doctor, department: v.department, service: v.service, status: v.status, source: v.source, currency: v.currency,
      price: money(v.price_cents), paid: money(v.paid_cents), outstanding: money(v.outstanding_cents),
    });
  }

  const doctors = wb.addWorksheet('Doctors');
  doctors.columns = [
    { header: 'Doctor', key: 'name', width: 26 }, { header: 'Visits', key: 'visits', width: 10 },
    { header: 'Expected', key: 'expected', width: 14 }, { header: 'Collected', key: 'collected', width: 14 },
  ];
  doctors.getRow(1).font = { bold: true };
  for (const d of data.by_doctor) {
    doctors.addRow({ name: d.name, visits: d.visits, expected: money(d.expected_cents), collected: money(d.collected_cents) });
  }

  const expenses = wb.addWorksheet('Expenses');
  expenses.columns = [
    { header: 'Date', key: 'date', width: 12 }, { header: 'Category', key: 'category', width: 14 },
    { header: 'Amount', key: 'amount', width: 14 }, { header: 'Note', key: 'note', width: 40 },
  ];
  expenses.getRow(1).font = { bold: true };
  for (const e of data.expenses) {
    expenses.addRow({ date: e.expense_date, category: e.category, amount: money(e.amount_cents), note: e.note ?? '' });
  }

  return Buffer.from(await wb.xlsx.writeBuffer());
}
