// 결산지원 방 ② 진행 현황 — 정산표 엔진(xlsx)에서 현황을 읽는 규칙(설계: docs/결산지원방/설계.md §4).
//
// 시트 이름과 머리글로 찾는다 — 셀 주소는 판마다 밀린다. 정산표 형식은 아직 바뀌는 중이라(v3 → v9 하룻밤)
// 읽는 규칙은 느슨하게: 모르는 시트 · 칸은 무시하고, 시트나 머리글이 없으면 그 묶음만 「읽지 못함」.
//
// ⚠️ 엔진 파일은 스크립트(openpyxl)가 수식만 적고 계산값은 비워 둔다. 엑셀에서 한 번 열어 저장해야
//    값이 생긴다. 값이 없는 칸은 null 로 두고 `uncached` 로 알린다 — 0 으로 읽으면 「검증 OK」로 속는다.
//    글자 칸(공시목록의 제목 · 담당 · 상태)은 계산값 없이도 읽힌다.
import type { SheetData, CellValue } from './xlsxRead';

export type PaPeriodKind = '온기' | '반기' | '분기';

export interface PaWtbCover { company: string; periodEnd: string | null; periodKind: PaPeriodKind | null; unit: string }
export interface PaCheckRow { no: string; item: string; value: number | null; ok: boolean | null; note: string }
export interface PaCheckGroup { title: string; rows: PaCheckRow[] }
export interface PaNoteRow {
  no: number; title: string; kind: string; part: string; induk: string; client: string; status: string;
  /** 이번 기간 — 'O' 대상 · '작성제외' · '' 모름 */ thisPeriod: string;
  remark: string;
}
export interface PaFs {
  totalAssets: number | null; totalLiabilities: number | null; totalEquity: number | null; operatingIncome: number | null; netIncome: number | null;
  /** 연결 — 순이익의 지배기업 소유주 · 비지배 귀속 */ ownersNetIncome?: number | null; nciNetIncome?: number | null;
}

export interface PaWtbResult {
  cover: PaWtbCover | null;
  checks: PaCheckGroup[] | null;
  notes: PaNoteRow[] | null;
  fs: PaFs | null;
  /** 계산값이 비어 있던 칸이 있었나 — 「엑셀에서 한 번 저장한 뒤 올려 주세요」. */
  uncached: boolean;
  /** 읽지 못한 묶음과 까닭. */
  unread: string[];
  /** 연결 정산표(BS 제목 「연결 재무상태표」) — 검증 · 공시목록이 원래 없다. */
  consolidated?: boolean;
  /** 자료 기준 — 「11월 말 시산표 반영」처럼 숫자가 몇 월 자료까지인지. Cover 의 「자료기준」 칸에서 읽거나, 인덕이 판을 올릴 때 · 나중에 적는다. */
  dataAsOf?: string;
}

const squash = (s: string) => s.replace(/\s+/g, '');
const txt = (v: CellValue | undefined) => (v?.text ?? (v?.num != null ? String(v.num) : '')).replace(/\s+/g, ' ').trim();
function colNum(c: string): number { let n = 0; for (const ch of c) n = n * 26 + ch.charCodeAt(0) - 64; return n; }

type Grid = Map<number, Map<number, CellValue>>;
function grid(s: SheetData): Grid {
  const g: Grid = new Map();
  for (const [a, v] of s.cells) {
    const m = /^([A-Z]+)(\d+)$/.exec(a);
    if (!m) continue;
    const r = Number(m[2]);
    if (!g.has(r)) g.set(r, new Map());
    g.get(r)!.set(colNum(m[1]), v);
  }
  return g;
}
const rowsOf = (g: Grid) => [...g.keys()].sort((a, b) => a - b);

/** 숫자 칸 — 수식인데 계산값이 없으면 null 이고 miss 에 표시한다. */
function numOf(v: CellValue | undefined, miss: { hit: boolean }): number | null {
  if (!v) return null;
  if (v.num != null) return v.num;
  if (v.formula != null && (v.text ?? '') === '') { miss.hit = true; return null; }
  const t = (v.text ?? '').replace(/,/g, '').trim();
  if (/^\(?-?\d+(\.\d+)?\)?$/.test(t)) return t.startsWith('(') ? -Number(t.replace(/[()]/g, '')) : Number(t);
  return null;
}

function serialToIso(n: number): string {
  return new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000).toISOString().slice(0, 10);
}

/** 머리글 줄 찾기 — want 의 이름이 모두 있는 첫 줄. 이름 → 열. */
function findHead(g: Grid, want: Record<string, RegExp>, need: string[]): { row: number; col: Record<string, number> } | null {
  for (const r of rowsOf(g).slice(0, 30)) {
    const col: Record<string, number> = {};
    for (const [c, v] of g.get(r)!) {
      const t = squash(txt(v));
      if (!t) continue;
      for (const [k, re] of Object.entries(want)) if (col[k] == null && re.test(t)) { col[k] = c; break; }
    }
    if (need.every((k) => col[k] != null)) return { row: r, col };
  }
  return null;
}

/** Cover 에서 이름표 오른쪽 첫 글자 칸 — 없으면 ''. */
function readCoverText(s: SheetData, label: RegExp): string {
  const g = grid(s);
  for (const r of rowsOf(g)) {
    const cells = [...g.get(r)!.entries()].sort((a, b) => a[0] - b[0]);
    const i = cells.findIndex(([, v]) => label.test(squash(txt(v))));
    if (i >= 0) return txt(cells.slice(i + 1).find(([, v]) => v.text != null || v.num != null)?.[1]);
  }
  return '';
}

function readCover(s: SheetData): PaWtbCover | null {
  const g = grid(s);
  const pick = (label: RegExp): CellValue | undefined => {
    for (const r of rowsOf(g)) {
      const cells = [...g.get(r)!.entries()].sort((a, b) => a[0] - b[0]);
      const i = cells.findIndex(([, v]) => label.test(squash(txt(v))));
      if (i >= 0) return cells.slice(i + 1).find(([, v]) => v.text != null || v.num != null)?.[1];
    }
    return undefined;
  };
  const company = txt(pick(/^회사명$/));
  if (!company) return null;
  const end = pick(/^당기말$/);
  let periodEnd: string | null = null;
  if (end?.num != null && end.num > 30000) periodEnd = serialToIso(end.num);
  else if (end?.text && /^\d{4}[-.]\d{1,2}[-.]\d{1,2}$/.test(end.text.trim())) periodEnd = end.text.trim().replace(/\./g, '-').replace(/-(\d)(?=-|$)/g, '-0$1');
  const pk = squash(txt(pick(/^기간구분$/)));
  const periodKind: PaPeriodKind | null = pk.includes('온기') || pk.includes('기말') ? '온기' : pk.includes('반기') ? '반기' : pk.includes('분기') ? '분기' : null;
  return { company, periodEnd, periodKind, unit: txt(pick(/^단위$/)) };
}

/**
 * 검증 시트 — 「No · 항목 · 값 · 결과 · 비고」. No 와 항목이 있는 줄이 검증 한 줄이고,
 * No 없이 항목 칸에만 글이 있고 값이 없는 줄은 구역 제목(「결산 작업 후 0이 되어야 하는 항목」 등)이다.
 * 결과가 비어 있으면(계산값 없음) 값으로 판정한다 — |값| < 0.5 이면 OK, 엔진의 수식과 같다.
 */
function readChecks(s: SheetData, miss: { hit: boolean }): PaCheckGroup[] | null {
  const g = grid(s);
  const h = findHead(g, { no: /^no\.?$/i, item: /^항목$/, value: /^값$/, result: /^결과$/, note: /^비고$/ }, ['item', 'value']);
  if (!h) return null;
  const groups: PaCheckGroup[] = [{ title: '항상 0 이어야 하는 것', rows: [] }];
  for (const r of rowsOf(g).filter((x) => x > h.row)) {
    const row = g.get(r)!;
    const no = h.col.no != null ? txt(row.get(h.col.no)) : '';
    const item = txt(row.get(h.col.item));
    if (!item) continue;
    const vCell = row.get(h.col.value);
    if (!no) {
      if (!vCell) groups.push({ title: item.replace(/\s*\(.*$/, ''), rows: [] });   // 구역 제목
      continue;                                                                    // 「확인 필요 건수」 같은 합계 줄은 건너뜀
    }
    const value = numOf(vCell, miss);
    const res = h.col.result != null ? squash(txt(row.get(h.col.result))) : '';
    const ok = res ? /^ok$/i.test(res) : value == null ? null : Math.abs(value) < 0.5;
    groups[groups.length - 1].rows.push({ no, item, value, ok, note: h.col.note != null ? txt(row.get(h.col.note)) : '' });
  }
  return groups.filter((x) => x.rows.length);
}

/** 공시목록 — 주석별 배정 · 진행. 「이번 기간」이 계산 전이면 Cover 의 기간구분으로 온기 · 반기 · 분기 칸을 본다. */
function readNotes(s: SheetData, period: PaPeriodKind | null): PaNoteRow[] | null {
  const g = grid(s);
  const h = findHead(g, {
    no: /^no\.?$/i, title: /^주석제목$|^제목$/, kind: /^유형$/, part: /^작성구분$/, induk: /^인덕담당$/, client: /^회사담당$/,
    status: /^상태$/, now: /^이번기간$/, 온기: /^온기$/, 반기: /^반기$/, 분기: /^분기$/, remark: /^비고$/,
  }, ['no', 'title']);
  if (!h) return null;
  const out: PaNoteRow[] = [];
  const at = (row: Map<number, CellValue>, k: string) => (h.col[k] != null ? txt(row.get(h.col[k])) : '');
  for (const r of rowsOf(g).filter((x) => x > h.row)) {
    const row = g.get(r)!;
    const noCell = row.get(h.col.no);
    const no = noCell?.num ?? (/^\d+$/.test(txt(noCell)) ? Number(txt(noCell)) : NaN);
    const title = at(row, 'title');
    if (!Number.isFinite(no) || !title) continue;
    let thisPeriod = at(row, 'now');
    if (!thisPeriod && period) thisPeriod = at(row, period);
    out.push({ no, title, kind: at(row, 'kind'), part: at(row, 'part'), induk: at(row, 'induk'), client: at(row, 'client'), status: at(row, 'status'), thisPeriod, remark: at(row, 'remark') });
  }
  return out;
}

/**
 * BS · IS 에서 당기 칸 범위 — 「과목」 머리 줄에서 「(당)」·「당기」가 든 열부터 「(전)」·「전기」 열 앞까지.
 * 별도 엔진은 당기 한 칸(F)이고, 연결 정산표는 두 칸이다 — BS 는 과목 칸(G) · 합계 칸(H), IS 는 3개월(G) · 누적(H).
 * 그래서 범위 안에서 값이 든 가장 오른쪽 칸을 읽는다(합계 · 누적).
 */
function currentCols(g: Grid): { from: number; to: number; headRow: number; headText: string } | null {
  for (const r of rowsOf(g).slice(0, 15)) {
    const row = g.get(r)!;
    const hasTitle = [...row.values()].some((v) => /^과목$/.test(squash(txt(v))));
    if (!hasTitle) continue;
    const cells = [...row.entries()].sort((a, b) => a[0] - b[0]);
    const i = cells.findIndex(([, v]) => /\(당\)|당\s*기/.test(`${v.text ?? ''} ${v.formula ?? ''}`));
    if (i < 0) continue;
    const from = cells[i][0];
    const prev = cells.slice(i + 1).find(([, v]) => /\(전\)|전\s*기/.test(`${v.text ?? ''} ${v.formula ?? ''}`));
    return { from, to: prev ? prev[0] - 1 : from, headRow: r, headText: txt(cells[i][1]) };
  }
  return null;
}

/** 과목 이름 — 띄어쓰기 · 앞 번호(Ⅰ. 1.)를 뗀다. */
const label = (v: CellValue | undefined) => squash(txt(v)).replace(/^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ\dIVX]+[.)]/, '');

function readFsLines(s: SheetData, labels: Record<string, RegExp>, miss: { hit: boolean }): { values: Record<string, number | null>; headText: string } | null {
  const g = grid(s);
  const cur = currentCols(g);
  if (!cur) return null;
  const at = (row: Map<number, CellValue>) => {
    const local = { hit: false };
    for (let c = cur.to; c >= cur.from; c -= 1) {
      const n = numOf(row.get(c), local);
      if (n != null) return n;
    }
    if (local.hit) miss.hit = true;
    return null;
  };
  const out: Record<string, number | null> = {};
  let attrib = false;   // 「…순이익(손실)의 귀속」 다음 줄들 — 지배 · 비지배
  for (const r of rowsOf(g).filter((x) => x > cur.headRow)) {
    const row = g.get(r)!;
    for (const v of row.values()) {
      const t = label(v);
      if (!t) continue;
      for (const [k, re] of Object.entries(labels)) if (!(k in out) && re.test(t)) out[k] = at(row);
      if (/순(이익|손실|손익).*귀속/.test(t)) attrib = true;
      else if (attrib && /^지배기업(의)?소유(주|자)지분$/.test(t) && !('owners' in out)) out.owners = at(row);
      else if (attrib && /^비지배(주주)?지분$/.test(t) && !('nci' in out)) { out.nci = at(row); attrib = false; }
    }
  }
  return { values: out, headText: cur.headText };
}

/** Cover 가 없는 정산표(연결) — BS 머리에서 회사 · 기준일 · 기간 · 단위를 찾는다. */
function coverFromBs(s: SheetData, headText: string): PaWtbCover | null {
  const g = grid(s);
  let company = ''; let unit = ''; let periodEnd: string | null = null;
  for (const r of rowsOf(g).slice(0, 8)) {
    const cells = [...g.get(r)!.entries()].sort((a, b) => a[0] - b[0]);
    cells.forEach(([, v], i) => {
      const t = txt(v);
      const u = /\(단위\s*:\s*([^)]+)\)/.exec(t);
      if (u) unit = u[1].trim();
      else if (!company && /종속기업|주식회사|㈜|\(주\)/.test(t) && !/재무상태표|과\s*목/.test(t)) company = t;
      if (!periodEnd && squash(t) === '당기') { const n = cells[i + 1]?.[1]?.num; if (n != null && n > 30000) periodEnd = serialToIso(n); }
    });
  }
  if (!company && !periodEnd) return null;
  const periodKind: PaPeriodKind | null = /반기/.test(headText) ? '반기' : /분기/.test(headText) ? '분기' : headText ? '온기' : null;
  return { company, periodEnd, periodKind, unit };
}

export function paWtbRead(sheets: SheetData[]): PaWtbResult {
  const by = (name: string) => sheets.find((s) => squash(s.name).toLowerCase() === name.toLowerCase());
  const miss = { hit: false };
  const unread: string[] = [];

  const bsS = by('BS');
  const isS = by('IS');
  const consolidated = !!bsS && [...bsS.cells.values()].slice(0, 40).some((v) => /^연결재무상태표$/.test(squash(txt(v))));

  const coverS = by('Cover');
  let cover = coverS ? readCover(coverS) : null;
  const dataAsOf = coverS ? readCoverText(coverS, /^(자료기준|반영기준|자료기준월|자료기준일|시산표기준)$/) : '';

  const checkS = by('검증');
  const checks = checkS ? readChecks(checkS, miss) : null;
  if (!checks && (checkS || !consolidated)) unread.push(checkS ? '검증 — 「항목 · 값」 머리를 찾지 못함' : '검증 시트가 없음');

  const bs = bsS ? readFsLines(bsS, { totalAssets: /^자산총계$/, totalLiabilities: /^부채총계$/, totalEquity: /^자본총계$/ }, miss) : null;
  const is = isS ? readFsLines(isS, { operatingIncome: /^영업(이익|손실)(\((손실|이익)\))?$/, netIncome: /^(당기|반기|분기)순(이익|손실)(\((손실|이익)\))?$/ }, miss) : null;
  if (!bs) unread.push(bsS ? 'BS — 당기 열을 찾지 못함' : 'BS 시트가 없음');
  if (!is) unread.push(isS ? 'IS — 당기 열을 찾지 못함' : 'IS 시트가 없음');

  if (!cover && bsS && bs) cover = coverFromBs(bsS, bs.headText);
  if (!cover) unread.push(coverS ? 'Cover — 「회사명」 칸을 찾지 못함' : 'Cover 시트가 없음');

  const noteS = by('공시목록');
  const notes = noteS ? readNotes(noteS, cover?.periodKind ?? null) : null;
  if (!notes && (noteS || !consolidated)) unread.push(noteS ? '공시목록 — 「No · 주석 제목」 머리를 찾지 못함' : '공시목록 시트가 없음');

  const b = bs?.values; const i = is?.values;
  const fs: PaFs | null = b || i ? {
    totalAssets: b?.totalAssets ?? null, totalLiabilities: b?.totalLiabilities ?? null, totalEquity: b?.totalEquity ?? null,
    operatingIncome: i?.operatingIncome ?? null, netIncome: i?.netIncome ?? null,
    ...(i && ('owners' in i || 'nci' in i) ? { ownersNetIncome: i.owners ?? null, nciNetIncome: i.nci ?? null } : {}),
  } : null;

  return { cover, checks, notes, fs, uncached: miss.hit, unread, consolidated, ...(dataAsOf ? { dataAsOf } : {}) };
}

// ── 화면에 쓰는 셈 ─────────────────────────────────────────────────────────

/** 검증 OK n / N — 판정이 난 줄만 센다(계산값 없는 줄은 「모름」). */
export function paCheckScore(groups: PaCheckGroup[] | null): { ok: number; total: number; unknown: number; issues: PaCheckRow[] } {
  const rows = (groups ?? []).flatMap((g) => g.rows);
  return {
    ok: rows.filter((r) => r.ok === true).length,
    total: rows.length,
    unknown: rows.filter((r) => r.ok === null).length,
    issues: rows.filter((r) => r.ok === false),
  };
}

/** 기본 검증 구역 — 「항상 0 이어야 하는 것」. 나머지 구역(결산 작업 후 · 주석 백데이터 대사 등)은 자료를 다 넣어야 0 이 되는 「작업 중」 줄이다.
 *  회사 화면에서 작업 중 줄을 오류처럼 빨갛게 보이지 않으려고 나눈다(2026-12-26). */
export const paCheckStrict = (g: PaCheckGroup) => /항상/.test(g.title);
export function paCheckSplit(groups: PaCheckGroup[] | null): { strict: ReturnType<typeof paCheckScore>; wip: ReturnType<typeof paCheckScore> } {
  const gs = groups ?? [];
  return { strict: paCheckScore(gs.filter(paCheckStrict)), wip: paCheckScore(gs.filter((g) => !paCheckStrict(g))) };
}

/** 이번 기간 대상 주석 — 「작성제외」·빈칸 아닌 것. */
export const paNoteInScope = (n: PaNoteRow) => n.thisPeriod !== '' && !/제외/.test(n.thisPeriod);
/** 완료로 보는 상태. */
export const paNoteDone = (n: PaNoteRow) => /완료|확정|종료/.test(n.status);

/** 이번 기간 대상 주석 완료 n / 대상, 담당자별 건수(인덕 · 회사). */
export function paNoteScore(notes: PaNoteRow[] | null): { done: number; total: number; byInduk: [string, number][]; byClient: [string, number][] } {
  const scope = (notes ?? []).filter(paNoteInScope);
  const count = (pick: (n: PaNoteRow) => string) => {
    const m = new Map<string, number>();
    for (const n of scope) { const k = pick(n); if (k) m.set(k, (m.get(k) ?? 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  };
  return { done: scope.filter(paNoteDone).length, total: scope.length, byInduk: count((n) => n.induk), byClient: count((n) => n.client) };
}

/** 주석 제목 열쇠 — 공시목록 ↔ DSD 를 번호가 아니라 제목으로 잇는다(번호는 하나 빠지면 통째로 밀린다). */
export function paTitleKey(t: string): string {
  return t.replace(/[\s·.,()（）\-‐–]/g, '').replace(/및/g, '').replace(/사항$/, '');
}

/**
 * 공시목록 제목 → DSD 주석 고르기. 열쇠가 같으면 그것, 아니면 한쪽 열쇠가 다른 쪽을 품는 후보가
 * 하나뿐일 때만(「중요한 회계정책」 ↔ 「재무제표 작성기준 및 중요한 회계정책」). 후보가 여럿이면 잇지 않는다.
 * 이미 정확히 짝지은 DSD 주석은 다시 쓰지 않는다.
 */
export function paMatchTitles<T extends { title: string }>(titles: string[], targets: T[]): Map<string, T> {
  const out = new Map<string, T>();
  const used = new Set<T>();
  const byKey = new Map(targets.map((t) => [paTitleKey(t.title), t]));
  for (const t of titles) {
    const hit = byKey.get(paTitleKey(t));
    if (hit) { out.set(t, hit); used.add(hit); }
  }
  for (const t of titles) {
    if (out.has(t)) continue;
    const k = paTitleKey(t);
    if (k.length < 2) continue;
    const cands = targets.filter((x) => { const xk = paTitleKey(x.title); return !used.has(x) && xk.length >= 2 && (xk.includes(k) || k.includes(xk)); });
    if (cands.length === 1) { out.set(t, cands[0]); used.add(cands[0]); }
  }
  return out;
}
