// 대표님 텔레그램으로 알리는 일은 쏭비서 서버(TheEssay82/ssong 의 ssong-bot)가 맡는다(2026-12-13 분리).
// JAYTAX 는 그 서버의 POST /notify 를 부르기만 한다 — 약속은 ssong-bot/README.md 「JAYTAX와의 약속」.
//   헤더 x-ssong-notify = sha256(SSONG_DB_KEY) hex (DB 트리거 0204 가 붙이는 ssong_keys.key_hash 와 같은 값)
//   답은 글 한 단어: sent · duplicate · off · failed · bad
// 알림이 실패해도 결재 올리기는 실패시키지 않는다.
import { createHash } from 'node:crypto';

export type NotifyResult = 'sent' | 'duplicate' | 'off' | 'failed' | 'bad';
const RESULTS: readonly NotifyResult[] = ['sent', 'duplicate', 'off', 'failed', 'bad'];

export const notifyUrl = () => (process.env.SSONG_NOTIFY_URL ?? '').trim() || 'https://ssong-bot.vercel.app/notify';

export function notifyHash(key = process.env.SSONG_DB_KEY ?? ''): string {
  return createHash('sha256').update(key.trim()).digest('hex');
}

async function postNotify(body: Record<string, unknown>, timeoutMs: number): Promise<NotifyResult> {
  const key = (process.env.SSONG_DB_KEY ?? '').trim();
  if (!key) return 'off';
  try {
    const res = await fetch(notifyUrl(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-ssong-notify': notifyHash(key) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = (await res.text()).trim() as NotifyResult;
    if (RESULTS.includes(text)) return text;
    console.warn('ssong notify failed', res.status);
    return 'failed';
  } catch (e) {
    console.warn('ssong notify failed', e instanceof Error ? e.name : 'error');
    return 'failed';
  }
}

/** 결재가 올라갔다고 알린다. 같은 id 는 쏭비서 서버가 한 번만 보낸다. */
export function notifyRequest(requestKind: string, id: string, title: string, reason?: string | null): Promise<NotifyResult> {
  return postNotify({ kind: 'request', id, requestKind, title, reason: reason?.trim() || null }, 8000);
}

/** 아침 브리핑 — 쏭비서 서버가 JAYTAX 브리핑을 붙여 하루 한 번 보낸다. */
export function sendBriefing(worksSummary: string | null): Promise<NotifyResult> {
  return postNotify({ kind: 'briefing', works_summary: worksSummary }, 55000);
}
