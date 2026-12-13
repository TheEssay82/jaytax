import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkContract } from '../lib/tools.js';
import { secretFromHeaders } from '../lib/handler.js';
import { checkSecret } from '../lib/auth.js';
import { buildServer } from '../lib/tools.js';

test('매출유형 — 팀이 맞는 맨 아래 코드만 통과', () => {
  assert.deepEqual(checkContract({ team: '감사team', category_code: 'AUD.AUDIT' }), []);
  assert.match(checkContract({ team: 'taxteam', category_code: 'AUD.AUDIT' })[0], /감사team/);
  assert.match(checkContract({ team: '감사team', category_code: 'AUD.SVC' })[0], /코드가 없습니다/);
  assert.match(checkContract({ team: '감사team', category_code: 'AUD.SVC.FILING.ETC' })[0], /기타/);
  assert.match(checkContract({ team: '감사team', category_code: 'AUD.AUDIT', start_date: '2026-12-01', end_date: '2026-01-01' })[0], /앞입니다/);
});

test('비밀 — 헤더로만, 짧으면 전부 거절', () => {
  assert.equal(secretFromHeaders({ authorization: 'Bearer abc' }), 'abc');
  assert.equal(secretFromHeaders({ authorization: 'Bearerabc' }), 'abc');
  assert.equal(secretFromHeaders({ 'x-api-key': 'k' }), 'k');
  const prev = process.env.MCP_SECRET;
  process.env.MCP_SECRET = 'short';
  assert.equal(checkSecret('short'), false);
  process.env.MCP_SECRET = 'x'.repeat(40);
  assert.equal(checkSecret('x'.repeat(40)), true);
  assert.equal(checkSecret('y'.repeat(40)), false);
  process.env.MCP_SECRET = prev;
});

test('도구 — 고치기·지우기·취소·승인 도구가 없다', () => {
  const s = buildServer() as unknown as { _registeredTools: Record<string, unknown> };
  const names = Object.keys(s._registeredTools).sort();
  assert.deepEqual(names, [
    'about_jaytax', 'audit_watch', 'billing_watch', 'consult_history', 'daily_digest', 'engagement_status', 'fss_search', 'fss_updates',
    'get_doc_send_status', 'invoice_requests', 'list_contract_categories', 'list_my_requests', 'list_sales_contracts',
    'list_staff', 'revenue_summary', 'search_clients', 'search_contacts', 'send_morning_briefing', 'submit_doc_send', 'submit_invoice_request', 'submit_sales_contract',
  ]);
  // fss_updates 는 「금감원 새 자료(updates) 목록」 읽기 도구다(인계 문서가 정한 이름, readOnlyHint) — 이것만 예외.
  for (const n of names) if (n !== 'fss_updates') assert.doesNotMatch(n, /update|delete|cancel|approve|remove/);
  const tools = (s as unknown as { _registeredTools: Record<string, { annotations?: { readOnlyHint?: boolean } }> })._registeredTools;
  assert.equal(tools.fss_updates.annotations?.readOnlyHint, true);
  assert.equal(tools.fss_search.annotations?.readOnlyHint, true);
});

test('쏭비서 서버 알림 — /notify 로 약속대로 보낸다(결재·브리핑), 열쇠 없으면 off', async () => {
  const { notifyRequest, sendBriefing, notifyHash, notifyUrl } = await import('../lib/ssongBot.js');
  const { createHash } = await import('node:crypto');
  const realFetch = globalThis.fetch;
  const calls: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  let reply = 'sent';
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    return new Response(reply, { status: reply === 'Not found' ? 404 : 200 });
  }) as typeof fetch;
  try {
    delete process.env.SSONG_DB_KEY; delete process.env.SSONG_NOTIFY_URL;
    assert.equal(await notifyRequest('doc_send', 'r1', 'x'), 'off');
    assert.equal(calls.length, 0);

    process.env.SSONG_DB_KEY = 'test-key';
    assert.equal(notifyUrl(), 'https://ssong-bot.vercel.app/notify');
    assert.equal(notifyHash(), createHash('sha256').update('test-key').digest('hex'));
    assert.equal(await notifyRequest('sales_contract', 'r2', '명진 · 회계감사', ' 날인본 도착 '), 'sent');
    assert.equal(calls[0].url, 'https://ssong-bot.vercel.app/notify');
    assert.equal(calls[0].headers['x-ssong-notify'], notifyHash());
    assert.doesNotMatch(JSON.stringify(calls[0]), /test-key/);
    assert.deepEqual(calls[0].body, { kind: 'request', id: 'r2', requestKind: 'sales_contract', title: '명진 · 회계감사', reason: '날인본 도착' });

    reply = 'duplicate';
    assert.equal(await sendBriefing('• 메일 3'), 'duplicate');
    assert.deepEqual(calls[1].body, { kind: 'briefing', works_summary: '• 메일 3' });

    reply = 'Not found';
    assert.equal(await notifyRequest('doc_send', 'r3', 'x'), 'failed');
  } finally {
    globalThis.fetch = realFetch; delete process.env.SSONG_DB_KEY;
  }
});
