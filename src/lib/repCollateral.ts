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

/**
 * 엑셀에서 복사한 줄(탭 구분) → 의사록 줄. 칸 = 구분 · 일자 · 안건 제목 · 내용 요약 · 통과 여부.
 * 구분 칸이 비면 위 줄의 구분, 일자가 비면 위 줄의 일자(한 회의의 안건 여러 개). 머리줄은 건너뛴다.
 */
export function parseMinutes(tsv: string): Minute[] {
  const out: Minute[] = [];
  let kind: MeetingKind = '주주총회';
  let date = '';
  for (const raw of tsv.split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const c = raw.split('\t').map((x) => x.trim());
    if (/^구\s*분$/.test(c[0]) || /안건/.test(c[2] ?? '') && /일자/.test(c[1] ?? '')) continue;
    // 칸이 하나뿐이면 「주주총회」·「이사회」 머리 줄이거나 안건 제목
    const k = kindOf(c[0]);
    if (c.length === 1) { if (k) kind = k; else out.push({ kind, date, title: c[0], summary: '', pass: '' }); continue; }
    if (k) kind = k;
    if (c[1]) date = normDate(c[1]);
    const title = c[2] ?? ''; const summary = c[3] ?? ''; const pass = c[4] ?? '';
    if (!title && !summary) continue;
    out.push({ kind, date, title, summary, pass });
  }
  return out;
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
