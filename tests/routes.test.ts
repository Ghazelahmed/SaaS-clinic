// Guard tests for the API routes. Each request has no sign-in, a wrong secret, or a bad signature,
// so every route must refuse it before it touches the database.
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.CRON_SECRET = 'test-cron-secret-123456';
process.env.WHATSAPP_APP_SECRET = 'test-app-secret';

const base = 'http://localhost:3000';
const json = (path: string, method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

test('admin expenses refuse a request with no sign-in', async () => {
  const { GET, POST, DELETE } = await import('../app/api/admin/expenses/route');
  assert.equal((await GET(json('/api/admin/expenses?clinic=x', 'GET'))).status, 401);
  assert.equal((await POST(json('/api/admin/expenses', 'POST', { clinic: 'x' }))).status, 401);
  assert.equal((await DELETE(json('/api/admin/expenses', 'DELETE', { clinic: 'x', id: 'y' }))).status, 401);
});

test('activity log, cash drawer and password reset refuse a request with no sign-in', async () => {
  const activity = await import('../app/api/admin/activity/route');
  const cash = await import('../app/api/payments/cash/route');
  const reset = await import('../app/api/admin/staff/reset/route');
  assert.equal((await activity.GET(json('/api/admin/activity?clinic=x', 'GET'))).status, 401);
  assert.equal((await cash.GET(json('/api/payments/cash?clinic=x', 'GET'))).status, 401);
  assert.equal((await cash.POST(json('/api/payments/cash', 'POST', { clinic: 'x', counted: 5 }))).status, 401);
  assert.equal((await reset.POST(json('/api/admin/staff/reset', 'POST', { clinic: 'x', id: 'y' }))).status, 401);
});

test('admin dashboard and catalogue refuse a request with no sign-in', async () => {
  const dash = await import('../app/api/admin/dashboard/route');
  const cat = await import('../app/api/admin/catalogue/route');
  assert.equal((await dash.GET(json('/api/admin/dashboard?clinic=x', 'GET'))).status, 401);
  assert.equal((await cat.GET(json('/api/admin/catalogue?clinic=x', 'GET'))).status, 401);
});

test('reminder and daily-summary cron jobs refuse a wrong secret', async () => {
  const reminders = await import('../app/api/cron/reminders/route');
  const summary = await import('../app/api/cron/daily-summary/route');
  const wrong = { headers: { authorization: 'Bearer nope' } };
  assert.equal((await reminders.GET(new Request(base + '/api/cron/reminders', wrong))).status, 401);
  assert.equal((await summary.GET(new Request(base + '/api/cron/daily-summary', wrong))).status, 401);
  assert.equal((await summary.GET(new Request(base + '/api/cron/daily-summary'))).status, 401);
});

test('cron jobs say so when the secret is not configured', async () => {
  const secret = process.env.CRON_SECRET;
  delete process.env.CRON_SECRET;
  try {
    const summary = await import('../app/api/cron/daily-summary/route');
    assert.equal((await summary.GET(new Request(base + '/api/cron/daily-summary'))).status, 503);
  } finally {
    process.env.CRON_SECRET = secret;
  }
});

test('WhatsApp webhook refuses a payload without a valid signature', async () => {
  const hook = await import('../app/api/webhooks/whatsapp/route');
  const res = await hook.POST(json('/api/webhooks/whatsapp', 'POST', { entry: [] }, { 'x-hub-signature-256': 'sha256=bad' }));
  assert.equal(res.status, 401);
});
