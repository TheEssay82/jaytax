// ④ DSD 만들기 — **재무제표 본문 당기 금액을 엑셀의 재무제표 시트에서 넣는다**(넵튠 FY2026 13번, 2026-12-26).
//
// 한 해 밀면(rollStatementAmounts · rollSceTables) 재무제표 당기 열이 비고, 사람은 편집기에서 금액을 손으로 쳤다.
// ④ 에 올리는 엑셀이 정산표 엔진처럼 **재무제표 시트(BS·IS·CF·CE)를 함께 가진 파일**이면 그 당기 금액을
// 과목 이름이 같은 줄에 넣는다. 그런 시트가 없으면 아무것도 하지 않는다(지금까지와 같음).
//
//   · BS·IS·CF — 「과목」 머리 줄, 「(당)기」 열. 과목 이름(번호·괄호 꼬리·빈칸 뺀 꼴)이 같은 줄에, 위에서부터 차례로.
//   · CE — 「당기」 묶음(…(당기초) … (당기말)). DSD 자본변동표의 새 당기 묶음에 줄 이름이 같은 줄끼리, 열은 머리 이름으로.
//   · 틀에 없는 과목(엑셀에만 있는 줄)·엑셀에 없는 줄은 넣지 않고 알린다 — 줄 더하기·빼기는 편집기에서.
//
// 숫자 꼴은 그 줄 전기 칸을 따른다(음수 괄호 등). 0 은 문서가 「-」를 쓰면 「-」, 아니면 빈칸.
import type { SheetData } from './xlsxRead';
import { statementsSection, statementsUnit } from './fsParse';
import { cleanLabel } from './dsdBorrow';
import { numText, type NegStyle } from './dsdWrite';
import { assignGrid, unescapeXml, escapeXml, type TableCell } from './dsdBlocks';
import { periodOfHead } from './noteSheet';

function numAttr(attrs: string, name: string): number | null {
  const m = new RegExp(`\\b${name}="(\\d+)"`).exec(attrs);
  return m ? Number(m[1]) : null;
}

export type FsKind = 'BS' | 'IS' | 'CF';
export interface FsFillLine { kind: FsKind; label: string; cur: number }
export interface SceFill {
  /** 열 머리(자본금 … 합계) */ heads: string[];
  /** 줄 — 날짜 줄은 key 가 「@open」·「@close」 */ rows: { label: string; key: string; vals: (number | null)[] }[];
}
export interface FsBook {
  lines: FsFillLine[];
  sce: SceFill | null;
  /** 엑셀 재무제표 금액 단위 → 원 배수 */ unit: number;
  /** 읽은 시트 이름 */ sheets: string[];
}

/** 재무제표 시트 이름 — 엔진(BS·IS·CF·CE)과 한글 이름. 「IS_1118」·「BS_raw」 같은 곁 시트는 아니다. */
const SHEET: { re: RegExp; kind: FsKind | 'CE' }[] = [
  { re: /^(BS|재무상태표)$/i, kind: 'BS' },
  { re: /^(IS|PL|손익계산서|포괄손익계산서)$/i, kind: 'IS' },
  { re: /^(CF|현금흐름표)$/i, kind: 'CF' },
  { re: /^(CE|SCE|자본변동표)$/i, kind: 'CE' },
];
export const isFsSheet = (name: string) => SHEET.some((s) => s.re.test(name.trim()));

const norm = (s: unknown) => String(s ?? '').replace(/\s+/g, '');
const colNum = (c: string) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colName = (n: number) => { let s = ''; let x = n; while (x > 0) { const r = (x - 1) % 26; s = String.fromCharCode(65 + r) + s; x = Math.floor((x - 1) / 26); } return s; };
const rowOf = (ref: string) => Number(/\d+$/.exec(ref)![0]);
const colOf = (ref: string) => /^[A-Z]+/.exec(ref)![0];
const UNIT = /단위\s*[:：]?\s*(백만원|천원|원)/;
const UNIT_MULT = { 원: 1, 천원: 1000, 백만원: 1_000_000 } as const;

function numOf(v: { num?: number; text?: string } | undefined): number | undefined {
  if (v?.num != null) return v.num;
  const t = (v?.text ?? '').replace(/[\s,원]/g, '');
  if (t === '-' || t === '') return undefined;
  const m = /^(\()?(-|△|▲)?(\d+(?:\.\d+)?)(\))?$/.exec(t);
  return m ? (m[1] || m[2] ? -Number(m[3]) : Number(m[3])) : undefined;
}
const textAt = (sh: SheetData, c: number, r: number) => {
  const v = sh.cells.get(`${colName(c)}${r}`);
  return v?.text ?? (v?.num != null ? String(v.num) : '');
};
/** 줄 이름 맞추기 꼴 — 번호·괄호 꼬리(「(주석 36)」·「(손실)」)·빈칸 뺌. */
const keyOf = (s: string) => cleanLabel(s);
/**
 * 같은 뜻 다른 이름 — 이름이 꼭 같은 줄이 없을 때만 쓴다(넵튠 엔진 ↔ DSD 2026-12-26).
 * 「당기순이익(손실)」↔「당기순손실」, 「법인세비용차감전순이익」↔「법인세차감전순이익」, 「총포괄손익」↔「당기총포괄손익」,
 * 「기본주당이익(손실)」↔「기본주당손익」, 「…평가손익」↔「…평가손실」, 「공정가치측정금융자산」↔「공정가치금융자산」.
 */
const aliasOf = (s: string) => keyOf(s.replace(/이익\s*\(\s*손실\s*\)|손실\s*\(\s*이익\s*\)/g, '손익'))
  .replace(/법인세비용차감전/g, '법인세차감전')
  .replace(/^당기총포괄/, '총포괄')
  .replace(/공정가치측정금융/g, '공정가치금융')
  .replace(/(이익|손실|손익)$/, '손익');
/** 이름이 꼭 같은 줄 → 없으면 같은 뜻 이름. */
function findBy<T>(list: T[], label: string, nameOf: (x: T) => string, ok: (x: T, i: number) => boolean): number {
  const k = keyOf(label);
  const i = list.findIndex((x, j) => ok(x, j) && keyOf(nameOf(x)) === k);
  if (i >= 0) return i;
  const a = aliasOf(label);
  return list.findIndex((x, j) => ok(x, j) && aliasOf(nameOf(x)) === a);
}
/** 자본변동표 줄 — 날짜 줄은 기초·기말로, 나머지는 이름. */
const sceKey = (s: string) => {
  const t = norm(s);
  if (/(?:19|20)\d{2}[.\-/년]\d{1,2}[.\-/월]\d{1,2}/.test(t) || /^(전|당)?기(초|말)/.test(t)) {
    if (/기초|당기초|전기초/.test(t)) return '@open';
    if (/기말|당기말|전기말/.test(t)) return '@close';
  }
  return keyOf(s);
};

/** BS·IS·CF 시트 하나 — 「과목」 머리, 「(당)기」 열. */
function readStatement(sh: SheetData, kind: FsKind): FsFillLine[] {
  let headRow = 0, labelCol = 0;
  for (const [ref, v] of sh.cells) {
    if (/^(과목|계정과목)$/.test(norm(v.text)) && (!headRow || rowOf(ref) < headRow)) { headRow = rowOf(ref); labelCol = colNum(colOf(ref)); }
  }
  if (!headRow) return [];
  let curCol = 0;
  for (let c = labelCol + 1; c <= labelCol + 8 && !curCol; c++) if (/\(당\)|^당기/.test(norm(textAt(sh, c, headRow)))) curCol = c;
  if (!curCol) return [];
  const maxRow = Math.max(...[...sh.cells.keys()].map(rowOf));
  const out: FsFillLine[] = [];
  for (let r = headRow + 1; r <= maxRow; r++) {
    const label = textAt(sh, labelCol, r).trim();
    if (!label || /^검증|^\(추가\)$/.test(norm(label))) continue;
    const v = numOf(sh.cells.get(`${colName(curCol)}${r}`));
    if (v == null) continue;
    out.push({ kind, label, cur: v });
  }
  return out;
}

/** CE 시트 — 「당기」 묶음. 「과목」 머리 줄이 둘(전기·당기)이면 뒤의 것. */
function readSce(sh: SheetData): SceFill | null {
  const heads = [...sh.cells].filter(([, v]) => /^과목$/.test(norm(v.text))).map(([ref]) => ({ r: rowOf(ref), c: colNum(colOf(ref)) })).sort((a, b) => a.r - b.r);
  if (!heads.length) return null;
  // 「당기」 글자가 머리 바로 위에 있는 쪽, 없으면 마지막 머리.
  const head = [...heads].reverse().find((h) => /^당기/.test(norm(textAt(sh, h.c, h.r - 1)))) ?? heads[heads.length - 1];
  const cols: { c: number; name: string }[] = [];
  for (let c = head.c + 1; c <= head.c + 12; c++) {
    const name = textAt(sh, c, head.r).trim();
    if (!name) break;
    cols.push({ c, name });
  }
  if (!cols.length) return null;
  const maxRow = Math.max(...[...sh.cells.keys()].map(rowOf));
  const rows: SceFill['rows'] = [];
  for (let r = head.r + 1; r <= maxRow; r++) {
    const label = textAt(sh, head.c, r).trim();
    if (!label) { if (rows.length) break; continue; }
    if (/^검증/.test(norm(label))) break;
    if (/^과목$/.test(norm(label))) break;
    const vals = cols.map((c) => numOf(sh.cells.get(`${colName(c.c)}${r}`)) ?? null);
    rows.push({ label, key: /^\(추가\)$/.test(norm(label)) ? '@spare' : sceKey(label), vals });
    if (sceKey(label) === '@close') break;
  }
  return rows.length ? { heads: cols.map((c) => c.name), rows } : null;
}

/** 엑셀(시트 여럿)에서 재무제표 시트를 읽는다. 하나도 없으면 null. */
export function fsBookFrom(sheets: SheetData[]): FsBook | null {
  const lines: FsFillLine[] = [];
  let sce: SceFill | null = null;
  let unit: number | null = null;
  const used: string[] = [];
  for (const sh of sheets) {
    const hit = SHEET.find((s) => s.re.test(sh.name.trim()));
    if (!hit) continue;
    if (unit == null) {
      for (const v of sh.cells.values()) { const m = UNIT.exec(v.text ?? ''); if (m) { unit = UNIT_MULT[m[1] as keyof typeof UNIT_MULT]; break; } }
    }
    if (hit.kind === 'CE') { const s = readSce(sh); if (s) { sce = s; used.push(sh.name); } continue; }
    const ls = readStatement(sh, hit.kind);
    if (ls.length) { lines.push(...ls); used.push(sh.name); }
  }
  if (!lines.length && !sce) return null;
  return { lines, sce, unit: unit ?? 1, sheets: used };
}

export interface FsFillOpts {
  /** 자본변동표 당기 묶음에서 엑셀에 없는 줄을 뺀다 — 기본은 남기고 「-」(넵튠 13번, 2026-12-26) */ dropSceRows?: boolean;
}
export interface FsFillResult {
  xml: string;
  /** 넣은 칸 */ filled: number;
  /** 자본변동표에 새로 지은 줄 · 뺀 줄 */ added: string[]; dropped: string[];
  /** 알릴 것 */ leftovers: { text: string; why: string }[];
}

type Cell = { tag: string; col: number; text: string; start: number; end: number; open: string };
/** 한 줄 — 칸들 + 그 TR 의 자리(문서 기준)·원문. */
type Line = Cell[] & { tr: { start: number; end: number; raw: string } };

/** 표 하나의 줄·칸(격자 열 번호 포함). */
function gridOf(tbl: string, base: number): Line[] {
  const trs = [...tbl.matchAll(/<TR\b[\s\S]*?<\/TR>/g)];
  const lines: Line[] = [];
  const grid: TableCell[][] = [];
  const te = /<TE\b/.test(tbl);
  for (const rm of trs) {
    const at = base + rm.index!;
    const line = Object.assign([] as Cell[], { tr: { start: at, end: at + rm[0].length, raw: rm[0] } }) as Line;
    const g: TableCell[] = [];
    for (const m of rm[0].matchAll(/<(TE|TD|TH)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
      const body = m[3];
      const start = at + m.index! + m[0].length - body.length - `</${m[1]}>`.length;
      line.push({ tag: m[1], col: te && m[1] === 'TE' ? (numAttr(m[2], 'ADELIM') ?? line.length) : line.length, text: unescapeXml(body.replace(/<[^>]+>/g, '')).trim(), start, end: start + body.length, open: m[2] });
      g.push({ slot: -1, text: '', tag: m[1] === 'TH' ? 'TH' : 'TD', col: 0, colspan: numAttr(m[2], 'COLSPAN') ?? 1, rowspan: numAttr(m[2], 'ROWSPAN') ?? 1 });
    }
    lines.push(line);
    grid.push(g);
  }
  if (!te) {
    assignGrid(grid);
    lines.forEach((line, i) => line.forEach((c, k) => { c.col = grid[i][k].col; }));
  }
  return lines;
}

const AMOUNT = /^\(?[-△▲]?\d{1,3}(,\d{3})*(\.\d+)?\)?$/;

/**
 * 한 해 민 재무제표(당기 열이 빈 상태)에 엑셀 재무제표 당기 금액을 넣는다.
 * **rollStatementAmounts·rollSceTables 뒤에** 부른다.
 */
export function fillStatementCurrent(xml: string, book: FsBook, opts: FsFillOpts = {}): FsFillResult {
  const s = xml ?? '';
  const sec = statementsSection(s);
  const leftovers: FsFillResult['leftovers'] = [];
  const added: string[] = [], dropped: string[] = [];
  if (!sec) return { xml: s, filled: 0, added, dropped, leftovers };
  const dsdUnit = statementsUnit(s) ?? 1;
  const scale = (v: number, label: string) => (book.unit === dsdUnit || /주당/.test(norm(label)) ? v : Math.round((v * book.unit) / dsdUnit));
  const plainAll = unescapeXml(sec.text.replace(/<[^>]+>/g, '\n'));
  const cellsAll = plainAll.split('\n').map((x) => x.trim()).filter(Boolean);
  const docNeg: NegStyle | null = cellsAll.some((x) => /^\(\d/.test(x)) ? '(' : cellsAll.some((x) => /^△\d/.test(x)) ? '△' : null;
  // 0 은 **그 표가 쓰던 꼴** — 「-」가 한 칸이라도 있으면 「-」, 아니면 빈칸(넵튠 재무상태표는 빈칸·자본변동표는 「-」).
  let zero = '';
  const fmt = (v: number, like: string) => (v === 0 ? zero : numText(v, like, docNeg));

  const edits: { start: number; end: number; raw: string }[] = [];
  const used = new Set<FsFillLine>();
  const missed: Record<FsKind, string[]> = { BS: [], IS: [], CF: [] };
  let filled = 0;
  let sceDone = false;

  for (const tm of sec.text.matchAll(/<TABLE\b[\s\S]*?<\/TABLE>/g)) {
    const tbl = tm[0];
    const base = sec.at + tm.index!;
    const lines = gridOf(tbl, base);
    const flat = norm(unescapeXml(tbl.replace(/<[^>]+>/g, '')));
    zero = lines.some((l) => l.some((c) => c.tag !== 'TH' && c.text === '-')) ? '-' : '';

    // ── 자본변동표 ──
    if (book.sce && !sceDone && /당기초|당기말/.test(flat) && lines.some((l) => l.some((c) => c.tag === 'TH'))) {
      sceDone = true;
      fillSce(lines, book, fmt, scale, edits, leftovers, (n) => { filled += n; }, { opts, added, dropped });
      continue;
    }

    // ── 재무상태표·손익계산서·현금흐름표 ──
    const headIdx = lines.findIndex((l) => l.some((c) => c.tag === 'TH'));
    if (headIdx < 0) continue;
    const cur: number[] = [], pri: number[] = [];
    for (const c of lines[headIdx]) {
      if (c.tag !== 'TH') continue;
      const p = periodOfHead(c.text);
      if (p === '당기') cur.push(c.col); else if (p === '전기') pri.push(c.col);
    }
    if (!cur.length) continue;
    const kind: FsKind | null = /영업활동/.test(flat) ? 'CF'
      : /자산총계|부채총계|자본총계/.test(flat) ? 'BS'
        : /당기순이익|당기순손실|영업이익|영업손실|법인세/.test(flat) ? 'IS' : null;
    if (!kind) continue;
    const mine = book.lines.filter((l) => l.kind === kind);
    if (!mine.length) continue;

    for (let i = headIdx + 1; i < lines.length; i += 1) {
      const line = lines[i];
      if (!line.length || line.some((c) => c.tag === 'TH')) continue;
      const labelCell = line[0];
      const key = keyOf(labelCell.text);
      if (!key) continue;
      const by = new Map(line.map((c) => [c.col, c]));
      const curCells = cur.map((c) => by.get(c)).filter((c): c is NonNullable<typeof c> => !!c);
      if (!curCells.length) continue;
      const priCells = pri.map((c) => by.get(c));
      const hadAmount = [...curCells, ...priCells].some((c) => c && AMOUNT.test(c.text));
      const hi = findBy(mine, labelCell.text, (l) => l.label, (l) => !used.has(l));
      const hit = hi >= 0 ? mine[hi] : undefined;
      if (!hit) { if (hadAmount) missed[kind].push(labelCell.text.trim()); continue; }
      used.add(hit);
      // 세부·합계 두 칸이면 전기 금액이 있던 쪽(같은 자리)에, 없으면 마지막 칸에.
      let k = priCells.findIndex((c) => c && AMOUNT.test(c.text));
      if (k < 0 || k >= curCells.length) k = curCells.length - 1;
      const target = curCells[k];
      const like = priCells[k]?.text ?? '';
      const raw = fmt(scale(hit.cur, hit.label), like);
      for (const c of curCells) {
        const want = c === target ? raw : '';
        if (c.text === want) continue;
        edits.push({ start: c.start, end: c.end, raw: want });
      }
      filled += 1;
    }
  }

  const names: Record<FsKind, string> = { BS: '재무상태표', IS: '손익계산서', CF: '현금흐름표' };
  for (const kind of ['BS', 'IS', 'CF'] as const) {
    const extra = book.lines.filter((l) => l.kind === kind && !used.has(l) && l.cur !== 0).map((l) => l.label.trim());
    if (extra.length && book.lines.some((l) => l.kind === kind && used.has(l))) {
      leftovers.push({ text: extra.slice(0, 8).join(' · ') + (extra.length > 8 ? ' …' : ''), why: `${names[kind]} — 엑셀에만 있는 과목 ${extra.length}개는 DSD 에 같은 이름 줄이 없어 넣지 못했습니다(이름을 맞추거나 편집기에서 줄 추가)` });
    }
    if (missed[kind].length && book.lines.some((l) => l.kind === kind)) {
      leftovers.push({ text: missed[kind].slice(0, 8).join(' · ') + (missed[kind].length > 8 ? ' …' : ''), why: `${names[kind]} — 엑셀에 같은 이름이 없어 당기 칸을 비워 둔 줄 ${missed[kind].length}개` });
    }
  }

  edits.sort((a, b) => b.start - a.start);
  let out = s;
  for (const e of edits) out = out.slice(0, e.start) + e.raw + out.slice(e.end);
  return { xml: out, filled, added, dropped, leftovers };
}

/** 자본변동표 당기 묶음 — 줄은 이름(날짜 줄은 기초·기말)으로, 열은 머리 이름으로. */
function fillSce(
  lines: Line[], book: FsBook,
  fmt: (v: number, like: string) => string, scale: (v: number, label: string) => number,
  edits: { start: number; end: number; raw: string }[], leftovers: FsFillResult['leftovers'], count: (n: number) => void,
  more: { opts: FsFillOpts; added: string[]; dropped: string[] },
) {
  const sce = book.sce!;
  const body = lines.filter((l) => l.length && !l.some((c) => c.tag === 'TH'));
  const label = (l: Line) => norm(l[0]?.text);
  // 당기 묶음 — 마지막 「당기초」(없으면 마지막 기초 날짜 줄) ~ 마지막 「당기말」.
  let open = -1, close = -1;
  body.forEach((l, i) => { if (/당기초/.test(label(l))) open = i; if (/당기말/.test(label(l))) close = i; });
  if (open < 0 || close <= open) { leftovers.push({ text: '자본변동표', why: '당기 묶음(당기초 … 당기말)을 찾지 못해 금액을 넣지 않았습니다' }); return; }

  // 열 — DSD 머리(마지막 TH 줄의 이름)와 엑셀 머리를 이름으로 잇는다. 못 이으면 차례로(개수가 같을 때만).
  const thRows = lines.filter((l) => l.some((c) => c.tag === 'TH'));
  const heads = thRows.length ? thRows[thRows.length - 1].filter((c) => c.tag === 'TH').map((c) => ({ col: c.col, key: keyOf(c.text) })) : [];
  const amountCols = [...new Set(body[open].slice(1).map((c) => c.col))];
  const map = new Map<number, number>();   // DSD 열 → 엑셀 열 차례
  for (const col of amountCols) {
    const h = heads.find((x) => x.col === col);
    const j = h ? sce.heads.findIndex((x) => keyOf(x) === h.key || (/합계|총계/.test(h.key) && /합계|총계/.test(keyOf(x)))) : -1;
    if (j >= 0) map.set(col, j);
  }
  if (map.size < amountCols.length) {
    if (amountCols.length !== sce.heads.length) { leftovers.push({ text: '자본변동표', why: `열 머리가 엑셀(${sce.heads.join('·')})과 맞지 않아 금액을 넣지 않았습니다` }); return; }
    amountCols.forEach((col, j) => map.set(col, j));
  }

  const usedRows = new Set<number>();
  const dsdOf = new Map<number, number>();   // 엑셀 줄 차례 → DSD 줄(body) 차례
  const missed: string[] = [];
  const isAmountRow = (l: Line) => l.slice(1).some((c) => map.has(c.col));
  let n = 0;
  for (let i = open; i <= close; i += 1) {
    const l = body[i];
    const text = l[0]?.text ?? '';
    const key = i === open ? '@open' : i === close ? '@close' : sceKey(text);
    let j = sce.rows.findIndex((r, k) => !usedRows.has(k) && r.key === key);
    if (j < 0 && !key.startsWith('@')) j = findBy(sce.rows, text, (r) => r.label, (r, k) => !usedRows.has(k) && !r.key.startsWith('@'));
    if (j < 0) {
      // 「총포괄손익:」 같은 소제목 줄은 금액 줄이 아니다 — 그대로.
      if (!key || key.startsWith('@') || /[:：]\s*$/.test(text.trim()) || !isAmountRow(l)) continue;
      // 엑셀에 없는 줄(올해 거래 없음) — 기본은 남기고 「-」(그 표 꼴), 고르면 줄째 뺀다.
      if (more.opts.dropSceRows) {
        edits.push({ start: l.tr.start, end: l.tr.end, raw: '' });
        more.dropped.push(text.trim());
        continue;
      }
      for (const c of l.slice(1)) {
        if (!map.has(c.col)) continue;
        const raw = fmt(0, c.text);
        if (raw !== c.text) edits.push({ start: c.start, end: c.end, raw });
      }
      missed.push(text.trim());
      continue;
    }
    usedRows.add(j);
    dsdOf.set(j, i);
    const row = sce.rows[j];
    // 짝은 있어도 금액이 모두 0·빈칸이면 「올해 없는 거래」 — 고르면 뺀다(기초·기말 줄은 빼지 않는다).
    if (more.opts.dropSceRows && !key.startsWith('@') && isAmountRow(l) && !row.vals.some((v) => v != null && v !== 0)) {
      edits.push({ start: l.tr.start, end: l.tr.end, raw: '' });
      more.dropped.push(text.trim());
      continue;
    }
    for (const c of l.slice(1)) {
      const k = map.get(c.col);
      if (k == null) continue;
      const v = row.vals[k] ?? 0;
      const raw = fmt(scale(v, row.label), c.text);
      if (raw === c.text) continue;
      edits.push({ start: c.start, end: c.end, raw });
    }
    n += 1;
  }

  // 엑셀에만 있는 줄(금액이 0 이 아닌 것) — 엑셀에서 **바로 위의 맞은 줄** 다음에 짓는다. 서식은 같은 묶음의 이웃 금액 줄.
  const cellCount = body[open].length;
  const middle = body.slice(open + 1, close).filter((l) => isAmountRow(l) && l.length === cellCount && !l.some((c) => /ROWSPAN|COLSPAN/.test(c.open)));
  const inserts = new Map<number, string[]>();   // TR 끝 자리 → 지을 줄들(차례대로)
  sce.rows.forEach((r, j) => {
    if (usedRows.has(j) || r.key.startsWith('@')) return;
    if (!r.vals.some((v) => v != null && v !== 0)) return;
    let p = j - 1;
    while (p >= 0 && !dsdOf.has(p)) p -= 1;
    const anchorIdx = p >= 0 ? dsdOf.get(p)! : open;
    const anchor = body[anchorIdx];
    const tpl = (anchorIdx > open && anchorIdx < close && middle.includes(anchor) ? anchor : undefined)
      ?? middle.find((l, k) => k >= 0 && body.indexOf(l) > anchorIdx) ?? middle[middle.length - 1];
    if (!tpl) { leftovers.push({ text: r.label, why: '자본변동표 — 본뜰 금액 줄이 없어 엑셀에만 있는 줄을 짓지 못했습니다(편집기에서 줄 추가)' }); return; }
    const lead = /^[\s\u3000]*/.exec(unescapeXml(tpl.tr.raw.match(/<(?:TE|TD)\b[^>]*>([\s\S]*?)<\/(?:TE|TD)>/)?.[1].replace(/<[^>]+>/g, '') ?? ''))?.[0] ?? '';
    let k = -1;
    const tr = tpl.tr.raw.replace(/(<(TE|TD|TH)\b[^>]*>)([\s\S]*?)(<\/\2>)/g, (_m, o: string, _t: string, b: string, cl: string) => {
      k += 1;
      const c = tpl[k];
      if (k === 0) return o + escapeXml(lead + r.label.trim()) + cl;
      const at = c ? map.get(c.col) : undefined;
      if (at == null) return o + cl;
      return o + fmt(scale(r.vals[at] ?? 0, r.label), b.replace(/<[^>]+>/g, '')) + cl;
    });
    const end = anchor.tr.end;
    inserts.set(end, [...(inserts.get(end) ?? []), tr]);
    more.added.push(r.label.trim());
  });
  for (const [end, trs] of inserts) edits.push({ start: end, end, raw: trs.map((t) => '\n' + t).join('') });

  count(n + more.added.length);
  const extra = sce.rows.filter((r, k) => !usedRows.has(k) && !r.key.startsWith('@') && r.vals.some((v) => v != null && v !== 0)).map((r) => r.label.trim())
    .filter((x) => !more.added.includes(x));
  if (extra.length) leftovers.push({ text: extra.join(' · '), why: `자본변동표 — 엑셀 당기 묶음에만 있는 줄 ${extra.length}개를 짓지 못했습니다(편집기에서 줄 추가)` });
  if (missed.length) leftovers.push({ text: missed.join(' · '), why: `자본변동표 — 엑셀 당기 묶음에 없는 줄 ${missed.length}개는 「-」로 두었습니다(필요 없으면 ④ 「엑셀에 없는 줄 빼기」를 켜거나 편집기에서 줄 삭제)` });
}
