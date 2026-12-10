// 직원 급여계좌 — 최고관리자 전용 (마이그 0231).
//
// 표(staff_payroll_account)는 직접 읽고 쓸 수 없다. 아래 RPC 만 통한다.
//  · 목록은 끝 4자리만 온다.
//  · 전체 번호는 revealPayrollAccount 로 한 건씩 — 2차 인증(aal2) 세션에서만 풀리고 접속기록에 남는다.
//  · 받은 전체 번호는 화면 상태에만 잠깐 두고, 저장소·로그·콘솔에 남기지 않는다.
import { supabase } from './supabase';

export interface PayrollAccount {
  id: string;
  staffName: string;
  profileId: string | null;
  bank: string;
  last4: string;
  holder: string;
  memo: string;
  leftAt: string | null;
  updatedAt: string;
  updatedByName: string;
}

export interface PayrollAccountInput {
  id: string | null;
  staffName: string;
  profileId: string | null;
  bank: string;
  /** 비우면(수정 때) 번호는 그대로 둔다. */
  account: string;
  holder: string;
  memo: string;
  leftAt: string | null;
}

interface Row {
  id: string; staff_name: string; profile_id: string | null; bank: string; account_last4: string;
  holder: string | null; memo: string | null; left_at: string | null; updated_at: string; updated_by_name: string | null;
}

export async function listPayrollAccounts(): Promise<PayrollAccount[]> {
  const { data, error } = await supabase.rpc('payroll_account_list');
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map((r) => ({
    id: r.id, staffName: r.staff_name, profileId: r.profile_id, bank: r.bank, last4: r.account_last4,
    holder: r.holder ?? '', memo: r.memo ?? '', leftAt: r.left_at, updatedAt: r.updated_at,
    updatedByName: r.updated_by_name ?? '',
  }));
}

export async function savePayrollAccount(v: PayrollAccountInput): Promise<string> {
  const { data, error } = await supabase.rpc('payroll_account_save', {
    p_id: v.id, p_staff_name: v.staffName, p_profile_id: v.profileId, p_bank: v.bank,
    p_account: v.account.trim() || null, p_holder: v.holder, p_memo: v.memo, p_left_at: v.leftAt || null,
  });
  if (error) throw new Error(error.message);
  return data as string;
}

export async function revealPayrollAccount(id: string, reason?: string): Promise<string> {
  const { data, error } = await supabase.rpc('payroll_account_reveal', { p_id: id, p_reason: reason ?? null });
  if (error) throw new Error(error.message);
  return (data as string) ?? '';
}

export async function deletePayrollAccount(id: string, reason: string): Promise<void> {
  const { error } = await supabase.rpc('payroll_account_delete', { p_id: id, p_reason: reason });
  if (error) throw new Error(error.message);
}

/** 화면 표시용 — 「국민 ****1234」. */
export const maskedAccount = (a: Pick<PayrollAccount, 'bank' | 'last4'>) => `${a.bank} ****${a.last4}`;

/** 자주 쓰는 은행 — 입력 칸의 고르기 목록. 목록에 없는 은행도 그대로 적을 수 있다. */
export const BANKS = [
  '국민', '신한', '우리', '하나', '농협', '기업', '카카오뱅크', '토스뱅크', '케이뱅크',
  'SC제일', '씨티', '수협', '우체국', '새마을금고', '신협', '산업', '부산', '대구', '경남', '광주', '전북', '제주',
];
