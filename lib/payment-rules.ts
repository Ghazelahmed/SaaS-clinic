/** What a visit still owes, in cents: price minus discount minus what has been paid, never below zero. */
export function owedCents(priceCents: number, discountCents: number, paidCents: number): number {
  return Math.max(0, priceCents - discountCents - paidCents);
}
