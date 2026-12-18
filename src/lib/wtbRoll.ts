// 정산표 이월 — 작년 최종 정산표(WTB)를 올해 중간감사용으로 민다. 순수 모듈(브라우저·노드 같이).
//
// 사용자 2026-10-03 「보통 이월하는 순서」(제이스튜디오 FY25 → FY26 중간, 기준월 2026-08-31):
//   2  SCE 전기 자본변동표를 지우고 당기 자본변동표의 링크를 전기로 옮긴다            → rollSce
//   3  WBS: S(수정후)의 숫자를 P(회사제시) 앞에 한 열로 끼운다 — 서식은 P, 식은 P 것 → rollTable
//   4  6~7행 기수·연도                                                                → rollTable
//   5  새 Q(올해 회사제시)는 함수 아닌 숫자 칸을 0 으로 — 그리고 회사 시산표로 채운다   → rollTable·fillFromTb
//   6  WPL 도 같게                                                                    → rollTable
//   7  WBS·WPL 수정사항 DR·CR 비우기                                                   → rollTable
//   8  A500 수정분개 비우기, B2 = 올해 연말                                            → rollA500
//   9·10 A500 H35·H38 의 WPL 링크 — 열 끼우기가 저절로 올해 열로 민다                   → insertColumns
//   11 작성자·검토자                                                                   → rollA500
//   12 WBS 이익잉여금 검증(109행) — 엑셀에서 확인
//   13 최근 4개 연도만 보이게 열 숨기기(지우지 않음)                                    → hideOldYears
//   14 보고서BS·PL 1~2행, 링크는 해당 기수로                                            → 「한 해 앞으로」·bumpHeads
//   15 SCE 당기 완성                                                                   → rollSce
//   16 WCF B·C 열 링크를 올해 WBS 열로                                                 → 「한 해 앞으로」
// 사용자 결정(같은 날): 합계 줄은 식 유지 · Q 는 시산표로 바로 채움 · Q7 = 기준월 · 시트 이름 FY25→FY26 ·
// 증감 열의 값 칸은 수식으로 통일 · 작성자·검토자는 일반조서 세팅 값.
//
// 「한 해 앞으로」: 열을 끼운 뒤 **모든 시트의 수식**에서 WBS·WPL 의 과거 연도 열 참조를 다음 해 열로 바꾼다
// (보고서BS D열 =SUMIF(WBS!$O…) → $P, SCE 전기초 =WBS!N82 → O82, WBS 당기 =O108 → P108). 단 WBS·WPL 의 과거 열 속 수식은 그대로.
import { strFromU8, strToU8 } from 'fflate';
import { readWorkbook, type SheetData } from './xlsxRead';
import { setCells, excelSerial, isoOfSerial, type CellEdit } from './xlsxCells';
import { sheetEntries, dropCalcChain, forceRecalc, removeSheets } from './xlsxTransplant';
import { colName, colNum, insertColumns, insertRowsBook, mapFormulas, mapRefs, moveRelative, shiftColsInRef, unshareFormulas } from './xlsxCols';
import { insertRowsAfter } from './xlsxRows';
import { renameSheetRefs } from './gwpRoll';

export interface TbLine {
  name: string;
  /** 재무상태표 부분·손익·제조원가 */ section: '자산' | '부채' | '자본' | '손익' | '원가';
  /** 유동(당좌·재고·유동부채)인가 — 이름이 같은 유동·비유동 줄을 가른다 */ current?: boolean;
  /** 차변잔액 − 대변잔액(제조원가는 보이는 금액 그대로) */ bal: number;
  /** 전기 금액 — 재무제표에 보이는 대로(성격대로 양수, 차감 계정은 음수). 이름이 안 맞을 때 작년 수정후 금액과 같은 줄을 찾는다. */ prior?: number;
  /** 어느 시트에서 왔나 — 'TB' · 'BS' · 'PL' · 'MC:시트이름'(제조원가명세서) */ src?: string;
  /** 바로 위 무리 이름(「1) 현금및현금성자산」) — 세목 이름이 틀리게 찍힌 ERP(아비즈)에서 보여 주기용 */ group?: string;
  /** 합계·이익 같은 계산 줄 — 받을 줄이 없어도 묻지 않는다 */ subtotal?: boolean;
}

export interface WtbRollOptions {
  /** 올해 기준일(중간이면 기준월 말) 「2026-08-31」 */ closing: string;
  /** 올해 연말 「2026-12-31」 — A500 B2 */ yearEnd: string;
  /** 작년 결산일 「2025-12-31」 */ prevEnd: string;
  /** 올해 기수 — 없으면 WBS 머리 + 1(머리에 기수가 없으면 작업 건의 기수를 준다) */ term?: number;
  /** A500 작성자·검토자 — **회사 담당자**(사용자 2026-10-03 정정: 감사인이 아니다). 주면 바꾸고, 없으면 작년 그대로. */
  companyAuthor?: string; companyReviewer?: string;
  tb?: TbLine[];
  /** 제조원가명세서 표(WMS-…) ↔ 회사 자료 시트(TbLine.src 'MC:…'). 없으면 같은 이름끼리. */
  pair?: Record<string, string>;
  /** 보이게 둘 해 수(올해 포함) — 기본 4 */ years?: number;
  /** 시산표에만 있는 계정을 어디에 — 이미 있는 줄에 더하기(label = 계정 열 이름) 또는 과목 끝에 새 줄 */
  place?: WtbPlace[];
  /**
   * 기말 갱신(refreshWtb) 전용 — **같은 해 반기 정산표에서 중간 정산표를 만들 때**(인코어 FY26, 사용자 2026-11-28
   * 「반기때 정산표의 당기 부분을 비우고 반영」). 올해 A500 수정분개를 비워 DR·CR 이 0 이 되게 한다.
   * 중간→기말 갱신에서는 쓰지 않는다(중간감사 때 수정분개가 생기지 않는다 — 사용자 2026-10-05).
   */
  clearAdj?: boolean;
}

export type WtbPlace =
  | { name: string; sheet: string; to: 'row'; label: string; row?: number; /** 회사 자료의 무리 이름 — 같은 계정 이름이 다른 무리 아래 또 나올 때 가른다 */ group?: string }
  | { name: string; sheet: string; to: 'new'; fsli: string };

export interface WtbRow { sheet: string; row: number; fsli: string; label: string; section: TbLine['section']; kind: TableKind }

/**
 * 제조원가 표 ↔ 회사 원가명세서 짝 추천 — 회사 원가명세서의 **전기 금액**이 정산표 그 표의 작년 금액(회사제시·수정후)과 몇 줄 맞는지로 고른다.
 * 이름이 달라도 된다(더그림 「유튜브원가」 ↔ 회사 「영상원가명세서」(도급원가명세서), 「웹툰원가」 ↔ 「웹툰원가명세서」).
 * 짝이 비면 회사제시가 0 으로 남는다(더그림 2026-09 — 두 표가 통째로 0). 반환: 표 이름 → TbLine.src.
 */
export function suggestMcPairs(bytes: Uint8Array, tb: TbLine[]): Record<string, string> {
  const srcs = [...new Set(tb.filter((t) => t.section === '원가' && t.src).map((t) => t.src!))];
  const out: Record<string, string> = {};
  if (!srcs.length) return out;
  const scores: { sheet: string; src: string; n: number }[] = [];
  for (const sh of readWorkbook(bytes)) {
    const L = readLayout(sh);
    if (!L || L.kind !== 'MC') continue;
    const have = new Set<number>();
    for (const r of L.accounts) for (const c of [L.cur, L.adj]) { const v = sh.cells.get(`${colName(c)}${r}`)?.num; if (v) have.add(Math.round(v)); }
    for (const src of srcs) {
      const n = tb.filter((t) => t.src === src && t.prior && !t.subtotal && have.has(Math.round(t.prior))).length;
      if (n) scores.push({ sheet: L.sheet, src, n });
    }
  }
  // 점수 높은 것부터 — 한 회사 시트는 한 표에만.
  const used = new Set<string>();
  for (const x of scores.sort((a, b) => b.n - a.n)) {
    if (out[x.sheet] || used.has(x.src) || x.n < 2) continue;
    out[x.sheet] = x.src; used.add(x.src);
  }
  return out;
}

/** 화면용 — 정산표의 표(WBS·WPL·제조원가)와 계정 줄. 새 계정을 어디에 둘지 고를 목록·시트 짝 고르기. */
export function wtbOutline(bytes: Uint8Array): { rows: WtbRow[]; term: number | null; tables: { sheet: string; kind: TableKind; hidden: boolean }[] } {
  const rows: WtbRow[] = [];
  const tables: { sheet: string; kind: TableKind; hidden: boolean }[] = [];
  let term: number | null = null;
  const sheets = readWorkbook(bytes);
  const bsTerm = sheets.map((sh) => readLayout(sh)).find((L) => L?.kind === 'BS')?.curTerm ?? null;
  for (const sh of sheets) {
    const L = readLayout(sh);
    if (!L) continue;
    if (L.kind === 'MC' && bsTerm != null && L.curTerm != null && L.curTerm < bsTerm - 1) continue;   // 멈춘 원가표(rollWtb 와 같게)
    tables.push({ sheet: sh.name, kind: L.kind, hidden: !!sh.hidden });
    if (L.kind === 'BS') term = L.curTerm;
    const { sec } = rowSections(sh, L);
    for (const r of L.accounts) {
      rows.push({
        sheet: sh.name, row: r, kind: L.kind,
        fsli: (sh.cells.get(`${colName(L.fsli ?? L.acct)}${r}`)?.text ?? '').trim(),
        label: (sh.cells.get(`${colName(L.acct)}${r}`)?.text ?? '').trim(),
        section: L.kind === 'PL' ? '손익' : L.kind === 'MC' ? '원가' : sec.get(r)?.section ?? '자산',
      });
    }
  }
  return { rows, term, tables };
}

export interface WtbRollReport {
  term: number;
  tables: { sheet: string; insertedAt: string; prior: string; company: string; zeroed: number; normalized: number; hidden: string }[];
  filled: { sheet: string; row: number; label: string; value: number; from: string[]; how?: string }[];
  unmatched: (TbLine & { sheet: string })[];
  renamed: [string, string][];
  notes: string[];
}

/** 짝의 열쇠 — 무리 이름 + 계정 이름(ERP 는 「상각채권추심이익」이 제품·재공품 무리 아래 따로 나온다). 저장(wtb_account_map.source_key)과 같은 규칙. */
export const pairKey = (name: string, group?: string) => `${norm(group)}|${norm(name)}`;

const dec = (b: Uint8Array) => strFromU8(b);
const enc = (s: string) => strToU8(s);
const norm = (s: string | undefined) => (s ?? '').replace(/[\s.·/]/g, '').toUpperCase();   // CsI = CSI
// 「제18(당)기」·「제 18 (전)기」(명진 WBS 머리, 2026-12-07 — 못 읽어 기수가 「?」로 나왔다)도.
const termOf = (s: string | undefined) => { const m = /제?\s*(\d{1,3})\s*(?:\(\s*[당전]\s*\)\s*)?기/.exec(s ?? ''); return m ? Number(m[1]) : null; };
/** 기수 글자 바꾸기 — 모양(「제18(당)기」)은 그대로, 숫자만. 전기 열이면 (당)→(전). */
const reTerm = (s: string, n: number, prior: boolean) => {
  const out = s.replace(/(\d{1,3})(\s*(?:\(\s*[당전]\s*\)\s*)?기)/, (_m, _d: string, k: string) => `${n}${k}`);
  return prior ? out.replace(/\(\s*당\s*\)/, '(전)') : out.replace(/\(\s*전\s*\)/, '(당)');
};
const rowOf = (ref: string) => Number(/\d+$/.exec(ref)![0]);
const colOf = (ref: string) => /^[A-Z]+/.exec(ref)![0];
/** 엑셀 날짜 일련번호 → 해 */
const yearOfSerial = (n: number | undefined) => (n != null && n > 20000 && n < 80000 ? new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000).getUTCFullYear() : null);
/** 로마 숫자 머리(「Ⅴ.기초재공품재고액」「VI. 타계정…」)·번호를 뗀 이름 — 정산표·회사 자료 양쪽에 같게. */
const bare = (s: string | undefined) => norm((s ?? '').replace(/^\s*([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[IVX]+\s*\.)\.?\s*/, '').replace(/^\s*(\(\d+\)|\d+\)|\d+\.)\s*/, ''));

export type TableKind = 'BS' | 'PL' | 'MC';

/** 표(WBS·WPL·제조원가 WMS-…)의 모양 — 회사마다 다르다(제이: B 과목·C 회사제시계정·「제n기」, 아비즈: B 과목·C Dart과목·날짜·Proposed/Audited). */
export interface TableLayout {
  sheet: string;
  kind: TableKind;
  /** 머리 글자 줄(「제10기」·「Proposed」) */ head: number;
  /** 날짜 줄 — 「DR | CR」 가 있는 줄 */ dateRow: number;
  /** 「제n기」가 적힌 줄 · 결산일이 적힌 줄 — 보통 head · dateRow 인데, 에스씨티처럼 날짜가 위 줄이고 「제 23 기」가 「DR | CR」 줄인 틀도 있다. */ termRow: number; yearRow: number;
  /** 계정 이름 열 · 과목(공시) 열(없으면 null) · 머리글(「자산」「Ⅰ.유동자산」)이 적힌 열 */ acct: number; fsli: number | null; headCol: number;
  /** 회사제시 · 수정 DR · CR · 수정후 · 증감액 · 증감율 (열 번호) */ cur: number; dr: number; cr: number; adj: number; inc: number | null; ratio: number | null;
  curTerm: number | null;
  /** 회사제시 열의 해(작년 결산일) */ curYear: number | null;
  /** 과거 해 → 그 해 금액 열(묶음이면 수정후 열) */ history: Map<number, number>;
  /** 계정 줄 */ accounts: number[];
  /** 합계 줄 — 회사제시 열엔 숫자가 박혀 있고 수정후 열은 다른 줄을 더하는 식(아비즈 WMS 「Ⅳ.당기총제조비용」 =L3+L9+L13). 회사제시에도 같은 식을 넣는다. */ derived: number[];
  /** 마지막 줄 — 이 아래는 표가 아니다 */ last: number;
}

export function readLayout(sh: SheetData): TableLayout | null {
  const text = (c: number, r: number) => (sh.cells.get(`${colName(c)}${r}`)?.text ?? '').trim();
  const cells = [...sh.cells.keys()];
  if (!cells.length) return null;
  const maxCol = Math.max(...cells.map((r) => colNum(colOf(r))));
  // 올해 묶음 — 「DR | CR」 짝이 있는 줄. 그 왼쪽이 회사제시, CR 오른쪽이 수정후. 맨 오른쪽 짝.
  //   두 줄 머리(태양빛 「당기수정⏎DR」, 2026-12-09)는 마지막 줄로 본다.
  const lastLine = (s: string) => (s.split(/\r?\n/).pop() ?? '').trim();
  let dateRow = 0, dr = 0;
  for (const ref of cells) {
    const r = rowOf(ref), c = colNum(colOf(ref));
    if (r > 12 || !/^DR$/i.test(lastLine(text(c, r))) || !/^CR$/i.test(lastLine(text(c + 1, r)))) continue;
    if (c > dr) { dr = c; dateRow = r; }
  }
  if (!dr) return null;
  const head = dateRow - 1, cur = dr - 1;
  // 계정·과목 열 — 머리글 「회사제시계정」(제이) 이면 그것이 계정, 「과목」이 공시 과목. 아니면 「과목」이 계정, 「Dart과목」이 공시 과목(아비즈).
  const hdr = (re: RegExp) => { for (let c = 1; c < cur; c++) for (const r of [head, dateRow]) if (re.test(norm(text(c, r)))) return c; return 0; };
  const ci = hdr(/^(회사제시계정|계정과목)$/), gw = hdr(/^과목(\(보고\))?$/), dart = hdr(/^(dart|DART|Dart)과목$/);
  let acct: number, fsli: number | null;
  if (ci) { acct = ci; fsli = gw || null; } else if (gw) { acct = gw; fsli = dart || null; } else return null;
  const headCol = Math.min(acct, fsli ?? acct);
  let inc: number | null = null;
  for (let c = cur + 4; c <= Math.min(maxCol, cur + 9); c++) if (/증감액/.test(text(c, dateRow)) || /증감액/.test(text(c, head))) { inc = c; break; }
  const ratio = inc && /증감율|증감률/.test(text(inc + 1, dateRow) + text(inc + 1, head)) ? inc + 1 : null;
  // 과거 해 — 날짜 줄의 날짜(수식이면 캐시 값). 같은 해가 여럿이면 오른쪽(묶음의 수정후). 날짜가 없으면 「제n기」로.
  // 날짜 · 기수가 어느 줄에 있나 — 두 줄 중 날짜가 더 많은 줄이 날짜 줄(에스씨티: 5행 날짜 · 6행 「제 23 기 | DR | CR」).
  const count = (f: (c: number) => boolean) => { let n = 0; for (let c = 1; c < cur + 1; c++) if (f(c)) n++; return n; };
  const isDate = (c: number, r: number) => yearOfSerial(sh.cells.get(`${colName(c)}${r}`)?.num) != null;
  let yearRow = count((c) => isDate(c, head)) > count((c) => isDate(c, dateRow)) ? head : dateRow;
  // 태양빛(2026-12-09): 「제9기⏎회사제시 | 당기수정⏎DR | …」 아래 줄(7행)에 날짜. 계정 이름이 없고 날짜가 둘 넘으면 그 줄이 날짜 줄.
  const below = dateRow + 1;
  if (!text(acct, below) && count((c) => isDate(c, below)) >= 2 && count((c) => isDate(c, below)) > count((c) => isDate(c, yearRow))) yearRow = below;
  const termRow = count((c) => termOf(text(c, dateRow)) != null) > count((c) => termOf(text(c, head)) != null) ? dateRow : head;
  const curTerm = termOf(text(cur, termRow));
  // 회사제시 날짜가 식(=$B$2)이고 계산값이 없으면 — 날짜·기수가 함께 적힌 다른 열에서(제8기 = 2025 → 제9기 = 2026).
  //   날짜가 글자(태양빛 WPL 「2025.1.1~12.31」)여도 — 날짜 줄·그 아래 줄의 글자에서 해를 읽는다.
  const yearTxt = (c: number) => { for (const r of [yearRow, below]) { const m = [...text(c, r).matchAll(/(\d{4})\s*[./-]\s*\d{1,2}/g)].pop(); if (m) return Number(m[1]); } return null; };
  let curYear = yearOfSerial(sh.cells.get(`${colName(cur)}${yearRow}`)?.num);
  if (curYear == null && curTerm != null) {
    for (let c = Math.max(acct, fsli ?? 0) + 1; c < cur; c++) {
      const y = yearOfSerial(sh.cells.get(`${colName(c)}${yearRow}`)?.num) ?? yearTxt(c), t = termOf(text(c, termRow));
      if (y != null && t != null) curYear = y + (curTerm - t);
    }
  }
  // 수정사항집계표(A500 — 「계정과목 | DR | CR」)처럼 회사제시 열에 날짜·기수가 없거나 계정 열 왼쪽이면 표가 아니다.
  if (cur <= Math.max(acct, fsli ?? 0) || (curYear == null && curTerm == null)) return null;
  const history = new Map<number, number>();
  const first = Math.max(acct, fsli ?? 0) + 1;
  for (let c = first; c < cur; c++) {
    const y = yearOfSerial(sh.cells.get(`${colName(c)}${yearRow}`)?.num);
    const t = termOf(text(c, termRow));
    if (y != null) history.set(y, c);
    else if (t != null && curTerm != null && curYear != null) history.set(curYear - (curTerm - t), c);
  }
  const kind: TableKind = /^WBS$/i.test(sh.name.trim()) ? 'BS' : /^WPL$/i.test(sh.name.trim()) ? 'PL' : 'MC';
  let last = dateRow;
  for (const [ref, v] of sh.cells) if (colOf(ref) === colName(cur + 3) && rowOf(ref) > last && (v.formula || v.num != null)) last = rowOf(ref);
  // 검증 줄(=P57=P99·「검증」·「<이익잉여금정합성검증>」) 위까지만 계정으로 본다.
  let end = last;
  for (let r = dateRow + 1; r <= last; r++) {
    const b = text(headCol, r) + text(acct, r);
    const f = sh.cells.get(`${colName(cur + 3)}${r}`)?.formula ?? '';
    if (/검증|차이|정합성|중요성/.test(b) || /^[^=]*[A-Z]+\d+=[A-Z]+\d+$/.test(f)) { end = r - 1; break; }
    // 손익 표는 당기순이익 줄에서 끝난다 — 그 아래 「중요성기준 · 비율 0.05 · PM · TE」를 계정으로 읽어 올해 비율을 0 으로 비웠다(알엑스씨 2026-12-16).
    if (kind === 'PL' && /^([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[IVX]+)?\.?당기순(이익|손실|손익)/.test(norm(b))) { end = r; break; }
  }
  const accounts: number[] = [];
  for (let r = dateRow + 1; r <= end; r++) {
    const a = sh.cells.get(`${colName(acct)}${r}`);
    const c = sh.cells.get(`${colName(cur)}${r}`);
    const name = (a?.text ?? '').trim();
    if (fsli != null && fsli !== acct) {
      // 과목 열이 따로 있으면 — 두 열 모두 이름이 있는 줄(제이: B 과목 + C 계정, 아비즈: B 계정 + C Dart과목)
      const f = (sh.cells.get(`${colName(fsli)}${r}`)?.text ?? '').trim();
      if (name && !a?.formula && f) { accounts.push(r); continue; }
    } else if (name && !a?.formula && !c?.formula && !/합계|총계/.test(name)
      // 금액 없는 「자산·부채·자본」 머리 줄은 계정이 아니다 — 계정으로 세면 부채·자본으로 넘어가지 못해 부채가 (−)로 들어갔다(마크베이스 2026-12-10).
      && !(/^(자산|부채|자본)$/.test(norm(name)) && c?.num == null)) { accounts.push(r); continue; }
    // 이름 열은 비었어도 회사제시 열에 숫자를 직접 넣은 줄(제이 WPL 「Ⅶ.법인세등」)
    const h = (sh.cells.get(`${colName(headCol)}${r}`)?.text ?? '').trim();
    if (acct !== headCol && !name && h && c?.num != null && !c.formula) accounts.push(r);
  }
  // 합계 줄 빼기 — 수정후 식이 제 줄 회사제시(I30)를 쓰지 않고 다른 줄의 수정후를 더한다.
  const adjL = colName(cur + 3), curL = colName(cur);
  const derived = accounts.filter((r) => {
    const f = sh.cells.get(`${adjL}${r}`)?.formula;
    if (!f || new RegExp(String.raw`(^|[^A-Z$])\$?${curL}\$?${r}(?!\d)`).test(f) || /!/.test(f)) return false;
    return new RegExp(String.raw`(^|[^A-Z$])\$?${adjL}\$?\d`).test(f);
  });
  // 회사제시 칸이 비어 있는데 수정후는 다른 줄을 더하는 머리 줄(더그림 WBS 「IV.기타포괄손익누계액」 =L91) — 회사제시에도 같은 식을 넣는다.
  //   비워 두면 자본총계 식(…+J93)이 빈칸을 더해 회사 재무상태표와 11,213,320 어긋났다(2026-11-19).
  for (let r = dateRow + 1; r <= end; r++) {
    if (accounts.includes(r)) continue;
    const c = sh.cells.get(`${curL}${r}`);
    const f = sh.cells.get(`${adjL}${r}`)?.formula;
    if (c?.formula || c?.num != null || (c?.text ?? '').trim() || !f || /!/.test(f)) continue;
    if (new RegExp(String.raw`(^|[^A-Z$])\$?${adjL}\$?\d`).test(f) && !new RegExp(String.raw`(^|[^A-Z$])\$?${curL}\$?${r}(?!\d)`).test(f)) derived.push(r);
  }
  const acc2 = accounts.filter((r) => !derived.includes(r));
  return { sheet: sh.name, kind, head, dateRow, termRow, yearRow, acct, fsli, headCol, cur, dr: cur + 1, cr: cur + 2, adj: cur + 3, inc, ratio, curTerm, curYear, history, accounts: acc2, derived, last };
}

/** 줄의 성격 — 대변(부채·자본·수익)이면 true. 같은 무리 수정후 식에서 배우고, 없으면 위 머리글로. */
function creditRows(sh: SheetData, L: TableLayout): Map<number, boolean> {
  const out = new Map<number, boolean>();
  const comp = colName(L.cur), dr = colName(L.dr);
  const fromFormula = (r: number): boolean | null => {
    const f = sh.cells.get(`${colName(L.adj)}${r}`)?.formula?.replace(/\s|\$/g, '');
    if (!f) return null;
    if (new RegExp(`^\\+?${comp}${r}-${dr}${r}`).test(f)) return true;
    if (new RegExp(`^\\+?${comp}${r}\\+${dr}${r}`).test(f)) return false;
    return null;
  };
  const { sign } = rowSections(sh, L);
  for (const r of L.accounts) out.set(r, fromFormula(r) ?? (sign.get(r) === -1));
  // 식이 없는 줄은 같은 무리(이어진 계정 줄)의 식 있는 줄을 따른다.
  for (const r of L.accounts) {
    if (fromFormula(r) != null) continue;
    for (let d = 1; d < 40; d++) {
      const up = fromFormula(r - d), down = fromFormula(r + d);
      if (!L.accounts.includes(r - d) && !L.accounts.includes(r + d)) break;
      if (L.accounts.includes(r - d) && up != null) { out.set(r, up); break; }
      if (L.accounts.includes(r + d) && down != null) { out.set(r, down); break; }
    }
  }
  return out;
}

/** 줄마다 부분(자산·부채·자본·손익·원가)·유동·시산표 부호 — 머리글(「부채」「자본」「Ⅱ.비유동자산」「Ⅰ.영업수익」)로. */
function rowSections(sh: SheetData, L: TableLayout) {
  const hl = (r: number) => sh.cells.get(`${colName(L.headCol)}${r}`)?.text ?? '';
  const sec = new Map<number, { section: TbLine['section']; current: boolean }>();
  const isPl = L.kind === 'PL', isMc = L.kind === 'MC';
  let s: TbLine['section'] = isPl ? '손익' : isMc ? '원가' : '자산'; let current = true;
  let plCredit = false;
  const sign = new Map<number, number>();
  for (let r = L.dateRow + 1; r <= L.last; r++) {
    const raw = hl(r), b = norm(raw);
    const isAcc = L.accounts.includes(r);
    if (!isPl && !isMc && !isAcc && /^부채$/.test(b)) { s = '부채'; current = true; }
    if (!isPl && !isMc && !isAcc && /^자본$/.test(b)) s = '자본';
    if (!isAcc) { if (/비유동/.test(b)) current = false; else if (/^[ⅠⅡⅢIV]+\.?유동|^\(?1\)?당좌|유동자산$|유동부채$/.test(b)) current = true; }
    if (isPl && !isAcc && (/^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]/.test(b) || /^[IVX]+\s*\./.test(raw.trim()))) plCredit = /수익|매출액?$|^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩIVX]+매출액/.test(b) && !/원가|총이익/.test(b);
    sec.set(r, { section: s, current });
    // 시산표 금액의 부호 — 자산·비용·원가는 차변−대변, 부채·자본·수익은 대변−차변(차감 계정은 음수로 남는다: 감가상각누계액·퇴직연금운용자산).
    sign.set(r, isMc ? 1 : (isPl ? plCredit : s !== '자산') ? -1 : 1);
  }
  return { sec, sign };
}

/** 이 표가 받을 회사 자료 줄 — 재무상태표·손익계산서·짝지은 제조원가명세서. */
function linesFor(L: TableLayout, tb: TbLine[], pair: Record<string, string> | undefined): TbLine[] {
  if (L.kind === 'BS') return tb.filter((t) => t.section !== '손익' && t.section !== '원가');
  if (L.kind === 'PL') return tb.filter((t) => t.section === '손익');
  const want = pair?.[L.sheet] ?? `MC:${L.sheet}`;
  return tb.filter((t) => t.section === '원가' && t.src === want);
}

/**
 * 시산표 → 표 줄. 같은 줄로 가는 것은 더한다. alias = 사람이 고른 짝(회사 계정 이름 → 정산표 계정 열 이름·줄).
 * 찾는 차례: 사람이 고른 짝 → 이름(차감 계정은 바로 위 계정과 짝) → **전기 금액이 작년 수정후와 같은 줄**(아비즈 ERP 처럼 세목 이름이 틀리게 찍힐 때).
 * 이름 후보가 여럿이면(아비즈 WPL 의 「기초제품재고액」 세 줄) 전기 금액이 같은 줄을 고른다.
 */
function matchTb(sh: SheetData, L: TableLayout, tb: TbLine[], alias: Map<string, { label: string; row?: number }>, ni: number, priorCol?: number) {
  const label = (r: number) => sh.cells.get(`${colName(L.acct)}${r}`)?.text ?? '';
  const flabel = (r: number) => (L.fsli != null ? sh.cells.get(`${colName(L.fsli)}${r}`)?.text ?? '' : '');
  // 「미처분이익잉여금(전기이월)」(태양빛 WBS 70행, 2026-12-09) = 미처분이익잉여금 줄 — 꼬리 「(전기이월)」은 뗀다.
  const lab = (r: number) => norm(label(r)).replace(/\((전기)?이월(분)?\)$/, '');
  // 작년 금액 — 수정후(회사가 수정분개를 장부에 반영한 경우, 제이) 또는 회사제시(반영 안 한 경우, 아비즈 기말제품재고액(System)).
  // 기말 갱신은 중간 정산표의 **전기 열**(작년 수정후를 끼운 열)과 댄다 — 회사제시·수정후 열에는 중간 숫자가 들어 있다.
  const priorsOf = (r: number) => (priorCol != null ? [sh.cells.get(`${colName(priorCol)}${r}`)?.num] : [sh.cells.get(`${colName(L.adj)}${r}`)?.num, sh.cells.get(`${colName(L.cur)}${r}`)?.num]).filter((x): x is number => x != null);
  const isPl = L.kind !== 'BS';
  const { sec, sign } = rowSections(sh, L);
  const rows = L.accounts;
  const sums = new Map<number, { value: number; from: string[]; how: string }>();
  const unmatched: TbLine[] = [];
  const add = (r: number, t: TbLine, v: number, how: string) => { const x = sums.get(r) ?? { value: 0, from: [], how }; x.value += v; x.from.push(t.name); sums.set(r, x); };
  const samePrior = (r: number, t: TbLine) => t.prior != null && t.prior !== 0 && priorsOf(r).some((p) => Math.abs(p - t.prior!) < 1);
  let prevName = '';
  for (const t of tb) {
    let n = norm(t.name);
    const nb = bare(t.name);
    // 재무제표에서 온 차감 계정은 「감가상각누계액-차량운반구」처럼 위 계정 이름을 달고 온다(fsFromSheet) — 이름과 짝 계정으로 나눈다.
    const cm = /^(감가상각누계액|대손충당금|정부보조금|국고보조금|현재가치할인차금|손상차손누계액)-(.+)$/.exec(n);
    const full = n;
    if (cm) { n = cm[1]; prevName = cm[2]; }
    const contra = /^(감가상각누계액|대손충당금|정부보조금|국고보조금|현재가치할인차금|손상차손누계액)$/.test(n);
    const pool = rows.filter((r) => isPl || (sec.get(r)?.section === t.section));
    const byCurrent = (cands: number[]) => (cands.length > 1 && t.current != null ? (cands.filter((r) => sec.get(r)?.current === t.current).length ? cands.filter((r) => sec.get(r)?.current === t.current) : cands) : cands);
    let cands: number[] = [];
    let how = '이름';
    const al = alias.get(pairKey(t.name, t.group)) ?? alias.get(pairKey(t.name));
    if (al) {
      // 줄 번호가 있고 그 줄 이름이 같으면 그 줄(같은 이름 줄이 여럿일 때), 아니면 이름으로(해가 바뀌어 줄이 밀렸을 때 — 저장된 짝).
      const byRow = al.row != null && rows.includes(al.row) && norm(label(al.row)) === al.label ? [al.row] : [];
      cands = byRow.length ? byRow : rows.filter((r) => norm(label(r)) === al.label);
      if (cands.length > 1 && t.prior) { const same = cands.filter((r) => samePrior(r, t)); if (same.length) cands = same; }
      how = '고른 짝';
      if (!cands.length) { if (t.bal) unmatched.push(t); continue; }
    } else if (contra) {
      cands = pool.filter((r) => norm(label(r)) === full);
      if (!cands.length) cands = pool.filter((r) => { const c = norm(label(r)) + '|' + norm(flabel(r)); return c.split('|').some((x) => { if (!x.startsWith(n)) return false; const suf = x.slice(n.length).replace(/^-/, ''); return !!suf && (prevName.includes(suf) || suf.includes(prevName)); }); });
    } else {
      // ① 계정 열 이름이 같은 줄
      const tries = [n, nb, n.replace(/_.*$/, ''), n.replace(/\(.*?\)/g, ''),
        n === '자본금' ? '보통주자본금' : '', /^(이월이익잉여금|미처리결손금|이월결손금)$/.test(n) ? '미처분이익잉여금' : ''].filter(Boolean);
      // 「국고보조금(기 계)」 — 괄호 속 자산 이름이 든 줄(「국고보조금-기계장치」·과목 「국고보조금(건설)」). 괄호를 떼고 이름만 대면 한 줄에 몰린다(알티스트).
      const paren = /^(.+?)\((.+)\)$/.exec(n);
      if (paren && /보조금$|누계액$|충당금$/.test(paren[1])) {
        const hit = (x: string) => { const s = norm(x); return s.startsWith(paren[1]) && s.slice(paren[1].length).includes(paren[2]); };
        cands = pool.filter((r) => hit(label(r)) || hit(flabel(r)));
      }
      if (!cands.length) for (const k of tries) { cands = byCurrent(pool.filter((r) => lab(r) === k || bare(label(r)) === k)); if (cands.length) break; }
      // 「퇴직연금운용자산」 → 같은 부분의 「퇴직연금운용자산-부채」·「퇴직연금운용자산-자산」 줄(하나뿐일 때). 없으면 아래에서 다른 부분 줄로 넘어가 자산에 섞였다(더그림 2026-09).
      if (!cands.length) { const c = pool.filter((r) => norm(label(r)).startsWith(n + '-') || norm(flabel(r)).startsWith(n + '-')); if (c.length === 1) cands = c; }
      // 이름은 같은데 유동·비유동이 다른 줄 하나뿐이고 전기 금액도 다르면 — 전기 금액이 같은 줄이 따로 있으면 그 줄(「임대보증금」 유동분 → 「임대보증금(유동)」).
      if (cands.length === 1 && t.current != null && sec.get(cands[0])?.current !== t.current && t.prior && !samePrior(cands[0], t)) {
        const same = rows.filter((r) => samePrior(r, t) && !sums.has(r) && sec.get(r)?.current === t.current);
        if (same.length === 1) { cands = same; how = '전기 금액'; }
      }
      // 후보가 여럿(아비즈 WPL 「기초제품재고액」 세 줄) — 전기 금액이 같은 줄. 전기 금액이 있는데 아무도 안 맞으면 이름은 버리고 아래 ②로.
      if (cands.length > 1 && t.prior) { const same = cands.filter((r) => samePrior(r, t)); cands = same.length ? same : []; }
      // ①-2 묶은 줄 — 정산표 이름이 「장비사용료+소모공구비」처럼 둘을 더한 줄이면 각각 그 줄로(에스씨티 공사원가).
      if (!cands.length) cands = pool.filter((r) => label(r).includes('+') && label(r).split('+').some((x) => norm(x) === n || bare(x) === nb));
      // ② 전기 금액이 작년 수정후와 같은 줄(아직 채우지 않은 줄 가운데 하나뿐일 때) — 세목 이름이 엉뚱하게 찍힌 ERP(아비즈)
      //   계산 줄(합계·「상품매출원가」)은 전기 금액으로 계정 줄에 붙이지 않는다.
      if (!cands.length && t.prior && !t.subtotal) {
        const same = rows.filter((r) => samePrior(r, t) && !sums.has(r));
        if (same.length === 1) { cands = same; how = '전기 금액'; }
      }
      // ③ 과목(공시) 열 이름 — 하나뿐일 때만(「원재료」처럼 과목이 같은 줄이 여럿이면 고르지 않는다)
      if (!cands.length) for (const k of tries) {
        const c = byCurrent(pool.filter((r) => norm(flabel(r)) === k));
        // 여럿일 때 첫 줄로 가는 것은 전기 금액을 모르는 시산표뿐 — 재무제표에서 온 새 세목(작년에 없던 「웹툰매출(해외직매출)」)은
        //   첫 줄(국내이용권)에 섞지 않고 「넣을 곳」으로 묻는다(더그림 2026-09).
        if (c.length === 1 || (c.length > 1 && t.prior == null && t.src === 'TB')) { cands = c; how = '과목'; break; }
      }
      prevName = n;
    }
    // 부분이 다른 줄(시산표는 투자자산, 정산표는 비유동부채의 차감 — 퇴직연금운용자산)
    if (!cands.length && !contra && !isPl) {
      const all = rows.filter((r) => sec.get(r)?.section !== t.section);
      for (const k of [n, n.replace(/_.*$/, '')]) { cands = all.filter((r) => norm(label(r)) === k); if (cands.length) break; }
    }
    // 차감 계정(TB)·고른 짝 — 후보가 여럿이면 전기 금액으로
    if (cands.length > 1 && t.prior) { const same = cands.filter((r) => samePrior(r, t)); if (same.length) cands = same; }
    if (!cands.length && t.prior && contra) {
      const same = rows.filter((r) => samePrior(r, t) && !sums.has(r));
      if (same.length === 1) { cands = same; how = '전기 금액'; }
    }
    if (!cands.length) {
      // 정산표에서 식으로 더하는 합계 줄과 이름이 같으면 짝이 필요 없다(에스씨티 「Ⅵ. 당기총공사비용」 — 정산표는 「Ⅴ.당기총공사비용」 =M12+M11+M7+M3).
      // 꼬리 괄호도 뗀다 — 세원특수금속 WMS 「Ⅴ.기초재공품재고액(순액)」 =Q41 · 「Ⅶ.기말재공품재고액(순액)」 =WBS 재공품+평가충당금(2026-12-14).
      //   이걸 못 알아봐 「넣을 곳」으로 물었고, 사람이 둘 다 「타계정으로대체액」에 걸어 6,209,247,736 이 들어갔다.
      const lbare = (r: number) => bare(label(r)).replace(/\([^()]*\)$/, '');
      const isTotal = !contra && !!nb && Array.from({ length: L.last - L.dateRow }, (_, i) => L.dateRow + 1 + i)
        .some((r) => !rows.includes(r) && lbare(r) === nb.replace(/\([^()]*\)$/, '') && !!sh.cells.get(`${colName(L.adj)}${r}`)?.formula);
      if ((t.bal || t.prior) && !t.subtotal && !isTotal) unmatched.push(t);
      continue;
    }
    const r = cands[0];
    add(r, t, (sign.get(r) ?? 1) * t.bal, how);
    // 중간 재무상태표의 미처분이익잉여금은 당기순이익을 품는다(FY25 중간 P94 = 기초 + 1~8월 순이익).
    //   정산표에 「(당기순이익)」 줄이 따로 있으면(에스씨티 WBS 109 미처분 · 110 (당기순이익)) 순이익은 그 줄로, 미처분 줄엔 이월분만.
    //   회사 줄이 「이월이익잉여금」이면 순이익이 빠져 있고, 「미처분이익잉여금 · 미처리결손금」이면 들어 있다.
    if (L.kind === 'BS' && lab(r) === '미처분이익잉여금' && ni) {
      const niRow = rows.find((x) => /^당기순(이익|손실|손익)$/.test(bare(label(x)).replace(/[()]/g, '')));
      if (n === '이월이익잉여금') add(niRow ?? r, { ...t, name: '당기순이익(손익)' }, ni, how);
      else if (niRow && /^(미처분이익잉여금|미처리결손금)$/.test(n)) { add(r, { ...t, name: '당기순이익(손익) 빼기' }, -ni, how); add(niRow, { ...t, name: '당기순이익(손익)' }, ni, how); }
    }
  }
  // 여러 계정을 한 줄에 모은 정산표 — 짝 없는 회사 계정 둘·셋의 전기 금액 합이 아직 빈 줄 하나의 전기 금액과 같으면 그 줄로
  // (에스씨티: 회사 당좌예금 61,500 + 제예금 10,371,208,648 = 정산표 보통예금 10,371,270,148).
  const left = unmatched.filter((t) => t.prior != null && t.prior !== 0 && !t.subtotal);
  if (left.length >= 2 && left.length <= 30) {
    const used = new Set<TbLine>();
    for (const r of rows) {
      if (sums.has(r)) continue;
      const ps = priorsOf(r).filter((p) => p !== 0);
      if (!ps.length) continue;
      const pool = left.filter((t) => !used.has(t) && (isPl || sec.get(r)?.section === t.section));
      let hit: TbLine[] | null = null;
      for (let i = 0; i < pool.length && !hit; i++) for (let j = i + 1; j < pool.length && !hit; j++) {
        if (ps.some((p) => Math.abs(pool[i].prior! + pool[j].prior! - p) < 1)) hit = [pool[i], pool[j]];
        else for (let k = j + 1; k < pool.length && !hit; k++) if (ps.some((p) => Math.abs(pool[i].prior! + pool[j].prior! + pool[k].prior! - p) < 1)) hit = [pool[i], pool[j], pool[k]];
      }
      if (!hit) continue;
      for (const t of hit) { add(r, t, (sign.get(r) ?? 1) * t.bal, '전기 금액 합'); used.add(t); }
    }
    if (used.size) return { sums, unmatched: unmatched.filter((t) => !used.has(t)) };
  }
  return { sums, unmatched };
}

/** 표 한 장(WBS·WPL)을 민다. layouts 는 열 끼우기 전 모양. 반환: 끼운 뒤 모양에서 할 편집. */
interface Planned { L: TableLayout; sh: SheetData; credit: Map<number, boolean> }

function tableEdits(p: Planned, o: { closing: number; prevEnd: number; term: number | null; prevTerm: number | null; fill?: Map<number, { value: number; from: string[] }> }) {
  const { L, sh } = p;
  const at = L.cur;                                     // 끼운 열(새 전기) = 원래 회사제시 자리
  const C = (n: number) => colName(n);
  const comp = at + 1, dr = at + 2, cr = at + 3, adj = at + 4;
  const inc = L.inc ? L.inc + 1 : null, ratio = L.ratio ? L.ratio + 1 : null;
  const edits: CellEdit[] = [];
  let zeroed = 0, normalized = 0;
  const acc = new Set(L.accounts);
  // 머리 — 새 전기 · 올해 회사제시.
  //   글자 줄: 「제n기」면 기수를 올리고(제이), 아니면 새 전기는 왼쪽 과거 열의 글자(「Audited」 — 아비즈), 회사제시는 그대로(「Proposed」).
  //   날짜 줄: 수식이면(WPL 「=WBS!K3」) 새 전기에 원래 식 그대로 두고 회사제시는 밀린 식 그대로, 값이면 작년 결산일 · 올해 기준일.
  const oldLabel = sh.cells.get(`${C(L.cur)}${L.termRow}`);
  if (termOf(oldLabel?.text) != null && o.prevTerm != null && o.term != null && !oldLabel?.formula) {
    // 새 전기 열 — 왼쪽 과거 열이 「Audited」 같은 글자면 그것(명진), 기수면 기수.
    const left = sh.cells.get(`${C(L.cur - 1)}${L.termRow}`);
    const priorText = left?.text && !left.formula && termOf(left.text) == null ? left.text : reTerm(oldLabel!.text!, o.prevTerm, true);
    edits.push({ ref: `${C(at)}${L.termRow}`, text: priorText }, { ref: `${C(comp)}${L.termRow}`, text: reTerm(oldLabel!.text!, o.term, false) });
  } else {
    const left = sh.cells.get(`${C(L.cur - 1)}${L.termRow}`);
    if (left?.text && !left.formula && termOf(left.text) == null) edits.push({ ref: `${C(at)}${L.termRow}`, text: left.text });
  }
  const oldDate = sh.cells.get(`${C(L.cur)}${L.yearRow}`);
  // 회사제시 날짜가 표 왼쪽 머리 칸을 가리키는 식(라이언로켓 「=B2」, 2026-12-18) — 그 칸은 열을 밀어도 그대로라 새 전기·회사제시가 같은 날이 되고
  //   B2 는 작년 결산일로 남아 정산표가 FY2025 로 읽혔다. 새 전기는 작년 결산일 값, 머리 칸은 올해 기준일, 회사제시는 식을 다시 넣어 묵은 계산값을 지운다.
  const headRef = oldDate?.formula && /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(oldDate.formula.trim());
  if (headRef && colNum(headRef[1]) < L.cur && Number(headRef[2]) < L.yearRow) {
    edits.push({ ref: `${C(at)}${L.yearRow}`, num: o.prevEnd }, { ref: `${C(comp)}${L.yearRow}`, formula: oldDate!.formula! });
    const target = sh.cells.get(`${headRef[1]}${headRef[2]}`);
    if (!target?.formula && yearOfSerial(target?.num) != null) edits.push({ ref: `${headRef[1]}${headRef[2]}`, num: o.closing });
  } else if (oldDate?.formula) edits.push({ ref: `${C(at)}${L.yearRow}`, formula: oldDate.formula });
  else edits.push({ ref: `${C(at)}${L.yearRow}`, num: o.prevEnd }, { ref: `${C(comp)}${L.yearRow}`, num: o.closing });
  for (let r = L.dateRow + 1; r <= L.last + 12; r++) {
    const old = sh.cells.get(`${C(L.cur)}${r}`);          // 원래 회사제시(끼우기 전 좌표)
    const after = sh.cells.get(`${C(L.adj)}${r}`);        // 원래 수정후
    // 새 전기: 식은 원래 P 것 그대로(좌표가 같은 자리), 숫자는 수정후.
    if (old?.formula && !acc.has(r)) edits.push({ ref: `${C(at)}${r}`, formula: old.formula });
    else if (acc.has(r) && after?.num != null) edits.push({ ref: `${C(at)}${r}`, num: after.num });
    else if (old?.formula) edits.push({ ref: `${C(at)}${r}`, formula: old.formula });
    // 합계 줄 — 새 전기는 수정후 값, 올해 회사제시는 수정후 식을 회사제시 열로 옮긴 식(값이 박혀 있던 것을 식으로).
    if (L.derived.includes(r)) {
      if (!old?.formula && after?.num != null) edits.push({ ref: `${C(at)}${r}`, num: after.num });
      const af = after?.formula;
      if (af && !old?.formula) {
        const curL = C(L.cur), adjL = C(L.adj);
        const f = mapRefs(af, (sn, ref) => (sn ? ref : shiftColsInRef(ref.replace(/(\$?)([A-Z]{1,3})(?=\$?\d)/g, (x, d: string, c: string) => (c === adjL ? `${d}${curL}` : x)), L.cur, 1)));
        edits.push({ ref: `${C(comp)}${r}`, formula: f });
        normalized++;
      }
      continue;
    }
    // 올해 회사제시: 계정 줄의 숫자 칸 → 0, 시산표 값.
    if (acc.has(r)) {
      const v = o.fill?.get(r);
      if (v) edits.push({ ref: `${C(comp)}${r}`, num: Math.round(v.value) });
      else if (!old?.formula && old?.num != null) { edits.push({ ref: `${C(comp)}${r}`, num: 0 }); zeroed++; }
      else if (o.fill && !old?.formula) edits.push({ ref: `${C(comp)}${r}`, num: 0 });
      // 수정사항 DR·CR 비우기
      edits.push({ ref: `${C(dr)}${r}`, clear: true }, { ref: `${C(cr)}${r}`, clear: true });
      // 수정후 — 값이면 식으로
      if (!after?.formula) {
        const cred = p.credit.get(r) ?? false;
        edits.push({ ref: `${C(adj)}${r}`, formula: cred ? `${C(comp)}${r}-${C(dr)}${r}+${C(cr)}${r}` : `${C(comp)}${r}+${C(dr)}${r}-${C(cr)}${r}` });
        normalized++;
      }
    }
  }
  // 증감·증감율 — 값 칸은 가까운 식을 본떠(끼운 뒤 좌표의 식은 아래에서 다시 읽어 만든다).
  return { edits, zeroed, normalized, inc, ratio };
}

/** 증감 열의 식 가운데 같은 줄 `wrong` 열(상대 참조)을 가리키는 것 → `right` 열로. sheetXml 은 끼운 뒤(표 시트는 공유 수식이 풀려 있다). */
function pointToPrior(xml: string, col: string, from: number, to: number, wrong: string, right: string): { xml: string; n: number } {
  const sh = readSheetXml(xml);
  const edits: CellEdit[] = [];
  for (let r = from; r <= to; r++) {
    const f = sh.get(`${col}${r}`)?.formula;
    if (!f) continue;
    const g = mapRefs(f, (sn, ref) => (sn ? ref : ref === `${wrong}${r}` ? `${right}${r}` : ref));
    if (g !== f) edits.push({ ref: `${col}${r}`, formula: g });
  }
  return { xml: edits.length ? setCells(xml, edits) : xml, n: edits.length };
}

/** 증감 열의 값 칸 → 같은 열 가까운 식을 줄만 옮겨. sheetXml 은 끼운 뒤. */
function normalizeColumn(xml: string, col: string, from: number, to: number, skip: Set<number>): { xml: string; n: number } {
  const sh = readSheetXml(xml);
  const f = new Map<number, string>();
  for (let r = from; r <= to; r++) { const v = sh.get(`${col}${r}`); if (v?.formula) f.set(r, v.formula); }
  if (!f.size) return { xml, n: 0 };
  const edits: CellEdit[] = [];
  for (let r = from; r <= to; r++) {
    const v = sh.get(`${col}${r}`);
    if (!v || v.formula || v.num == null || skip.has(r)) continue;
    let best: number | null = null;
    for (const k of f.keys()) if (best == null || Math.abs(k - r) < Math.abs(best - r)) best = k;
    if (best == null) continue;
    edits.push({ ref: `${col}${r}`, formula: moveRelative(f.get(best)!, r - best, 0) });
  }
  return { xml: edits.length ? setCells(xml, edits) : xml, n: edits.length };
}

function readSheetXml(xml: string): Map<string, { formula?: string; num?: number; text?: string }> {
  const out = new Map<string, { formula?: string; num?: number; text?: string }>();
  for (const m of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const ref = /\br="([A-Z]+\d+)"/.exec(m[1])?.[1]; if (!ref) continue;
    const body = m[2] ?? '';
    const f = /<f\b(?:[^>]*[^>/])?>([\s\S]*?)<\/f>/.exec(body)?.[1];
    const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
    const t = /\bt="([^"]*)"/.exec(m[1])?.[1];
    const x: { formula?: string; num?: number; text?: string } = {};
    if (f != null) x.formula = f.replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
    if (v != null && (!t || t === 'n')) x.num = Number(v);
    else if (v != null || /<is>/.test(body)) x.text = v ?? '';
    out.set(ref, x);
  }
  return out;
}

/** <cols> 에서 from~to 열을 숨긴다(정의를 쪼갠다). */
export function hideCols(xml: string, from: number, to: number): string {
  if (to < from) return xml;
  if (!/<cols>/.test(xml)) xml = xml.replace(/<sheetData\b/, '<cols></cols><sheetData');
  return xml.replace(/<cols>([\s\S]*?)<\/cols>/, (_m, body: string) => {
    const defs = [...body.matchAll(/<col\b([^>]*?)\/>/g)].map((m) => ({ a: m[1], min: Number(/\bmin="(\d+)"/.exec(m[1])![1]), max: Number(/\bmax="(\d+)"/.exec(m[1])![1]) }));
    const out: string[] = [];
    const mk = (a: string, x: number, y: number, hide: boolean) => {
      let s = a.replace(/\bmin="\d+"/, `min="${x}"`).replace(/\bmax="\d+"/, `max="${y}"`).replace(/\s+hidden="[^"]*"/, '');
      if (hide) s += ' hidden="1"';
      return `<col${s}/>`;
    };
    let covered = from;
    for (const d of defs) {
      // 정의가 없는 빈 틈(숨길 범위 안)
      if (d.min > covered && covered <= to) { const y = Math.min(d.min - 1, to); out.push(`<col min="${covered}" max="${y}" width="9" hidden="1"/>`); covered = y + 1; }
      if (d.max < from || d.min > to) { out.push(`<col${d.a}/>`); continue; }
      if (d.min < from) out.push(mk(d.a, d.min, from - 1, false));
      out.push(mk(d.a, Math.max(d.min, from), Math.min(d.max, to), true));
      if (d.max > to) out.push(mk(d.a, to + 1, d.max, false));
      covered = Math.max(covered, Math.min(d.max, to) + 1);
    }
    if (covered <= to) out.push(`<col min="${covered}" max="${to}" width="9" hidden="1"/>`);
    out.sort((x, y) => Number(/min="(\d+)"/.exec(x)![1]) - Number(/min="(\d+)"/.exec(y)![1]));
    return `<cols>${out.join('')}</cols>`;
  });
}

/** ⓪ 새 계정 줄 — 과목 무리 끝에 한 줄(과목 열이 없는 제조원가 표는 고른 줄 바로 아래). 다른 시트의 SUMIF 범위도 따라 밀린다(insertRowsBook). */
function insertNewRows(files: Record<string, Uint8Array>, place: WtbPlace[], zipFn: (f: Record<string, Uint8Array>) => Uint8Array): { inserted: Map<string, number[]>; notes: string[] } {
  const report0: string[] = [];
  const inserted = new Map<string, number[]>();   // 시트 → 끼운 줄 번호(사람이 고른 「이 줄」 번호를 따라 민다)
  // ⓪ 새 계정 줄 — 과목 무리 끝에 한 줄(과목 열이 없는 제조원가 표는 고른 줄 바로 아래). 다른 시트의 SUMIF 범위도 따라 밀린다(insertRowsBook).
  for (const p of place.filter((x): x is Extract<WtbPlace, { to: 'new' }> => x.to === 'new')) {
    const sh = readWorkbook(zipFn(files), (n) => n === p.sheet)[0];
    const L = sh && readLayout(sh);
    const key = L ? (L.fsli ?? L.acct) : 0;
    const mine = L ? L.accounts.filter((r) => norm(sh.cells.get(`${colName(key)}${r}`)?.text) === norm(p.fsli)) : [];
    if (!L || !mine.length) { report0.push(`${p.sheet} 에 과목 「${p.fsli}」 줄이 없어 「${p.name}」 새 줄을 넣지 못했습니다.`); continue; }
    const after = Math.max(...mine), n = after + 1;
    insertRowsBook(files, sheetEntries(files).map((e) => ({ name: e.name, part: e.part })), p.sheet, after, 1, dec, enc, insertRowsAfter);
    inserted.set(p.sheet, [...(inserted.get(p.sheet) ?? []).map((x) => (x >= n ? x + 1 : x)), n]);
    const edits: CellEdit[] = [{ ref: `${colName(L.acct)}${n}`, text: p.name }];
    if (L.fsli != null) edits.push({ ref: `${colName(L.fsli)}${n}`, text: sh.cells.get(`${colName(L.fsli)}${after}`)?.text ?? p.fsli });
    for (let c = 1; c < Math.min(L.acct, L.fsli ?? L.acct); c++) { const a = sh.cells.get(`${colName(c)}${after}`)?.text; if (a) edits.push({ ref: `${colName(c)}${n}`, text: a }); }
    for (const c of [L.adj, L.inc, L.ratio]) {
      const f = c ? sh.cells.get(`${colName(c)}${after}`)?.formula : undefined;
      if (c && f) edits.push({ ref: `${colName(c)}${n}`, formula: moveRelative(f, 1, 0) });
    }
    const part = sheetEntries(files).find((e) => e.name === p.sheet)!.part;
    files[part] = enc(setCells(dec(files[part]), edits));
    report0.push(`${p.sheet} ${n}행 — 「${p.fsli}」 끝에 새 계정 「${p.name}」`);
  }
  return { inserted, notes: report0 };
}

/** 작년 최종 정산표 → 올해 이월본. */
export function rollWtb(bytes: Uint8Array, o: WtbRollOptions, unzipFn: (b: Uint8Array) => Record<string, Uint8Array>, zipFn: (f: Record<string, Uint8Array>) => Uint8Array): { bytes: Uint8Array; report: WtbRollReport } {
  const files = unzipFn(bytes);
  for (const e of sheetEntries(files)) files[e.part] = enc(unshareFormulas(dec(files[e.part])));   // 공유 수식을 풀고 읽는다
  const { inserted, notes: report0 } = insertNewRows(files, o.place ?? [], zipFn);
  const before = readWorkbook(zipFn(files));
  const entries = () => sheetEntries(files);
  const partOf = (name: string) => entries().find((e) => e.name === name)!.part;
  const report: WtbRollReport = { term: 0, tables: [], filled: [], unmatched: [], renamed: [], notes: [...report0] };
  const closing = excelSerial(o.closing)!, prevEnd = excelSerial(o.prevEnd)!, yearEnd = excelSerial(o.yearEnd)!;
  const prevEndOld = excelSerial(`${Number(o.prevEnd.slice(0, 4)) - 1}${o.prevEnd.slice(4)}`)!;
  // 회사 재무제표를 붙여 둔 시트 — 이월 전 모습을 잡아 두고 끝에서 새 묶음을 끼운다(rollPbcSheets).
  const pbc = pbcSheets(before);
  const pbcOrig = new Map(pbc.map((p) => [p.sheet, dec(files[partOf(p.sheet)])]));
  for (const p of pbc) { const m = /<mergeCell ref="B1:([A-Z]+)1"/.exec(pbcOrig.get(p.sheet)!); if (m) p.width = colNum(m[1]) - 1; }

  // 표 — WBS·WPL 과 같은 모양(「DR | CR」 묶음 + 과목 머리)의 모든 시트: 제조원가명세서(WMS-CSI·WMS-sys·WMS-디텍 …)도 같게 민다.
  const tables: Planned[] = [];
  for (const sh of before) {
    const L = readLayout(sh);
    if (L) tables.push({ L, sh, credit: creditRows(sh, L) });
  }
  // 표가 하나도 없으면 만들 것이 없다 — 「회사 자료 0줄 · 모두 맞았습니다」로 넘어가던 것(태양빛 2026-12-09).
  if (!tables.length) {
    // 한 해가 두 칸(왼쪽 계정 · 오른쪽 소계, 「X6:Y6」 병합)인 옛 틀 — 마크베이스 FY2025(2026-12-10). 한 칸 틀로 바꿔 올려야 한다.
    //   알아보기: 「DR」 윗줄에서 회사제시 칸(DR 왼쪽)은 비고 그 왼쪽 칸에 「제n기」가 있다(병합된 두 칸의 머리).
    const twoCol = before.some((sh) => /^WBS$/i.test(sh.name.trim()) && [...sh.cells].some(([ref, v]) => {
      const r = rowOf(ref), c = colNum(colOf(ref));
      if (r > 12 || r < 2 || c < 3 || !/^DR$/i.test((v.text ?? '').trim())) return false;
      const t = (cc: number) => (sh.cells.get(`${colName(cc)}${r - 1}`)?.text ?? '').trim();
      return !t(c - 1) && termOf(t(c - 2)) != null;
    }));
    if (twoCol) throw new Error('이 정산표는 한 해 금액이 두 칸(왼쪽 계정 · 오른쪽 소계)으로 나뉜 틀이라 아직 읽지 못합니다. 한 해 한 칸 틀로 바꾼 정산표를 자료함에 올려 주세요.');
    throw new Error('정산표 표(WBS·WPL — 머리 「과목」, 올해 묶음 「DR | CR」)를 찾지 못했습니다. 작년 확정 정산표가 맞는지 보세요.');
  }
  for (const k of ['BS', 'PL'] as const) if (!tables.some((t) => t.L.kind === k)) report.notes.push(`${k === 'BS' ? 'WBS' : 'WPL'} 시트(머리 「과목」, 올해 묶음 「DR | CR」)를 찾지 못했습니다.`);
  // 오래전에 멈춘 원가표는 밀지 않는다 — 에스씨티 「바이오원가」는 제14기에서 멈춘 채 남아 있다(WBS 제23기). 기수가 두 해 넘게 뒤처지면 그대로 둔다.
  const bsTerm = tables.find((t) => t.L.kind === 'BS')?.L.curTerm ?? null;
  for (let i = tables.length - 1; i >= 0; i--) {
    const t = tables[i];
    if (t.L.kind === 'MC' && bsTerm != null && t.L.curTerm != null && t.L.curTerm < bsTerm - 1) {
      report.notes.push(`${t.L.sheet}: 제${t.L.curTerm}기에서 멈춘 원가표라 밀지 않고 그대로 두었습니다.`);
      tables.splice(i, 1);
    }
  }
  const wbs = tables.find((t) => t.L.kind === 'BS');
  const prevTerm = wbs?.L.curTerm ?? null;
  const term = o.term ?? (prevTerm != null ? prevTerm + 1 : null);
  report.term = term ?? 0;
  const prevYear = Number(o.prevEnd.slice(0, 4));

  // ① 열 끼우기(모든 시트의 참조가 따라 밀린다).
  for (const t of tables) insertColumns(files, entries().map((e) => ({ name: e.name, part: e.part })), t.L.sheet, t.L.cur, 1, dec, enc);

  // ② 한 해 앞으로 — 과거 해 열 참조 → 다음 해 열(작년 = 끼운 열). 표의 과거 열 속 수식은 빼고.
  const forward = new Map<string, Map<string, string>>();
  for (const t of tables) {
    const m = new Map<string, string>();
    // 작년 = 작업 건의 작년 결산일 — 표 머리 날짜는 갱신이 안 된 채 남기도 한다(제이 WPL K7 이 2024-12-31 로 남아 있었다).
    const cy = prevYear;
    for (const [y, c] of t.L.history) {
      const nextCol = y + 1 === cy ? t.L.cur : t.L.history.get(y + 1);
      if (nextCol != null) m.set(colName(c), colName(nextCol));
    }
    forward.set(t.L.sheet, m);
  }
  const fwdRef = (sheet: string | null, here: string, ref: string) => {
    const m = forward.get(sheet ?? here);
    if (!m) return ref;
    return ref.replace(/(\$?)([A-Z]{1,3})(?=\$?\d|:|$)/g, (x, d: string, c: string) => (m.has(c) ? `${d}${m.get(c)}` : x));
  };
  for (const e of entries()) {
    const t = tables.find((x) => x.L.sheet === e.name);
    let xml = dec(files[e.part]);
    if (t) {
      xml = xml.replace(/(<c\b[^>]*?\br="([A-Z]+)\d+"(?:[^>]*[^>/])?>(?:(?!<\/c>|<c\b)[\s\S])*?)(<f\b(?:[^>]*[^>/])?>)([\s\S]*?)(<\/f>)/g, (m, head: string, col: string, fo: string, f: string, fc: string) =>
        (colNum(col) < t.L.cur ? m : `${head}${fo}${escXml(mapRefs(unescXml(f), (s, ref) => fwdRef(s, e.name, ref)))}${fc}`));
    } else {
      xml = mapFormulas(xml, (f) => mapRefs(f, (s, ref) => fwdRef(s, e.name, ref)));
    }
    files[e.part] = enc(xml);
  }

  // ③ 표마다 — 새 전기 열 채우기, 올해 회사제시 0·회사 자료, DR·CR 비우기, 수정후·증감 식 통일, 머리.
  const ni = netIncomeOf(o.tb ?? []);
  for (const t of tables) {
    let fill: Map<number, { value: number; from: string[]; how: string }> | undefined;
    if (o.tb?.length) {
      const lines = linesFor(t.L, o.tb, o.pair);
      if (t.L.kind === 'MC' && !lines.length) report.notes.push(`${t.L.sheet}: 짝지은 제조원가명세서가 없어 올해 회사제시를 0 으로 두었습니다.`);
      const shift = (r: number) => { let x = r; for (const n of [...(inserted.get(t.L.sheet) ?? [])].sort((a, b) => a - b)) if (n <= x) x++; return x; };
      const alias = new Map((o.place ?? []).filter((p) => p.sheet === t.L.sheet).map((p) => [pairKey(p.name, p.to === 'row' ? p.group : undefined), p.to === 'row' ? { label: norm(p.label), row: p.row != null ? shift(p.row) : undefined } : { label: norm(p.name) }] as [string, { label: string; row?: number }]));
      const m = matchTb(t.sh, t.L, lines, alias, ni);
      fill = m.sums; report.unmatched.push(...m.unmatched.map((x) => ({ ...x, sheet: t.L.sheet })));
      for (const [r, v] of m.sums) report.filled.push({ sheet: t.L.sheet, row: r, label: t.sh.cells.get(`${colName(t.L.acct)}${r}`)?.text ?? '', value: Math.round(v.value), from: v.from, how: v.how });
    }
    const te = tableEdits(t, { closing, prevEnd, term, prevTerm, fill });
    let xml = setCells(dec(files[partOf(t.L.sheet)]), te.edits);
    let normalized = te.normalized;
    const skip = new Set<number>();
    if (te.inc) { const r = normalizeColumn(xml, colName(te.inc), t.L.dateRow + 1, t.L.last, skip); xml = r.xml; normalized += r.n; }
    if (te.ratio) { const r = normalizeColumn(xml, colName(te.ratio), t.L.dateRow + 1, t.L.last, skip); xml = r.xml; normalized += r.n; }
    // 증감·증감율이 **두 해 전 열**(새 전기 바로 왼쪽)과 비교하면 새 전기 열로 — 작년 틀부터 그랬다(세원특수금속 WPL X =W*12/MONTH-R · WMS V, 2026-12-14).
    {
      let fixed = 0;
      for (const c of [te.inc, te.ratio]) {
        if (!c) continue;
        const r = pointToPrior(xml, colName(c), t.L.dateRow + 1, t.L.last, colName(t.L.cur - 1), colName(t.L.cur));
        xml = r.xml; fixed += r.n;
      }
      if (fixed) report.notes.push(`${t.L.sheet}: 증감 열이 두 해 전 열(${colName(t.L.cur - 1)})과 비교하던 ${fixed}칸을 전기 열(${colName(t.L.cur)})로 바꿨습니다.`);
    }
    // ⑬ 최근 n 해만 — 남길 과거 열: 새 전기(끼운 열) + 그 앞 (years-2) 해. 묶음(제n기 | 수정 DR·CR | 수정후)은 첫 열부터 남긴다.
    const keepYears = [...t.L.history.keys()].sort((a, b) => b - a).slice(0, (o.years ?? 4) - 2);
    const first = Math.max(t.L.acct, t.L.fsli ?? 0) + 1;
    let hideTo = first - 1;
    if (keepYears.length) {
      const minY = Math.min(...keepYears);
      for (let c = first; c < t.L.cur; c++) {
        const y = yearOfSerial(t.sh.cells.get(`${colName(c)}${t.L.yearRow}`)?.num)
          ?? (termOf(t.sh.cells.get(`${colName(c)}${t.L.termRow}`)?.text) != null && t.L.curTerm != null && t.L.curYear != null ? t.L.curYear - (t.L.curTerm - termOf(t.sh.cells.get(`${colName(c)}${t.L.termRow}`)?.text)!) : null);
        if (y != null && y >= minY) { hideTo = c - 1; break; }
      }
    } else hideTo = t.L.cur - 1;
    if (hideTo >= first) xml = hideCols(xml, first, hideTo);
    files[partOf(t.L.sheet)] = enc(xml);
    report.tables.push({ sheet: t.L.sheet, insertedAt: colName(t.L.cur), prior: prevTerm != null ? `제${prevTerm}기` : `${prevYear}`, company: `${term != null ? `제${term}기 ` : ''}${o.closing}`, zeroed: te.zeroed, normalized, hidden: hideTo >= first ? `${colName(first)}:${colName(hideTo)}` : '' });
  }

  // ④ A500 — 수정분개 비우기, B2 = 올해 연말, 작성자·검토자.
  clearA500(files, entries(), o, yearEnd, report);

  // ⑤ SCE — 전기 자본변동표를 올해 것으로.
  const sce = entries().find((e) => /^SCE/.test(e.name));
  if (sce) files[sce.part] = enc(rollSce(dec(files[sce.part]), sharedStrings(files), report, o.prevEnd, o.closing));

  // ⑥ 보고서·현금흐름 머리 — 날짜·기수 한 해 앞으로.
  for (const e of entries()) {
    if (!/^보고서|^WCF|^SCF/.test(e.name)) continue;
    files[e.part] = enc(bumpHeads(dec(files[e.part]), sharedStrings(files), { [prevEnd]: closing, [prevEndOld]: prevEnd }));
  }

  // ⑥-2 보고서·WCF 전기 열의 값 칸 — 같은 줄 당기 열이 WBS·WPL 수정후 열을 가리키면, 전기 열은 새 전기 열을 가리키게(제이 보고서BS D19 「0」).
  const adjToPrior = new Map(tables.map((t) => [t.L.sheet, [colName(t.L.adj + 1), colName(t.L.cur)] as [string, string]]));

  // ⑥-1 Dart_BS · Dart_PL(세원특수금속 — 보고서BS·PL 과 같은 것, 2026-12-14) — 머리 날짜·기수, 전기 묶음 = 작년 당기 묶음.
  for (const e of entries()) {
    if (!/^Dart_?(BS|PL)/i.test(e.name)) continue;
    const r = rollDartSheet(dec(files[e.part]), sharedStrings(files), o.prevEnd, o.closing, adjToPrior);
    if (r.n) { files[e.part] = enc(r.xml); report.notes.push(`${e.name}: 머리 날짜·기수를 올해로, 전기 칸 ${r.n}개를 작년 당기 칸으로 바꿨습니다.`); }
  }
  for (const e of entries()) {
    if (!/^보고서|^WCF/.test(e.name)) continue;
    const r = fillPriorLinks(dec(files[e.part]), sharedStrings(files), adjToPrior);
    if (r.n) { files[e.part] = enc(r.xml); report.notes.push(`${e.name}: 전기 열에 값으로 적힌 ${r.n}칸을 전기 링크로 바꿨습니다(${r.refs.slice(0, 6).join(', ')}${r.refs.length > 6 ? ' …' : ''}).`); }
  }

  // ⑥-3 WCF 에 없는 과목 — 보고서BS 의 과목(F열 열쇠) 가운데 WCF(A열)에 줄이 없고 올해·작년 금액이 있는 것(제이 부가세대급금 7,925만).
  {
    const wbsT = tables.find((t) => t.L.kind === 'BS');
    const nz = new Set<string>();
    if (wbsT) {
      const bOf = (r: number) => norm(wbsT.sh.cells.get(`${colName(wbsT.L.fsli ?? wbsT.L.acct)}${r}`)?.text);
      for (const r of wbsT.L.accounts) if (wbsT.sh.cells.get(`${colName(wbsT.L.adj)}${r}`)?.num) nz.add(bOf(r));
      for (const f of report.filled) if (f.sheet === wbsT.L.sheet && f.value) nz.add(bOf(f.row));
      for (const p of o.place ?? []) if (p.to === 'new' && p.sheet === wbsT.L.sheet) nz.add(norm(p.fsli));
    }
    const wcf = entries().find((e) => /^WCF/.test(e.name));
    if (wcf && nz.size) {
      const added: string[] = [];
      for (let guard = 0; guard < 40; guard++) {
        const now = readWorkbook(zipFn(files), (n) => n === '보고서BS' || n === wcf.name);
        const bs = now.find((x) => x.name === '보고서BS'), cf = now.find((x) => x.name === wcf.name);
        if (!bs || !cf) break;
        // 열쇠 = SUMIF 의 조건 칸(제이 보고서BS 는 F열, 아비즈는 A열, WCF 는 A열) 글자.
        const keyRows = (sh: SheetData) => {
          const out: { key: string; row: number; text: string }[] = [];
          for (const [ref, v] of sh.cells) {
            if (colOf(ref) !== 'B' || !/SUMIF/i.test(v.formula ?? '')) continue;
            const crit = /SUMIF\s*\([^,]+,\s*\$?([A-Z]{1,3})\$?\d+/i.exec(v.formula!)?.[1] ?? 'A';
            const t = sh.cells.get(`${crit}${rowOf(ref)}`)?.text ?? '';
            if (t) out.push({ key: norm(t), row: rowOf(ref), text: t.trim() });
          }
          return out.sort((a, b) => a.row - b.row);
        };
        const bsKeys = keyRows(bs), cfKeys = keyRows(cf);
        // WCF 의 SUMIF 가 B열에 없는 틀(마크베이스 C·D열, 2026-12-10)은 열쇠를 못 읽는다 — 과목마다 「자리를 찾지 못했습니다」를 늘어놓지 말고 건너뛴다.
        if (!cfKeys.length) { if (guard === 0) report.notes.push(`${wcf.name}: B열 SUMIF 줄이 없어 빠진 과목 줄 넣기는 건너뛰었습니다.`); break; }
        const have = new Map(cfKeys.map((k) => [k.key, k.row]));
        const i = bsKeys.findIndex((k) => !have.has(k.key) && nz.has(k.key));
        if (i < 0) break;
        const nextRow = bsKeys.slice(i + 1).map((k) => have.get(k.key)).find((r) => r != null);
        const prevRow = bsKeys.slice(0, i).reverse().map((k) => have.get(k.key)).find((r) => r != null);
        const after = nextRow != null ? nextRow - 1 : prevRow;
        const tmpl = prevRow ?? nextRow;
        if (after == null || tmpl == null) { report.notes.push(`${wcf.name}: 「${bsKeys[i].text}」 줄을 넣을 자리를 찾지 못했습니다.`); nz.delete(bsKeys[i].key); continue; }
        insertRowsBook(files, entries().map((e) => ({ name: e.name, part: e.part })), wcf.name, after, 1, dec, enc, insertRowsAfter);
        const n = after + 1;
        const edits: CellEdit[] = [{ ref: `A${n}`, text: bsKeys[i].text }];
        for (let c = 2; c <= 5; c++) {
          const f = cf.cells.get(`${colName(c)}${tmpl}`)?.formula;
          if (f) edits.push({ ref: `${colName(c)}${n}`, formula: moveRelative(f, n - (tmpl > after ? tmpl + 1 : tmpl), 0) });
        }
        files[wcf.part] = enc(setCells(dec(files[wcf.part]), edits));
        added.push(`${bsKeys[i].text}(${n}행)`);
      }
      if (added.length) report.notes.push(`${wcf.name}: 보고서BS 에는 있고 WCF 에 없던 과목 줄을 넣었습니다 — ${added.join(', ')}. 현금흐름 배분 칸은 비어 있습니다.`);
    }
  }

  // ⑥-4 회사 재무제표 붙인 시트(명진 「제조원가명세(PBC)」) — 맨 앞에 올해 묶음.
  rollPbcSheets(files, entries, pbc, pbcOrig, o, term, report);

  // ⑥-5 분석적 검토 8110 시트는 일반조서(일반관리조서) 것 — 정산표에서 뺀다(명진 「8110ARP_BS·PL」, 사용자 2026-12-07).
  //     정산표의 다른 시트가 가리키면 #REF! 가 되니 그때는 남기고 알린다.
  {
    const gone = entries().filter((e) => /^8110/.test(e.name)).map((e) => e.name);
    if (gone.length) {
      const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const refBy = entries().filter((e) => !gone.includes(e.name)
        && gone.some((g) => new RegExp(`(?:'${esc(g)}'|${esc(g)})!`).test(dec(files[e.part])))).map((e) => e.name);
      if (refBy.length) report.notes.push(`${gone.join(' · ')}: 일반조서 시트지만 ${refBy.join(' · ')} 가 가리켜 남겨 두었습니다.`);
      else { const done = removeSheets(files, gone); if (done.length) report.notes.push(`${done.join(' · ')} 시트를 뺐습니다 — 분석적 검토는 일반조서(8110)에서 합니다.`); }
    }
  }

  // ⑦ 시트 이름 _FY25 → _FY26
  const yy = (n: number) => String(n % 100).padStart(2, '0');
  const fromY = yy(Number(o.prevEnd.slice(0, 4))), toY = yy(Number(o.closing.slice(0, 4)));
  const ren = new Map<string, string>();
  for (const e of entries()) if (new RegExp(`FY${fromY}$`).test(e.name)) ren.set(e.name, e.name.replace(new RegExp(`FY${fromY}$`), `FY${toY}`));
  if (ren.size) {
    let wb = dec(files['xl/workbook.xml']);
    for (const [a, b] of ren) wb = wb.replace(new RegExp(`(<sheet\\b[^>]*\\bname=")${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(")`), `$1${b}$2`);
    files['xl/workbook.xml'] = enc(wb);
    for (const e of entries()) files[e.part] = enc(renameSheetRefs(dec(files[e.part]), ren));
    report.renamed = [...ren];
    report.notes = report.notes.map((n) => [...ren].reduce((x, [from, to]) => x.split(`${from}:`).join(`${to}:`), n));
  }
  try { report.notes.push(...reportKeyGaps(readWorkbook(zipFn(files)))); } catch { /* 검사는 못 해도 파일은 낸다 */ }
  dropCalcChain(files);
  forceRecalc(files);
  return { bytes: zipFn(files), report };
}

/**
 * **기말 갱신** — 중간감사 정산표(이미 이월한 것, 주석 시트가 붙어 있어도 된다)의 **회사제시 열만** 기말 회사 재무제표로 바꾼다.
 * (사용자 2026-10-05 「기말감사 때 중간감사 정산표에 기말 제시 재무제표를 당기에 넣어야 한다」)
 *   · 열 끼우기·한 해 밀기·A500·SCE·보고서 머리·시트 이름은 건드리지 않는다 — 중간 이월에서 이미 했다.
 *   · 수정분개(DR·CR)도 그대로 — 중간감사 때는 수정분개가 생기지 않는다(사용자).
 *   · 계정 짝은 이월과 같은 차례(고른 짝 → 이름 → 전기 금액 → 과목). 전기 금액은 중간 정산표의 전기 열과 댄다.
 *   · 회사제시 날짜 칸(값이면)은 기준일로. 받을 줄이 없는 계정은 이월처럼 「새 줄 · 이 줄에 더하기 · 넣지 않기」.
 * 다른 시트(주석 시트·대사표·정산표연결·보고서)는 바이트 그대로다(새 계정 줄을 넣으면 그 줄을 가리키는 범위만 밀린다) — 주석의 파란 칸이 새 숫자를 따라온다.
 */
export function refreshWtb(bytes: Uint8Array, o: WtbRollOptions, unzipFn: (b: Uint8Array) => Record<string, Uint8Array>, zipFn: (f: Record<string, Uint8Array>) => Uint8Array): { bytes: Uint8Array; report: WtbRollReport } {
  const files = unzipFn(bytes);
  // 공유 수식은 **정산표 표 시트만** 푼다 — 주석 시트·보고서 등 다른 시트는 바이트 그대로 둔다.
  const tableNames = new Set(readWorkbook(bytes).filter((sh) => readLayout(sh)).map((sh) => sh.name));
  for (const e of sheetEntries(files)) if (tableNames.has(e.name)) files[e.part] = enc(unshareFormulas(dec(files[e.part])));
  const { inserted, notes } = insertNewRows(files, o.place ?? [], zipFn);
  const book = readWorkbook(zipFn(files));
  const partOf = (name: string) => sheetEntries(files).find((e) => e.name === name)!.part;
  const report: WtbRollReport = { term: 0, tables: [], filled: [], unmatched: [], renamed: [], notes: [...notes] };
  const closing = excelSerial(o.closing)!;
  const prevYear = Number(o.prevEnd.slice(0, 4));
  const ni = netIncomeOf(o.tb ?? []);
  let found = 0;
  for (const sh of book) {
    const L = readLayout(sh);
    if (!L) continue;
    found++;
    if (L.kind === 'BS') report.term = L.curTerm ?? 0;
    const pc = L.history.get(prevYear);
    if (pc == null) report.notes.push(`${L.sheet}: 전기(${prevYear}) 열을 찾지 못했습니다 — 중간 이월을 한 정산표인지 보십시오. 전기 금액으로 짝 찾기는 쓰지 않습니다.`);
    const lines = linesFor(L, o.tb ?? [], o.pair);
    if (L.kind === 'MC' && !lines.length) report.notes.push(`${L.sheet}: 짝지은 제조원가명세서가 없어 회사제시를 0 으로 두었습니다.`);
    const shift = (r: number) => { let x = r; for (const n of [...(inserted.get(L.sheet) ?? [])].sort((a, b) => a - b)) if (n <= x) x++; return x; };
    const alias = new Map((o.place ?? []).filter((p) => p.sheet === L.sheet).map((p) => [pairKey(p.name, p.to === 'row' ? p.group : undefined), p.to === 'row' ? { label: norm(p.label), row: p.row != null ? shift(p.row) : undefined } : { label: norm(p.name) }] as [string, { label: string; row?: number }]));
    const m = matchTb(sh, L, lines, alias, ni, pc ?? undefined);
    report.unmatched.push(...m.unmatched.map((x) => ({ ...x, sheet: L.sheet })));
    const edits: CellEdit[] = [];
    const C = colName(L.cur);
    const d = sh.cells.get(`${C}${L.yearRow}`);
    if (d && !d.formula && d.num != null) edits.push({ ref: `${C}${L.yearRow}`, num: closing });
    // 회사제시 날짜가 왼쪽 머리 칸 식(라이언로켓 「=B2」)이면 그 칸을 기준일로, 회사제시는 식을 다시 넣어 묵은 계산값을 지운다.
    const hr = d?.formula && /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(d.formula.trim());
    if (hr && colNum(hr[1]) < L.cur && Number(hr[2]) < L.yearRow) {
      const t = sh.cells.get(`${hr[1]}${hr[2]}`);
      if (!t?.formula && yearOfSerial(t?.num) != null) edits.push({ ref: `${hr[1]}${hr[2]}`, num: closing }, { ref: `${C}${L.yearRow}`, formula: d!.formula! });
    }
    // 머리 A1~A3 의 기준일 글자(인코어 WBS A2 「2026-06-30」)가 옛 회사제시 날짜와 같으면 새 기준일로.
    if (d?.num != null) {
      const oldIso = isoOfSerial(d.num);
      for (let r = 1; r <= 3; r++) {
        const a = sh.cells.get(`A${r}`);
        if (a && !a.formula && a.text?.trim() === oldIso) edits.push({ ref: `A${r}`, text: o.closing });
      }
    }
    let zeroed = 0;
    for (const r of L.accounts) {
      const old = sh.cells.get(`${C}${r}`);
      if (old?.formula) continue;                 // 회사제시가 식인 줄(합계 줄 등)은 그대로
      const v = m.sums.get(r);
      if (v) { edits.push({ ref: `${C}${r}`, num: Math.round(v.value) }); report.filled.push({ sheet: L.sheet, row: r, label: sh.cells.get(`${colName(L.acct)}${r}`)?.text ?? '', value: Math.round(v.value), from: v.from, how: v.how }); }
      else if (old?.num) { edits.push({ ref: `${C}${r}`, num: 0 }); zeroed++; }
    }
    if (edits.length) files[partOf(L.sheet)] = enc(setCells(dec(files[partOf(L.sheet)]), edits));
    report.tables.push({ sheet: L.sheet, insertedAt: '', prior: pc != null ? colName(pc) : '', company: `${C}열 → ${o.closing}`, zeroed, normalized: 0, hidden: '' });
  }
  if (!found) throw new Error('정산표 표(WBS·WPL — 머리 「과목」, 올해 묶음 「DR | CR」)를 찾지 못했습니다.');
  // 같은 해 반기 정산표에서 시작 — 올해 A500 수정분개를 비운다(B2 는 올해 연말).
  if (o.clearAdj) clearA500(files, sheetEntries(files), o, excelSerial(o.yearEnd)!, report);
  // SCE 는 「(당기말)」 날짜·「BS일」 칸만 기준일로(2026.09.30 → 2026.12.31). 금액·식은 그대로.
  const sce = sheetEntries(files).find((e) => /^SCE/.test(e.name));
  if (sce) {
    const x = dec(files[sce.part]);
    const ed = sceDateEdits(x, sharedStrings(files), o.prevEnd, o.closing, 'cClose');
    if (ed.length) files[sce.part] = enc(setCells(x, ed));
  }
  // 보고서 시트도 공유 수식을 푼다 — 안 풀면 오른쪽 표 식이 첫 칸만 읽혀 검사가 헛짚는다(값은 그대로)
  for (const e of sheetEntries(files)) if (/^(보고서|Dart_?)(BS|PL)/i.test(e.name)) files[e.part] = enc(unshareFormulas(dec(files[e.part])));
  try { report.notes.push(...reportKeyGaps(readWorkbook(zipFn(files)))); } catch { /* 검사는 못 해도 파일은 낸다 */ }
  dropCalcChain(files);
  forceRecalc(files);
  return { bytes: zipFn(files), report };
}

/**
 * 회사 재무제표를 그대로 붙여 둔 시트(명진 「제조원가명세(PBC)」, 2026-12-07) — 정산표 표(DR | CR)가 아니라
 * A1 「과 목」, B1 「제 18 (당)기 [2025/01/01 ~ 2025/12/31]」, 그 오른쪽으로 해마다 같은 너비의 묶음이 쌓인 더존 모양.
 * 해마다 맨 왼쪽(B)에 새 묶음을 끼우고 회사 자료를 붙였다 — 이월도 그렇게 한다.
 */
interface PbcSheet { sheet: string; sh: SheetData; width: number; kind: 'MC' | 'BS' | 'PL' }
const PBC_HEAD = /제\s*\d+\s*\((?:당|전)\)\s*기\s*\[\s*\d{4}[./-]\d{1,2}[./-]\d{1,2}\s*~\s*\d{4}[./-]\d{1,2}[./-]\d{1,2}\s*\]/;
function pbcSheets(sheets: SheetData[]): PbcSheet[] {
  const out: PbcSheet[] = [];
  for (const sh of sheets) {
    if (readLayout(sh) || norm(sh.cells.get('A1')?.text) !== '과목' || !PBC_HEAD.test(sh.cells.get('B1')?.text ?? '')) continue;
    // 묶음 너비 — 바로 앞 해(기수 −1) 머리가 있는 열까지. 병합된 B1:C1 의 C1 에 옛 글자(「제 13 기」)가 숨어 있기도 하다(명진) — 기수로 가린다.
    //   rollWtb 가 병합(B1:C1)으로 한 번 더 맞춘다.
    const t0 = termOf(sh.cells.get('B1')?.text);
    let width = 0;
    for (let c = 3; c <= 8; c++) if (t0 != null && termOf(sh.cells.get(`${colName(c)}1`)?.text) === t0 - 1) { width = c - 2; break; }
    if (!width) width = 2;
    const n = sh.name.replace(/\s/g, '');
    const kind = /원가/.test(n) ? 'MC' : /손익|PL/i.test(n) ? 'PL' : /재무상태|대차|BS/i.test(n) ? 'BS' : null;
    if (kind) out.push({ sheet: sh.name, sh, width, kind });
  }
  return out;
}

function rollPbcSheets(files: Record<string, Uint8Array>, list: () => { name: string; part: string }[], pbc: PbcSheet[], orig: Map<string, string>,
  o: WtbRollOptions, term: number | null, report: WtbRollReport): void {
  const slash = (iso: string) => iso.replace(/-/g, '/');
  const start = (() => { const d = new Date(`${o.prevEnd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
  for (const p of pbc) {
    const part = list().find((e) => e.name === p.sheet)?.part;
    const before = orig.get(p.sheet);
    if (!part || before == null) continue;
    // 이월이 민 수식(다른 시트 참조가 올해 열로 간 것)은 새 묶음의 수식이 된다 — 옛 묶음은 원래 수식 그대로(작년 열을 가리켜야 한다).
    const rolled = readSheetXml(dec(files[part]));
    // 기수 — 정산표에서 못 읽었으면 이 시트 작년 묶음(B1) + 1.
    const b1 = termOf(p.sh.cells.get('B1')?.text);
    const n = term ?? (b1 != null ? b1 + 1 : '?');
    files[part] = enc(before);
    insertColumns(files, list().map((e) => ({ name: e.name, part: e.part })), p.sheet, 2, p.width, dec, enc);
    // 회사 자료 — 짝(pair)이 있으면 그것, 없으면 이름이 가장 많이 맞는 시트.
    const labels = new Map<number, string>();
    for (const [ref, v] of p.sh.cells) if (colOf(ref) === 'A' && v.text) labels.set(rowOf(ref), bare(v.text));
    const pool = (o.tb ?? []).filter((t) => (p.kind === 'MC' ? t.section === '원가' : t.src === p.kind));
    const srcs = [...new Set(pool.map((t) => t.src ?? ''))];
    const want = o.pair?.[p.sheet];
    const score = (s: string) => pool.filter((t) => (t.src ?? '') === s && [...labels.values()].includes(bare(t.name))).length;
    const src = want && srcs.includes(want) ? want : srcs.sort((a, b) => score(b) - score(a))[0];
    const lines = src != null ? pool.filter((t) => (t.src ?? '') === src) : [];
    const valOf = new Map<string, number>();
    const subtotal = new Set<string>();
    for (const t of lines) { if (!valOf.has(bare(t.name))) valOf.set(bare(t.name), t.bal); if (t.subtotal) subtotal.add(bare(t.name)); }
    const edits: CellEdit[] = [
      { ref: 'B1', text: `제 ${n} (당)기   [${slash(start)} ~ ${slash(o.closing)}]` },
    ];
    const head2 = p.sh.cells.get('B2')?.text; if (head2) edits.push({ ref: 'B2', text: head2 });
    let filled = 0;
    const used = new Set<string>();
    const maxRow = Math.max(...[...p.sh.cells.keys()].map(rowOf));
    for (let r = 3; r <= maxRow; r++) {
      const key = labels.get(r);
      const v = key ? valOf.get(key) : undefined;
      let placed = false, byFormula = false;
      for (let k = 0; k < p.width; k++) {
        const ref = `${colName(2 + k)}${r}`;
        const f = rolled.get(ref)?.formula, old = p.sh.cells.get(ref);
        if (f) { edits.push({ ref, formula: f }); byFormula = true; continue; }
        if (old?.num != null) { if (v != null) { edits.push({ ref, num: v }); placed = true; filled++; } }
      }
      if (byFormula && key) used.add(key);   // 식으로 나오는 합계 줄(당기총공사비용) — 회사 값을 덮지 않는다
      // 작년엔 빈 줄인데 올해 금액이 있으면 — 들여쓴 세목은 안쪽 열, 머리 줄은 바깥 열. 합계 줄(「ⅩⅠ. 합계」)은 작년처럼 비워 둔다.
      if (key && subtotal.has(key) && !placed && !byFormula) { used.add(key); continue; }
      if (!placed && v && !byFormula) {
        const inner = /^\s/.test(p.sh.cells.get(`A${r}`)?.text ?? '');
        edits.push({ ref: `${colName(inner ? 2 : 1 + p.width)}${r}`, num: v }); placed = true; filled++;
      }
      if (placed && key) used.add(key);
    }
    let xml = setCells(dec(files[part]), edits);
    // 새 묶음의 서식 — 끼운 칸은 모두 B 서식을 받는다. 바깥 열들은 옛 묶음의 같은 열 서식으로.
    for (let k = 1; k < p.width; k++) {
      const to = colName(2 + k), from = colName(2 + k + p.width);
      const styles = new Map<string, string>();
      for (const m of xml.matchAll(new RegExp(`<c\\b[^>]*\\br="${from}(\\d+)"[^>]*>`, 'g'))) styles.set(m[1], /\bs="(\d+)"/.exec(m[0])?.[1] ?? '');
      xml = xml.replace(new RegExp(`(<c\\b[^>]*\\br="${to}(\\d+)")([^>]*>|[^>]*/>)`, 'g'), (m, head: string, r: string, rest: string) => {
        const s = styles.get(r); if (s == null) return m;
        const h = head.replace(/\s+s="\d+"/, '') + (s ? ` s="${s}"` : '');
        return `${h}${rest.replace(/\s+s="\d+"/, '')}`;
      });
    }
    files[part] = enc(xml);
    const miss = lines.filter((t) => !used.has(bare(t.name)) && t.bal).map((t) => t.name.trim());
    report.notes.push(!lines.length
      ? `${p.sheet}: 회사 ${p.kind === 'MC' ? '원가명세서' : p.kind === 'BS' ? '재무상태표' : '손익계산서'} 자료가 없어 새 묶음(B열)을 머리만 두고 비워 두었습니다.`
      : `${p.sheet}: 맨 앞(B열)에 제${n}기 묶음을 끼우고 회사 자료 ${filled}칸을 붙였습니다(작년 묶음은 오른쪽으로).`
        + (miss.length ? ` 줄을 못 찾은 회사 과목 — ${miss.slice(0, 5).join(' · ')}${miss.length > 5 ? ' …' : ''}.` : ''));
  }
}

/** A500 시트 — 이름 「A500…」·「수정집계」·「수정사항집계」·「수정사항」(명진 2026-12-07), 아니면 A1 제목으로. */
const A500_NAME = /^A500|수정(사항)?집계|^수정사항$/;
const A500_TITLE = /^A500|수정사항집계/;

/**
 * A500(수정사항집계표) — 머리 「계정과목」~「합계」 사이 분개를 비우고, B2 = 올해 연말, 작성자·검토자(회사 담당).
 * 수정집계 시트가 여럿이면(인코어 「수정집계_FY25」·「수정집계_FY26」) 올해 연도(FY26·2026)가 이름에 든 것 — 없으면 첫 장.
 */
function clearA500(files: Record<string, Uint8Array>, list: { name: string; part: string }[], o: WtbRollOptions, yearEnd: number, report: WtbRollReport): void {
  let all = list.filter((e) => A500_NAME.test(e.name));
  // 시트 이름이 달라도 A1 제목이 「A500 수정사항집계표」면 그것(명진 「수정사항」).
  if (!all.length) { const s = sharedStrings(files); all = list.filter((e) => A500_TITLE.test(cellText(dec(files[e.part]), 'A1', s).replace(/\s/g, ''))); }
  const yy = o.yearEnd.slice(2, 4), yyyy = o.yearEnd.slice(0, 4);
  // 「A500-26」(태양빛 — 「A500-25」는 전기 기초수정이라 건드리면 안 된다, 2026-12-09)처럼 끝 두 자리 해도.
  const yearRe = new RegExp(`(?:FY\\s*(?:${yyyy}|${yy})|${yyyy})(?!\\d)|[-_\\s]${yy}$`, 'i');
  const a500 = all.find((e) => yearRe.test(e.name)) ?? all[0];
  if (!a500) return;
  const sh = readSheetXml(dec(files[a500.part]));
  const edits: CellEdit[] = [];
  let headRow = 0, sumRow = 0;
  const sstr = sharedStrings(files);
  const ax = dec(files[a500.part]);
  const txtOf = new Map([...sh.keys()].map((ref) => [ref, cellText(ax, ref, sstr)]));
  for (const ref of [...sh.keys()].sort((a, b) => rowOf(a) - rowOf(b))) {
    const t = (txtOf.get(ref) ?? '').replace(/\s/g, '');
    if (!headRow && /계정과목/.test(t)) headRow = rowOf(ref);
    if (!sumRow && headRow && t === '합계' && rowOf(ref) > headRow) sumRow = rowOf(ref);
  }
  let cleared = 0;
  for (const [ref, v] of sh) {
    const r = rowOf(ref);
    if (headRow && sumRow && r > headRow + 1 && r < sumRow && (v.num != null || v.text != null || v.formula)) { edits.push({ ref, clear: true }); if (v.num) cleared++; }
    if (ref === 'B2') edits.push({ ref, num: yearEnd });
    const txt = txtOf.get(ref) ?? '';
    if (o.companyAuthor && /작성자\s*:/.test(txt)) edits.push({ ref, text: txt.replace(/(작성자\s*:\s*)([^님]*?)(\s*님|$)/, `$1${o.companyAuthor}$3`) });
    if (o.companyReviewer && /검토자\s*:/.test(txt)) edits.push({ ref, text: txt.replace(/(검토자\s*:\s*)([^님]*?)(\s*님|$)/, `$1${o.companyReviewer}$3`) });
  }
  if (edits.length) files[a500.part] = enc(setCells(dec(files[a500.part]), edits));
  if (!headRow || !sumRow) report.notes.push(`${a500.name}: 수정분개 표(머리 「계정과목」~「합계」)를 찾지 못해 비우지 않았습니다.`);
  else if (o.clearAdj) report.notes.push(`${a500.name}: 올해 수정분개(금액 칸 ${cleared}개)를 비웠습니다 — WBS·WPL 의 DR·CR 이 0 이 됩니다.`);
}

const escXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// openpyxl 이 쓴 글자는 「&#44228;」 꼴(태양빛 A500-26, 2026-12-09) — 숫자 참조도 푼다.
const unescXml = (s: string) => s.replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d))).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'");

function sharedStrings(files: Record<string, Uint8Array>): string[] | null {
  const x = files['xl/sharedStrings.xml']; if (!x) return null;
  return [...dec(x).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => [...m[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unescXml(t[1])).join(''));
}
/** 칸 글자 — 공유문자열이면 풀어서. */
function cellText(xml: string, ref: string, sstr: string[] | null): string {
  const m = new RegExp(`<c\\b[^>]*\\br="${ref}"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)`).exec(xml);
  if (!m) return '';
  const full = m[0];
  const t = /\bt="([^"]*)"/.exec(full)?.[1];
  const body = m[2] ?? '';
  if (t === 's') { const v = /<v>(\d+)<\/v>/.exec(body)?.[1]; return v != null && sstr ? sstr[Number(v)] ?? '' : ''; }
  if (t === 'inlineStr') return [...body.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((x) => unescXml(x[1])).join('');
  if (t === 'str') return unescXml(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? '');
  return '';
}

/**
 * Dart_BS · Dart_PL(세원특수금속) — 한 시트에 당기·전기 묶음이 둘 있다.
 *   왼쪽: C·D 「2025.12.31」(=SUMIF WBS 수정후) · E·F 「2024.12.31」(=SUMIF WBS 전기) — 글자 날짜.
 *   오른쪽(DART 붙여 넣은 표): J·K 「제 24(당) 기」(=C5 링크) · L·M 「제 23(전) 기」(DART 에서 붙인 글자 금액).
 * 머리(1~8행): 글자 날짜 작년 결산일 → 올해 기준일, 그 전해 결산일 → 작년 결산일, 기수 +1((당)·(전) 모양 그대로).
 * 전기 칸 = **작년 당기 칸**: 당기 칸이 식이면 같은 시트 당기 열 → 전기 열(C→E, J→L), WBS·WPL 수정후 열 → 새 전기 열로 옮긴 식,
 *   값이면 그 값, 비었으면 비운다(두 해 전 숫자가 남지 않게). 전기 칸이 이미 식이면(왼쪽 E·F) 그대로 둔다.
 */
export function rollDartSheet(xml0: string, sstr: string[] | null, prevEndIso: string, closingIso: string, adjToPrior: Map<string, [string, string]>): { xml: string; n: number } {
  // 공유 수식을 풀어야 J8 「=C9」 같은 칸이 식으로 읽힌다(안 풀면 값으로 보여 전기 칸에 숫자가 박힌다).
  const xml = unshareFormulas(xml0);
  const sh = readSheetXml(xml);
  const prevOldIso = `${Number(prevEndIso.slice(0, 4)) - 1}${prevEndIso.slice(4)}`;
  const dateRe = /((?:19|20)\d{2})([.\-/])(\d{1,2})\2(\d{1,2})/;
  const isoOf = (m: RegExpExecArray) => `${m[1]}-${m[3].padStart(2, '0')}-${m[4].padStart(2, '0')}`;
  const edits: CellEdit[] = [];
  // 머리 — 줄마다 날짜·기수 칸을 모아, 왼쪽부터 (당기, 전기) 짝.
  const pairs: [number, number][] = [];
  let headLast = 0;
  for (let r = 1; r <= 8; r++) {
    const hits: { c: number; k: number }[] = [];
    const rowEdits: CellEdit[] = [];
    for (let c = 1; c <= 30; c++) {
      const ref = `${colName(c)}${r}`;
      if (sh.get(ref)?.formula) continue;
      const t = cellText(xml, ref, sstr);
      const m = dateRe.exec(t);
      if (m) {
        const iso = isoOf(m);
        const to = iso === prevEndIso ? closingIso : iso === prevOldIso ? prevEndIso : null;
        if (to) rowEdits.push({ ref, text: t.replace(m[0], `${to.slice(0, 4)}${m[2]}${to.slice(5, 7)}${m[2]}${to.slice(8)}`) });
        hits.push({ c, k: Number(iso.replace(/-/g, '')) });
        continue;
      }
      const tm = termOf(t);
      if (tm != null && /기/.test(t)) { rowEdits.push({ ref, text: reTerm(t, tm + 1, /\(\s*전\s*\)/.test(t)) }); hits.push({ c, k: tm }); }
    }
    const before = pairs.length;
    for (let i = 0; i + 1 < hits.length; i++) if (hits[i].k > hits[i + 1].k) { pairs.push([hits[i].c, hits[i + 1].c]); headLast = Math.max(headLast, r); i++; }
    if (pairs.length > before) edits.push(...rowEdits);   // 짝이 나온 줄만 머리(본문 과목 글자는 건드리지 않는다)
  }
  if (!pairs.length) return { xml: xml0, n: 0 };
  // 당기 열 → 전기 열(묶음 너비만큼 — C·D → E·F, J·K → L·M)
  const toPrior = new Map<string, string>();
  for (const [a, b] of pairs) for (let c = a; c < b; c++) toPrior.set(colName(c), colName(c + (b - a)));
  const mapF = (f: string) => mapRefs(f, (sname, ref) => {
    const m = sname ? adjToPrior.get(sname) : undefined;
    return ref.replace(/(\$?)([A-Z]{1,3})(?=\$?\d|:|$)/g, (x, d: string, c: string) => (sname ? (m && c === m[0] ? `${d}${m[1]}` : x) : toPrior.has(c) ? `${d}${toPrior.get(c)}` : x));
  });
  let n = 0;
  const maxRow = Math.max(0, ...[...sh.keys()].map(rowOf));
  for (const [cur, pri] of toPrior) for (let r = headLast + 1; r <= maxRow; r++) {
    const p = sh.get(`${pri}${r}`), c = sh.get(`${cur}${r}`);
    if (p?.formula) continue;
    const ref = `${pri}${r}`;
    if (c?.formula) edits.push({ ref, formula: mapF(c.formula) });
    else if (c?.num != null) edits.push({ ref, num: c.num });
    else {
      const ct = cellText(xml, `${cur}${r}`, sstr);
      const amt = (t: string) => !!t.trim() && /^[\s\d,.()\-]+$/.test(t);
      if (amt(ct)) edits.push({ ref, text: ct });
      else if (!ct.trim() && p && (p.num != null || amt(cellText(xml, ref, sstr)))) edits.push({ ref, clear: true });
      else continue;
    }
    n++;
  }
  return { xml: edits.length ? setCells(xml, edits) : xml, n };
}

/**
 * 보고서 칸 검사(세원특수금속 2026-12-14) — 정산표 줄에 금액이 있는데 보고서BS·PL(또는 Dart_BS·PL)의 SUMIF 가
 * 그 줄의 과목(Dart과목) 열쇠를 하나도 안 집으면 보고서 합계가 정산표와 어긋난다(장기매출채권 65,350,735 ·
 * 과목이 빈 「전도금(포천제비용차감)」 −308,417,913 → Dart_BS 대차 차이 373,768,648). 만들 때 알림으로 알린다.
 */
/**
 * SUMIF 조건 칸의 글자 — 「"상품매출"」·「A4」, 시트 이름이 붙은 「보고서PL!A4」(알엑스씨 2026-12-16 — 이 꼴을 못 읽어
 * 보고서PL 이 모든 줄을 「줄이 없다」고 알렸다)도.
 */
function sumifKey(arg: string, self: SheetData, book?: SheetData[]): string {
  const k = arg.replace(/\$/g, '').trim();
  if (/^".*"$/.test(k)) return k.slice(1, -1);
  const m = /^(?:'?([^'!]+)'?!)?([A-Z]{1,3}\d+)$/.exec(k);
  if (!m) return '';
  const sh = !m[1] || m[1] === self.name ? self : book?.find((b) => b.name === m[1]);
  return sh?.cells.get(m[2])?.text ?? '';
}

export function reportKeyGaps(book: SheetData[]): string[] {
  const out: string[] = [];
  const reports = book.filter((s) => /^(보고서|Dart_?)(BS|PL)/i.test(s.name));
  if (!reports.length) return out;
  for (const sh of book) {
    const L = readLayout(sh);
    if (!L || L.kind === 'MC' || L.fsli == null) continue;
    const mine = reports.filter((r) => /BS/i.test(r.name) === (L.kind === 'BS'));
    const keys = new Set<string>();
    const linked = new Set<number>();   // 보고서가 칸을 바로 가리키는 줄(Dart_PL 「=WPL!V84」 법인세등)
    let uses = false;
    for (const r of mine) for (const [, c] of r.cells) {
      if (!c.formula) continue;
      mapRefs(c.formula, (sn, ref) => { const m = /^\$?[A-Z]{1,3}\$?(\d+)$/.exec(ref); if (sn === L.sheet && m) linked.add(Number(m[1])); return ref; });
      for (const m of c.formula.matchAll(/SUMIFS?\(\s*'?([^'!(),]+)'?!\$?[A-Z]{1,3}\$?\d*:\$?[A-Z]{1,3}\$?\d*\s*,\s*([^,]+?)\s*,/gi)) {
        if (m[1] !== L.sheet) continue;
        uses = true;
        const t = sumifKey(m[2], r, book);
        if (t) keys.add(norm(t));
      }
    }
    if (!uses) continue;
    const miss: string[] = [];
    // 계정 줄 + 과목 칸이 빈 줄(세원 「전도금(포천제비용차감)」 — 계정 줄로 안 잡힌다)도 본다. 식 칸(합계)은 뺀다.
    //   계정 줄 사이에 있고 머리·합계 이름(Ⅰ. · (1) · 총계·합계)이 아닌 줄만 — 엑셀이 저장한 파일은 공유 수식이라 식 칸이 값으로 읽힐 수 있다.
    const lo = Math.min(...L.accounts), hi = Math.max(...L.accounts);
    for (let row = lo; row <= hi; row++) {
      const cv = sh.cells.get(`${colName(L.cur)}${row}`);
      if (!cv || cv.formula || L.derived.includes(row)) continue;
      const v = cv.num;
      const lb = sh.cells.get(`${colName(L.acct)}${row}`)?.text?.trim() ?? '';
      if (!v || (!L.accounts.includes(row) && (!lb || /^([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|[IVX]+\.|\(\d+\)|\d+\))|총계|합계|소계/.test(lb)))) continue;
      const key = sh.cells.get(`${colName(L.fsli)}${row}`)?.text ?? '';
      const name = sh.cells.get(`${colName(L.acct)}${row}`)?.text ?? key;
      if (linked.has(row)) continue;
      if (!key.trim()) miss.push(`${name.trim()}(${row}행, 과목 빈칸) ${Math.round(v).toLocaleString('ko-KR')}`);
      else if (!keys.has(norm(key))) miss.push(`${name.trim()}(${row}행, 과목 「${key.trim()}」) ${Math.round(v).toLocaleString('ko-KR')}`);
    }
    if (miss.length) out.push(`${L.sheet}: 회사제시 금액이 있는데 ${mine.map((r) => r.name).join('·')} 에 줄이 없습니다 — ${miss.join(' · ')}. 보고서 합계가 정산표와 어긋납니다(보고서에 줄을 넣거나 과목을 고르십시오).`);
    for (const r of mine) { const m = rightBlockGaps(r, sh, L); if (m) out.push(m); }
  }
  return out;
}

/**
 * 보고서 오른쪽 표(DART 공시 모양) 검사(세원특수금속 2026-12-14) — 왼쪽 SUMIF 줄에 금액이 있는데 오른쪽 표의 어느 식도
 * 그 칸을 안 가리키면, 작년 공시에 없던 과목(상품·부가세대급금 …)이 오른쪽 표에서 빠져 대차가 어긋난다.
 * 오른쪽 표 = 왼쪽 SUMIF 열 가운데 맨 오른쪽 열 + 1(합계 열) 보다 오른쪽 열의 식. 오른쪽 표가 없는 보고서는 보지 않는다.
 * 금액은 캐시 값 대신 정산표에서 직접 더한다(엔진이 만든 파일은 다시 계산 전이라 캐시가 없다).
 */
function rightBlockGaps(rep: SheetData, sh: SheetData, L: TableLayout): string | null {
  const sumifs: { col: number; row: number; key: string; neg: boolean }[] = [];
  for (const [ref, c] of rep.cells) {
    const m = c.formula && /^(-?)SUMIFS?\(\s*'?([^'!(),]+)'?!\$?[A-Z]{1,3}\$?\d*:\$?[A-Z]{1,3}\$?\d*\s*,\s*([^,]+?)\s*,/i.exec(c.formula.trim());
    if (!m || m[2] !== L.sheet) continue;
    const key = sumifKey(m[3], rep);
    const [, cl, rw] = /^([A-Z]+)(\d+)$/.exec(ref)!;
    if (key.trim()) sumifs.push({ col: colNum(cl), row: Number(rw), key: norm(key), neg: m[1] === '-' });
  }
  if (!sumifs.length) return null;
  const curCol = Math.min(...sumifs.map((s) => s.col));          // 당기 SUMIF 열(C) — 전기(E)는 보지 않는다
  const edge = Math.max(...sumifs.map((s) => s.col)) + 1;         // 왼쪽 합계 열(F)까지가 왼쪽 표
  const picked = new Set<string>();
  let right = false;
  for (const [ref, c] of rep.cells) {
    if (!c.formula || colNum(/^[A-Z]+/.exec(ref)![0]) <= edge) continue;
    for (const m of c.formula.matchAll(/(?<![!A-Z$])\$?([A-Z]{1,3})\$?(\d+)(?::\$?([A-Z]{1,3})\$?(\d+))?(?![(!])/g)) {
      const c1 = colNum(m[1]), r1 = Number(m[2]), c2 = m[3] ? colNum(m[3]) : c1, r2 = m[4] ? Number(m[4]) : r1;
      if (c1 > curCol || c2 < curCol) continue;
      right = true;
      for (let r = r1; r <= r2; r++) picked.add(`${r}`);
    }
  }
  if (!right) return null;
  const amt = new Map<string, number>();
  for (const row of L.accounts) {
    const v = sh.cells.get(`${colName(L.cur)}${row}`)?.num;
    const k = norm(sh.cells.get(`${colName(L.fsli!)}${row}`)?.text ?? '');
    if (v && k) amt.set(k, (amt.get(k) ?? 0) + v);
  }
  const valOf = (s: { key: string; neg: boolean }) => (amt.get(s.key) ?? 0) * (s.neg ? -1 : 1);
  // 오른쪽이 정말 공시 표인지 — 금액 있는 SUMIF 줄 가운데 절반 이상을 가리켜야 한다. 몇 줄만 집는 검산 칸
  //   (라이언로켓 보고서BS 「=B54-D54」·「=B54/1000」·「=B39」, 2026-12-18)을 공시 표로 읽어 헛경고를 냈다.
  const live = sumifs.filter((s) => s.col === curCol && Math.round(valOf(s)) !== 0);
  if (live.filter((s) => picked.has(`${s.row}`)).length * 2 < live.length) return null;
  const miss: string[] = [];
  for (const s of sumifs) {
    if (s.col !== curCol || picked.has(`${s.row}`)) continue;
    const v = valOf(s);
    if (Math.round(v) === 0) continue;
    const name = (rep.cells.get(`B${s.row}`)?.text ?? rep.cells.get(`A${s.row}`)?.text ?? s.key).trim();
    miss.push(`${name}(${colName(s.col)}${s.row}) ${Math.round(v).toLocaleString('ko-KR')}`);
  }
  return miss.length ? `${rep.name}: 왼쪽 표에는 금액이 있는데 오른쪽 공시 표에 줄이 없습니다 — ${miss.join(' · ')}. 오른쪽 표 합계·대차가 어긋납니다(작년 공시에 없던 과목이면 줄을 넣으십시오).` : null;
}

/** 머리(1~8행) — 날짜 일련번호를 map 대로, 「10기」·「제 10 기」를 한 해 앞으로. */
function bumpHeads(xml: string, sstr: string[] | null, dates: Record<number, number>): string {
  const sh = readSheetXml(xml);
  const edits: CellEdit[] = [];
  for (const [ref, v] of sh) {
    if (rowOf(ref) > 8 || v.formula) continue;
    if (v.num != null && dates[v.num] != null) edits.push({ ref, num: dates[v.num] });
    const txt = cellText(xml, ref, sstr);
    if (txt && /\d+\s*기/.test(txt)) edits.push({ ref, text: txt.replace(/(\d+)(\s*기)/g, (_m, n: string, k: string) => `${Number(n) + 1}${k}`) });
  }
  return edits.length ? setCells(xml, edits) : xml;
}

/** SCE 줄 찾기 — B열 「(전기초)·(전기말)·(당기초)·(당기말)」. */
function sceRows(xml: string, sstr: string[] | null) {
  const label = (r: number) => cellText(xml, `B${r}`, sstr);
  const find = (re: RegExp) => { for (let r = 1; r < 80; r++) if (re.test(label(r))) return r; return 0; };
  return { label, pOpen: find(/전기초/), pClose: find(/전기말/), cOpen: find(/당기초/), cClose: find(/당기말/) };
}

/**
 * SCE 날짜 — 줄 머리 「2025.01.01(전기초)」의 날짜와 머리의 「BS일 :」 칸을 작업 건 날짜로 **바로 적는다**.
 * 한 해 더하기가 아니다 — 작년 정산표의 SCE 날짜가 한 해 늦은 채 남아 있었다(알티스트 FY25 Final 「2024.01.01(당기초)」, 사용자 2026-10-28).
 * 전기초 = 작년 결산일 1년 전 다음 날, 전기말 = 작년 결산일, 당기초 = 작년 결산일 다음 날, 당기말 = 기준일(중간이면 기준월 말).
 */
function sceDateEdits(xml: string, sstr: string[] | null, prevEnd: string, closing: string, only?: 'cClose'): CellEdit[] {
  const s = sceRows(xml, sstr);
  const day = (iso: string, add: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + add); return d.toISOString().slice(0, 10); };
  const yearBack = (iso: string) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
  const want: [number, string][] = only ? [[s.cClose, closing]] : [[s.pOpen, day(yearBack(prevEnd), 1)], [s.pClose, prevEnd], [s.cOpen, day(prevEnd, 1)], [s.cClose, closing]];
  const edits: CellEdit[] = [];
  for (const [r, iso] of want) {
    if (!r) continue;
    const t = s.label(r);
    const m = /(?:19|20)\d{2}([.\-/])\d{1,2}\1\d{1,2}/.exec(t);
    if (!m) continue;
    const next = t.replace(m[0], iso.split('-').join(m[1]));
    if (next !== t) edits.push({ ref: `B${r}`, text: next });
  }
  // 머리 「BS일 :」 옆 날짜 칸(값)
  const sh = readSheetXml(xml);
  for (const [ref, v] of sh) {
    if (rowOf(ref) > 6 || v.formula || v.num == null || v.num < 20000 || v.num > 80000) continue;
    const left = cellText(xml, `${colName(colNum(colOf(ref)) - 1)}${rowOf(ref)}`, sstr);
    if (/BS일|기준일|결산일/.test(left.replace(/\s/g, ''))) edits.push({ ref, num: excelSerial(closing)! });
  }
  return edits;
}

/**
 * SCE — 「(전기초)…(전기말)」 · 「(당기초)…(당기말)」 두 표.
 *   · B열 날짜·머리 「BS일」은 작업 건 날짜로(sceDateEdits).
 *   · 전기 사건 줄 = 같은 이름의 당기 사건 줄(링크는 보고서의 올해 열 → 전기 열, 그 밖의 링크는 값으로). 짝 없는 줄은 0.
 *   · 전기초 줄은 식이면 그대로(이미 한 해 앞으로 밀림), 값이면 작년 당기초 값.
 *   · 당기 사건 줄의 **손으로 적은 금액은 0** — 작년 것이다(알티스트 전환사채의상환 -42,948,330 이 남았다). 식(보고서 링크·=-E17)은 그대로.
 *   · 전기말·당기말 줄은 세로 합계 식으로.
 */
function rollSce(xml0: string, sstr: string[] | null, report: WtbRollReport, prevEnd: string, closing: string): string {
  const xml = unshareFormulas(xml0);
  const sh = readSheetXml(xml);
  const { label, pOpen, pClose, cOpen, cClose } = sceRows(xml, sstr);
  if (!pOpen || !pClose || !cOpen || !cClose) { report.notes.push('SCE: 「(전기초)·(전기말)·(당기초)·(당기말)」 줄을 찾지 못해 손대지 않았습니다.'); return xml0; }
  const cols: string[] = [];
  for (let c = 3; c <= 12; c++) { const ref = `${colName(c)}${pOpen - 1}`; if (cellText(xml, ref, sstr)) cols.push(colName(c)); }
  const edits: CellEdit[] = sceDateEdits(xml, sstr, prevEnd, closing);
  // 보고서 올해 열 → 전기 열 (보고서BS: B·C → D·E, 보고서PL 도 같은 모양 — 머리 「n기」 두 개의 간격)
  const toPrior = (f: string) => mapRefs(f, (s, ref) => (s && /^보고서/.test(s) ? ref.replace(/(\$?)([A-Z]{1,3})(?=\$?\d|:|$)/g, (x, d: string, c: string) => (colNum(c) <= 3 ? `${d}${colName(colNum(c) + 2)}` : x)) : ref));
  const curEvents = new Map<string, number>();
  for (let r = cOpen + 1; r < cClose; r++) curEvents.set(norm(label(r)), r);
  for (let r = pOpen + 1; r < pClose; r++) {
    const src = curEvents.get(norm(label(r)));
    for (const c of cols) {
      const ref = `${c}${r}`;
      if (src == null) { if (c !== cols[cols.length - 1] || !sh.get(ref)?.formula) edits.push({ ref, num: 0 }); continue; }
      const v = sh.get(`${c}${src}`);
      if (v?.formula) {
        // 같은 시트 참조만 줄을 옮긴다(=-E15 → =-E9). 다른 시트 링크(보고서PL!C49)는 그 칸 그대로.
        const moved = mapRefs(v.formula, (sname, r2) => (sname ? r2 : moveRelative(r2, r - src, 0)));
        // 보고서의 올해 열(B·C)만 가리키면 전기 열로 바꾼 링크, 그 밖(다른 시트·보고서 전기 열)은 값으로.
        let onlyReports = true;
        mapRefs(moved, (sname, r2) => {
          if (sname && (!/^보고서/.test(sname) || [...r2.matchAll(/[A-Z]+/g)].some((c) => colNum(c[0]) > 3))) onlyReports = false;
          return r2;
        });
        if (onlyReports) edits.push({ ref, formula: toPrior(moved) });
        else edits.push({ ref, num: v.num ?? 0 });
      } else edits.push({ ref, num: v?.num ?? 0 });
    }
  }
  // 전기초 — 작년 당기초 금액(작년 정산표가 보고서와 맞춰 둔 값). 작년 전기초 식(WBS 묶음 기준)은 쓰지 않는다 — 재분류가 두 번 잡힌다.
  for (const c of cols.slice(0, -1)) edits.push({ ref: `${c}${pOpen}`, num: sh.get(`${c}${cOpen}`)?.num ?? 0 });
  // 당기 사건 줄 — 작년에 손으로 적은 금액은 비운다(0).
  const cleared: string[] = [];
  for (let r = cOpen + 1; r < cClose; r++) for (const c of cols) {
    const v = sh.get(`${c}${r}`);
    if (v && !v.formula && v.num) { edits.push({ ref: `${c}${r}`, num: 0 }); cleared.push(`${c}${r}「${label(r).trim()}」 ${v.num.toLocaleString('ko-KR')}`); }
  }
  if (cleared.length) report.notes.push(`SCE: 당기 사건 줄에 작년 금액으로 남아 있던 ${cleared.length}칸을 0 으로 비웠습니다 — ${cleared.join(', ')}. 올해 금액을 넣어 「기말BS 차이」를 0 으로 맞추십시오.`);
  // 말 줄 — 세로 합계
  for (const c of cols) {
    edits.push({ ref: `${c}${pClose}`, formula: `SUM(${c}${pOpen}:${c}${pClose - 1})` });
    edits.push({ ref: `${c}${cClose}`, formula: `SUM(${c}${cOpen}:${c}${cClose - 1})` });
  }
  return setCells(xml, edits);
}

/**
 * 더존 「합계잔액시산표」 시트 → 시산표 줄. 머리 「계 정 과 목」 열 양옆이 차변(잔액·합계) · 대변(합계·잔액).
 * 「<< 자 산 >>」 「[ 유 동 자 산 ]」 「< 당 좌 자 산 >」 머리로 부분·유동을 안다. 머리·합계 줄은 빼고 계정 줄만.
 */
export function tbFromSheet(sh: SheetData): TbLine[] {
  let headRow = 0, nameCol = 0;
  for (const [ref, v] of sh.cells) if (norm(v.text) === '계정과목') { headRow = rowOf(ref); nameCol = colNum(colOf(ref)); break; }
  if (!headRow) throw new Error('시산표에서 「계정과목」 머리를 찾지 못했습니다.');
  const drBal = nameCol - 2, crBal = nameCol + 2;
  const num = (c: number, r: number) => sh.cells.get(`${colName(c)}${r}`)?.num ?? 0;
  const maxRow = Math.max(...[...sh.cells.keys()].map(rowOf));
  const out: TbLine[] = [];
  let section: TbLine['section'] = '자산'; let current = true;
  for (let r = headRow + 1; r <= maxRow; r++) {
    const raw = sh.cells.get(`${colName(nameCol)}${r}`)?.text ?? '';
    const t = norm(raw);
    if (!t) continue;
    if (/^<<.*>>$/.test(t)) { section = /부채/.test(t) ? '부채' : /자본/.test(t) ? '자본' : /손익/.test(t) ? '손익' : '자산'; current = true; continue; }
    if (/^[[<].*[\]>]$/.test(t)) { if (/비유동/.test(t)) current = false; else if (/유동|당좌|재고/.test(t)) current = true; continue; }
    if (/^합계$/.test(t)) continue;
    out.push({ name: raw.trim().replace(/\s+/g, ' '), section, current: section === '손익' ? undefined : current, bal: num(drBal, r) - num(crBal, r) });
  }
  return out;
}

/**
 * 보고서·WCF — 머리(1~8행)의 「11기 | 10기」 또는 「당기 | 전기」 로 당기·전기 열 짝을 알고,
 * 당기 칸이 WBS·WPL 수정후 열 수식인데 전기 칸이 값이면 → 당기 수식의 그 열을 새 전기 열로 바꿔 넣는다.
 */
function fillPriorLinks(xml: string, sstr: string[] | null, adjToPrior: Map<string, [string, string]>): { xml: string; n: number; refs: string[] } {
  const sh = readSheetXml(xml);
  let cur = 0, prior = 0;
  for (let r = 1; r <= 8 && !prior; r++) {
    const hits: number[] = [];
    for (let c = 2; c <= 12; c++) if (/^\s*(\d+\s*기|당\s*기|전\s*기)\s*$/.test(cellText(xml, `${colName(c)}${r}`, sstr))) hits.push(c);
    if (hits.length >= 2) { cur = hits[0]; prior = hits[1]; }
  }
  if (!cur) return { xml, n: 0, refs: [] };
  const edits: CellEdit[] = [];
  const maxRow = Math.max(0, ...[...sh.keys()].map(rowOf));
  for (let r = 3; r <= maxRow; r++) {
    const f = sh.get(`${colName(cur)}${r}`)?.formula;
    const pv = sh.get(`${colName(prior)}${r}`);
    if (!f || pv?.formula) continue;
    let hit = false;
    const g = mapRefs(f, (sname, ref) => {
      const m = sname ? adjToPrior.get(sname) : undefined;
      if (!m) return ref;
      return ref.replace(/(\$?)([A-Z]{1,3})(?=\$?\d|:|$)/g, (x, d: string, c: string) => (c === m[0] ? (hit = true, `${d}${m[1]}`) : x));
    });
    if (!hit) continue;
    edits.push({ ref: `${colName(prior)}${r}`, formula: g });
  }
  return { xml: edits.length ? setCells(xml, edits) : xml, n: edits.length, refs: edits.map((e) => e.ref) };
}

/** 화면용 — 작년 A500 의 작성자·검토자(회사 담당). */
export function wtbA500People(bytes: Uint8Array): { author: string | null; reviewer: string | null } {
  const all = readWorkbook(bytes);
  const sh = all.find((x) => A500_NAME.test(x.name)) ?? all.find((x) => A500_TITLE.test((x.cells.get('A1')?.text ?? '').replace(/\s/g, '')));
  let author: string | null = null, reviewer: string | null = null;
  for (const v of sh?.cells.values() ?? []) {
    const a = /작성자\s*:\s*([^님]*?)\s*(님|$)/.exec(v.text ?? ''); if (a && !author) author = a[1].trim() || null;
    const r = /검토자\s*:\s*([^님]*?)\s*(님|$)/.exec(v.text ?? ''); if (r && !reviewer) reviewer = r[1].trim() || null;
  }
  return { author, reviewer };
}

/**
 * 시산표가 없는 회사 — 재무상태표·손익계산서·제조원가명세서 시트로 시산표 줄을 만든다
 * (사용자 2026-10-03 「모든 회사의 제시재무제표에 시산표가 있지 않다」, 2026-10-05 아비즈 「ERP 재무제표는 형식이 다를 수 있다」·「제조원가명세서 3종」).
 *
 * 두 모양을 같은 규칙으로 읽는다:
 *   더존   — 「Ⅰ. 유동자산」「(1) 당좌자산」 머리 아래 계정을 들여 쓴다. 당기 금액은 안쪽 열(차감 전) 또는 바깥쪽 열.
 *            차감 계정(감가상각누계액 …)은 계정과 같은 깊이, 이름으로 안다.
 *   ERP(아비즈) — 「I. → (1) → 1. → 1) → 1.」 번호가 층층이, 쪽마다 머리(재무상태표·제 15기·계정과목)가 되풀이된다.
 *            차감 계정은 번호 없이 한 단 더 들여 쓴 줄(「단기대여금대손충당금」 — 이름이 엉뚱하게 찍히기도 한다).
 * 계정 줄 = 끝 줄(바로 아래 줄이 더 깊지 않은 줄). 금액 = 「당기」 머리 열부터 「전기」 머리 앞까지의 첫 숫자. 전기도 같게(prior).
 * 재무제표 금액은 성격대로 양수라서 시산표 부호(차변 − 대변)로 바꿔 bal 에 — 자산·비용은 그대로, 부채·자본·수익은 뒤집는다.
 * 제조원가명세서는 보이는 금액 그대로(정산표 WMS 도 양수로 적고 식에서 뺀다).
 */
// 더존 재무상태표는 차감 계정도 양수로 적는다 — 이름으로 차감임을 안다. 알티스트(사용자 2026-10-28):
// 「제품 평가 충당금」·「매도가능증권손상차손누계액」·「유형자산손상차손누계액」·「국고보조금(기 계)」·「전환권조정」(부채 차감)·「미처리결손금」(자본 차감).
const CONTRA = /^(감가상각누계액|대손충당금|정부보조금|국고보조금|현재가치할인차금|손상차손누계액|퇴직연금운용자산|국민연금전환금|사채할인발행차금|전환권조정|신주인수권조정)$|감가상각누계액$|대손충당금$|손상차손누계액$|평가충당금$|^(국고|정부)보조금\(|결손금$|^(감가)?상각누계액_/;
// ↑ 끝 「^(감가)?상각누계액_」 — 알엑스씨(2026-12-16) 더존 「감가상각누계액_비품」「상각누계액_특허권」처럼 자산 이름을 밑줄로 붙인 차감 계정.
/**
 * 당기순이익 — 회사 손익계산서의 「당기순이익(손실)」 줄이 있으면 그 금액, 없으면(시산표) 손익 줄을 더한다.
 * 손익계산서 줄을 그냥 더하면 상품매출원가 안의 「타계정으로대체액 · 기말상품재고액」(양수로 적고 빼는 줄)을 더해 버린다
 * (더그림 2026-09: 회사 −103,061,011 인데 −2,103,435,823 — 미처분이익잉여금 · 당기순이익 나눔이 틀어졌다).
 */
export function netIncomeOf(tb: TbLine[]): number {
  const line = tb.find((t) => t.section === '손익' && t.subtotal && /^당기순(이익|손실|손익)/.test(norm(t.name).replace(/[()]/g, '')));
  if (line) return /손실/.test(norm(line.name)) && !/이익/.test(norm(line.name)) ? -Math.abs(line.bal) : line.bal;
  return tb.filter((t) => t.section === '손익' && !t.subtotal)
    .reduce((a, t) => a - (/^(기말|타계정)/.test(norm(t.name)) ? -t.bal : t.bal), 0);
}

/** 어느 자산의 것인지 이름만으로는 모르는 차감 계정 — 바로 위 계정과 짝을 짓는다. */
const GENERIC_CONTRA = /^(감가상각누계액|대손충당금|정부보조금|국고보조금|현재가치할인차금|손상차손누계액)$/;
/** 매출의 차감 계정 — 더존 손익계산서는 「매출액」 아래에 양수로 적고 합계에서 뺀다(알티스트 매출할인·상품매출에누리와환입, 사용자 2026-10-28). */
const CONTRA_SALES = /매출(할인|에누리|환입)|에누리와?환입$/;
const PAGE_HEAD = /^(재무상태표|대차대조표|손익계산서|포괄손익계산서|제조원가명세서|계정과목|과목|회계단위명.*|회사명.*|\(단위.*)$|^제\d+기/;
/** 합계·이익 같은 계산 줄 — 정산표에 받을 줄이 없어도 「넣을 곳」으로 묻지 않는다. */
// 매출총손실(명진 FY26 중간 — 손실 회사)도 계산 줄이다. 새 계정으로 묻다 WPL 에 「매출총손실」 줄이 생겼다(2026-12-07).
const SUBTOTAL = /총계|합계|총이익|총손실|총손익|영업이익|영업손실|영업손익|차감전|순이익|순손실|순손익|총포괄|기타포괄손익$/;
export function fsFromSheet(sh: SheetData, kind: 'BS' | 'PL' | 'MC', src?: string): TbLine[] {
  let headRow = 0, labelCol = 0;
  for (const [ref, v] of sh.cells) {
    if (/^(과목|계정과목|계정)$/.test(norm(v.text)) && (!headRow || rowOf(ref) < headRow)) { headRow = rowOf(ref); labelCol = colNum(colOf(ref)); }
  }
  if (!headRow) throw new Error(`「${sh.name}」에서 「과목」 머리를 찾지 못했습니다.`);
  const htxt = (c: number) => norm(sh.cells.get(`${colName(c)}${headRow}`)?.text);
  let curCol = 0, priorCol = 0;
  for (let c = labelCol + 1; c <= labelCol + 12; c++) {
    if (!curCol && /당\)?기|^당기/.test(htxt(c))) curCol = c;
    else if (curCol && !priorCol && /전\)?기|^전기/.test(htxt(c))) priorCol = c;
  }
  if (!curCol) curCol = labelCol + 1;
  // 월별 손익계산서(알엑스씨 「월별PL」 2026-12-16 — 「과 목 | 합 계 | 1 월 … 12 월」) — 금액은 합계 칸 하나뿐이다(옆 1월 칸을 잡지 않게).
  //   재고 줄(기초·기말 상품 재고액)의 합계 칸은 열두 달을 더한 값이 아니라 엉뚱한 수라 — 기초 = 첫 달, 기말 = 금액이 있는 마지막 달.
  const monthCols: number[] = [];
  for (let c = labelCol + 1; c <= labelCol + 16; c++) if (/^\d{1,2}월$/.test(htxt(c))) monthCols.push(c);
  const monthly = monthCols.length >= 3;
  const curEnd = monthly ? curCol + 1 : priorCol || curCol + 2, priorEnd = priorCol ? priorCol + (priorCol - curCol) : 0;
  // 금액이 글자로 들어온 ERP(아비즈 「1,177,028,251」·「(1,000)」·「-1,000」)도 숫자로.
  const numOf = (v: { num?: number; text?: string } | undefined) => {
    if (v?.num != null) return v.num;
    const t = (v?.text ?? '').replace(/[\s,원]/g, '');
    const m = /^(\()?(-)?(\d+(?:\.\d+)?)(\))?$/.exec(t);
    return m ? (m[1] || m[2] ? -Number(m[3]) : Number(m[3])) : undefined;
  };
  // 더존 「금액 | 집계금액」 두 칸(라이언로켓 2026-12-18) — 빈 칸 대신 0 이 적혀 나온다. 계정은 왼쪽(금액)이나 오른쪽(집계금액) 한쪽에만 숫자가 있어
  //   첫 숫자(0)를 집으면 보통예금·부채·자본이 모두 0 이 됐다. 0 이 아닌 첫 숫자를 쓴다.
  //   다만 차감 계정 줄(감가상각누계액)의 집계금액 칸은 순액이다 — 바로 위 계정이 왼쪽에만 숫자로 묶음을 열어 둔 채 이 줄 왼쪽이 0 이면 차감액은 0.
  const cellNum = (r: number, c: number) => numOf(sh.cells.get(`${colName(c)}${r}`));
  const prevRow = new Map<number, number>();
  const contraRow = new Set<number>();
  //   열린 묶음: 위 줄의 집계금액 칸이 비었고, 그 줄이 금액 칸에 숫자가 있거나 그 줄도 열린 묶음 안의 차감 계정이다(기계장치 → 국고보조금 0 → 감가상각누계액).
  const restEmpty = (r: number, from: number, to: number) => { for (let c = from + 1; c < to; c++) if (cellNum(r, c)) return false; return true; };
  const groupOpen = (r: number, from: number, to: number): boolean => {
    const p = prevRow.get(r);
    return !!p && restEmpty(p, from, to) && (!!cellNum(p, from) || (contraRow.has(p) && groupOpen(p, from, to)));
  };
  const firstNum = (r: number, from: number, to: number) => {
    let zero: number | undefined;
    for (let c = from; c < to; c++) {
      const n = cellNum(r, c);
      if (n == null) continue;
      if (n !== 0) return c > from && zero === 0 && contraRow.has(r) && groupOpen(r, from, to) ? 0 : n;
      zero = 0;
    }
    return zero;
  };
  const maxRow = Math.max(...[...sh.cells.keys()].map(rowOf));
  const lastMonth = monthly ? [...monthCols].reverse().find((c) => { for (let r = headRow + 1; r <= maxRow; r++) if (numOf(sh.cells.get(`${colName(c)}${r}`))) return true; return false; }) ?? monthCols[monthCols.length - 1] : 0;
  // 줄 모으기 — 쪽 머리·빈 줄·「당기: 1,577…」 같은 덧글은 뺀다.
  type Line = { r: number; raw: string; depth: number; rank: number; name: string };
  const lines: Line[] = [];
  for (let r = headRow + 1; r <= maxRow; r++) {
    const raw = (sh.cells.get(`${colName(labelCol)}${r}`)?.text ?? '').replace(/\s+$/, '');
    const t = norm(raw);
    // 재무상태표 결손금 아래 「(당기순이익)」 덧줄은 뺀다. 손익계산서의 「당기순이익」 줄은 남긴다 — 순이익을 그 줄에서 읽는다(netIncomeOf).
    // 알엑스씨 「(순영업성과:손실)」(2026-12-18 전 거래처 검사) — 결손금에 이미 들어 있는 덧줄. 괄호 안 계정(더그림 「(부가세대급금)」)은 남긴다.
    if (!t || PAGE_HEAD.test(t) || /^\(당기순(이익|손실)\)$|^당기:|^전기:/.test(t) || (kind !== 'PL' && (/^당기순이익$/.test(t) || /^\([^)]*(순이익|순손실|순손익|성과)[^)]*\)$/.test(t)))) continue;
    const lead = /^\s*/.exec(raw)![0].length;
    const body = raw.trim();
    // 「① 당좌자산」(라이언로켓 더존) — 「(1) 당좌자산」과 같은 단.
    const rank = /^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]/.test(body) || /^[IVX]+\s*\./.test(body) ? 1 : /^(\(\d+\)|[①-⑳])/.test(body) ? 2 : /^\d+\./.test(body) ? 3 : /^\d+\)/.test(body) ? 4 : 9;
    const name = body.replace(/^([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\s*\.?|[IVX]+\s*\.|\(\d+\)|[①-⑳]|\d+\)|\d+\.)\s*/, '').replace(/^\((판|제)\)\s*[A-Z]?(?=[가-힣])/, '').replace(/\s+/g, ' ').trim();
    lines.push({ r, raw, depth: lead, rank, name });
  }
  if (kind === 'BS') lines.forEach((x, i) => { if (i) prevRow.set(x.r, lines[i - 1].r); if (CONTRA.test(norm(x.name))) contraRow.add(x.r); });
  const out: TbLine[] = [];
  const flat = lines.length > 3 && lines.every((x) => x.depth === lines[0].depth);
  let section: TbLine['section'] = kind === 'PL' ? '손익' : kind === 'MC' ? '원가' : '자산', current = true, credit = false, salesAdds = false;
  const stack: Line[] = [];
  for (let i = 0; i < lines.length; i++) {
    const L = lines[i], nx = lines[i + 1];
    const b = norm(L.name);
    while (stack.length && stack[stack.length - 1].depth >= L.depth) stack.pop();
    // 아래 줄이 번호 없이 한 단 더 깊으면 — 이 줄은 계정, 아래 줄은 차감 계정(ERP). 더존의 「(1) 당좌자산」 아래 계정 줄과 가르려고 이 줄이 「1.」「1)」일 때만.
    const contraBelow = !!nx && nx.rank === 9 && nx.depth > L.depth && (L.rank === 3 || L.rank === 4);
    // 「자산총계」 다음 줄 「 부 채 」가 한 칸 들여 쓰여도 총계 줄은 머리가 아니다(알티스트 — 검증표가 회사 합계를 읽는다).
    let deeper = !!nx && !contraBelow && !/총계$/.test(b) && (nx.depth > L.depth || (nx.depth === L.depth && nx.rank > L.rank && L.rank < 9));
    // 번호 없는 줄이 제 금액을 갖고 있는데 아래 더 깊은 줄들의 합과 다르면 머리가 아니라 계정이다
    // (더그림 2026-09: 「지분법적용투자주식 34,517,110」 아래에 「퇴직연금운용자산 120,898,049」가 한 단 더 들여 쓰여 있었다 — 머리로 읽어 지분법이 빠졌다).
    if (kind === 'BS' && deeper && L.rank === 9 && nx.depth > L.depth) {
      const own = firstNum(L.r, curCol, curEnd) ?? (priorCol ? firstNum(L.r, priorCol, priorEnd) : undefined);
      if (own != null && own !== 0) {
        let sum = 0;
        for (let j = i + 1; j < lines.length && lines[j].depth > L.depth; j++) if (lines[j].depth === nx.depth) sum += firstNum(lines[j].r, curCol, curEnd) ?? 0;
        if (Math.abs(sum - own) >= 1) deeper = false;
      }
    }
    // 들여쓰기가 하나도 없는 재무상태표(알엑스씨 2026-12-16 — 모든 과목이 A열 맨 앞) — 번호 없는 줄이
    //   바로 아래 몇 줄의 합과 당기·전기 모두 같으면 머리다(「현금및현금성자산」 아래 「현금성자산」).
    if (kind === 'BS' && flat && !deeper && L.rank === 9 && nx && nx.rank === 9 && !CONTRA.test(norm(nx.name)) && !/^(자산|부채|자본|부채(및|와)자본|자본(및|과)부채)$/.test(b)) {
      const own = firstNum(L.r, curCol, curEnd), ownP = priorCol ? firstNum(L.r, priorCol, priorEnd) : undefined;
      if (own || ownP) {
        let s1 = 0, s2 = 0;
        for (let j = i + 1; j < lines.length && lines[j].rank === 9 && lines[j].depth === L.depth; j++) {
          s1 += firstNum(lines[j].r, curCol, curEnd) ?? 0; s2 += priorCol ? firstNum(lines[j].r, priorCol, priorEnd) ?? 0 : 0;
          if (Math.abs(s1 - (own ?? 0)) < 1 && (!priorCol || Math.abs(s2 - (ownP ?? 0)) < 1)) { deeper = true; break; }
          if (Math.abs(s1) > Math.abs(own ?? 0) + 1 && Math.abs(s2) > Math.abs(ownP ?? 0) + 1) break;
        }
      }
    }
    const prev = lines[i - 1];
    if (kind === 'BS') {
      if (/^자산$/.test(b)) section = '자산'; else if (/^부채$/.test(b)) { section = '부채'; current = true; } else if (/^자본$/.test(b)) section = '자본';
      if (deeper && /비유동/.test(b)) current = false; else if (deeper && /유동/.test(b)) current = true;
    } else if (kind === 'PL' && L.rank === 1) {
      credit = /(매출액|수익)$/.test(b) && !/원가|총이익/.test(b);
      // 매출 차감 계정이 정말 빼는 줄인지 — 머리 금액이 아래 줄을 그냥 더한 값이면 더하는 줄이다
      //   (알엑스씨 2026-12-16: 「매출에누리」 635,947 을 매출액 10,241,289,453 에 더해 적는다 — 빼면 매출이 1,271,894 모자란다).
      salesAdds = false;
      const head = firstNum(L.r, curCol, curEnd);
      if (credit && head != null) {
        let plain = 0, contra = 0;
        for (let j = i + 1; j < lines.length && lines[j].rank !== 1; j++) {
          const n = firstNum(lines[j].r, curCol, curEnd) ?? 0;
          plain += n; if (CONTRA_SALES.test(norm(lines[j].name))) contra += Math.abs(n);
        }
        salesAdds = contra > 0 && Math.abs(plain - head) < 1;
      }
    }
    // 차감 계정은 재무상태표에서만 — 손익계산서 영업외수익의 「국고보조금」은 수익이다(더그림 2026-09 음수로 들어갔다).
    //   퇴직연금운용자산 · 국민연금전환금은 부채 쪽에서만 차감이다 — 자산 쪽에 있으면 충당부채를 넘는 순액(자산)이다(더그림 투자자산 120,898,049).
    const isContra = kind === 'BS' && (CONTRA.test(b) || (L.rank === 9 && !!prev && (prev.rank === 3 || prev.rank === 4) && L.depth > prev.depth))
      && !(section === '자산' && /^(퇴직연금운용자산|국민연금전환금)$/.test(b));
    if (deeper) { stack.push(L); continue; }
    // 평평한 재무상태표의 「자 산」「부 채」「자 본」「부채 및 자본」 줄 — 계정이 아니라 총계다(알엑스씨).
    if (kind === 'BS' && /^(자산|부채|자본|부채(및|와)자본|자본(및|과)부채)$/.test(b)) {
      const a = firstNum(L.r, curCol, curEnd);
      if (a != null) out.push({ name: `${b}총계`, section, current: undefined, bal: section === '자산' ? a : -a, prior: priorCol ? firstNum(L.r, priorCol, priorEnd) : undefined, src: src ?? kind, subtotal: true });
      continue;
    }
    const mAt = (c: number) => numOf(sh.cells.get(`${colName(c)}${L.r}`)) ?? 0;
    const amt0 = monthly && kind !== 'BS' && /^기초/.test(b) ? mAt(monthCols[0]) : monthly && kind !== 'BS' && /^기말/.test(b) ? mAt(lastMonth) : firstNum(L.r, curCol, curEnd);
    const pr0 = priorCol ? firstNum(L.r, priorCol, priorEnd) : undefined;
    if (amt0 == null && pr0 == null) continue;
    // 매출 차감 계정은 이름을 그대로 둔다(정산표 줄 이름과 짝지어야 한다) — 부호만 차감으로.
    const contraSales = kind === 'PL' && credit && !salesAdds && CONTRA_SALES.test(b);
    const sgn = (x: number | undefined) => (x == null ? undefined : isContra || contraSales ? -Math.abs(x) : x);
    const amt = sgn(amt0) ?? 0, prior = sgn(pr0);
    // 자본의 「…손실·…차손」(전기오류수정손실·자기주식처분손실)은 차변 — 머리 금액에서 뺀다. 그대로 차변(+)으로 둔다.
    //   백련(2026-12-18 전 거래처 검사): 「전기오류수정손실 −112,807,260」 — 음수로 적혀 이익잉여금을 늘렸는데 뒤집어 차대가 2배로 어긋났다.
    const debitEq = kind === 'BS' && section === '자본' && !isContra && /(손실|차손)$/.test(b) && !/결손금$/.test(b);
    const flip = kind === 'BS' ? section !== '자산' && !debitEq : kind === 'PL' ? credit : false;
    const group = stack.length ? stack[stack.length - 1].name : undefined;
    // 같은 이름 차감 계정(더존은 자산마다 「감가상각누계액」)은 바로 위 계정 이름을 붙여 가른다 — 「감가상각누계액-차량운반구」.
    //   이름이 같으면 사람이 고른 짝(새 줄 · 이 줄에 더하기)이 네 줄 모두에 걸려 한 줄에 몰린다(더그림 2026-09 −4,706,231,410).
    const lastAcc = [...out].reverse().find((x) => x.section === section && !x.subtotal && !GENERIC_CONTRA.test(norm(x.name).replace(/-.*$/, '')) && !CONTRA.test(norm(x.name)));
    const name = isContra && !CONTRA.test(b) && group ? `${L.name}(차감 — ${group})`
      : isContra && GENERIC_CONTRA.test(b) && lastAcc ? `${L.name}-${lastAcc.name}` : L.name;
    const line: TbLine = { name, section, current: kind === 'BS' ? current : undefined, bal: flip ? -amt : amt, prior, src: src ?? kind, group };
    // 합계 줄 — 재무상태표는 「총계·합계」만(「당기순이익」은 자본 계정이다), 손익·제조원가는 이익·합계 줄까지.
    if (kind === 'BS' ? /총계|합계/.test(b) : SUBTOTAL.test(b) || (kind === 'MC' && /총제조|제품제조원가|^합계/.test(b))) line.subtotal = true;
    // 「상품매출원가」 바로 아래 「기초 상품 재고액 · 매입 · 기말」이 같은 깊이로 이어지면 그 셋의 계산 줄이다(마크베이스 2026-12-10 —
    //   전기 금액이 「당기상품매입액」과 같아 그 줄에 더해졌다).
    if (kind !== 'BS' && /원가$/.test(b) && nx && nx.depth === L.depth && /^기초/.test(norm(nx.name))) line.subtotal = true;
    out.push(line);
  }
  return out;
}

/** WBS 한 줄의 잔액(JET 기초잔액 대사용) — 전기말(작년 수정후 열) · 당기말(회사제시 열), 재무제표에 보이는 금액 그대로(차감 계정은 음수). */
export interface WbsBalance { name: string; fsli: string; open: number; close: number; side: 1 | -1 }

/**
 * 정산표 WBS 에서 계정 줄마다 전기말 · 당기말을 뽑는다(JET A04, 사용자 2026-10-21).
 * 회사제시 열의 날짜가 받을 날짜(asOf — 결산일, 중간감사면 기준월 말) 가운데 하나여야 한다. 첫 날짜의 해로 전기 열을 찾는다.
 */
export function wbsBalances(sheets: SheetData[], asOf: string | string[]): WbsBalance[] {
  const dates = Array.isArray(asOf) ? asOf : [asOf];
  const periodTo = dates[0];
  const sh = sheets.find((s) => /^WBS$/i.test(s.name.trim()));
  if (!sh) throw new Error('정산표에 WBS 시트가 없습니다.');
  const L = readLayout(sh);
  if (!L) throw new Error('WBS 표의 모양(회사제시 · DR · CR 열)을 알아보지 못했습니다.');
  const serial = sh.cells.get(`${colName(L.cur)}${L.yearRow}`)?.num;
  const curDate = serial != null && serial > 20000 ? new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86400000).toISOString().slice(0, 10) : null;
  if (curDate && !dates.includes(curDate)) throw new Error(`정산표 회사제시 열이 ${curDate} 기준입니다 — ${dates.join(' 또는 ')} 기준 정산표가 필요합니다.`);
  const fy = Number(periodTo.slice(0, 4));
  const priorCol = L.history.get(fy - 1);
  if (priorCol == null) throw new Error(`WBS 에 전기(${fy - 1}) 열이 없습니다.`);
  const { sign } = rowSections(sh, L);
  const txt = (c: number, r: number) => (sh.cells.get(`${colName(c)}${r}`)?.text ?? '').trim();
  const val = (c: number, r: number) => sh.cells.get(`${colName(c)}${r}`)?.num ?? 0;
  return L.accounts.map((r) => ({
    name: txt(L.acct, r) || txt(L.headCol, r),
    fsli: L.fsli != null ? txt(L.fsli, r) : '',
    open: val(priorCol, r),
    close: val(L.cur, r),
    side: (sign.get(r) === -1 ? -1 : 1) as 1 | -1,
  })).filter((b) => b.name && (b.open || b.close));
}
