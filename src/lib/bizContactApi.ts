// 거래처담당자(외부 연락처) biz_contact 데이터 접근 + 기존 doc_contacts 1회성 이관. 거래처관리 2.0.0 step3.
import { supabase, assertWrote } from './supabase';
import { stripHonorific } from './honorific';
import { todayYmd } from './format';

export interface BizContact {
  id: string;
  entityId: string;
  placeId: string | null;
  contactName: string;
  honorific: string;
  position: string;
  /** 일반전화(회사·직통) */ phone: string;
  /** 휴대전화(0230) — 문서발송은 이 번호를 먼저 쓴다 */ mobile: string;
  fax: string;
  email: string;
  address: string;
  /** 우편번호(5자리) — 우체국 우편 업로드 양식(0155) */ zipCode: string;
  isPrimary: boolean;
  note: string;
  /** 유효한 담당자인가. false = 이직·퇴사 등으로 더 이상 쓰지 않는 연락처. */
  active: boolean;
  /** 더 이상 유효하지 않게 된 날. */
  leftAt: string | null;
  /** 사유 — 퇴사·이직·담당변경 등. */
  leftNote: string;
  createdAt?: string;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const toContact = (r: any): BizContact => ({
  id: r.id, entityId: r.entity_id, placeId: r.place_id, contactName: r.contact_name || '',
  honorific: r.honorific || '님', position: r.position || '', phone: r.phone || '', mobile: r.mobile || '', fax: r.fax || '', email: r.email || '',
  address: r.address || '', zipCode: r.zip_code || '', isPrimary: !!r.is_primary, note: r.note || '',
  active: r.active !== false, leftAt: r.left_at ?? null, leftNote: r.left_note || '',
  createdAt: r.created_at,
});
/* eslint-enable @typescript-eslint/no-explicit-any */

export async function listBizContacts(): Promise<BizContact[]> {
  const { data, error } = await supabase.from('biz_contact').select('*').order('contact_name');
  if (error) throw new Error(error.message);
  return (data as unknown[]).map(toContact);
}

export interface ContactInput {
  entityId: string; placeId?: string | null; contactName: string; honorific?: string; position?: string;
  phone?: string; mobile?: string; fax?: string; email?: string; address?: string; zipCode?: string; isPrimary?: boolean; note?: string;
  active?: boolean; leftAt?: string | null; leftNote?: string;
}
function toRow(c: Partial<ContactInput>): Record<string, unknown> {
  const r: Record<string, unknown> = {};
  const s = (k: string, v: unknown) => { if (v !== undefined) r[k] = v; };
  // 이름 끝의 「님」은 저장할 때 뗀다 — 화면이 호칭을 따로 붙이므로 그냥 두면 두 번 붙는다.
  // 2026-09-05 에 실제로 47건이 「공나영 대표님 님」으로 보이고 있었다.
  s('entity_id', c.entityId); s('place_id', c.placeId);   // null 도 값이다 — '전체(거래처 단위)'로 되돌릴 때 null 을 보내야 한다
  s('contact_name', c.contactName === undefined ? undefined : stripHonorific(c.contactName));
  s('honorific', c.honorific); s('position', c.position); s('phone', c.phone); s('mobile', c.mobile); s('fax', c.fax); s('email', c.email);
  s('address', c.address); s('is_primary', c.isPrimary); s('note', c.note);
  s('zip_code', c.zipCode === undefined ? undefined : (/^\d{5}$/.test(c.zipCode.trim()) ? c.zipCode.trim() : null));
  s('active', c.active); s('left_at', c.leftAt ?? undefined); s('left_note', c.leftNote);
  return r;
}

/**
 * 담당자를 접거나(이직·퇴사) 되살린다. **지우지 않는다** —
 * 지난 문서발송·세금계산서가 그 사람 앞으로 나간 기록이고, 나중에 되짚을 일이 생긴다.
 */
export async function setContactActive(
  id: string, active: boolean, opt: { leftAt?: string; leftNote?: string } = {},
): Promise<void> {
  const { data, error } = await supabase.from('biz_contact').update({
    active,
    left_at: active ? null : (opt.leftAt ?? todayYmd()),   // 퇴사일이 하루 앞당겨지지 않게
    left_note: active ? null : (opt.leftNote?.trim() || null),
  }).eq('id', id).select('id');
  if (error) throw new Error(error.message);
  assertWrote(data, '저장');
}
export async function createBizContact(input: ContactInput): Promise<string> {
  const { data: u } = await supabase.auth.getUser();
  const { data, error } = await supabase.from('biz_contact').insert({ ...toRow(input), created_by: u.user?.id ?? null }).select('id').single();
  if (error) throw new Error(error.message);
  return (data as { id: string }).id;
}
export async function updateBizContact(id: string, patch: Partial<ContactInput>): Promise<void> {
  const { data, error } = await supabase.from('biz_contact').update(toRow(patch)).eq('id', id).select('id');
  if (error) throw new Error(error.message);
  assertWrote(data, '저장');
}
export async function deleteBizContact(id: string): Promise<void> {
  const { data, error } = await supabase.from('biz_contact').delete().eq('id', id).select('id');
  if (error) throw new Error(error.message);
  assertWrote(data, '삭제');
}
