// 경영자확인서 별첨4 「특수관계자 목록 및 특수관계자와의 거래 명세서」 — 감사보고서 DSD 의 특수관계자 주석에서 채운다(사용자 2026-12-06).
//
// 특수관계자 주석은 회사마다 모양이 다르지만 뼈대는 같다(FY2025 전기 DSD 11곳 실측):
//   (1) 현황 — 「구분 | 당기말 | 전기말」 표(알엑스씨는 「구분 | 회사명」) + (*) 각주. 없는 회사는 「…없습니다.」 한 줄.
//   (2)~ 거래 · 채권채무 · 자금거래 · 담보보증 — 「<당기>」/「<전기>」 표지판으로 두 벌이거나 한 표에 당기·전기 열.
// 별첨4 목록 = (1) 표의 당기말 열을 「구분 | 특수관계자」 로 · 거래 명세서 = (2) 부터 그대로, 전기 두 벌 표만 뺀다.
//
// 기본양식의 별첨4 는 한 칸짜리 상자 두 개(「특수관계자 목록」·「특수관계자와의 거래 명세서」)다 — 상자 안 제목 아래에 넣는다.
import { parseNoteBlocks, gridWidth, unitMark, type Block, type TableCell } from './dsdBlocks';

type TableBlock = Extract<Block, { kind: 'table' }>;
export type RpPiece = { kind: 'p'; text: string } | { kind: 't'; rows: TableCell[][]; unit: string | null };
export interface Related {
  /** 주석 「19. 특수관계자 거래」 */ note: string;
  list: { rows: [string, string][]; paras: string[] };
  trade: RpPiece[];
}

const clean = (s: string) => (s ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
/** 문단 덩이의 조각 — 한 조각 안 줄바꿈((*1)·(*2) 각주)도 따로 */
export const lines = (parts: string[]) => parts.flatMap((p) => p.split(/\r?\n+/)).map(clean).filter(Boolean);
const isLeadIn = (t: string) => /다음과\s*같습니다\.?\s*$/.test(t) && !/\(\*/.test(t);
const sectionNo = (t: string) => /^\s*\((\d{1,2})\)/.exec(t)?.[1];
/** 「(단위: 천원)」 한 칸만 있는 첫 줄 — DSD 는 표 안 첫 줄에 단위를 적기도 한다(에스씨티) */
const unitRow = (r: TableCell[]) => r.length <= 2 && !!unitMark([r]) && r.every((c) => !c.text.trim() || !!unitMark([[c]]) || c.text.length < 8);
const isPrior = (b: TableBlock) => b.period === '전기' || /^전/.test(b.periodText ?? '');
/** 「<전기>」 표지판 표 — 단위만 남기고 표지판은 버린다 */
const markIsPrior = (b: TableBlock) => /[<〈(（[]\s*전\s*(?:반\s*)?기|(?:^|\s)\d{1,2}\)\s*전\s*기/.test(b.rows.flat().map((c) => c.text).join(' '));
/** 「단위: 천원)」 처럼 괄호가 깨진 한 칸 표지판(에이치앤아비즈) */
const looseUnit = (b: TableBlock) => b.rows.length === 1 && b.rows[0].length <= 2 && /^\(?\s*단\s*위\s*[:：]\s*([^)]{1,10})\)?\s*$/.exec(clean(b.rows[0].map((c) => c.text).join('')))?.[1]?.trim();

/**
 * 주석 블록들 → 옮길 조각(문단·표). 전기 두 벌 표와 그 (*) 각주·「2) 전기」 문단은 뺀다.
 * 별첨4 거래 명세서 · 별첨1 담보 · 별첨2 견질어음이 같이 쓴다.
 */
export function toPieces(rest: Block[], keepLine: (t: string) => boolean = () => true): RpPiece[] {
  const out: RpPiece[] = [];
  let unit: string | null = null;
  let skipFoot = false;
  for (let i = 0; i < rest.length; i++) {
    const b = rest[i];
    if (b.kind === 'para') {
      for (const p of lines(b.parts)) {
        if (/^\s*(?:\d{1,2}\)|[①-⑩])?\s*[<(]?\s*전\s*기\s*말?\s*[>)]?\s*$/.test(p)) { skipFoot = false; continue; }
        if (skipFoot && /^\(\*/.test(p)) continue;
        skipFoot = false;
        if (keepLine(p)) out.push({ kind: 'p', text: p });
      }
      continue;
    }
    if (b.isUnitMark) {
      unit = unitMark(b.rows) ?? unit;
      // 「<전기>」 표지판 바로 다음 표는 전기 — 표 블록의 period 가 이미 잡지만 「<전기말>」 은 잡지 않는다
      if (markIsPrior(b)) { const nx = rest[i + 1]; if (nx?.kind === 'table') { i++; skipFoot = true; } }
      continue;
    }
    if (isPrior(b)) { skipFoot = true; continue; }
    const lu = looseUnit(b);
    if (lu) { unit = lu; continue; }
    const body = b.rows.filter((r) => !unitRow(r));
    const u = b.rows.find(unitRow);
    const own = u ? unitMark([u]) : null;          // 표 안 단위 줄이 앞 표지판보다 먼저
    if (own) unit = own;
    if (body.length) out.push({ kind: 't', rows: body, unit: own ?? b.unit ?? unit });
  }
  return out;
}

/** 감사보고서 DSD 본문에서 특수관계자 주석 — 없으면 null */
export function readRelated(contentsXml: string): Related | null {
  const note = parseNoteBlocks(contentsXml).find((n) => /특수\s*관계/.test(n.title));
  if (!note) return null;
  const blocks = note.blocks;
  const secAt = (k: string) => blocks.findIndex((b) => b.kind === 'para' && b.parts.some((p) => sectionNo(p) === k));
  const s2 = secAt('2');
  let head: Block[] = s2 >= 0 ? blocks.slice(0, s2) : blocks;
  let rest: Block[] = s2 >= 0 ? blocks.slice(s2) : [];
  // (1) 의 각주와 「(2) …」 가 한 문단 덩이에 같이 있으면(더그림) 갈라 앞은 목록으로
  if (s2 >= 0) {
    const b = blocks[s2] as Extract<Block, { kind: 'para' }>;
    const k = b.parts.findIndex((p) => sectionNo(p) === '2');
    if (k > 0) {
      head = [...head, { ...b, parts: b.parts.slice(0, k) }];
      rest = [{ ...b, parts: b.parts.slice(k) }, ...rest.slice(1)];
    }
  }

  // ── 목록
  const rows: [string, string][] = [];
  const paras: string[] = [];
  const tbl = head.find((b): b is TableBlock => b.kind === 'table' && !b.isUnitMark);
  if (tbl) {
    const body = tbl.rows.filter((r) => !unitRow(r));
    const hdr = body[0] ?? [];
    const curCol = hdr.find((c) => /^당\s*기/.test(clean(c.text)))?.col ?? 1;
    let kind = '';
    for (const r of body.slice(1)) {
      const at = (col: number) => clean(r.find((c) => c.col <= col && col < c.col + c.colspan)?.text ?? '');
      const k = r.find((c) => c.col === 0);
      if (k) kind = clean(k.text);
      const name = at(curCol);
      if (!name || /^[-–—]$/.test(name)) continue;
      rows.push([kind, name]);
    }
  }
  for (const b of head) {
    if (b.kind !== 'para') continue;
    for (const p of lines(b.parts)) {
      if (isLeadIn(p) || /^\(1\)\s*특수\s*관계자\s*(현황|목록)?\s*$/.test(p)) continue;
      paras.push(p.replace(/^\(1\)\s*/, ''));
    }
  }

  // ── 거래 명세서 — (2) 부터, 전기 두 벌 표와 그 각주·「2) 전기」 문단은 뺀다
  const trade = toPieces(rest);
  // 거래 표가 하나도 없고 「없습니다」 문장뿐이어도 그대로 둔다
  return { note: `${note.no}. ${note.title}`, list: { rows, paras }, trade };
}

// ── Word 로 ─────────────────────────────────────────────
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const NUMERIC = /^[(\-–]?[\d,.]+\)?$|^[-–—]$/;
const B = '<w:top w:val="single" w:sz="2" w:space="0" w:color="000000"/><w:left w:val="single" w:sz="2" w:space="0" w:color="000000"/><w:bottom w:val="single" w:sz="2" w:space="0" w:color="000000"/><w:right w:val="single" w:sz="2" w:space="0" w:color="000000"/>';

/** 상자 제목 run 의 글꼴만 빌려 본문 크기(9pt)로 */
export function bodyRpr(headRpr: string): string {
  const fonts = /<w:rFonts[^>]*\/>/.exec(headRpr)?.[0] ?? '';
  return `<w:rPr>${fonts}<w:color w:val="000000"/><w:kern w:val="0"/><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>`;
}
const para = (text: string, rPr: string, jc?: 'right' | 'center', bold = false, before = 0) =>
  `<w:p><w:pPr><w:spacing w:before="${before}" w:after="0" w:line="276" w:lineRule="auto"/>${jc ? `<w:jc w:val="${jc}"/>` : ''}</w:pPr>${text ? `<w:r>${bold ? rPr.replace('<w:rPr>', '<w:rPr><w:b/>') : rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>` : ''}</w:p>`;

/** DSD 표(COLSPAN·ROWSPAN) → Word 표. 머리(TH) 칸은 굵게·옅은 음영, 숫자는 오른쪽 */
export function tableXml(rows: TableCell[][], rPr: string): string {
  const w = Math.max(1, gridWidth(rows));
  const below = new Map<string, TableCell>();       // 「줄:열」 → 위에서 내려온 칸
  rows.forEach((r, ri) => r.forEach((c) => { for (let k = 1; k < c.rowspan; k++) below.set(`${ri + k}:${c.col}`, c); }));
  const trs = rows.map((r, ri) => {
    const tcs: string[] = [];
    for (let col = 0; col < w;) {
      const c = r.find((x) => x.col === col);
      const up = below.get(`${ri}:${col}`);
      const span = c?.colspan ?? up?.colspan ?? 1;
      const head = (c ?? up)?.tag === 'TH';
      const pr = `<w:tcPr><w:tcW w:w="0" w:type="auto"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${up ? '<w:vMerge/>' : c && c.rowspan > 1 ? '<w:vMerge w:val="restart"/>' : ''}<w:tcBorders>${B}</w:tcBorders>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : ''}<w:vAlign w:val="center"/></w:tcPr>`;
      const t = up ? '' : clean(c?.text ?? '');
      tcs.push(`<w:tc>${pr}${para(t, rPr, head ? 'center' : NUMERIC.test(t) ? 'right' : undefined, head)}</w:tc>`);
      col += span;
    }
    return `<w:tr>${tcs.join('')}</w:tr>`;
  });
  return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${B}<w:insideH w:val="single" w:sz="2" w:space="0" w:color="000000"/><w:insideV w:val="single" w:sz="2" w:space="0" w:color="000000"/></w:tblBorders><w:tblCellMar><w:left w:w="57" w:type="dxa"/><w:right w:w="57" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${'<w:gridCol/>'.repeat(w)}</w:tblGrid>${trs.join('')}</w:tbl>`;
}

const cell = (text: string, tag = 'TD', col = 0): TableCell => ({ text, tag, col, colspan: 1, rowspan: 1, slot: -1 });

/** 상자 안에 넣을 목록 xml */
export function listXml(r: Related, rPr: string): string {
  const out: string[] = [];
  if (r.list.rows.length) out.push(tableXml([[cell('구 분', 'TH'), cell('특수관계자', 'TH', 1)], ...r.list.rows.map(([k, n]) => [cell(k), cell(n, 'TD', 1)])], rPr));
  for (const p of r.list.paras) out.push(para(p, rPr));
  if (!out.length) out.push(para('해당사항 없음', rPr));
  return out.join('');
}

/** 옮긴 조각(문단·표) xml — 표마다 단위가 바뀌면 그 위에 「(단위: …)」 */
export function piecesXml(pieces: RpPiece[], rPr: string, headUnit: string | null = null): string {
  const out: string[] = [];
  let shown: string | null = headUnit;
  for (const x of pieces) {
    if (x.kind === 'p') { out.push(para(x.text, rPr, undefined, false, /^\(\d/.test(x.text) ? 120 : 0)); continue; }
    if (x.unit && x.unit !== shown) { out.push(para(`(단위: ${x.unit})`, rPr, 'right')); shown = x.unit; }
    out.push(tableXml(x.rows, rPr));
  }
  if (!out.length) out.push(para('해당사항 없음', rPr));
  return out.join('');
}
/** 상자 안에 넣을 거래 명세서 xml */
export const tradeXml = (r: Related, rPr: string, headUnit: string | null = null) => piecesXml(r.trade, rPr, headUnit);

/** 기본양식의 한 칸짜리 상자 표에 내용을 넣는다 — 제목 문단 뒤, 칸은 문단으로 끝나야 한다 */
export function fillBox(boxXml: string, inner: string): string {
  const end = boxXml.lastIndexOf('</w:tc>');
  if (end < 0) return boxXml;
  return `${boxXml.slice(0, end)}${inner}<w:p/>${boxXml.slice(end)}`;
}
