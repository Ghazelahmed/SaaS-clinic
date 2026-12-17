// Per-clinic display settings. Pure module: safe on server and client.
// Stored as jsonb on clinics.settings. Missing or invalid keys fall back to defaults.

export interface ClinicSettings {
  tv: {
    showDepartment: boolean;
    showDoctor: boolean;
    showRoom: boolean;
    showEstWait: boolean;
    showUrgentBadge: boolean;
    upNextRows: number; // 3 to 10 per department
    servingCards: number; // 0 to 4 extra cards beside the main one
    voiceDefault: boolean;
    footerText: string; // up to 200 characters
  };
  booking: {
    showPrices: boolean;
    showDuration: boolean;
    showDoctorRoom: boolean;
    showNotes: boolean;
    minLeadMinutes: number; // 0 to 1440
    maxDaysAhead: number; // 1 to 365
    calendarReminders: boolean; // patients may add their visit to their calendar with reminders
  };
  reception: {
    showPatientPhone: boolean;
    showEstWait: boolean;
    showQrOnTicket: boolean;
  };
  printing: {
    headerText: string; // printed above the clinic name on queue tickets, up to 60 characters
    paperWidth: 58 | 80; // roll width in millimetres
  };
}

export const DEFAULT_SETTINGS: ClinicSettings = {
  tv: {
    showDepartment: true,
    showDoctor: true,
    showRoom: true,
    showEstWait: true,
    showUrgentBadge: true,
    upNextRows: 5,
    servingCards: 3,
    voiceDefault: true,
    footerText: 'Please keep your queue number ready. Times shown are estimates and update automatically.',
  },
  booking: {
    showPrices: true,
    showDuration: true,
    showDoctorRoom: true,
    showNotes: true,
    minLeadMinutes: 30,
    maxDaysAhead: 60,
    calendarReminders: true,
  },
  reception: {
    showPatientPhone: true,
    showEstWait: true,
    showQrOnTicket: true,
  },
  printing: {
    headerText: '',
    paperWidth: 80,
  },
};

const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const int = (v: unknown, fallback: number, min: number, max: number) => {
  const n = typeof v === 'number' ? Math.round(v) : Number.NaN;
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};
const text = (v: unknown, fallback: string, max: number) =>
  typeof v === 'string' ? v.trim().slice(0, max) : fallback;

/** Merges untrusted input (from the database or the admin form) over the defaults. */
export function sanitizeSettings(input: unknown): ClinicSettings {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, Record<string, unknown>>;
  const tv = (src.tv ?? {}) as Record<string, unknown>;
  const booking = (src.booking ?? {}) as Record<string, unknown>;
  const reception = (src.reception ?? {}) as Record<string, unknown>;
  const printing = (src.printing ?? {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;

  return {
    tv: {
      showDepartment: bool(tv.showDepartment, d.tv.showDepartment),
      showDoctor: bool(tv.showDoctor, d.tv.showDoctor),
      showRoom: bool(tv.showRoom, d.tv.showRoom),
      showEstWait: bool(tv.showEstWait, d.tv.showEstWait),
      showUrgentBadge: bool(tv.showUrgentBadge, d.tv.showUrgentBadge),
      upNextRows: int(tv.upNextRows, d.tv.upNextRows, 3, 10),
      servingCards: int(tv.servingCards, d.tv.servingCards, 0, 4),
      voiceDefault: bool(tv.voiceDefault, d.tv.voiceDefault),
      footerText: text(tv.footerText, d.tv.footerText, 200),
    },
    booking: {
      showPrices: bool(booking.showPrices, d.booking.showPrices),
      showDuration: bool(booking.showDuration, d.booking.showDuration),
      showDoctorRoom: bool(booking.showDoctorRoom, d.booking.showDoctorRoom),
      showNotes: bool(booking.showNotes, d.booking.showNotes),
      minLeadMinutes: int(booking.minLeadMinutes, d.booking.minLeadMinutes, 0, 1440),
      maxDaysAhead: int(booking.maxDaysAhead, d.booking.maxDaysAhead, 1, 365),
      calendarReminders: bool(booking.calendarReminders, d.booking.calendarReminders),
    },
    reception: {
      showPatientPhone: bool(reception.showPatientPhone, d.reception.showPatientPhone),
      showEstWait: bool(reception.showEstWait, d.reception.showEstWait),
      showQrOnTicket: bool(reception.showQrOnTicket, d.reception.showQrOnTicket),
    },
    printing: {
      headerText: text(printing.headerText, d.printing.headerText, 60),
      paperWidth: printing.paperWidth === 58 || printing.paperWidth === '58' ? 58 : 80,
    },
  };
}

/** Applies a partial update from the admin form, then sanitizes the result. */
export function applySettingsPatch(current: unknown, patch: unknown): ClinicSettings {
  const base = sanitizeSettings(current);
  if (!patch || typeof patch !== 'object') return base;
  const p = patch as Record<string, Record<string, unknown>>;
  return sanitizeSettings({
    tv: { ...base.tv, ...(p.tv ?? {}) },
    booking: { ...base.booking, ...(p.booking ?? {}) },
    reception: { ...base.reception, ...(p.reception ?? {}) },
    printing: { ...base.printing, ...(p.printing ?? {}) },
  });
}
