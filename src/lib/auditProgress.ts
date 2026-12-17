// 감사 진행 현황 — 계산(사용자 2026-12-06, 작년 엑셀 「회계감사」 시트). 순수 모듈 — 화면과 따로 시험한다.
//
// 규칙
//   · 필드일정은 📅 기말감사일정에서 — 중간 · 재고 · 기말 셋으로 묶고, 마지막 날이 지나면 완료
//   · 외감·상장은 심리요청이 주주총회 7일 전까지
//   · 다트공시만료일 = 주주총회 + 14일 (임의·PAPER 는 다트공시 없음)
//   · 감사보고서일을 비우면 심리완료일
//   · 단계: 필드 → 조서 마감 → 심리요청 → 심리완료 → 발행(인쇄 + 다트공시)
import { usesLobby, type AuditKind } from './auditKind';

export type ConfAr = '해당없음' | '요청' | '리스트수령' | '발송요청' | '수령완료';
export const CONF_AR: ConfAr[] = ['해당없음', '요청', '리스트수령', '발송요청', '수령완료'];

/** 금융기관조회서 진행상태(0240, 사용자 2026-12-17) — 전자조회와 실물(우편·FAX)을 따로 보낸다 */
export type ConfBank = '해당없음' | '요청완료' | '리스트수령' | '전자만발송완료' | '실물만발송완료' | '모두발송완료' | '수령완료';
export const CONF_BANK: ConfBank[] = ['해당없음', '요청완료', '리스트수령', '전자만발송완료', '실물만발송완료', '모두발송완료', '수령완료'];
const BANK_RANK: Record<ConfBank, number> = { 해당없음: -1, 요청완료: 0, 리스트수령: 1, 전자만발송완료: 2, 실물만발송완료: 2, 모두발송완료: 3, 수령완료: 4 };

/** 조회서 메뉴의 조회처 집계 — 전자 / 실물(우편·FAX) 나눠 센다 */
export interface BankTally { total: number; sent: number; recv: number; elec: number; elecSent: number; paper: number; paperSent: number; /** 조회서 메뉴 「등록완료」 */ listDone: boolean }

/**
 * 조회서 메뉴(조회처별 발송·회수)로 읽은 단계. 메뉴가 모르면 null.
 * 모두 회수 → 수령완료 · 모두 발송 → 모두발송완료 · 전자(실물)만 다 보냈고 나머지가 남음 → 전자만(실물만)발송완료 ·
 * 그 밖엔 조회서가 「등록완료」일 때만 리스트수령 — 「작성중」 조회처는 작년 것을 미리 옮겨 둔 초안이라 리스트를 받았다는 뜻이 아니다
 * (사용자 2026-12-17 「안내메일만 예약했는데 리스트수령으로 나온다」).
 */
export function bankStatusFrom(t: BankTally | null): ConfBank | null {
  if (!t || !t.total) return null;
  if (t.recv >= t.total) return '수령완료';
  if (t.sent >= t.total) return '모두발송완료';
  if (t.elec && t.elecSent >= t.elec) return '전자만발송완료';
  if (t.paper && t.paperSent >= t.paper) return '실물만발송완료';
  return t.listDone || t.sent > 0 ? '리스트수령' : null;
}

/**
 * 화면에 보일 금융기관 진행상태 — 사람이 고른 값과 조회서 메뉴 값 중 더 나아간 쪽.
 * 조회처가 등록돼 있으면 「해당없음」보다 메뉴가 앞선다. auto=true 면 메뉴에서 온 값.
 */
export function bankStatusOf(manual: ConfBank | null, t: BankTally | null): { value: ConfBank | null; auto: boolean } {
  const menu = bankStatusFrom(t);
  if (!menu) return { value: manual, auto: false };
  if (!manual || BANK_RANK[menu] > BANK_RANK[manual]) return { value: menu, auto: true };
  return { value: manual, auto: false };
}

/**
 * 담당 칸 고르기 후보(사용자 2026-12-07 「보고서 담당에 정우철밖에 안 된다」) — 감사팀 회계사 + 심리 쪽.
 * 목록에 없는 이름도 「직접 입력」으로 적을 수 있고, 한 번 적힌 이름은 화면이 후보에 더한다.
 */
export const AUDIT_PEOPLE = ['정우철', '조현규', '김준성', '윤영미'];
export const REVIEWERS = ['품질관리실', '자체리뷰', '추원식', '박태욱', '황민'];

/** audit_progress 한 줄(사람이 적는 것) */
export interface ProgressRec {
  reportOwner: string | null; reviewOwner: string | null;
  /** 금융기관조회서 · 채권채무조회서 안내담당(0228, 엑셀 「관리총괄」 L·M) */ bankGuide: string | null; arGuide: string | null;
  confAr: ConfAr | null;
  /** 금융기관조회서 진행상태 — 사람이 고른 값(0240). 화면은 bankStatusOf 로 조회서 메뉴와 합친다 */ confBank: ConfBank | null;
  /** 타처재고 · 변호사 — null 미정(처음) · true 해당없음 · false 해당 (0228) */
  invNa: boolean | null; invSent: number | null; invRecv: number | null;
  lawNa: boolean | null; lawSent: number | null; lawRecv: number | null;
  boardDate: string | null; agmDate: string | null; reviewReq: string | null; reviewDone: string | null;
  reportDate: string | null; printedOn: string | null; dartOn: string | null;
  na: string[];
  repLetter: '발송' | '수령완료' | null;
  printCopies: number | null; priorCopies: number | null; firmCopy: boolean;
  note: string | null;
  /** 감사계약서 날짜 — 경영자확인서 본문에 들어간다(0226) */ contractDate: string | null;
}
export const EMPTY_REC: ProgressRec = {
  reportOwner: null, reviewOwner: null, bankGuide: null, arGuide: null, confAr: null, confBank: null,
  invNa: null, invSent: null, invRecv: null, lawNa: null, lawSent: null, lawRecv: null,
  boardDate: null, agmDate: null, reviewReq: null, reviewDone: null, reportDate: null, printedOn: null, dartOn: null,
  na: [], repLetter: null, printCopies: null, priorCopies: null, firmCopy: true, note: null, contractDate: null,
};

/** 날짜 더하기(YYYY-MM-DD) */
export function addDays(d: string, n: number): string {
  const t = new Date(`${d}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

// ── 필드 ─────────────────────────────────────────────
export type FieldKey = '중간' | '재고' | '기말';
export interface FieldPart { key: FieldKey; from: string; to: string; done: boolean; started: boolean }

/** 기말감사일정 작업 이름 → 묶음. 「중간&재고」는 둘 다, 개별·별도·연결·기말·내부회계는 기말. 용역은 뺀다. */
export function fieldKeysOf(task: string): FieldKey[] {
  const t = task.replace(/\s/g, '');
  if (t === '용역') return [];
  const out: FieldKey[] = [];
  if (t.includes('중간')) out.push('중간');
  if (t.includes('재고')) out.push('재고');
  if (!out.length) out.push('기말');
  return out;
}

/** 일정 줄(작업 이름 · 배정한 날들) → 중간·재고·기말 기간과 완료 여부 */
export function fieldParts(items: { task: string; days: string[] }[], today: string): FieldPart[] {
  const by = new Map<FieldKey, string[]>();
  for (const it of items) for (const k of fieldKeysOf(it.task)) by.set(k, [...(by.get(k) ?? []), ...it.days]);
  const out: FieldPart[] = [];
  for (const key of ['중간', '재고', '기말'] as FieldKey[]) {
    const ds = [...new Set(by.get(key) ?? [])].sort();
    if (!ds.length) continue;
    const from = ds[0], to = ds[ds.length - 1];
    out.push({ key, from, to, done: to < today, started: from <= today });
  }
  return out;
}

// ── 보고서 날짜 ─────────────────────────────────────────
/** 다트공시 대상인가 — 외감·상장만, 「해당없음」으로 둔 건 빼고 */
export const dartApplies = (kind: AuditKind, na: string[]) => usesLobby(kind) && !na.includes('dart');
/** 다트공시만료일 = 주총 + 14 */
export const dartDue = (agm: string | null) => (agm ? addDays(agm, 14) : null);
/** 심리요청 기한 = 주총 − 7 (외감·상장만) */
export const reviewDue = (kind: AuditKind, agm: string | null) => (usesLobby(kind) && agm ? addDays(agm, -7) : null);
/** 감사보고서일 — 비우면 심리완료일 */
export const reportDateOf = (r: ProgressRec) => r.reportDate ?? r.reviewDone;

export type Warn = { key: string; text: string };
/** 빨강으로 보일 것 */
export function warningsOf(kind: AuditKind, r: ProgressRec, today: string): Warn[] {
  const out: Warn[] = [];
  const rd = reviewDue(kind, r.agmDate);
  if (rd && (r.reviewReq ? r.reviewReq > rd : today > rd)) out.push({ key: 'reviewReq', text: `심리요청은 주총 7일 전(${rd})까지` });
  const dd = dartDue(r.agmDate);
  if (dd && dartApplies(kind, r.na) && (r.dartOn ? r.dartOn > dd : today > dd)) out.push({ key: 'dartOn', text: `다트공시는 주총 + 14일(${dd})까지` });
  if (r.invNa === false && r.invSent != null && (r.invRecv ?? 0) < r.invSent) out.push({ key: 'inv', text: `타처재고 ${r.invSent - (r.invRecv ?? 0)}곳 미수령` });
  if (r.lawNa === false && r.lawSent != null && (r.lawRecv ?? 0) < r.lawSent) out.push({ key: 'law', text: `변호사 조회서 ${r.lawSent - (r.lawRecv ?? 0)}곳 미수령` });
  return out;
}

// ── 단계(그래프) ───────────────────────────────────────
export const STEPS = ['필드', '조서 마감', '심리요청', '심리완료', '발행'] as const;
export type StepNo = 0 | 1 | 2 | 3 | 4 | 5;   // 0 = 아직 필드 전

/**
 * 어디까지 왔나 — 이른 가장 높은 단계(날짜가 앞 단계를 건너뛰어 찍혀도 높은 쪽).
 * 발행 = 인쇄 + (다트공시 대상이면 다트공시까지).
 */
export function stepOf(x: { kind: AuditKind; rec: ProgressRec; field: FieldPart[]; papersClosed: boolean }): StepNo {
  const r = x.rec;
  if (r.printedOn && (!dartApplies(x.kind, r.na) || r.dartOn)) return 5;
  if (r.reviewDone) return 4;
  if (r.reviewReq) return 3;
  if (x.papersClosed) return 2;
  if (x.field.some((f) => f.started)) return 1;
  return 0;
}

/** 담당별 단계 수 — [이름, 단계 0~5 마다 회사 수] (회사 많은 순) */
export function countBy<T>(rows: T[], keyOf: (r: T) => string, stepOfRow: (r: T) => StepNo): [string, number[]][] {
  const m = new Map<string, number[]>();
  for (const r of rows) {
    const k = keyOf(r) || '(미지정)';
    const c = m.get(k) ?? [0, 0, 0, 0, 0, 0];
    c[stepOfRow(r)]++;
    m.set(k, c);
  }
  return [...m.entries()].sort((a, b) => b[1].reduce((s, v) => s + v, 0) - a[1].reduce((s, v) => s + v, 0) || a[0].localeCompare(b[0], 'ko'));
}
