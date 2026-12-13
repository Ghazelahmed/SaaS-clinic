// Minimal RFC 5545 calendar file for the "Add to calendar" button.

function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function utcStamp(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

export function buildIcs(args: {
  uid: string;
  startsAt: string;
  endsAt: string;
  summary: string;
  location?: string;
  description?: string;
  alarmText?: string;
}): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Clinic SaaS//Booking//EN',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${args.uid}@clinic-saas`,
    `DTSTAMP:${utcStamp(new Date().toISOString())}`,
    `DTSTART:${utcStamp(args.startsAt)}`,
    `DTEND:${utcStamp(args.endsAt)}`,
    `SUMMARY:${escapeText(args.summary)}`,
    args.location ? `LOCATION:${escapeText(args.location)}` : '',
    args.description ? `DESCRIPTION:${escapeText(args.description)}` : '',
    'BEGIN:VALARM',
    'TRIGGER:-PT60M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${escapeText(args.alarmText ?? 'Appointment in 1 hour')}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ].filter(Boolean);
  return lines.join('\r\n') + '\r\n';
}
