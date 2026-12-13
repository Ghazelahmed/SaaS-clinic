import 'server-only';
import { NextResponse } from 'next/server';
import { BookingError } from './bookings';

const STATUS: Record<BookingError['code'], number> = {
  invalid: 400,
  not_found: 404,
  slot_taken: 409,
  slot_unavailable: 409,
  conflict: 409,
  expired: 410,
};

/** Converts thrown errors into JSON responses without leaking internals. */
export function handleError(err: unknown) {
  if (err instanceof BookingError) {
    return NextResponse.json({ error: err.code, message: err.message }, { status: STATUS[err.code] });
  }
  console.error('[api]', err);
  return NextResponse.json({ error: 'server_error', message: 'Something went wrong' }, { status: 500 });
}

export const noStore = { 'Cache-Control': 'no-store' } as const;
