// [인당] 지출결의서 보관함 — 읽기(마이그 0237, 설계 docs/지출결의서/설계.md).
// 쓰기는 서버 함수 ev-ingest 만 한다(수집 단추 → 올리기 열쇠). 화면은 읽기·첨부 열기만.
// 누가 무엇을 보는지는 서버 ev_can_see_member 가 정한다(정우철·정남지 = 전부, 회계사 = 자기 바구니, 그 밖 = 본인).
import { supabase } from './supabase';

export interface EvMember { id: string; team: string; name: string; basket: string | null; active: boolean; profile_id: string | null; key_issued_at: string | null }
export interface EvDocRow {
  id: string; member_id: string; wf_no: string; exjunpyo_no: string; title: string | null; amount: number;
  submitted_on: string | null; approved_at: string | null; latest_version: number; last_seen_at: string;
}
export interface EvHeaderJson { title: string; planDate: string | null; amount: number; memo: string; tradeType: string; card: string; dept: string; writer: string }
export interface EvApprovalJson { seq: number; kind: string; name: string; dept: string; status: string; at: string | null }
export interface EvLineRow {
  line_no: number; spend_date: string | null; vendor: string; description: string; inv_slip: string;
  supply: number; vat: number; adjust: number; total: number; debit_account: string; credit_account: string; project: string; account_info: string;
}
export interface EvVersion { id: string; version: number; header: EvHeaderJson; approval_log: EvApprovalJson[]; created_at: string; lines: EvLineRow[] }
export interface EvAttachRow { id: string; erp_file_id: string; file_name: string; mime: string | null; size: number | null; storage_path: string }
export interface EvRunRow { id: string; member_id: string; source: string; started_at: string; finished_at: string | null; status: string; n_new: number; n_changed: number; n_same: number; n_attach: number; error: string | null }

const num = (v: unknown) => Number(v) || 0;

export async function listEvMembers(): Promise<EvMember[]> {
  const { data, error } = await supabase.from('inbang_member').select('id, team, name, basket, active, profile_id, key_issued_at').order('team').order('name');
  if (error) throw new Error(error.message);
  return (data ?? []) as EvMember[];
}

/** 결재완료일(없으면 상신일) 기준 기간 안의 결의서. 서버가 볼 수 있는 사람 것만 준다. */
export async function listEvDocs(memberIds: string[], from: string, to: string): Promise<EvDocRow[]> {
  if (!memberIds.length) return [];
  const { data, error } = await supabase.from('ev_doc')
    .select('id, member_id, wf_no, exjunpyo_no, title, amount, submitted_on, approved_at, latest_version, last_seen_at')
    .in('member_id', memberIds)
    .gte('approved_at', `${from}T00:00:00+09:00`).lt('approved_at', `${to}T24:00:00+09:00`)
    .order('approved_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({ ...(r as unknown as EvDocRow), amount: num(r.amount) }));
}

export async function loadEvDoc(docId: string): Promise<{ versions: EvVersion[]; attachments: EvAttachRow[] }> {
  const [v, a] = await Promise.all([
    supabase.from('ev_doc_version').select('id, version, header, approval_log, created_at, ev_line(*)').eq('doc_id', docId).order('version', { ascending: false }),
    supabase.from('ev_attachment').select('id, erp_file_id, file_name, mime, size, storage_path').eq('doc_id', docId).order('erp_file_id'),
  ]);
  if (v.error) throw new Error(v.error.message);
  if (a.error) throw new Error(a.error.message);
  const versions = ((v.data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string, version: r.version as number, header: r.header as EvHeaderJson,
    approval_log: (r.approval_log ?? []) as EvApprovalJson[], created_at: r.created_at as string,
    lines: ((r.ev_line ?? []) as Record<string, unknown>[])
      .map((l) => ({ ...(l as unknown as EvLineRow), supply: num(l.supply), vat: num(l.vat), adjust: num(l.adjust), total: num(l.total) }))
      .sort((x, y) => x.line_no - y.line_no),
  }));
  return { versions, attachments: (a.data ?? []) as EvAttachRow[] };
}

export async function listEvRuns(memberId?: string, limit = 30): Promise<EvRunRow[]> {
  let q = supabase.from('ev_collect_run').select('*').order('started_at', { ascending: false }).limit(limit);
  if (memberId) q = q.eq('member_id', memberId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []) as EvRunRow[];
}

/** 첨부 원본 — 10분짜리 서명 주소. download 를 주면 그 이름으로 내려받는다. */
export async function evAttachUrl(path: string, download?: string): Promise<string> {
  const { data, error } = await supabase.storage.from('expense-evidence').createSignedUrl(path, 600, download ? { download } : undefined);
  if (error || !data) throw new Error(error?.message ?? '주소를 만들지 못했습니다');
  return data.signedUrl;
}

/** 본인 올리기 열쇠를 새로 만든다(마이그 0238). 돌려받은 열쇠는 이 화면에서만 쓰고 어디에도 남기지 않는다. 예전 단추는 바로 못 쓴다. */
export async function issueEvKey(): Promise<string> {
  const { data, error } = await supabase.rpc('ev_issue_key');
  if (error) throw new Error(error.message);
  return String(data);
}
