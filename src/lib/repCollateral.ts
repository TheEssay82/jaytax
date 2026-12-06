// 경영자확인서 별첨 1·2·5 (사용자 2026-12-07)
//   별첨1 「제공된 담보 및 채무보증내용 명세서」 ← 감사보고서 DSD 의 담보 주석 중 **회사가 제공한** 것만
//   별첨2 「견질어음·수표제공명세서」 ← DSD 에 「견질」 이 나오는 문단·표(FY2025 전기 DSD 11곳엔 한 곳도 없다)
//   별첨5 「주주총회 및 이사회 의사록 목록」 ← 카드에서 적거나 엑셀에서 붙여 넣은 목록(앱 어디에도 의사록 자료가 없다)
//
// 담보 주석은 회사마다 표 모양이 다르다(FY2025 전기 DSD 11곳 실측) —
//   「구 분|내용|장부금액|설정금액|제공처|관련 차입금」 · 「제공받은 자|담보제공자산|담보설정금액|담보권자」 · 「담보제공자산|설정금액|관련차입금|담보설정자」 …
// 그래서 양식의 7칸 표에 억지로 나눠 담지 않고, 별첨4 거래 명세서처럼 주석의 (n) 문단과 표를 그대로 옮긴다.
// 주석 제목이 「담보…」·「…보증…」 인 주석이 먼저, 없으면 「우발…」·「약정…」 주석(알티스트). 특수관계자 주석의 담보는 같은 내용이 겹쳐 보지 않는다.
// (n)·①… 덩이마다 머리 문장으로 가른다 — 「제공한/제공하는/담보로 제공된/타인을 위하여」 는 넣고, 「제공받은」 은 뺀다.
import { parseNoteBlocks, type Block } from './dsdBlocks';
import { toPieces, lines, type RpPiece } from './repRelated';

export interface Pledges {
  /** 「9. 담보제공자산 등」 … 옮긴 주석들 */ notes: string[];
  pieces: RpPiece[];
  /** 옮길 것이 없거나 「…없습니다」 문장뿐 — 기본을 「해당사항 없음」 으로 */ none: boolean;
}

const HEAD = /^\s*(?:\(\d{1,2}\)|[①-⑩])/;
const GIVE = /담보로\s*제공|제공한|제공하는|제공하고|제공되어|타인을\s*위하여|타인에게|타인의\s*채무/;
const TAKE = /제공\s*받|받고\s*있|받은/;
const isNone = (t: string) => /없습니다\.?\s*$/.test(t);

/** 블록을 (n)·① 덩이로 — 덩이 = 머리 문장 + 뒤따르는 문단·표 */
function sections(blocks: Block[]): { head: string; blocks: Block[] }[] {
  const out: { head: string; blocks: Block[] }[] = [];
  let cur: { head: string; blocks: Block[] } | null = null;
  for (const b of blocks) {
    if (b.kind !== 'para') { (cur ?? (cur = { head: '', blocks: [] }, out.push(cur), cur)).blocks.push(b); continue; }
    // 한 문단 덩이 안에서도 (n) 이 바뀌면 가른다
    let buf: string[] = [];
    const flush = () => { if (buf.length && cur) cur.blocks.push({ ...b, parts: buf }); buf = []; };
    for (const p of lines(b.parts)) {
      if (HEAD.test(p)) { flush(); cur = { head: p, blocks: [] }; out.push(cur); buf.push(p); continue; }
      if (!cur) { cur = { head: '', blocks: [] }; out.push(cur); }
      buf.push(p);
    }
    flush();
  }
  return out;
}

const tableSig = (x: RpPiece) => (x.kind === 't' ? x.rows.map((r) => r.map((c) => c.text.replace(/\s+/g, '')).join('|')).join('/') : '');

/** 감사보고서 DSD 에서 회사가 제공한 담보·보증 — 담보·우발 주석이 하나도 없으면 null */
export function readPledges(contentsXml: string): Pledges | null {
  const notes = parseNoteBlocks(contentsXml).filter((n) => !/특수\s*관계/.test(n.title));
  const prim = notes.filter((n) => /담보|보증/.test(n.title));
  const sec = notes.filter((n) => /우발|약정/.test(n.title) && !prim.includes(n));
  const use = [...prim, ...sec];
  if (!use.length) return null;
  const pieces: RpPiece[] = [];
  const from: string[] = [];
  const seen = new Set<string>();
  for (const n of use) {
    let got = false;
    for (const s of sections(n.blocks)) {
      if (!s.head || !GIVE.test(s.head) || TAKE.test(s.head)) continue;
      // 덩이 안의 「또한 … 제공받고 있습니다」 문장은 뺀다
      const ps = toPieces(s.blocks, (t) => t === s.head || !TAKE.test(t));
      for (const x of ps) {
        const sig = tableSig(x);
        if (sig) { if (seen.has(sig)) continue; seen.add(sig); }
        pieces.push(x); got = true;
      }
    }
    if (got) from.push(`${n.no}. ${n.title}`);
  }
  const heads = pieces.filter((x): x is Extract<RpPiece, { kind: 'p' }> => x.kind === 'p' && HEAD.test(x.text));
  const none = !pieces.length || !pieces.some((x) => x.kind === 't') && heads.every((x) => isNone(x.text));
  return { notes: from, pieces, none };
}

export interface Bills { notes: string[]; pieces: RpPiece[] }
/** DSD 에서 견질어음·수표 — 「견질」 이 나오는 덩이를 그대로. 없으면 pieces 가 빈 배열 */
export function readBills(contentsXml: string): Bills {
  const pieces: RpPiece[] = [];
  const from: string[] = [];
  for (const n of parseNoteBlocks(contentsXml)) {
    let got = false;
    for (const s of sections(n.blocks)) {
      const text = s.blocks.flatMap((b) => (b.kind === 'para' ? b.parts : b.rows.flat().map((c) => c.text))).join(' ');
      if (!/견\s*질/.test(text)) continue;
      pieces.push(...toPieces(s.blocks)); got = true;
    }
    if (got) from.push(`${n.no}. ${n.title}`);
  }
  return { notes: from, pieces };
}

// ── 별첨5 의사록 목록 ───────────────────────────────────
export type MeetingKind = '주주총회' | '이사회';
export interface Minute { kind: MeetingKind; date: string; title: string; summary: string; pass: string }

const kindOf = (s: string): MeetingKind | null => (/주주|주총/.test(s) ? '주주총회' : /이사/.test(s) ? '이사회' : null);
/** 「2026.03.25」·「2026-3-25」·「26/03/25」 → YYYY-MM-DD, 못 읽으면 그대로 */
export function normDate(s: string): string {
  const m = /(\d{2,4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/.exec(s);
  if (!m) return s.trim();
  const y = m[1].length === 2 ? `20${m[1]}` : m[1];
  return `${y}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

/** 엑셀 칸 값 → YYYY-MM-DD. 날짜 일련번호(45000 근처)·Date·글자 모두 */
function cellDate(v: unknown): string {
  if (v instanceof Date && !isNaN(v.getTime())) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  if (typeof v === 'number' && v > 20000 && v < 80000) {
    const d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
  }
  return normDate(String(v ?? ''));
}
const str = (v: unknown) => (v == null ? '' : v instanceof Date ? cellDate(v) : String(v)).replace(/\s+/g, ' ').trim();

type Cols = { kind: number; date: number; title: number; summary: number; pass: number };
const POS: Cols = { kind: 0, date: 1, title: 2, summary: 3, pass: 4 };
/** 머리줄 — 일자·안건 칸이 같은 줄에 있으면 그 줄. 칸 이름으로 위치를 잡는다 */
function headerOf(row: unknown[]): Cols | null {
  const t = row.map((v) => str(v).replace(/\s+/g, ''));
  const at = (re: RegExp) => t.findIndex((x) => re.test(x));
  const date = at(/^(일자|날짜|개최일|회의일|결의일|일시)/);
  const title = at(/안건|의안|제목|부의/);
  if (date < 0 || title < 0) return null;
  return { kind: at(/^(구분|회의|종류|회의구분)/), date, title, summary: at(/내용|요약|결의내용|비고/), pass: at(/통과|가부|결과|가결|의결/) };
}

/**
 * 표(줄 × 칸) → 의사록 줄. 엑셀 시트·붙여 넣은 글 공용.
 * 머리줄(일자·안건)이 있으면 칸 이름으로, 없으면 구분 · 일자 · 안건 제목 · 내용 요약 · 통과 여부 순서로 읽는다.
 * 구분 칸이 비면 위 줄의 구분, 일자가 비면 위 줄의 일자(한 회의의 안건 여러 개).
 * 「(주주총회)」·「이사회」 처럼 구분만 있는 줄은 아래 줄들의 구분이 된다. 구분 칸이 없으면 기본 구분(시트 이름 등)으로.
 */
export function minutesFromGrid(grid: unknown[][], defKind: MeetingKind = '주주총회'): Minute[] {
  const out: Minute[] = [];
  let cols: Cols = POS;
  const h = grid.findIndex((r) => headerOf(r));
  if (h >= 0) cols = headerOf(grid[h])!;
  let kind: MeetingKind = defKind;
  let date = '';
  for (const row of grid.slice(h + 1)) {
    const cells = row.map(str);
    const filled = cells.filter(Boolean);
    if (!filled.length) continue;
    if (h < 0 && /^구\s*분$/.test(cells[0] ?? '')) continue;
    const at = (k: number) => (k >= 0 ? cells[k] ?? '' : '');
    // 한 칸뿐인 줄 — 구분 머리이거나(바뀜) 안건 제목만
    if (filled.length === 1 && kindOf(filled[0]) && !/승인|선임|결의|건$/.test(filled[0])) { kind = kindOf(filled[0])!; continue; }
    const k = kindOf(at(cols.kind));
    if (k) kind = k;
    const d = cols.date >= 0 ? cellDate(row[cols.date]) : '';
    if (d) date = d;
    const title = at(cols.title); const summary = at(cols.summary); const pass = at(cols.pass);
    if (h < 0 && row.length === 1) { out.push({ kind, date, title: filled[0], summary: '', pass: '' }); continue; }
    if (!title && !summary) continue;
    if (/^(합\s*계|소\s*계|계)$/.test(title)) continue;
    out.push({ kind, date, title, summary, pass });
  }
  return out;
}

/** 엑셀에서 복사한 줄(탭 구분) → 의사록 줄 — minutesFromGrid 와 같은 규칙 */
export function parseMinutes(tsv: string): Minute[] {
  return minutesFromGrid(tsv.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split('\t')));
}

/** 별첨5 의사록 표에 채우기 — 「(주주총회)」·「(이사회)」 줄 아래로 차례로. 표가 아니면 null */
export function fillMinutesTable(tblXml: string, rows: Minute[]): string | null {
  const trs = [...tblXml.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((m) => ({ xml: m[0], at: m.index! }));
  const tcs = (tr: string) => [...tr.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)].map((m) => m[0]);
  const txt = (tc: string) => [...tc.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('').trim();
  const hdr = trs[0] ? tcs(trs[0].xml).map(txt).join('|').replace(/\s+/g, '') : '';
  if (!/구분\|일자\|안건/.test(hdr)) return null;
  const body = trs.slice(1);
  if (body.length < 2) return null;
  // 글자 모양은 머리줄 것(굵기만 뺌) — 빈 줄 칸에는 크기가 없어 본문보다 커진다
  const rPr = (/<w:r[ >][\s\S]*?(<w:rPr>[\s\S]*?<\/w:rPr>)/.exec(trs[0].xml)?.[1] ?? '').replace(/<w:b(?:Cs)?\/>/g, '');
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const put = (tc: string, t: string) => { const e = tc.lastIndexOf('</w:p>'); return e < 0 ? tc : `${tc.slice(0, e)}<w:r>${rPr}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>${tc.slice(e)}`; };
  const blank = body.find((t) => !txt(tcs(t.xml)[0] ?? '')) ?? body[1];
  const lastXml = body[body.length - 1].xml;
  const make = (base: string, vals: string[]) => {
    let k = 0;
    return base.replace(/<w:tc>[\s\S]*?<\/w:tc>/g, (tc) => {
      const j = k++;
      // 원래 칸 글자(「(주주총회)」 등)는 지우고 새로 쓴다
      const clean = tc.replace(/(<w:r[ >][\s\S]*?)<w:t(?: [^>]*)?>[^<]*<\/w:t>/g, '$1');
      return vals[j] ? put(clean, vals[j]) : clean;
    });
  };
  const out: string[][] = [];
  for (const kind of ['주주총회', '이사회'] as MeetingKind[]) {
    const rs = rows.filter((r) => r.kind === kind).sort((a, b) => a.date.localeCompare(b.date));
    if (!rs.length) { out.push([`(${kind})`, '', '해당사항 없음', '', '']); continue; }
    rs.forEach((r, i) => out.push([i === 0 ? `(${kind})` : '', r.date && (i === 0 || rs[i - 1].date !== r.date) ? r.date.replace(/-/g, '.') : '', r.title, r.summary, r.pass]));
  }
  const xmls = out.map((v, i) => make(i === out.length - 1 ? lastXml : blank.xml, v));
  const first = body[0].at; const last = body[body.length - 1];
  return tblXml.slice(0, first) + xmls.join('') + tblXml.slice(last.at + last.xml.length);
}

/**
 * 별첨파일 「담보 및 지급보증 명세서」 — 당기 감사보고서 DSD 의 담보·보증 주석 중 회사가 제공한 것(readPledges)을
 * 문단은 한 줄, 표는 칸 그대로 옮긴다. 제공한 것이 없으면 「해당사항 없음」 한 줄.
 */
export async function buildPledgeXlsx(company: string, fyEnd: string, p: Pledges): Promise<Uint8Array> {
  const mod = await import('exceljs');
  const ExcelJS = ((mod as unknown as { default?: unknown }).default ?? mod) as typeof import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const tables = p.pieces.filter((x): x is Extract<RpPiece, { kind: 't' }> => x.kind === 't');
  const width = Math.max(4, ...tables.map((t) => Math.max(...t.rows.map((r) => Math.max(0, ...r.map((c) => c.col + c.colspan))))));
  ws.columns = Array.from({ length: width }, (_, i) => ({ width: i === 0 ? 24 : 18 }));
  const font = { name: '맑은 고딕', size: 10 };
  const thin = { style: 'thin' as const };
  const box = { top: thin, left: thin, bottom: thin, right: thin };
  const last = String.fromCharCode(64 + width);
  ws.mergeCells(`A1:${last}1`);
  Object.assign(ws.getCell('A1'), { value: '담보 및 지급보증 명세서', font: { ...font, size: 16, bold: true }, alignment: { horizontal: 'center' } });
  ws.getRow(1).height = 30;
  ws.mergeCells(`A2:${last}2`);
  Object.assign(ws.getCell('A2'), { value: `${company} · ${fyEnd.replace(/-/g, '.')} 현재`, font, alignment: { horizontal: 'right' } });
  let r = 4;
  const line = (text: string, bold = false) => {
    ws.mergeCells(`A${r}:${last}${r}`);
    Object.assign(ws.getCell(`A${r}`), { value: text, font: { ...font, bold }, alignment: { wrapText: true, vertical: 'top' } });
    ws.getRow(r).height = Math.max(15, Math.ceil(text.length / (width * 9)) * 15);
    r++;
  };
  if (p.none || !p.pieces.length) { line('해당사항 없음'); return new Uint8Array(await wb.xlsx.writeBuffer()); }
  for (const x of p.pieces) {
    if (x.kind === 'p') { line(x.text); continue; }
    if (x.unit) { Object.assign(ws.getCell(r, width), { value: `(단위: ${x.unit})`, font, alignment: { horizontal: 'right' } }); r++; }
    for (const tr of x.rows) {
      const head = tr.every((c) => c.tag === 'TH');
      for (const c of tr) {
        const cell = ws.getCell(r, c.col + 1);
        const t = c.text.replace(/\s+/g, ' ').trim();
        const num = /^\(?-?[\d,]+(\.\d+)?\)?$/.test(t);
        Object.assign(cell, { value: t, font: { ...font, bold: head }, border: box, alignment: { wrapText: true, vertical: 'middle', horizontal: head ? 'center' : num ? 'right' : 'left' } });
        if (head) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } };
        if (c.colspan > 1) { try { ws.mergeCells(r, c.col + 1, r, c.col + c.colspan); } catch { /* 겹친 병합은 그대로 */ } }
      }
      r++;
    }
    r++;
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
