// Supabase Edge Function: 결산지원 방 — 회사 담당자에게 알림 메일(0246, 2026-12-22).
//
// 부르는 쪽: notifications 트리거(pa_mail_notify) → pg_net. 머리 x-pa-mail = pa_mail_secret.token(DB 에서 읽어 맞춤).
// 본문 { roomKey, kind } 만 받는다 — 받는 주소(pa_room.notify_emails) · 방 이름은 여기서 DB 로 읽는다.
// 내용은 알림 종류 + 방 주소뿐(대표님 결정: 요청 항목 · 메모 글은 넣지 않는다).
// 보내는 계정: 인덕 네이버웍스 SMTP. Secrets: SMTP_USER(보내는 주소) · SMTP_PASS(웍스 앱 비밀번호) — 대표님이 대시보드에서.
//   선택: SMTP_HOST(기본 smtp.worksmobile.com) · SMTP_PORT(기본 465, SSL). SUPABASE_URL · SERVICE_ROLE_KEY 는 자동 주입.
// 비밀번호 · 토큰은 응답 · 로그에 넣지 않는다.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SMTPClient } from 'https://deno.land/x/denomailer@1.6.0/mod.ts';

const APP = 'https://www.jaytax.co.kr';
const LABEL: Record<string, string> = {
  pa_supplement: '보완 요청',
  pa_msg: '인덕회계법인 메모',
  pa_notice: '공지',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  const { data: sec } = await sb.from('pa_mail_secret').select('token').eq('id', 1).maybeSingle();
  const got = req.headers.get('x-pa-mail') ?? '';
  if (!sec?.token || got.length !== sec.token.length || got !== sec.token) return json({ error: 'unauthorized' }, 401);

  let body: { roomKey?: string; kind?: string };
  try { body = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const label = LABEL[body.kind ?? ''];
  if (!label || !body.roomKey || !/^[a-z0-9-]{2,60}$/.test(body.roomKey)) return json({ error: 'bad' }, 400);

  const { data: room } = await sb.from('pa_room').select('key, name, fy, period, scope, notify_emails').eq('key', body.roomKey).maybeSingle();
  if (!room) return json({ error: 'no room' }, 404);
  const to = ((room.notify_emails ?? []) as string[]).map((s) => s.trim()).filter(isEmail);
  if (to.length === 0) return json({ skipped: 'no recipients' });

  const user = Deno.env.get('SMTP_USER');
  const pass = Deno.env.get('SMTP_PASS');
  if (!user || !pass) return json({ error: 'smtp not configured' }, 500);

  const roomName = `${room.name} FY${room.fy} ${room.period} · ${room.scope}`;
  const url = `${APP}/pa_${room.key}`;
  const subject = `[인덕회계법인] 결산지원 방 — 새 ${label}이(가) 있습니다 (${room.name})`;
  const text = [
    `${roomName} 결산지원 방에 새 ${label}이(가) 있습니다.`,
    '',
    `아래 주소에서 로그인(2단계 인증) 후 확인해 주세요.`,
    url,
    '',
    '이 메일은 보내기 전용입니다. 문의는 결산지원 방 대화나 담당 회계사에게 해 주세요.',
    '인덕회계법인',
  ].join('\n');
  const html = `<div style="font-family:sans-serif;font-size:14px;line-height:1.6">
<p><b>${esc(roomName)}</b> 결산지원 방에 새 <b>${esc(label)}</b>이(가) 있습니다.</p>
<p>아래 주소에서 로그인(2단계 인증) 후 확인해 주세요.<br><a href="${esc(url)}">${esc(url)}</a></p>
<p style="color:#666;font-size:12px">이 메일은 보내기 전용입니다. 문의는 결산지원 방 대화나 담당 회계사에게 해 주세요.<br>인덕회계법인</p></div>`;

  const client = new SMTPClient({
    connection: {
      hostname: Deno.env.get('SMTP_HOST') || 'smtp.worksmobile.com',
      port: Number(Deno.env.get('SMTP_PORT') || 465),
      tls: true,
      auth: { username: user, password: pass },
    },
  });
  try {
    await client.send({ from: `인덕회계법인 결산지원 방 <${user}>`, to, subject, content: text, html });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('pa-mail send failed', body.roomKey, msg.replaceAll(pass, '***'));
    return json({ error: 'send failed' }, 502);
  } finally {
    try { await client.close(); } catch { /* 이미 닫힘 */ }
  }
  console.log('pa-mail sent', body.roomKey, body.kind, to.length);
  return json({ sent: to.length });
});
