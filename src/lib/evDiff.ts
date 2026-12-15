// [인당] 지출결의서 1-c — 같은 결의서의 두 판(이전·지금)에서 무엇이 바뀌었나(설계 4.5 「계정·금액·적요 표시」).
// 순수 함수: 화면(EvArchiveTab)과 테스트가 함께 쓴다. 줄은 번호(line_no)로 맞춘다.

export interface EvDiffLine {
  line_no: number; spend_date: string | null; vendor: string; description: string;
  debit_account: string; credit_account: string; supply: number; vat: number; total: number;
}
export interface EvDiffHeader { title: string; amount: number; tradeType: string; planDate: string | null; memo: string }

export interface EvFieldChange { field: string; label: string; before: string; after: string }
export type EvLineChange =
  | { kind: 'added'; lineNo: number; after: EvDiffLine }
  | { kind: 'removed'; lineNo: number; before: EvDiffLine }
  | { kind: 'changed'; lineNo: number; changes: EvFieldChange[] };

const HEADER_FIELDS: [keyof EvDiffHeader, string][] = [
  ['title', '제목'], ['amount', '합계'], ['tradeType', '거래유형'], ['planDate', '자금집행예정일'], ['memo', '비고'],
];
const LINE_FIELDS: [keyof EvDiffLine, string][] = [
  ['debit_account', '계정(차변)'], ['credit_account', '계정(대변)'], ['description', '지출내역'], ['vendor', '거래처'],
  ['spend_date', '지출일자'], ['supply', '공급가액'], ['vat', '부가세'], ['total', '합계'],
];

const show = (v: unknown) => (typeof v === 'number' ? Math.round(v).toLocaleString('ko-KR') : String(v ?? ''));

function fieldChanges<T>(a: T, b: T, fields: [keyof T, string][]): EvFieldChange[] {
  const out: EvFieldChange[] = [];
  for (const [f, label] of fields) {
    const x = a[f] ?? '';
    const y = b[f] ?? '';
    if (x !== y) out.push({ field: String(f), label, before: show(x), after: show(y) });
  }
  return out;
}

export function evDiffHeader(before: EvDiffHeader, after: EvDiffHeader): EvFieldChange[] {
  return fieldChanges(before, after, HEADER_FIELDS);
}

export function evDiffLines(before: EvDiffLine[], after: EvDiffLine[]): EvLineChange[] {
  const a = new Map(before.map((l) => [l.line_no, l]));
  const b = new Map(after.map((l) => [l.line_no, l]));
  const nos = [...new Set([...a.keys(), ...b.keys()])].sort((x, y) => x - y);
  const out: EvLineChange[] = [];
  for (const n of nos) {
    const x = a.get(n);
    const y = b.get(n);
    if (x && !y) out.push({ kind: 'removed', lineNo: n, before: x });
    else if (!x && y) out.push({ kind: 'added', lineNo: n, after: y });
    else if (x && y) {
      const ch = fieldChanges(x, y, LINE_FIELDS);
      if (ch.length) out.push({ kind: 'changed', lineNo: n, changes: ch });
    }
  }
  return out;
}

/** 한 줄 요약 — 「계정 2줄 · 금액 1줄 · 줄 추가 1」 */
export function evDiffSummary(header: EvFieldChange[], lines: EvLineChange[]): string {
  const parts: string[] = [];
  if (header.length) parts.push(`머리 ${header.map((h) => h.label).join('·')}`);
  const changed = lines.filter((l): l is Extract<EvLineChange, { kind: 'changed' }> => l.kind === 'changed');
  const acct = changed.filter((l) => l.changes.some((c) => c.field.endsWith('_account'))).length;
  const amt = changed.filter((l) => l.changes.some((c) => ['supply', 'vat', 'total'].includes(c.field))).length;
  const desc = changed.filter((l) => l.changes.some((c) => ['description', 'vendor', 'spend_date'].includes(c.field))).length;
  if (acct) parts.push(`계정 ${acct}줄`);
  if (amt) parts.push(`금액 ${amt}줄`);
  if (desc) parts.push(`적요 ${desc}줄`);
  const add = lines.filter((l) => l.kind === 'added').length;
  const del = lines.filter((l) => l.kind === 'removed').length;
  if (add) parts.push(`줄 추가 ${add}`);
  if (del) parts.push(`줄 삭제 ${del}`);
  return parts.length ? parts.join(' · ') : '바뀐 것 없음';
}
