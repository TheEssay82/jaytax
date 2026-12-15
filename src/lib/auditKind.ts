// 감사 구분 — 상장 · 외감 · 임의 · PEF · SPC (사용자 2026-12-06). 순수 모듈.
//
// 원본은 📅 기말감사일정의 회사 구분(audit_schedule_item.kind)이다. 거기 없으면 감사계약 비고의 「외감」/「임의」 글자로 본다.
// 마감 방식이 갈린다:
//   · 상장·외감 → 단계마다 Audit Lobby 에 올리고 「올림 완료」
//   · 임의·PEF·SPC → Audit Lobby 에 올리지 않는다. 기말감사가 끝난 뒤 IBCENTER 심리요청에 조서를 첨부(한 번, 3차에서)
// 사용자는 PEF·SPC 를 「PAPER」라고 부른다.

export type AuditKind = '상장' | '외감' | '임의' | 'PEF' | 'SPC';
export const AUDIT_KINDS: AuditKind[] = ['상장', '외감', '임의', 'PEF', 'SPC'];

/** Audit Lobby 에 올리는 회사인가 */
export const usesLobby = (k: AuditKind) => k === '상장' || k === '외감';

/** 화면 표기 — PEF·SPC 는 「PAPER(PEF)」처럼 */
export const kindLabel = (k: AuditKind) => (k === 'PEF' || k === 'SPC' ? `PAPER(${k})` : k);

/** 계약 비고 글자로 — 「임의」가 있으면 임의, 「코스닥」·「상장」이면 상장, 그 밖은 외감 */
export function kindFromNote(note: string | null | undefined): AuditKind | null {
  const s = (note ?? '').replace(/\s/g, '');
  if (!s) return null;
  if (s.includes('임의')) return '임의';
  if (/코스닥|코스피|상장/.test(s)) return '상장';
  if (s.includes('외감')) return '외감';
  return null;
}

/**
 * 한 회사의 구분 — 기말감사일정 줄(여러 개일 수 있음: 별도감사·재고실사 …)이 먼저, 없으면 계약 비고, 둘 다 없으면 외감.
 * 일정 줄끼리 다르면 「용역」은 빼고 첫 값.
 */
export function pickKind(scheduleKinds: string[], contractNotes: (string | null)[]): AuditKind {
  const fromSchedule = scheduleKinds.find((k): k is AuditKind => (AUDIT_KINDS as string[]).includes(k));
  if (fromSchedule) return fromSchedule;
  for (const n of contractNotes) { const k = kindFromNote(n); if (k) return k; }
  return '외감';
}

// ── 목록 거르기 묶음(사용자 2026-12-14) — 주석·DSD 관리 · 일반조서 관리가 같이 쓴다 ──
//   구분: 공시대상(상장+외감) / 임의감사 / PEF·SPC. 모르는 건(계약·일정 없음)은 외감처럼 공시대상으로.
//   담당: 계약 책임회계사. 「법인(지정)」은 지정, 넷 밖은 「기타」(있을 때만 보인다).
export type KindGroup = '공시' | '임의' | 'PAPER';
export const KIND_GROUPS: { key: KindGroup; label: string }[] = [
  { key: '공시', label: '공시대상(상장+외감)' }, { key: '임의', label: '임의감사' }, { key: 'PAPER', label: 'PEF·SPC' },
];
export const AUDIT_CPAS = ['정우철', '조현규', '김준성', '지정'] as const;
export const kindGroupOf = (k: string | null): KindGroup => (k === '임의' ? '임의' : k === 'PEF' || k === 'SPC' ? 'PAPER' : '공시');
export const cpaGroupOf = (c: string | null): string =>
  (!c ? '기타' : c === '법인(지정)' || c.includes('지정') ? '지정' : (AUDIT_CPAS as readonly string[]).includes(c) ? c : '기타');
