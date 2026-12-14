/** Currencies a clinic can price its services in. One unit is used for the whole clinic. */
export const CURRENCIES = [
  { code: 'DZD', name: 'Algerian dinar' },
  { code: 'EUR', name: 'Euro' },
  { code: 'USD', name: 'US dollar' },
  { code: 'MAD', name: 'Moroccan dirham' },
  { code: 'TND', name: 'Tunisian dinar' },
  { code: 'EGP', name: 'Egyptian pound' },
  { code: 'GBP', name: 'Pound sterling' },
  { code: 'CAD', name: 'Canadian dollar' },
  { code: 'CHF', name: 'Swiss franc' },
  { code: 'SAR', name: 'Saudi riyal' },
  { code: 'AED', name: 'UAE dirham' },
  { code: 'TRY', name: 'Turkish lira' },
] as const;

export const DEFAULT_CURRENCY = 'DZD';

export function isCurrency(v: unknown): v is string {
  return typeof v === 'string' && CURRENCIES.some((c) => c.code === v);
}
