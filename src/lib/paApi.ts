// 결산지원 방 — 서버(0242). 표 · 저장소 권한은 RLS 가 정한다:
//   인덕 직원은 전부, 회사 담당자는 pa_access 로 연결된 방만 · 2단계 인증을 거친 세션만.
//   내부 메모(pa_request_note)는 회사 쪽에서 읽으면 빈 목록이 온다.
import { unzipSync, strFromU8 } from 'fflate';
import { supabase } from './supabase';
import { readWorkbook, sheetNames } from './xlsxRead';
import { paWtbRead, type PaWtbResult } from './paWtbRead';
import { paDsdRead, type PaDsdResult } from './paDsdRead';
import { paPkgRead, type PaPkgResult } from './paPkgRead';
import {
  paRequestMerge, paFileExt,
  type PaRequestRow, type PaStatus, type PaPeriod, type PaScope,
} from './paRequest';

const BUCKET = 'pa-room';

export interface PaRoom {
  key: string; entityId: string | null; name: string; fy: number; period: PaPeriod; scope: PaScope;
  cpaId: string | null; cpaName: string | null; status: '진행' | '닫힘'; createdAt: string;
  /** 회사 담당자 알림 메일 받는 주소(0246) — 비면 메일 안 감 */ notifyEmails: string[];
  /** 알림 메일 참조(0249) — 받는 사람이 있을 때만 */ notifyCc: string[];
}

export interface PaFile { id: string; requestId: string; path: string; name: string; size: number; byName: string | null; bySide: '인덕' | '회사' | null; byId: string | null; at: string;
  /** 패키지 파일 — 올릴 때 읽은 요약(paPkgRead) */ parsed?: PaPkgResult | null }
export interface PaMsg { id: string; requestId: string; body: string; byName: string | null; bySide: '인덕' | '회사' | null; at: string }
export interface PaRequest {
  id: string; roomKey: string; kind: 'req' | 'pkg'; no: number; category: string; content: string; reason: string; target: string;
  dueText: string; dueDate: string | null; status: PaStatus; statusAt: string | null; statusBy: string | null; closed: boolean;
  /** 인덕만 — 회사 쪽에서는 늘 빈 글. */
  memo: string;
  files: PaFile[]; msgs: PaMsg[];
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const roomOf = (r: any): PaRoom => ({
  key: r.key, entityId: r.entity_id, name: r.name, fy: r.fy, period: r.period, scope: r.scope,
  cpaId: r.cpa_id, cpaName: r.cpa_name, status: r.status, createdAt: r.created_at, notifyEmails: r.notify_emails ?? [], notifyCc: r.notify_cc ?? [],
});

export async function listPaRooms(): Promise<PaRoom[]> {
  const { data, error } = await supabase.from('pa_room').select('*').order('fy', { ascending: false }).order('name');
  if (error) throw error;
  return (data ?? []).map(roomOf);
}

/** 내가(회사 담당자) 연결된 방 열쇠 — 2단계 인증 전에도 보인다(인증부터 하라고 안내하려고). */
export async function myPaAccessKeys(): Promise<string[]> {
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) return [];
  const { data, error } = await supabase.from('pa_access').select('room_key').eq('user_id', u.user.id);
  if (error) return [];
  return (data ?? []).map((r) => r.room_key as string);
}

export interface PaRoomInput { key: string; entityId: string | null; name: string; fy: number; period: PaPeriod; scope: PaScope; cpaId: string | null; cpaName: string | null }

export async function createPaRoom(i: PaRoomInput): Promise<void> {
  const { error } = await supabase.from('pa_room').insert({
    key: i.key, entity_id: i.entityId, name: i.name, fy: i.fy, period: i.period, scope: i.scope, cpa_id: i.cpaId, cpa_name: i.cpaName,
  });
  if (error) {
    if (error.code === '23505') throw new Error('같은 열쇠나 같은 회사 · 연도 · 기간 · 별도/연결의 방이 이미 있습니다.');
    throw error;
  }
}

export async function updatePaRoom(key: string, patch: Partial<Pick<PaRoom, 'status' | 'name' | 'cpaId' | 'cpaName' | 'notifyEmails' | 'notifyCc'>>): Promise<void> {
  const row: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (patch.status) row.status = patch.status;
  if (patch.name) row.name = patch.name;
  if ('cpaId' in patch) row.cpa_id = patch.cpaId;
  if ('cpaName' in patch) row.cpa_name = patch.cpaName;
  if (patch.notifyEmails) row.notify_emails = patch.notifyEmails;
  if (patch.notifyCc) row.notify_cc = patch.notifyCc;
  const { error } = await supabase.from('pa_room').update(row).eq('key', key);
  if (error) throw error;
}

export async function listPaRequests(roomKey: string): Promise<PaRequest[]> {
  const [q, f, m, n] = await Promise.all([
    supabase.from('pa_request').select('*').eq('room_key', roomKey).order('no'),
    supabase.from('pa_request_file').select('*').eq('room_key', roomKey).order('at'),
    supabase.from('pa_request_msg').select('*').eq('room_key', roomKey).order('at'),
    supabase.from('pa_request_note').select('request_id, memo').eq('room_key', roomKey),
  ]);
  for (const r of [q, f, m]) if (r.error) throw r.error;
  const memo = new Map((n.data ?? []).map((x: any) => [x.request_id as string, x.memo as string]));
  const files = new Map<string, PaFile[]>();
  for (const x of (f.data as any[]) ?? []) {
    const l = files.get(x.request_id) ?? [];
    l.push({ id: x.id, requestId: x.request_id, path: x.path, name: x.name, size: Number(x.size) || 0, byName: x.by_name, bySide: x.by_side, byId: x.by_id, at: x.at, parsed: x.parsed ?? null });
    files.set(x.request_id, l);
  }
  const msgs = new Map<string, PaMsg[]>();
  for (const x of (m.data as any[]) ?? []) {
    const l = msgs.get(x.request_id) ?? [];
    l.push({ id: x.id, requestId: x.request_id, body: x.body, byName: x.by_name, bySide: x.by_side, at: x.at });
    msgs.set(x.request_id, l);
  }
  return ((q.data as any[]) ?? []).map((r) => ({
    id: r.id, roomKey: r.room_key, kind: r.kind ?? 'req', no: r.no, category: r.category, content: r.content, reason: r.reason, target: r.target,
    dueText: r.due_text, dueDate: r.due_date, status: r.status, statusAt: r.status_at, statusBy: r.status_by, closed: r.closed,
    memo: memo.get(r.id) ?? '', files: files.get(r.id) ?? [], msgs: msgs.get(r.id) ?? [],
  }));
}

const textCols = (r: PaRequestRow) => ({
  category: r.category, content: r.content, reason: r.reason, target: r.target, due_text: r.dueText, due_date: r.dueDate,
});

/**
 * 요청자료 엑셀을 반영한다 — No 가 열쇠. 있는 건은 문구 · 기한 · 내부 메모만 고치고(상태 · 파일 · 대화 그대로),
 * 새 No 는 넣고, 엑셀에서 빠진 No 는 닫는다.
 */
export async function importPaRequests(roomKey: string, rows: PaRequestRow[]): Promise<{ added: number; updated: number; closed: number; reopened: number }> {
  const { data: ex, error } = await supabase.from('pa_request').select('id, no, closed').eq('room_key', roomKey).eq('kind', 'req');
  if (error) throw error;
  const plan = paRequestMerge((ex ?? []).map((e: any) => ({ id: e.id, no: e.no, closed: e.closed })), rows);
  const now = new Date().toISOString();
  const notes: { request_id: string; room_key: string; memo: string; updated_at: string }[] = [];

  if (plan.inserts.length) {
    const { data, error: e } = await supabase.from('pa_request')
      .insert(plan.inserts.map((r) => ({ room_key: roomKey, no: r.no, ...textCols(r) }))).select('id, no');
    if (e) throw e;
    const memoByNo = new Map(plan.inserts.map((r) => [r.no, r.memo]));
    for (const d of (data as any[]) ?? []) notes.push({ request_id: d.id, room_key: roomKey, memo: memoByNo.get(d.no) ?? '', updated_at: now });
  }
  for (const u of plan.updates) {
    const patch: Record<string, unknown> = { ...textCols(u.row), updated_at: now };
    if (u.reopen) patch.closed = false;
    const { error: e } = await supabase.from('pa_request').update(patch).eq('id', u.id);
    if (e) throw e;
    notes.push({ request_id: u.id, room_key: roomKey, memo: u.row.memo, updated_at: now });
  }
  if (plan.closes.length) {
    const { error: e } = await supabase.from('pa_request').update({ closed: true, updated_at: now }).in('id', plan.closes);
    if (e) throw e;
  }
  if (notes.length) {
    const { error: e } = await supabase.from('pa_request_note').upsert(notes, { onConflict: 'request_id' });
    if (e) throw e;
  }
  return { added: plan.inserts.length, updated: plan.updates.length, closed: plan.closes.length, reopened: plan.updates.filter((u) => u.reopen).length };
}

/** 인덕 — 상태를 바꾼다(확인 · 보완요청 등). 보완요청이면 사유를 대화에 남긴다. */
export async function setPaStatus(id: string, status: PaStatus, byName: string, reason?: string): Promise<void> {
  if (reason?.trim()) await addPaMsg(id, `[보완요청] ${reason.trim()}`);
  const { error } = await supabase.from('pa_request')
    .update({ status, status_at: new Date().toISOString(), status_by: byName, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}

/** 인덕 — 건 하나 닫기 · 다시 열기. */
export async function setPaClosed(id: string, closed: boolean): Promise<void> {
  const { error } = await supabase.from('pa_request').update({ closed, updated_at: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}

/** 인덕 — 내부 메모 고치기. */
export async function savePaMemo(roomKey: string, requestId: string, memo: string): Promise<void> {
  const { error } = await supabase.from('pa_request_note')
    .upsert({ request_id: requestId, room_key: roomKey, memo, updated_at: new Date().toISOString() }, { onConflict: 'request_id' });
  if (error) throw error;
}

/** 회사 · 인덕 — 「해당 없음」 표시 / 거두기. */
export async function markPaNa(id: string, on: boolean): Promise<void> {
  const { error } = await supabase.rpc('pa_request_na', { p_id: id, p_on: on });
  if (error) throw error;
}

export async function addPaMsg(requestId: string, body: string): Promise<void> {
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('pa_request_msg').insert({ request_id: requestId, body: body.trim(), by_id: u.user?.id });
  if (error) throw error;
}

/** 파일당 상한 — 저장소 요금제(무료)의 파일당 한도와 같다. */
export const PA_MAX_FILE = 50 * 1024 * 1024;

export async function uploadPaFile(roomKey: string, requestId: string, file: File, parsed?: PaPkgResult | null): Promise<void> {
  if (file.size > PA_MAX_FILE) throw new Error(`「${file.name}」은 ${(file.size / 1048576).toFixed(1)}MB 라 올릴 수 없습니다(한 파일 50MB 까지). 나누거나 압축해 주세요.`);
  const path = `${roomKey}/requests/${requestId}/${crypto.randomUUID()}.${paFileExt(file.name)}`;
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false, contentType: file.type || undefined });
  if (upErr) throw new Error(`파일을 올리지 못했습니다: ${upErr.message}`);
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('pa_request_file').insert({ request_id: requestId, room_key: roomKey, path, name: file.name, size: file.size, by_id: u.user?.id, parsed: parsed ?? null });
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]);
    throw error;
  }
}

export async function deletePaFile(f: PaFile): Promise<void> {
  const { error } = await supabase.from('pa_request_file').delete().eq('id', f.id);
  if (error) throw error;
  await supabase.storage.from(BUCKET).remove([f.path]);
}

export async function downloadPaFile(f: PaFile): Promise<void> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(f.path, 120, { download: f.name });
  if (error || !data) throw new Error(`내려받지 못했습니다: ${error?.message ?? ''}`);
  window.location.href = data.signedUrl;
}

/** 회사가 올린 파일 전부를 요청 번호 · 패키지 폴더로 묶어 압축 한 개로 내려받는다(인덕 직원, 900_PBC 용). 받은 개수를 돌려준다. */
export async function downloadPaZip(room: PaRoom, onProgress?: (done: number, total: number) => void): Promise<number> {
  const { paZipEntries, paZipRoot } = await import('./paZip');
  const { zipSync } = await import('fflate');
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const root = paZipRoot(room, today);
  const entries = paZipEntries(await listPaRequests(room.key), root);
  if (entries.length === 0) return 0;
  const parts: Record<string, Uint8Array> = {};
  for (let i = 0; i < entries.length; i += 1) {
    onProgress?.(i, entries.length);
    const { data, error } = await supabase.storage.from(BUCKET).download(entries[i].path);
    if (error || !data) throw new Error(`「${entries[i].zipPath.split('/').pop()}」을 받지 못했습니다: ${error?.message ?? ''}`);
    parts[entries[i].zipPath] = new Uint8Array(await data.arrayBuffer());
  }
  onProgress?.(entries.length, entries.length);
  const zip = zipSync(parts, { level: 0 });
  const url = URL.createObjectURL(new Blob([zip as BlobPart], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url; a.download = `${root}.zip`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return entries.length;
}

// ── 회사 계정 연결 ─────────────────────────────────────────────────────────

export interface PaClientUser { id: string; name: string; email: string }

/** 연결할 수 있는 회사 담당자 계정(등급 client_user). */
export async function listClientUsers(): Promise<PaClientUser[]> {
  const { data, error } = await supabase.from('profiles').select('id, name, email').eq('role', 'client_user').order('name');
  if (error) throw error;
  return (data ?? []).map((r: any) => ({ id: r.id, name: r.name ?? '', email: r.email ?? '' }));
}

/** 회사 화면 미리보기 — 이 방에 연결된 회사 계정들이 보는 결산지원 방 · 1118 열쇠(직원 · 최고관리자만 읽힘).
 *  연결된 계정이 없으면 이 방 + 같은 회사 · 기간의 짝 방. */
export async function paPreviewKeys(roomKey: string, rooms: PaRoom[]): Promise<{ pa: string[]; k18: string[] }> {
  const users = await listPaAccess(roomKey);
  if (!users.length) {
    const me = rooms.find((r) => r.key === roomKey);
    return { pa: rooms.filter((r) => r.key === roomKey || (me && r.name === me.name && r.fy === me.fy && r.period === me.period)).map((r) => r.key), k18: [] };
  }
  const [{ data: a }, { data: b }] = await Promise.all([
    supabase.from('pa_access').select('room_key').in('user_id', users),
    supabase.from('ifrs18_access').select('client_key').in('user_id', users),
  ]);
  return {
    pa: Array.from(new Set([roomKey, ...((a ?? []) as { room_key: string }[]).map((x) => x.room_key)])),
    k18: Array.from(new Set(((b ?? []) as { client_key: string }[]).map((x) => x.client_key))),
  };
}

export async function listPaAccess(roomKey: string): Promise<string[]> {
  const { data, error } = await supabase.from('pa_access').select('user_id').eq('room_key', roomKey);
  if (error) throw error;
  return (data ?? []).map((r: any) => r.user_id);
}

/** 회사 계정 2단계 인증 초기화 — 인증 앱 등록과 로그인 세션을 지운다(비밀번호는 그대로). 인덕 쓰기 권한만(0252). */
export async function resetPaClientMfa(roomKey: string, userId: string): Promise<{ factors: number; sessions: number }> {
  const { data, error } = await supabase.rpc('pa_reset_client_mfa', { p_room: roomKey, p_user: userId });
  if (error) throw error;
  return data as { factors: number; sessions: number };
}

export interface PaMfaReset { userId: string; byName: string | null; at: string }
/** 이 방에서 한 초기화 기록 — 최신순. */
export async function listPaMfaResets(roomKey: string): Promise<PaMfaReset[]> {
  const { data, error } = await supabase.from('pa_mfa_reset_log').select('user_id, by_name, at').eq('room_key', roomKey).order('at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((x) => ({ userId: x.user_id, byName: x.by_name, at: x.at }));
}

export async function grantPaAccess(roomKey: string, userId: string): Promise<void> {
  const { error } = await supabase.from('pa_access').insert({ room_key: roomKey, user_id: userId });
  if (error && error.code !== '23505') throw error;
}

export async function revokePaAccess(roomKey: string, userId: string): Promise<void> {
  const { error } = await supabase.from('pa_access').delete().eq('room_key', roomKey).eq('user_id', userId);
  if (error) throw error;
}

/** 담당 회계사로 고를 사람 — 회계사 · 최고관리자. */
export async function listPaCpas(): Promise<{ id: string; name: string }[]> {
  const { data, error } = await supabase.from('profiles').select('id, name, role').in('role', ['superuser', 'accountant']).order('name');
  if (error) throw error;
  return (data ?? []).map((r: any) => ({ id: r.id, name: r.name ?? '' }));
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ── ② 진행 현황 — 판(정산표 · DSD)과 공지 (0243) ──────────────────────────

export type PaSnapKind = 'wtb' | 'dsd';
export interface PaSnapshot {
  id: string; roomKey: string; kind: PaSnapKind; path: string; name: string; size: number; memo: string;
  parsed: PaWtbResult | PaDsdResult; isPublic: boolean; byName: string | null; at: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function listPaSnapshots(roomKey: string): Promise<PaSnapshot[]> {
  const { data, error } = await supabase.from('pa_snapshot').select('*').eq('room_key', roomKey).order('at', { ascending: false });
  if (error) throw error;
  return ((data as any[]) ?? []).map((r) => ({
    id: r.id, roomKey: r.room_key, kind: r.kind, path: r.path, name: r.name, size: Number(r.size) || 0, memo: r.memo,
    parsed: r.parsed, isPublic: r.is_public, byName: r.by_name, at: r.at,
  }));
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** 파일을 브라우저에서 먼저 읽는다 — 읽지 못하면 올리지 않는다. */
export async function readPaSnapshotFile(kind: PaSnapKind, file: File): Promise<PaWtbResult | PaDsdResult> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (kind === 'wtb') {
    const r = paWtbRead(readWorkbook(bytes, (n) => ['cover', '검증', '공시목록', 'bs', 'is'].includes(n.replace(/\s+/g, '').toLowerCase())));
    if (!r.cover && !r.notes && !r.checks) throw new Error('정산표 엔진 파일이 아닌 것 같습니다 — Cover · 검증 · 공시목록 시트를 찾지 못했습니다.');
    return r;
  }
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) throw new Error('DSD 파일이 아닌 것 같습니다(ZIP 형식이 아닙니다).');
  const body = unzipSync(bytes, { filter: (f) => f.name === 'contents.xml' })['contents.xml'];
  if (!body) throw new Error('DSD 안에 본문(contents.xml)이 없습니다.');
  const r = paDsdRead(strFromU8(body));
  if (!r.notes.length) throw new Error('DSD 에서 주석을 찾지 못했습니다.');
  return r;
}

export async function uploadPaSnapshot(roomKey: string, kind: PaSnapKind, file: File, parsed: PaWtbResult | PaDsdResult, memo: string, isPublic: boolean): Promise<void> {
  if (file.size > PA_MAX_FILE) throw new Error('한 파일 50MB 까지 올릴 수 있습니다.');
  const path = `${roomKey}/snapshots/${crypto.randomUUID()}.${paFileExt(file.name)}`;
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, file, { upsert: false });
  if (upErr) throw new Error(`파일을 올리지 못했습니다: ${upErr.message}`);
  const { error } = await supabase.from('pa_snapshot').insert({ room_key: roomKey, kind, path, name: file.name, size: file.size, memo: memo.trim(), parsed, is_public: isPublic });
  if (error) { await supabase.storage.from(BUCKET).remove([path]); throw error; }
}

export async function setPaSnapshotPublic(id: string, isPublic: boolean): Promise<void> {
  const { error } = await supabase.from('pa_snapshot').update({ is_public: isPublic }).eq('id', id);
  if (error) throw error;
}

/** 판의 「자료 기준」(몇 월 자료까지) 적기 · 고치기 — 인덕만. 읽은 결과(parsed)에 함께 둔다. */
export async function setPaSnapshotAsOf(s: PaSnapshot, text: string): Promise<void> {
  const t = text.trim();
  const parsed = { ...(s.parsed as object) } as Record<string, unknown>;
  if (t) parsed.dataAsOf = t; else delete parsed.dataAsOf;
  const { data, error } = await supabase.from('pa_snapshot').update({ parsed }).eq('id', s.id).select('id');
  if (error) throw error;
  if (!data?.length) throw new Error('저장하지 못했습니다 — 이 판을 고칠 권한이 없습니다.');
}

/** 잘못 올린 판 — 인덕만 지운다. */
export async function deletePaSnapshot(s: PaSnapshot): Promise<void> {
  const { error } = await supabase.from('pa_snapshot').delete().eq('id', s.id);
  if (error) throw error;
  await supabase.storage.from(BUCKET).remove([s.path]);
}

export async function downloadPaSnapshot(s: PaSnapshot): Promise<void> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(s.path, 120, { download: s.name });
  if (error || !data) throw new Error(`내려받지 못했습니다: ${error?.message ?? ''}`);
  window.location.href = data.signedUrl;
}

export interface PaNotice { id: string; body: string; byName: string | null; at: string }

export async function listPaNotices(roomKey: string): Promise<PaNotice[]> {
  const { data, error } = await supabase.from('pa_notice').select('id, body, by_name, at').eq('room_key', roomKey).order('at', { ascending: false });
  if (error) throw error;
  return (data ?? []).map((r) => ({ id: r.id as string, body: r.body as string, byName: r.by_name as string | null, at: r.at as string }));
}

export async function addPaNotice(roomKey: string, body: string): Promise<void> {
  const { error } = await supabase.from('pa_notice').insert({ room_key: roomKey, body: body.trim() });
  if (error) throw error;
}

export async function deletePaNotice(id: string): Promise<void> {
  const { error } = await supabase.from('pa_notice').delete().eq('id', id);
  if (error) throw error;
}

// ── ③ 종속회사 연결 패키지 (0244) — 패키지 한 곳 = pa_request(kind 'pkg') 한 건 ─────────────

/** 패키지 칸에 회사를 더한다 — 이미 있는 이름(닫힌 것 포함)은 건너뛴다. */
export async function addPaPackages(roomKey: string, names: string[]): Promise<number> {
  const { data: ex, error } = await supabase.from('pa_request').select('no, content').eq('room_key', roomKey).eq('kind', 'pkg');
  if (error) throw error;
  const have = new Set((ex ?? []).map((e) => String(e.content).replace(/\s+/g, '')));
  let no = Math.max(0, ...(ex ?? []).map((e) => Number(e.no) || 0));
  const add = [...new Set(names.map((n) => n.trim()).filter(Boolean))].filter((n) => !have.has(n.replace(/\s+/g, '')));
  if (!add.length) return 0;
  const { error: e } = await supabase.from('pa_request').insert(add.map((n) => ({ room_key: roomKey, kind: 'pkg', no: (no += 1), category: '연결 패키지', content: n })));
  if (e) throw e;
  return add.length;
}

/** 패키지 엑셀이면 읽어서 요약을 돌려준다 — 엑셀이 아니거나 읽다 실패하면 null(파일은 그대로 올린다). */
export async function readPaPackage(file: File): Promise<PaPkgResult | null> {
  if (!/\.xlsx$/i.test(file.name)) return null;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const names = sheetNames(bytes);
    return paPkgRead(readWorkbook(bytes, (n) => ['cover', 'tb'].includes(n.replace(/\s+/g, '').toLowerCase())), names);
  } catch { return null; }
}

