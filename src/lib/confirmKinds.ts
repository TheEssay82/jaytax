// 조회처 구분·기본 담당자 — 서버 없이 쓰는 값만(조회서 파싱을 Node 에서 테스트하려고 confirmApi 에서 뗐다).

/** 조회처 구분 — 2025년 실데이터 기준 6종 */
export const ITEM_KINDS = ['은행', '보험', '보증기관', '증권', '여신전문', '비은행금융'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** 거래처담당자 기본값 — 대부분의 조회서가 수신자를 특정하지 않는다 */
export const DEFAULT_CONTACT = '금융거래조회서 담당자'; // 인덕 금융거래조회서 xlsm 과 같은 글자(사용자 2026-12-01, 전에는 '금융기관조회서담당자')

/**
 * 기본 회계연도 — 7~12월이면 올해, 1~6월이면 작년(감사 화면 공통 규칙, dsdNotes.defaultAuditFy 와 같음).
 * 조회서는 기말(12/31) 잔액을 묻는 것이라 12월에 그해 조회서를 등록한다 — 「올해 − 1」이던 때는 2026년 12월에 2025 가 떴다(사용자 2026-12-01).
 */
export const defaultFiscalYear = (today: Date = new Date()): number =>
  (today.getMonth() + 1 <= 6 ? today.getFullYear() - 1 : today.getFullYear());

/**
 * 조회방식 — 전자조회 · 우편(등기) · FAX(0214, 사용자 2026-12-01). is_electronic 은 method='전자' 와 같게 둔다.
 * 등기번호는 우편일 때만 요구한다 — FAX 조회(현대캐피탈 「Fax만 이용가능」)가 등기번호 없이는 발송 처리가 안 됐다.
 */
export const METHODS = ['전자', '우편', 'FAX'] as const;
export type ConfirmMethod = (typeof METHODS)[number];
export const METHOD_LABEL: Record<ConfirmMethod, string> = { 전자: '전자조회', 우편: '우편', FAX: 'FAX' };
/** 저장된 조회방식 — 없으면(옛 행) 전자 여부로 */
export const methodOf = (it: { method?: ConfirmMethod | null; isElectronic: boolean }): ConfirmMethod =>
  it.method ?? (it.isElectronic ? '전자' : '우편');
/** 「전자조회·우편·FAX조회·서면조회」 글자 → 조회방식. 모르면 null. */
export function methodFromText(s: string): ConfirmMethod | null {
  const t = (s ?? '').replace(/\s/g, '').toUpperCase();
  if (!t) return null;
  if (/^전자/.test(t)) return '전자';
  if (/^(FAX|팩스)/.test(t)) return 'FAX';
  if (/^(우편|서면|등기|실물)/.test(t)) return '우편';
  return null;
}
