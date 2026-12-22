// Supabase Edge Function: 결산지원 방 — 회사 담당자 알림 메일, 대표님 결재 뒤에만(0248, 2026-12-22).
//
// 부르는 쪽: 쏭비서 결재함에서 대표님이 「결산지원 방 메일」 결재를 승인할 때 앱이 부른다(대표님 로그인 JWT).
//   본문 { requestId }. 결재가 '처리중'(ssong_claim 을 거친 것)이고 kind 'pa_mail' 일 때만 보낸다.
// 메일 내용 = 알림 건수 · 종류 + 방 주소뿐(요청 항목 · 메모 글은 넣지 않는다 — 대표님 결정).
// 보내는 계정: 인덕 네이버웍스 SMTP. Secrets: SMTP_USER(보내는 주소) · SMTP_PASS(웍스 앱 비밀번호) — 대표님이 대시보드에서.
//   선택: SMTP_HOST(기본 smtp.worksmobile.com) · SMTP_PORT(기본 465, SSL). SUPABASE_URL · ANON · SERVICE_ROLE 은 자동 주입.
// 비밀번호는 응답 · 로그에 넣지 않는다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
// denomailer 는 웍스에서 본문 단계 거절 뒤 close 에서 함수가 죽었다(2026-12-22) → nodemailer.
import nodemailer from 'npm:nodemailer@6.9.16';

const APP = 'https://www.jaytax.co.kr';
const LABEL: Record<string, string> = { pa_supplement: '보완 요청', pa_msg: '인덕회계법인 메모', pa_notice: '공지' };
const ORDER = ['pa_supplement', 'pa_msg', 'pa_notice'];
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const url = Deno.env.get('SUPABASE_URL')!;
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!jwt) return json({ error: '로그인이 필요합니다' }, 401);
  const sb = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
  const { data: u } = await sb.auth.getUser(jwt);
  if (!u?.user) return json({ error: '로그인이 필요합니다' }, 401);
  const { data: prof } = await sb.from('profiles').select('role').eq('id', u.user.id).maybeSingle();
  if (prof?.role !== 'superuser') return json({ error: '결재 권한이 없습니다' }, 403);

  let body: { requestId?: string };
  try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  if (!body.requestId) return json({ error: 'requestId 가 없습니다' }, 400);

  const { data: q } = await sb.from('ssong_requests').select('id, kind, status').eq('id', body.requestId).maybeSingle();
  if (!q || q.kind !== 'pa_mail') return json({ error: '결산지원 방 메일 결재가 아닙니다' }, 404);
  if (q.status !== '처리중') return json({ error: '승인 처리중인 결재가 아닙니다' }, 409);

  const { data: items } = await sb.from('pa_mail_item').select('id, emails, cc, room_key, kind, sent_at').eq('request_id', q.id);
  const open = (items ?? []).filter((i) => !i.sent_at);
  if (open.length === 0) return json({ error: '보낼 항목이 없습니다(이미 보냄)' }, 409);
  const to = Array.from(new Set(open.flatMap((i) => i.emails as string[]))).filter(isEmail);
  if (to.length === 0) return json({ error: '받는 주소가 없습니다' }, 400);
  const toLow = new Set(to.map((e) => e.toLowerCase()));
  const cc = Array.from(new Set(open.flatMap((i) => (i.cc as string[] | null) ?? []))).filter((e) => isEmail(e) && !toLow.has(e.toLowerCase()));
  const keys = Array.from(new Set(open.map((i) => i.room_key)));
  const { data: rooms } = await sb.from('pa_room').select('key, name, fy, period, scope').in('key', keys);

  const user = Deno.env.get('SMTP_USER');
  const pass = Deno.env.get('SMTP_PASS');
  if (!user || !pass) return json({ error: '메일 계정이 설정되지 않았습니다(SMTP_USER · SMTP_PASS)' }, 500);

  const counts = ORDER.map((k) => [k, open.filter((i) => i.kind === k).length] as const).filter(([, n]) => n > 0);
  const countText = counts.map(([k, n]) => `${LABEL[k]} ${n}건`).join(' · ');
  const names = Array.from(new Set((rooms ?? []).map((r) => r.name))).join(', ');
  const roomLines = (rooms ?? []).map((r) => ({ name: `${r.name} FY${r.fy} ${r.period} · ${r.scope}`, url: `${APP}/pa_${r.key}` }));
  const subject = `[인덕회계법인] 결산지원 방 — 새 알림 ${open.length}건 (${names})`;
  const text = [
    `결산지원 방에 새 알림 ${open.length}건이 있습니다 (${countText}).`,
    '',
    '아래 주소에서 로그인(2단계 인증) 후 확인해 주세요.',
    ...roomLines.map((r) => `· ${r.name}: ${r.url}`),
    '',
    '이 메일은 보내기 전용입니다. 문의는 결산지원 방 대화나 담당 회계사에게 해 주세요.',
    '인덕회계법인',
  ].join('\n');
  const html = `<div style="font-family:sans-serif;font-size:14px;line-height:1.6">
<p>결산지원 방에 새 알림 <b>${open.length}건</b>이 있습니다 (${esc(countText)}).</p>
<p>아래 주소에서 로그인(2단계 인증) 후 확인해 주세요.</p>
<ul>${roomLines.map((r) => `<li>${esc(r.name)}: <a href="${esc(r.url)}">${esc(r.url)}</a></li>`).join('')}</ul>
<p style="color:#666;font-size:12px">이 메일은 보내기 전용입니다. 문의는 결산지원 방 대화나 담당 회계사에게 해 주세요.<br>인덕회계법인</p></div>`;

  const transport = nodemailer.createTransport({
    host: Deno.env.get('SMTP_HOST') || 'smtp.worksmobile.com',
    port: Number(Deno.env.get('SMTP_PORT') || 465),
    secure: true,
    auth: { user: user.trim(), pass: pass.trim() },
  });
  try {
    await transport.sendMail({ from: { name: '인덕회계법인 결산지원 방', address: user.trim() }, to, ...(cc.length ? { cc } : {}), subject, text, html });
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).replaceAll(pass, '***');
    console.error('pa-mail send failed', q.id, msg);
    return json({ error: `메일을 보내지 못했습니다: ${msg.slice(0, 300)}` }, 502);
  } finally {
    try { transport.close(); } catch { /* 이미 닫힘 */ }
  }
  const ids = open.map((i) => i.id);
  await sb.from('pa_mail_item').update({ sent_at: new Date().toISOString() }).in('id', ids);
  console.log('pa-mail sent', q.id, to.length, cc.length, ids.length);
  return json({ sent: to.length, cc: cc.length, itemIds: ids });
});
