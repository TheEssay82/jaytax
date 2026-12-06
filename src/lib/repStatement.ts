// 경영자확인서(서면진술서) — 한공회 표준 8300A 를 기본양식으로 회사 확인서를 만든다(사용자 2026-12-06).
//
// 사용자 설계: 「기본양식틀을 올리고, 전기 양식을 참조하여, 당기 양식을 업데이트」 · 완성본은 심리 완료 뒤.
// 기본양식 = 일반조서 표준양식 묶음(gwp_template)의 Section 8000 「8300A_…서면진술서…docx」 — 기준(일반·K-IFRS·소규모)마다 문구가 달라
// 문단을 하드코딩하지 않고 양식에서 읽는다:
//   · 번호 문단(「13. …」)이 항목. 번호는 글자로 박혀 있어(자동 번호 아님) 고른 뒤 다시 매긴다.
//   · 「N. (…경우 기재) …」 처럼 번호 뒤 괄호 안내가 「기재」를 담으면 조건부 항목 — 넣을 때 안내 괄호를 지운다.
//   · 검정 글씨 항목(1~12)은 늘 넣고, 파란 글씨(회사 상황에 맞게 수정) 항목은 뺄 수 있다.
//   · 맨 위 안내(「이 양식은 정형화된 것이 아니며…」)·(*1) 각주는 지운다. 완성본은 파란·하늘색 글씨를 검정으로.
//   · 별첨 1~5 는 「해당사항 없음」이면 그 별첨 쪽을 빼고 목록 줄에 적는다.
// 전기 확인서는 참조 — 항목마다 비슷한 작년 문장을 찾아 기본 선택을 정하고, 어디에도 안 맞는 작년 문장은 「작년에만 있던 문장」으로 보여 준다.
import { applyEdits, type Edit } from './repLetter';
import { fillMisTable, misEmpty, type Misstate } from './repMisstate';
import { fillMinutesTable, type Pledges, type Bills, type Minute } from './repCollateral';
import { fillBox, listXml, tradeXml, piecesXml, bodyRpr, type Related, type RpPiece } from './repRelated';

const XML_ENT: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'" };
const unesc = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (m) => XML_ENT[m]);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ── 본문을 최상위 요소(문단·표)로 나누기 ─────────────────────────
export interface El { xml: string; kind: 'p' | 'tbl' | 'other' }

/** <w:body> 안쪽을 최상위 요소로 — 문단·표 안에 문단이 들어 있어도(글상자·표) 깊이를 세어 한 덩어리로 */
export function topLevel(inner: string): El[] {
  const out: El[] = [];
  const re = /<(\/?)w:(p|tbl)(?=[\s>/])[^>]*?(\/?)>/g;
  let depth = 0; let start = 0; let kind: 'p' | 'tbl' = 'p'; let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(inner))) {
    const close = m[1] === '/'; const self = m[3] === '/';
    if (depth === 0) {
      if (close) continue;
      if (m.index > last && inner.slice(last, m.index).trim()) out.push({ xml: inner.slice(last, m.index), kind: 'other' });
      if (self) { out.push({ xml: m[0], kind: m[2] as 'p' }); last = re.lastIndex; continue; }
      start = m.index; kind = m[2] as 'p' | 'tbl'; depth = 1;
      continue;
    }
    if (self) continue;
    depth += close ? -1 : 1;
    if (depth === 0) { out.push({ xml: inner.slice(start, re.lastIndex), kind }); last = re.lastIndex; }
  }
  if (inner.slice(last).trim()) out.push({ xml: inner.slice(last), kind: 'other' });
  return out;
}

const T_RE = /(<w:t(?: [^>]*)?>)([^<]*)(<\/w:t>)/g;
export const textOf = (xml: string) => [...xml.matchAll(T_RE)].map((m) => unesc(m[2])).join('');

/** 한 문단 글자에 바꾸기 — run 서식은 그대로(repLetter.applyEdits) */
export function editPara(xml: string, edits: Edit[]): string {
  if (!edits.length) return xml;
  const runs = [...xml.matchAll(T_RE)];
  const texts = runs.map((r) => unesc(r[2]));
  const next = applyEdits(texts, edits);
  let i = 0;
  return xml.replace(T_RE, (_, open: string, body: string, close: string) => {
    const n = next[i]; const was = texts[i]; i++;
    if (n === was) return open + body + close;
    return (/xml:space=/.test(open) ? open : open.replace('<w:t', '<w:t xml:space="preserve"')) + esc(n) + close;
  });
}
const regexEdits = (text: string, re: RegExp, to: string | ((m: RegExpExecArray) => string)): Edit[] => {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  return [...text.matchAll(g)].map((m) => ({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length, text: typeof to === 'string' ? to : to(m as RegExpExecArray) }));
};

// ── 양식 읽기 ─────────────────────────────────────────────
export interface StItem {
  key: string;
  /** 양식의 번호 */ no: number;
  /** 화면에 보일 첫머리(번호·안내 뺀 앞부분) */ title: string;
  /** 「(…경우 기재)」 안내 — 조건부 항목이면 */ guide: string | null;
  /** 검정 글씨 — 늘 넣는다 */ fixed: boolean;
  /** 감사기준서 720 개정(하늘색) */ sky: boolean;
  /** 8300B 통합감사 문구(보라색) — 번호가 글자가 아니라 Word 자동 번호(numPr)다. 만들 때 글자 번호로 바꾼다 */ auto?: boolean;
  /** 본문(번호·안내 뺀 것) — 작년 문장과 맞대 볼 때 */ body: string;
  /** 따라오는 문단(●·①·「또한」…) 요소 번호 — 첫째가 번호 문단 */ els: number[];
  /** 「(…기재) 다만…」 처럼 안내로 시작하는 따라오는 문단 — 따로 고른다 */ subs: { key: string; el: number; guide: string; title: string }[];
}
export interface StBase { els: El[]; items: StItem[]; mainEnd: number; attach: { n: number; title: string }[]; head: string; tail: string }

const NUM_RE = /^\s*(\d{1,2})\s*\.\s*/;
const norm = (s: string) => s.replace(/[\s\d.,·․ㆍ:;'"“”‘’()[\]{}<>\-_/~!?○X●•①-⑩▷]/g, '');
const sqz = (s: string) => s.replace(/\s+/g, '');
/** 항목 key — 안내 + 본문 앞부분. 39·40번처럼 본문 첫머리가 같은 항목이 있어 안내까지 넣고, 그래도 겹치면 ~2 를 붙인다 */
export const itemKey = (body: string, guide: string | null = null) => norm(`${guide ?? ''}${body}`).slice(0, 40);

/** 앞머리 괄호 안내들 — 「(…기재)」 를 담은 괄호가 이어지는 만큼. 균형 괄호로 센다 */
export function leadGuides(s: string): { guide: string; len: number } | null {
  let i = 0; const parts: string[] = [];
  while (true) {
    while (s[i] === ' ') i++;
    if (s[i] !== '(') break;
    let d = 0; let j = i;
    for (; j < s.length; j++) { if (s[j] === '(') d++; else if (s[j] === ')') { d--; if (d === 0) break; } }
    if (d !== 0) break;
    const g = s.slice(i, j + 1);
    if (!/기재/.test(g)) break;
    parts.push(g); i = j + 1;
  }
  if (!parts.length) return null;
  while (s[i] === ' ') i++;
  return { guide: parts.join(' '), len: i };
}

const colorOfFirstRun = (xml: string): string | null => {
  const r = /<w:r[ >][\s\S]*?<\/w:r>/.exec(xml.replace(/<w:pPr>[\s\S]*?<\/w:pPr>/, ''));
  return r ? (/<w:color w:val="([0-9A-Fa-f]{6})"/.exec(r[0])?.[1]?.toUpperCase() ?? null) : null;
};
const isGuideTop = (t: string) => /^\s*\(이 양식은|^\s*이 확인서를 통한 경영자의 진술|^\s*\(감사기준서 720|^\s*\(통합감사 시 추가되는 문구/.test(t);
/** 8300B 통합감사 문구 색 */
const PURPLE = '7030A0';
const isHeading = (t: string) => t.trim().length > 0 && t.trim().length <= 30 && !/^[●•①-⑩▷(\-]/.test(t.trim()) && !/[.다]$/.test(t.trim());

export function parseStatement(xml: string): StBase {
  const a = xml.indexOf('<w:body>'); const b = xml.lastIndexOf('</w:body>');
  if (a < 0 || b < 0) throw new Error('docx 본문(w:body)을 찾지 못했습니다.');
  const head = xml.slice(0, a + 8); const tail = xml.slice(b);
  const els = topLevel(xml.slice(a + 8, b));
  const texts = els.map((e) => (e.kind === 'p' ? textOf(e.xml) : ''));
  const mainEnd = texts.findIndex((t) => /^\s*상기\s*사항은/.test(t));
  if (mainEnd < 0) throw new Error('「상기 사항은 …」 문단을 찾지 못했습니다 — 서면진술서 양식이 맞는지 확인하세요.');
  const items: StItem[] = [];
  let cur: StItem | null = null;
  for (let i = 0; i < mainEnd; i++) {
    if (els[i].kind !== 'p') { if (cur) cur.els.push(i); continue; }
    const t = texts[i];
    const m = NUM_RE.exec(t);
    // 8300B 통합감사 항목 — 보라색 · Word 자동 번호. 글자 번호가 없으니 앞 항목 번호 + 1 로 센다. 통합감사면 늘 넣는다.
    if (!m && /<w:numPr>/.test(els[i].xml) && colorOfFirstRun(els[i].xml) === PURPLE && t.trim().length > 20) {
      const no = (items[items.length - 1]?.no ?? 0) + 1;
      cur = { key: itemKey(t), no, title: t.slice(0, 60), guide: null, fixed: true, sky: false, auto: true, body: t, els: [i], subs: [] };
      const k0 = cur.key; let dup = 1;
      while (items.some((x) => x.key === cur!.key)) cur.key = `${k0}~${++dup}`;
      items.push(cur);
      continue;
    }
    if (m) {
      const rest = t.slice(m[0].length);
      const g = leadGuides(rest);
      const body = g ? rest.slice(g.len) : rest;
      const col = colorOfFirstRun(els[i].xml);
      cur = {
        key: itemKey(body, g?.guide ?? null), no: Number(m[1]), title: body.slice(0, 60), guide: g?.guide ?? null,
        fixed: !col || col === '000000', sky: col === '00B0F0', body, els: [i], subs: [],
      };
      if (cur.sky && !cur.guide) cur.guide = '(감사기준서 720 개정 — 해당 회사만)';
      const k0 = cur.key; let dup = 1;
      while (items.some((x) => x.key === cur!.key)) cur.key = `${k0}~${++dup}`;
      items.push(cur);
      continue;
    }
    if (!t.trim()) { cur = null; continue; }   // 빈 줄은 항목에 붙이지 않는다(장 사이 간격)
    if (cur && !isHeading(t)) {
      cur.els.push(i);
      cur.body += ' ' + t;
      const g = leadGuides(t);
      if (g) cur.subs.push({ key: `${cur.key}#${cur.subs.length + 1}`, el: i, guide: g.guide, title: t.slice(g.len, g.len + 50) });
      continue;
    }
    cur = null;
  }
  const attach: StBase['attach'] = [];
  for (let i = mainEnd; i < els.length; i++) {
    const m = /^\s*(?:별\s*첨\s*:\s*)?([1-9])\.\s*(.+)$/.exec(texts[i]);
    if (m && !/^\s*\(/.test(texts[i]) && attach.length < 9 && !attach.some((x) => x.n === Number(m[1]))) {
      if (texts.slice(mainEnd, i).some((t) => /^\s*\(별첨/.test(t))) break;   // 별첨 쪽에 들어선 뒤의 「1. …」 는 표 주석
      attach.push({ n: Number(m[1]), title: m[2].trim() });
    }
  }
  return { els, items, mainEnd, attach, head, tail };
}

// ── 만들기 ─────────────────────────────────────────────
export interface StFills {
  company: string;
  firm: string;
  /** 결산일 YYYY-MM-DD(당기) · 전기 */ fyEnd: string; priorEnd: string;
  /** 서면진술 일자 = 감사보고서일. 모르면 빈칸 */ letterDate: string | null;
  contractDate: string | null;
  currency: string;
}
/** 별첨 n 을 어떻게 — true 확인서 안 쪽에 넣음 · 'file' 따로 붙이는 「경영자확인서 별첨파일_…」 로(쪽은 빼고 목록에 「별도 파일 첨부」) · false 해당사항 없음 */
export type AttachMode = boolean | 'file';
export interface StOpts {
  fills: StFills;
  /** 항목·딸린 문단 넣기(key → bool). 없으면 기본값 */ picks: Record<string, boolean>;
  /** 별첨 n → 넣음 · 따로 파일 · 해당사항 없음(없으면 넣음) */ attach: Record<number, AttachMode>;
  /** 덧붙일 회사 고유 문장(작년에서 가져온 것) — 「기타」 끝에 번호를 이어 붙인다 */ extras: string[];
  /** 완성본 — 색 글씨를 검정으로 */ final: boolean;
  /** 「또한 우리는 … 질문을 수행하였습니다」 문구 넣기 */ questionLine?: boolean;
  /** 일반조서 8100A 에서 읽은 미수정 왜곡표시 — 별첨 표를 채운다(undefined = 읽지 않음, 표는 빈칸) */ misstate?: Misstate | null;
  /**
   * 감사보고서 DSD 의 특수관계자 주석 — 별첨4 상자를 채운다. from = 어느 DSD 에서 읽었나.
   * 전기 DSD 뿐이면 목록만(특수관계자는 해마다 크게 안 바뀐다) · 거래 명세서는 당기 DSD 가 있어야(작년 금액을 올해 것으로 적지 않게).
   */
  related?: { r: Related; from: '당기DSD' | '전기DSD'; file: string } | null;
  /** 별첨1 — DSD 담보 주석 중 회사가 제공한 것. 당기 DSD 일 때만 표 자리에 옮긴다(담보·보증은 해마다 바뀐다) */
  pledges?: { p: Pledges; from: '당기DSD' | '전기DSD'; file: string } | null;
  /** 별첨2 — DSD 의 견질어음·수표 문단·표. 당기 DSD 일 때만 옮긴다 */
  bills?: { b: Bills; from: '당기DSD' | '전기DSD'; file: string } | null;
  /** 별첨5 — 카드에 적은 주주총회·이사회 의사록 목록 */
  minutes?: Minute[];
}
export interface StResult { xml: string; checks: string[]; count: number }

/** 기본 선택 — 검정은 늘, 파란 항목은 넣고, 조건부·딸린 안내 문단은 뺀다(작년 문장이 비슷하면 넣음은 화면이 정한다) */
export function defaultPick(it: StItem): boolean { return it.fixed || !it.guide; }
export const picked = (picks: Record<string, boolean>, it: StItem) => it.fixed || (picks[it.key] ?? defaultPick(it));

const ymd = (d: string) => { const [y, m, dd] = d.split('-').map(Number); return { y, m, d: dd }; };
const korDate = (d: string, sp = ' ') => { const x = ymd(d); return `${x.y}년${sp}${x.m}월${sp}${x.d}일`; };
const BLANK_DATE = '      년    월    일';

export function buildStatement(base: StBase, o: StOpts): StResult {
  const f = o.fills;
  const drop = new Set<number>();
  const edits = new Map<number, Edit[]>();
  const add = (i: number, e: Edit[]) => { if (e.length) edits.set(i, [...(edits.get(i) ?? []), ...e]); };
  const texts = base.els.map((e) => (e.kind === 'p' ? textOf(e.xml) : ''));
  const checks: string[] = [];
  const unNum = new Set<number>();          // Word 자동 번호를 걷어낼 문단(8300B)

  // 맨 위 안내 · (*1) 각주 묶음 지우기
  texts.forEach((t, i) => { if (i < base.mainEnd && isGuideTop(t)) drop.add(i); });
  for (let i = base.mainEnd; i < texts.length; i++) {
    if (/^\s*\(\*1\)/.test(texts[i])) { drop.add(i); for (let j = i + 1; j < texts.length && /^\s*▷/.test(texts[j]); j++) drop.add(j); }
  }

  // 항목 고르기 · 번호 다시 · 안내 괄호 지우기
  let n = 0; let lastKept: StItem | null = null;
  for (const it of base.items) {
    if (!picked(o.picks, it)) { it.els.forEach((i) => drop.add(i)); continue; }
    n++; lastKept = it;
    const first = it.els[0];
    const t = texts[first];
    if (it.auto) { add(first, [{ start: 0, end: 1, text: `${n}. ${t[0]}` }]); unNum.add(first); continue; }   // 빈 범위 바꾸기는 applyEdits 가 무시한다 — 첫 글자째로
    const m = NUM_RE.exec(t)!;
    const numStart = t.indexOf(m[1]);
    add(first, [{ start: numStart, end: numStart + m[1].length, text: String(n) }]);
    if (it.guide) {
      const g = leadGuides(t.slice(m[0].length));
      if (g) add(first, [{ start: m[0].length, end: m[0].length + g.len, text: '' }]);
    }
    for (const s of it.subs) {
      if (!(o.picks[s.key] ?? false)) { drop.add(s.el); continue; }
      const g = leadGuides(texts[s.el]);
      if (g) add(s.el, [{ start: 0, end: g.len, text: '' }]);
    }
  }

  // 값 채우기 — 모든 문단(별첨 머리 포함)
  let purpleBr = 0;
  const end = ymd(f.fyEnd); const pend = ymd(f.priorEnd);
  texts.forEach((t, i) => {
    if (!t || drop.has(i)) return;
    if (/^\s*20\dX년\s*XX월\s*XX일\s*$/.test(t)) add(i, regexEdits(t, /20\dX년\s*XX월\s*XX일/, f.letterDate ? korDate(f.letterDate) : BLANK_DATE));
    add(i, regexEdits(t, /YY\s*\(회계법인ㆍ감사반\)/, f.firm));
    add(i, regexEdits(t, /^\s*OO회계법인/, f.firm));
    // 8300B 보라색 문구의 [ ] 안내(「[또는 다른 준거기준]」·「[…경우 … 추가]」) — 미비점·부정이 없는 회사의 문장으로 둔다
    if (base.els[i].xml.includes(`w:val="${PURPLE}"`)) {
      const br = regexEdits(t, / ?\[(?!관련사항|한국원화)[^\]]{2,200}\]/, '');
      if (br.length) { add(i, br); purpleBr += br.length; }
    }
    add(i, regexEdits(t, /주식회사\s*ABC/, f.company));
    add(i, regexEdits(t, /20XX년\s*XX월\s*XX일\s*및\s*20XX년\s*XX월\s*XX일/, `${end.y}년 ${end.m}월 ${end.d}일 및 ${pend.y}년 ${pend.m}월 ${pend.d}일`));
    add(i, regexEdits(t, /20\dX년\s*XX월\s*XX일자\s*\(감사계약일\)/, f.contractDate ? `${korDate(f.contractDate)}자` : `${BLANK_DATE}자`));
    add(i, regexEdits(t, /\[한국원화\]/, f.currency));
    add(i, regexEdits(t, /^\s*년\s*월\s*일\s*현재\s*\(재무제표일\)/, `${end.y}년 ${end.m}월 ${end.d}일 현재`));
    add(i, regexEdits(t, /^\s*년\s*월\s*일\s*현재\s*\(서면진술\s*일자\)/, `${f.letterDate ? korDate(f.letterDate) : BLANK_DATE} 현재`));
    add(i, regexEdits(t, /^(회사명：)\s*$/, `회사명：${f.company}`));
    add(i, regexEdits(t, / ?\(\*1\)/, ''));
    add(i, regexEdits(t, / ?\[관련사항이 있으면 다음 문구도 추가한다:\s*([^\]]*)\]/, (m) => (o.questionLine ? ` ${m[1].trim()}` : '')));
  });
  if (purpleBr) checks.push(`통합감사(보라색) 문구의 [ ] 안내 ${purpleBr}곳을 지웠습니다 — 내부회계관리제도가 효과적이고 미비점·부정이 없는 회사의 문장입니다. 해당 사항이 있으면 Word 에서 고쳐 쓰세요.`);
  if (!f.contractDate) checks.push('감사계약일이 비어 있습니다 — 카드에 적으면 들어갑니다.');
  if (!f.letterDate) checks.push('서면진술 일자(= 감사보고서일)가 비어 있습니다 — 심리완료일을 📊 감사 진행 현황에 적으면 들어갑니다.');

  // 별첨 — 해당사항 없음·따로 파일이면 그 쪽을 빼고 목록 줄에 적는다
  const inPage = (n: number) => o.attach[n] !== false && o.attach[n] !== 'file';
  const attStarts = texts.map((t, i) => (/^\s*\(별첨([1-9])\)/.exec(t) ? { i, n: Number(/\(별첨([1-9])\)/.exec(t)![1]) } : null)).filter((x): x is { i: number; n: number } => !!x);
  const sectEnd = base.els.findIndex((e, i) => i > base.mainEnd && e.kind === 'other' && e.xml.includes('<w:sectPr'));
  for (const [k, s] of attStarts.entries()) {
    if (inPage(s.n)) continue;
    const stop = attStarts[k + 1]?.i ?? (sectEnd > 0 ? sectEnd : base.els.length);
    for (let j = s.i; j < stop; j++) if (base.els[j].kind !== 'other' || !base.els[j].xml.includes('<w:sectPr')) drop.add(j);
    // 쪽 나눔이 앞 문단에 있으면 빈 쪽이 남는다 — 바로 앞의 빈 쪽나눔 문단도 뺀다
    if (s.i > 0 && /<w:br w:type="page"\/>/.test(base.els[s.i - 1].xml) && !texts[s.i - 1].trim()) drop.add(s.i - 1);
  }
  // 본문에서 그 별첨을 가리키는 말 — 해당사항 없음이면 「…목록은 별첨3에 첨부되었습니다.」 문장과 「(의사록 목록 - 별첨5)」 괄호를 뺀다
  // (따로 파일이면 별첨은 그대로 있으니 둔다)
  let citeDrop = 0;
  for (let i = 0; i < base.mainEnd; i++) {
    const t = texts[i];
    if (!t || drop.has(i) || !/별\s*첨\s*[1-9]/.test(t)) continue;
    const eds: Edit[] = [];
    for (const m of t.matchAll(/별\s*첨\s*([1-9])(?:\s*[과와및,]\s*([1-9]))?/g)) {
      const nums = [m[1], m[2]].filter(Boolean).map(Number);
      const kept = nums.filter((n) => o.attach[n] !== false);
      if (kept.length === nums.length) continue;
      const at = m.index!;
      if (kept.length) { eds.push({ start: at, end: at + m[0].length, text: `별첨${kept[0]}` }); continue; }   // 「별첨1과 2」 중 하나만 남으면 그것만
      const clause = /^\s*의\s*항목을\s*제외하고는\s*/.exec(t.slice(at + m[0].length));   // 「별첨1과 2의 항목을 제외하고는」 → 그 말만 뺀다
      if (clause) { eds.push({ start: at, end: at + m[0].length + clause[0].length, text: '' }); continue; }
      const po = t.lastIndexOf('(', at); const pc = t.indexOf(')', at);
      if (po >= 0 && pc > at && !t.slice(po + 1, at).includes(')')) {   // 괄호 안 — 괄호째(앞 칸 하나도)
        const st = po > 0 && t[po - 1] === ' ' ? po - 1 : po;
        eds.push({ start: st, end: pc + 1, text: '' });
      } else {                                                           // 문장째 — 앞 마침표 뒤부터 이 문장 마침표(뒤 칸)까지
        const st = Math.max(t.lastIndexOf('.', at) + 1, 0);
        const dot = t.indexOf('.', at);
        let en = dot < 0 ? t.length : dot + 1;
        while (en < t.length && t[en] === ' ') en++;
        if (!t.slice(0, st).replace(/^\s*\d+\.\s*/, '').trim()) continue;   // 항목 첫 문장이면(번호 뒤 바로) 문장을 지우지 않는다
        eds.push({ start: st, end: en, text: '' });
      }
    }
    const uniq = eds.filter((e, k) => !eds.some((x, j) => j < k && x.start < e.end && e.start < x.end));
    if (uniq.length) { add(i, uniq); citeDrop += uniq.length; }
  }
  // 미수정 왜곡표시가 없으면(미수정 별첨 = 해당사항 없음) 「…영향이 중요하지 않습니다.」 → 「미수정왜곡표시는 없습니다.」(사용자 2026-12-07)
  const misAt = base.attach.find((x) => /미수정/.test(x.title));
  if (misAt && o.attach[misAt.n] === false) {
    for (let i = 0; i < base.mainEnd; i++) {
      if (!texts[i] || drop.has(i)) continue;
      const ed = regexEdits(texts[i], /미수정\s*왜곡표시는\s*개별적으로나\s*집합적으로\s*재무제표에\s*그\s*영향이\s*중요하지\s*않습니다\./, '미수정왜곡표시는 없습니다.');
      if (ed.length) { add(i, ed); break; }
    }
  }
  if (citeDrop) checks.push(`본문에서 「해당사항 없음」 별첨을 가리키던 말 ${citeDrop}곳을 고쳤습니다(예: 「미수정된 왜곡표시의 목록은 별첨3에 첨부되었습니다.」 문장 빼기 · 「별첨1과 2」 → 「별첨1」).`);
  for (const at of base.attach) {
    if (inPage(at.n)) continue;
    const i = texts.findIndex((t, j) => j > base.mainEnd && new RegExp(`^\\s*(?:별\\s*첨\\s*:\\s*)?${at.n}\\.\\s*`).test(t) && t.includes(at.title.slice(0, 6)));
    const t = i >= 0 ? texts[i].replace(/\s+$/, '') : '';
    if (t) add(i, [{ start: t.length - 1, end: texts[i].length, text: `${t[t.length - 1]} : ${o.attach[at.n] === 'file' ? '별도 파일 첨부' : '해당사항 없음'}` }]);
  }

  // 별첨4 머리 「(단위：원)」 — 당기 DSD 거래 명세서를 넣으면 첫 표의 단위로(표마다 다르면 그 표 위에 따로 적는다)
  const tradeUnit = o.related?.from === '당기DSD' ? (o.related.r.trade.find((t) => t.kind === 't' && t.unit) as { unit: string } | undefined)?.unit ?? null : null;
  const rangeOf = (n: number) => { const k = attStarts.findIndex((x) => x.n === n); return k < 0 ? null : { from: attStarts[k].i, to: attStarts[k + 1]?.i ?? texts.length }; };
  const setUnit = (n: number, unit: string | null) => {
    const r = rangeOf(n);
    if (!unit || !r) return;
    for (let j = r.from; j < r.to; j++) {
      const m = /\(\s*단\s*위\s*[：:]\s*([^)]*)\)/.exec(texts[j]);
      if (m && base.els[j].kind === 'p') { add(j, [{ start: m.index + m[0].indexOf(m[1], m[0].search(/[：:]/)), end: m.index + m[0].length - 1, text: unit }]); break; }
    }
  };
  setUnit(4, tradeUnit);

  // 별첨 1·2 — 당기 DSD 주석을 양식 표 자리에 그대로 옮긴다(양식 표 아래 「(주) 1. …」 쓰는 법 안내는 뺀다)
  const firstUnit = (ps: RpPiece[]) => (ps.find((x) => x.kind === 't' && x.unit) as { unit: string } | undefined)?.unit ?? null;
  const swap = new Map<number, string>();   // 표 el → 넣을 조각
  const moveIn = (n: number, ps: RpPiece[] | null) => {
    const r = rangeOf(n);
    if (!r || !ps?.length || !inPage(n)) return false;
    const ti = base.els.findIndex((e, j) => j >= r.from && j < r.to && e.kind === 'tbl');
    if (ti < 0) return false;
    const u = firstUnit(ps);
    swap.set(ti, piecesXml(ps, bodyRpr(/<w:r[ >][\s\S]*?(<w:rPr>[\s\S]*?<\/w:rPr>)/.exec(base.els[ti].xml)?.[1] ?? ''), u));
    setUnit(n, u);
    for (let j = ti + 1; j < r.to; j++) if (/^\s*(?:\(주\)|\d\.\s)/.test(texts[j])) drop.add(j);
    return true;
  };
  const pl = o.pledges; const bl = o.bills;
  const movedPl = pl?.from === '당기DSD' && !pl.p.none ? moveIn(1, pl.p.pieces) : false;
  const movedBl = bl?.from === '당기DSD' ? moveIn(2, bl.b.pieces) : false;
  let minutesHit = false;

  // 조립
  const out: string[] = [];
  const filled = new Set<'bs' | 'note'>();
  const related = new Set<'list' | 'trade'>();
  base.els.forEach((e, i) => {
    if (drop.has(i)) return;
    let x = e.xml;
    if (swap.has(i)) { out.push(swap.get(i)!); return; }
    if (e.kind === 'tbl' && o.minutes?.length && !minutesHit && inPage(5)) {
      const f5 = fillMinutesTable(x, o.minutes);
      if (f5) { x = f5; minutesHit = true; }
    }
    if (e.kind === 'tbl' && o.misstate && !misEmpty(o.misstate)) {
      const f2 = fillMisTable(x, o.misstate);
      if (f2.hit) { x = f2.xml; filled.add(f2.hit); }
    }
    if (e.kind === 'tbl' && o.related) {
      const head = sqz(textOf(x));
      const rPr = bodyRpr(/<w:r[ >][\s\S]*?(<w:rPr>[\s\S]*?<\/w:rPr>)/.exec(x)?.[1] ?? '');
      if (head === '특수관계자목록') { x = fillBox(x, listXml(o.related.r, rPr)); related.add('list'); }
      else if (head === '특수관계자와의거래명세서' && o.related.from === '당기DSD') { x = fillBox(x, tradeXml(o.related.r, rPr, tradeUnit)); related.add('trade'); }
    }
    const es = edits.get(i);
    if (es) x = editPara(x, es);
    if (unNum.has(i)) x = x.replace(/<w:numPr>[\s\S]*?<\/w:numPr>/, '');
    // 별첨 쪽 — 양식의 쪽나눔은 빠질 수 있는 문단(서명 뒤 안내·빈 줄·해당없는 별첨)에 들어 있다.
    // 떠도는 쪽나눔은 지우고, 남은 「(별첨n)」 마다 새 쪽에서 시작한다.
    if (attStarts.length && i >= attStarts[0].i - 1 && e.kind === 'p') {
      x = x.replace(/<w:br w:type="page"\/>/g, '');
      if (/^\s*\(별첨[1-9]\)/.test(texts[i])) {
        x = /<w:pPr>/.test(x)
          ? x.replace(/<w:pPr>((?:<w:pStyle[^>]*\/>)?(?:<w:keepNext[^>]*\/>)?(?:<w:keepLines[^>]*\/>)?)/, '<w:pPr>$1<w:pageBreakBefore/>')
          : x.replace(/<w:p( [^>]*)?>/, (m) => `${m}<w:pPr><w:pageBreakBefore/></w:pPr>`);
      }
    }
    out.push(x);
    if (lastKept && i === lastKept.els[lastKept.els.length - 1]) {
      for (const ex of o.extras) { n++; out.push(cloneItemPara(base.els[lastKept.els[0]].xml, `${n}. ${ex.trim()}`)); }
    }
  });
  let xml = base.head + out.join('') + base.tail;
  const ms = o.misstate;
  if (ms && !misEmpty(ms)) {
    checks.push(`미수정 왜곡표시 — 일반조서 ${ms.sheet} 에서 재무제표 ${ms.bs.length}건 · 주석 ${ms.notes.length}건을 별첨 표에 넣었습니다.${ms.unit ? ` (단위: ${ms.unit})` : ''}`);
    if (ms.bs.some((b) => b.revenue || b.expense)) checks.push('미수정 왜곡표시 수익·비용 칸은 차변=비용 과소, 대변=수익 과소로 나눴습니다 — 수익을 줄이는 차변이면 Word 에서 옮겨 주세요.');
    if ((ms.bs.length && !filled.has('bs')) || (ms.notes.length && !filled.has('note'))) checks.push('미수정 왜곡표시 별첨 표를 찾지 못했거나 별첨을 뺐습니다 — 별첨 넣기를 확인해 주세요.');
  }
  const rl = o.related;
  if (rl && related.has('list')) {
    checks.push(`별첨4 특수관계자 — ${rl.from === '당기DSD' ? '당기' : '작년(전기)'} 감사보고서 DSD 「${rl.r.note}」 에서 넣었습니다 — 목록 ${rl.r.list.rows.length}곳${related.has('trade') ? ` · 거래 명세 표 ${rl.r.trade.filter((t) => t.kind === 't').length}개` : ''}.`);
    if (rl.from === '전기DSD') checks.push('별첨4 거래 명세서는 비워 두었습니다 — 일반조서 3차에 당기 감사보고서 DSD 를 올리면 당기 금액으로 채웁니다. 목록도 작년 말 기준이니 올해 바뀐 곳을 확인해 주세요.');
  }
  if (movedPl) checks.push(`별첨1 담보·채무보증 — 당기 감사보고서 DSD 「${pl!.p.notes.join('」·「')}」 에서 회사가 제공한 것만 옮겼습니다(제공받은 담보·보증은 뺌).`);
  else if (pl && pl.from === '전기DSD' && !pl.p.none && inPage(1)) checks.push('별첨1 담보·채무보증 표는 비워 두었습니다 — 담보·보증은 해마다 바뀌어 작년 DSD 로 채우지 않습니다. 일반조서 3차에 당기 감사보고서 DSD 를 올리면 채웁니다.');
  if (movedBl) checks.push(`별첨2 견질어음·수표 — 당기 감사보고서 DSD 「${bl!.b.notes.join('」·「')}」 에서 옮겼습니다.`);
  if (o.minutes?.length && inPage(5)) checks.push(minutesHit ? `별첨5 의사록 목록 — 주주총회 ${o.minutes.filter((m) => m.kind === '주주총회').length}건 · 이사회 ${o.minutes.filter((m) => m.kind === '이사회').length}건을 넣었습니다. 서면진술 일자까지의 회의가 다 들었는지 확인해 주세요.` : '별첨5 의사록 표를 찾지 못했거나 별첨을 뺐습니다.');
  else if (o.minutes && inPage(5) && rangeOf(5)) checks.push('별첨5 의사록 목록을 아직 적지 않았습니다 — 카드 「별첨5 의사록 목록」 에 적거나 엑셀에서 붙여 넣으면 채웁니다.');
  if (ms?.samples.length) checks.push(`일반조서 ${ms.sheet} 에 한공회 예시 줄이 남아 있어 뺐습니다: ${ms.samples.join(' · ')}`);
  if (o.final) xml = xml.replace(/<w:color w:val="(?:0000FF|00B0F0|0303BD|FF0000|7030A0)"\/>/gi, '');

  // 채울 곳 — 남은 자리표시
  const left = topLevel(xml.slice(xml.indexOf('<w:body>') + 8, xml.lastIndexOf('</w:body>'))).map((e) => textOf(e.xml));
  for (const t of left) {
    const ph = t.match(/주석X|○○○|XXXX|XX회계연도|\(피투자회사명 기재\)|\(구체적인 [^)]*\)|\[예상 시점 기재\]|\[기타 사업보고서[^\]]*\]|\(특정 [^)]*\)|\(주석에 언급된[^)]*\)/g);
    if (ph) checks.push(`${(NUM_RE.exec(t)?.[1] ?? '').trim() ? `${NUM_RE.exec(t)![1]}번` : '문단'} 채울 곳 ${[...new Set(ph)].join(' · ')} — 「${t.replace(NUM_RE, '').slice(0, 36)}…」`);
  }
  return { xml, checks, count: n };
}

/** 항목 문단 모양(pPr · 첫 글자 서식)을 빌려 새 문단 */
function cloneItemPara(itemXml: string, text: string): string {
  const pOpen = /^<w:p(?: [^>]*)?>/.exec(itemXml)?.[0] ?? '<w:p>';
  const pPr = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(itemXml)?.[0] ?? '';
  const rPr = /<w:r[ >](?:(?!<\/w:r>)[\s\S])*?(<w:rPr>[\s\S]*?<\/w:rPr>)/.exec(itemXml.replace(pPr, ''))?.[1] ?? '';
  return `${pOpen}${pPr}<w:r>${rPr}<w:t xml:space="preserve">${esc(text)}</w:t></w:r></w:p>`;
}

// ── 작년 확인서 맞대기 ─────────────────────────────────────
const bigrams = (s: string) => { const n = norm(s); const m = new Map<string, number>(); for (let i = 0; i < n.length - 1; i++) { const g = n.slice(i, i + 2); m.set(g, (m.get(g) ?? 0) + 1); } return m; };
export function similarity(a: string, b: string): number {
  const A = bigrams(a); const B = bigrams(b);
  let inter = 0; let sa = 0; let sb = 0;
  A.forEach((v, k) => { sa += v; inter += Math.min(v, B.get(k) ?? 0); });
  B.forEach((v) => { sb += v; });
  return sa + sb ? (2 * inter) / (sa + sb) : 0;
}

export interface PriorMatch {
  /** 항목 key → 가장 비슷한 작년 문장 */ byItem: Record<string, { score: number; text: string }>;
  /** 어느 항목과도 닮지 않은 작년 문장 — 회사 고유일 수 있다 */ onlyPrior: { text: string; score: number; own: boolean }[];
}
export const MATCH_ON = 0.42;    // 이 이상이면 「작년에도 있음」
export const MATCH_OFF = 0.3;    // 이 미만이면 「작년에만 있던 문장」

/** 작년 문단 글자들(docx 문단) — 서명·별첨 표 같은 짧은 줄은 뺀다 */
export function priorParas(xml: string): string[] {
  const a = xml.indexOf('<w:body>'); const b = xml.lastIndexOf('</w:body>');
  return topLevel(xml.slice(a + 8, b)).filter((e) => e.kind === 'p').map((e) => textOf(e.xml).trim())
    .filter((t) => t.length >= 25 && !/^[_\s]+$/.test(t) && !/^\(?서\s*명\)?$/.test(t));
}

export function matchPrior(items: StItem[], prior: string[]): PriorMatch {
  const byItem: PriorMatch['byItem'] = {};
  const best = prior.map(() => 0);
  for (const it of items) {
    let top = { score: 0, text: '' };
    prior.forEach((p, k) => {
      const s = similarity(it.body, p);
      if (s > top.score) top = { score: s, text: p };
      if (s > best[k]) best[k] = s;
    });
    byItem[it.key] = top;
  }
  const onlyPrior = prior.map((text, k) => ({ text, score: best[k], own: /[A-Za-z]{3,}|유한회사|\(주\)|㈜|합자회사/.test(text.replace(/KRW|CEO/g, '')) }))
    .filter((x) => x.score < MATCH_OFF)
    .sort((a, b) => Number(b.own) - Number(a.own) || a.score - b.score);
  return { byItem, onlyPrior };
}
