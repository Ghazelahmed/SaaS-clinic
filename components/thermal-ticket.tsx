'use client';

import type { Priority } from '@/lib/priority';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useI18n } from './i18n-provider';

export interface TicketPrint {
  id: string;
  queue_code: string;
  patient_name: string;
  priority: Priority;
  estimated_wait_minutes: number | null;
  peopleAhead: number;
  clinicName: string;
  departmentName: string;
  doctorName: string | null;
  created_at?: string;
}

/** 80mm receipt. Rendered in a modal; the print rules in globals.css show only this block. */
export default function ThermalTicket({ ticket, trackingBase, printing }: { ticket: TicketPrint; trackingBase: string; printing?: { headerText: string; paperWidth: 58 | 80 } }) {
  const { t, intlTag, dir } = useI18n();
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    QRCode.toDataURL(`${trackingBase}/track/${ticket.id}`, { margin: 0, width: 120 })
      .then(setQr)
      .catch(() => setQr(null));
  }, [ticket.id, trackingBase]);

  const printedAt = new Date(ticket.created_at ?? Date.now()).toLocaleString(intlTag, {
    hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', numberingSystem: 'latn',
  } as Intl.DateTimeFormatOptions);

  return (
    <div dir={dir} className="thermal-print p-3 text-[12px] leading-snug" style={{ width: `${printing?.paperWidth ?? 80}mm` }}>
      {printing?.headerText && <p className="text-center text-[11px] uppercase">{printing.headerText}</p>}
      <p className="text-center text-sm font-bold">{ticket.clinicName}</p>
      <p className="text-center text-[11px]">{ticket.departmentName}</p>
      <hr className="my-2 border-dashed border-black" />
      <p className="text-center text-[11px] uppercase">{t('ticket.queueNumber')}</p>
      <p dir="ltr" className="text-center text-5xl font-black tabular-nums">{ticket.queue_code}</p>
      {ticket.priority === 'urgent' && <p className="text-center font-bold">{t('ticket.urgent')}</p>}
      {ticket.priority === 'medium' && <p className="text-center font-bold">{t('pri.medium')}</p>}
      <hr className="my-2 border-dashed border-black" />
      <p><b>{t('ticket.patient')}:</b> {ticket.patient_name}</p>
      <p><b>{t('ticket.doctor')}:</b> {ticket.doctorName ?? t('ticket.nextAvailable')}</p>
      <p><b>{t('ticket.ahead')}:</b> <span className="tabular-nums">{ticket.peopleAhead}</span></p>
      <p><b>{t('ticket.wait')}:</b> <span className="tabular-nums">{t('ticket.min', { n: ticket.estimated_wait_minutes ?? 0 })}</span></p>
      <p className="text-[10px]">{t('ticket.issued', { time: printedAt })}</p>
      <div className="mt-3 flex flex-col items-center">
        {qr ? <img src={qr} alt={t('ticket.qrAlt')} width={120} height={120} /> : <div className="h-[120px] w-[120px] border border-black" />}
        <p className="mt-1 text-[10px]">{t('ticket.scan')}</p>
      </div>
      <p className="mt-3 text-center text-[10px]">{t('ticket.keep')}</p>
    </div>
  );
}
