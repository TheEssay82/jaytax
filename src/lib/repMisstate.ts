// 경영자확인서 별첨 「미수정 왜곡표시 내역서」 — 일반조서 8100A 왜곡표시 집계표에서 읽어 8300A 별첨 표를 채운다(사용자 2026-12-06).
//
// 8100A(소규모 묶음은 8100B(소규모)) 「미수정 왜곡표시의 집계」:
//   · 재무상태표/손익계산서 표 — 번호 · 관련 조서 · 계정과목 · (왜곡표시 내용) · 왜곡표시 금액: 차변/(대변)
//     자산(유동·비유동) · 부채(유동·비유동) · 자본 · 당기손익(영업·영업외·법인세 — 묶음마다 칸 이름이 조금 다르다)
//     금액은 **바로잡는 분개**다 — 한공회 예시 「영업권 손상차손 미인식」 = 자산 (5,000,000) · 영업외손실 5,000,000.
//   · 주석 왜곡표시 표 — 번호 · 관련 조서 · 주석 번호 · 관련 항목 · 과대/(과소) 금액 · 설명
// 행·열은 묶음마다 한두 칸 밀려 있어 **머리글 글자로** 찾는다.
//
// 8300A 별첨 표는 「과대(과소) 계상」: 자산 · 부채 · 자본 · 수익 · 비용.
//   자산 = −차변(차변으로 바로잡으면 자산이 적게 잡힌 것) · 부채·자본 = 차변 그대로.
//   손익 칸은 수익·비용이 섞여 있어 차변(이익 감소)은 비용 과소, 대변(이익 증가)은 수익 과소로 나눈다 —
//   수익을 줄이는 차변도 있을 수 있어 확인 알림을 남긴다.
import type { SheetData, CellValue } from './xlsxRead';

export interface MisBs { text: string; ref: string; asset: number; liab: number; equity: number; revenue: number; expense: number }
export interface MisNote { text: string; ref: string; noteNo: string; amount: number }
export interface Misstate { sheet: string; bs: MisBs[]; notes: MisNote[]; unit: string | null; samples: string[] }

const colOf = (ref: string) => /^[A-Z]+/.exec(ref)![0];
const rowOf = (ref: string) => Number(ref.replace(/^[A-Z]+/, ''));
const colNo = (c: string) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colName = (n: number) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const sq = (s: string) => s.replace(/\s+/g, '');

/** 한공회 양식에 예시로 들어 있는 줄 — 지우지 않고 남겨 둔 회사가 많다 */
const SAMPLE = [/^특수관계자A매출$/, /영업권의손상차손미인식/];
const isSample = (text: string, ref: string) => /XX/.test(ref) || SAMPLE.some((r) => r.test(sq(text)));

function grid(s: SheetData) {
  const rows = new Map<number, Map<string, CellValue>>();
  for (const [ref, v] of s.cells) {
    const r = rowOf(ref);
    if (!rows.has(r)) rows.set(r, new Map());
    rows.get(r)!.set(colOf(ref), v);
  }
  const txt = (r: number, c: string) => { const v = rows.get(r)?.get(c); return v?.text != null ? v.text.trim() : v?.num != null ? String(v.num) : ''; };
  const num = (r: number, c: string) => { const v = rows.get(r)?.get(c); return typeof v?.num === 'number' && Number.isFinite(v.num) ? v.num : 0; };
  const maxRow = Math.max(0, ...rows.keys());
  const cols = (r: number) => [...(rows.get(r)?.keys() ?? [])].sort((a, b) => colNo(a) - colNo(b));
  return { rows, txt, num, maxRow, cols };
}

/** 시트 한 장에서 미수정 왜곡표시 — 머리글이 없으면 null(8100A(소규모)처럼 다른 표) */
export function readMisstatements(s: SheetData): Misstate | null {
  const g = grid(s);
  // 재무상태표/손익계산서 표 머리글: 「번호」 와 「왜곡표시 금액」 이 같은 줄
  let h = 0;
  for (let r = 1; r <= g.maxRow && !h; r++) {
    if (g.cols(r).some((c) => sq(g.txt(r, c)) === '번호') && g.cols(r).some((c) => /왜곡표시금액/.test(sq(g.txt(r, c))))) h = r;
  }
  if (!h) return null;
  const head = g.cols(h).map((c) => ({ c, t: sq(g.txt(h, c)) }));
  const noCol = head.find((x) => x.t === '번호')!.c;
  const refCol = head.find((x) => x.t === '관련조서')?.c ?? null;
  const acctCol = head.find((x) => /계정과목/.test(x.t))?.c ?? null;
  const descCol = head.find((x) => /왜곡표시(내용|에대한설명)|^내용$/.test(x.t) && !/금액/.test(x.t))?.c ?? null;
  const amtStart = colNo(head.find((x) => /왜곡표시금액/.test(x.t))!.c);
  // 아래 두 줄에서 칸 갈래 — 자산·부채·자본 은 위 줄 글자를 오른쪽으로 이어받고, 손익은 그 밖 전부
  type Kind = 'asset' | 'liab' | 'equity' | 'pl';
  const kinds = new Map<string, Kind>();
  let cur: Kind | null = null;
  const lastCol = Math.max(amtStart, ...[h, h + 1, h + 2].flatMap((r) => g.cols(r).map(colNo)));
  for (let n = amtStart; n <= lastCol; n++) {
    const c = colName(n);
    const top = sq(g.txt(h + 1, c));
    const sub = sq(g.txt(h + 2, c));
    if (/^자산/.test(top)) cur = 'asset'; else if (/^부채/.test(top)) cur = 'liab'; else if (/^자본/.test(top)) cur = 'equity';
    else if (/손익|이익|손실|법인세/.test(top + sub)) cur = 'pl';
    if (/손익|이익|손실|법인세/.test(sub)) cur = 'pl';
    if (cur && (top || sub || kinds.size)) kinds.set(c, cur);
  }
  // 합계·검증 칸(「OK」) 은 머리글이 없어 마지막 갈래를 이어받는다 — 아래 줄 글자가 있는 칸까지만
  const lastHead = Math.max(...[...kinds.keys()].filter((c) => g.txt(h + 1, c) || g.txt(h + 2, c)).map(colNo));
  for (const c of [...kinds.keys()]) if (colNo(c) > lastHead) kinds.delete(c);

  const samples: string[] = [];
  const bs: MisBs[] = [];
  let r = h + 3;
  for (; r <= g.maxRow; r++) {
    if (/합계/.test(g.txt(r, noCol))) break;
    const amts = [...kinds].map(([c, k]) => ({ k, v: g.num(r, c) })).filter((x) => x.v !== 0);
    const text = [acctCol && g.txt(r, acctCol), descCol && g.txt(r, descCol)].filter((x) => x && x !== 'N/A').join(' — ');
    const ref = refCol ? g.txt(r, refCol) : '';
    if (!amts.length) continue;
    if (isSample(text, ref)) { samples.push(text); continue; }
    const row: MisBs = { text, ref, asset: 0, liab: 0, equity: 0, revenue: 0, expense: 0 };
    for (const { k, v } of amts) {
      if (k === 'asset') row.asset -= v;
      else if (k === 'liab') row.liab += v;
      else if (k === 'equity') row.equity += v;
      else if (v > 0) row.expense -= v;
      else row.revenue += v;
    }
    bs.push(row);
  }
  const unit = (() => {
    for (let rr = h - 2; rr <= h; rr++) for (const c of g.cols(rr)) { const m = /단위\s*[:：]\s*([^)]+)\)/.exec(g.txt(rr, c)); if (m && !/^X+$/.test(m[1].trim())) return m[1].trim(); }
    return null;
  })();

  // 주석 왜곡표시 표 — 「번호」 와 「주석 번호」 가 같은 줄
  const notes: MisNote[] = [];
  let nh = 0;
  for (let rr = r; rr <= g.maxRow && !nh; rr++) {
    if (g.cols(rr).some((c) => sq(g.txt(rr, c)) === '번호') && g.cols(rr).some((c) => sq(g.txt(rr, c)) === '주석번호')) nh = rr;
  }
  if (nh) {
    const hd = g.cols(nh).map((c) => ({ c, t: sq(g.txt(nh, c)) }));
    const nNo = hd.find((x) => x.t === '번호')!.c;
    const nRef = hd.find((x) => x.t === '관련조서')?.c ?? null;
    const nNote = hd.find((x) => x.t === '주석번호')!.c;
    const nItem = hd.find((x) => x.t === '관련항목')?.c ?? null;
    const nCont = hd.find((x) => /왜곡표시내용/.test(x.t))?.c ?? null;
    const nAmt = hd.find((x) => /과대/.test(x.t))?.c ?? null;
    const nDesc = hd.find((x) => /설명/.test(x.t))?.c ?? null;
    for (let rr = nh + 1; rr <= g.maxRow; rr++) {
      const no = g.txt(rr, nNo);
      if (no && !/^\d+$/.test(no)) break;                       // 「수정된 왜곡표시」 머리
      const item = nItem ? g.txt(rr, nItem) : '';
      const desc = nDesc ? g.txt(rr, nDesc) : '';
      const amount = nAmt ? g.num(rr, nAmt) : 0;
      const cont = nCont ? g.txt(rr, nCont) : '';
      const text = [item, cont, desc].filter(Boolean).join(' — ');
      if (!text && !amount) continue;
      const ref = nRef ? g.txt(rr, nRef) : '';
      if (isSample(item || cont, ref)) { samples.push(item || cont); continue; }
      notes.push({ text, ref, noteNo: g.txt(rr, nNote), amount });
    }
  }
  return { sheet: s.name, bs, notes, unit, samples };
}

/** 일반조서 통합문서의 시트들 중 처음 읽히는 것 */
export function pickMisstatements(sheets: SheetData[]): Misstate | null {
  const order = [...sheets].sort((a, b) => Number(!/^8100A$/.test(a.name.trim())) - Number(!/^8100A$/.test(b.name.trim())));
  for (const s of order) { const m = readMisstatements(s); if (m) return m; }
  return null;
}

export const misEmpty = (m: Misstate | null) => !m || (!m.bs.length && !m.notes.length);

/** 금액 — 1,234 · 과소는 (1,234) · 0 은 빈칸 */
export const fmtAmt = (v: number) => (v === 0 ? '' : v < 0 ? `(${Math.abs(v).toLocaleString('en-US')})` : v.toLocaleString('en-US'));

// ── 8300A 별첨 표 채우기 ─────────────────────────────────────
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const T_RE = /<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g;
const cellText = (x: string) => [...x.matchAll(T_RE)].map((m) => m[1]).join('');

/** 빈 칸 하나에 글자 — 문단 pPr 의 rPr 를 빌려 run 을 넣는다. right = 숫자 오른쪽 맞춤 */
export function fillCell(tc: string, text: string, right: boolean): string {
  if (!text) return tc;
  const end = tc.lastIndexOf('</w:p>');
  if (end < 0) return tc;
  const pStart = tc.lastIndexOf('<w:p', end);
  let p = tc.slice(pStart, end);
  const rPr = /<w:pPr>[\s\S]*?(<w:rPr>[\s\S]*?<\/w:rPr>)[\s\S]*?<\/w:pPr>/.exec(p)?.[1] ?? '';
  p = p.replace(/<w:r[ >][\s\S]*$/, (m) => m.replace(/<w:t(?: [^>]*)?>[^<]*<\/w:t>/g, ''));   // 남은 글자는 지운다
  if (right) p = /<w:jc w:val="[^"]*"\/>/.test(p) ? p.replace(/<w:jc w:val="[^"]*"\/>/, '<w:jc w:val="right"/>') : p.replace(/<\/w:pPr>/, '<w:jc w:val="right"/></w:pPr>');
  return `${tc.slice(0, pStart)}${p}<w:r>${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>${tc.slice(end)}`;
}

/** 번호 칸이 1,2,… 인 줄을 데이터 줄로 보고 차례로 채운다. 줄이 모자라면 마지막 줄을 복제해 늘리고, 남는 빈 줄은 지운다. */
function fillTable(tbl: string, rows: string[][], rightFrom: number): string {
  const trs = [...tbl.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((m) => ({ xml: m[0], at: m.index! }));
  const data = trs.filter((t) => /^\d+$/.test(cellText(t.xml.match(/<w:tc>[\s\S]*?<\/w:tc>/)?.[0] ?? '').trim()));
  if (!data.length || !rows.length) return tbl;
  const tmpl = data[data.length - 1].xml;
  const make = (i: number, base: string) => {
    let k = 0;
    return base.replace(/<w:tc>[\s\S]*?<\/w:tc>/g, (tc) => {
      const j = k++;
      if (j === 0) return tc.replace(/(<w:t(?: [^>]*)?>)\d+(<\/w:t>)/, `$1${i + 1}$2`);
      return fillCell(tc, rows[i]?.[j - 1] ?? '', j - 1 >= rightFrom);
    });
  };
  // 채운 줄만 남긴다(빈 1~10 줄은 지움) · 모자라면 마지막 줄 모양으로 늘린다
  const outRows = rows.map((_, i) => make(i, data[i]?.xml ?? tmpl));
  const first = data[0].at; const last = data[data.length - 1];
  return tbl.slice(0, first) + outRows.join('') + tbl.slice(last.at + last.xml.length);
}

/** 한쪽 표만 있으면 다른 표는 「해당사항 없음」 한 줄 */
const orNone = (rows: string[][]) => (rows.length ? rows : [['해당사항 없음']]);

/** 별첨 표 두 장(재무상태표·손익 / 주석)을 찾아 채운다. 표 xml 을 돌려준다 — 못 찾으면 그대로 */
export function fillMisTable(tblXml: string, m: Misstate): { xml: string; hit: 'bs' | 'note' | null } {
  const t = cellText(tblXml).replace(/\s+/g, '');
  if (!/미수정왜곡표시의내용/.test(t)) return { xml: tblXml, hit: null };
  if (/주석번호/.test(t)) {
    return { xml: fillTable(tblXml, orNone(m.notes.map((n) => [n.text, n.noteNo, fmtAmt(n.amount)])), 2), hit: 'note' };
  }
  if (/자산/.test(t) && /비용/.test(t)) {
    return { xml: fillTable(tblXml, orNone(m.bs.map((b) => [b.text, fmtAmt(b.asset), fmtAmt(b.liab), fmtAmt(b.equity), fmtAmt(b.revenue), fmtAmt(b.expense)])), 1), hit: 'bs' };
  }
  return { xml: tblXml, hit: null };
}
