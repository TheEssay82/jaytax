// **다른 회사 보고서를 틀로** — 초도 외감인데 작년 보고서가 없을 때(태양빛 FY2026, 사용자 2026-11-29).
//
// 비슷한 업종 회사의 초도감사 보고서(더그림엔터테인먼트 FY2022)를 틀로 쓴다. 사용자가 고른 규칙:
//   · 회사 이름 → 이 회사 이름(「주식회사 더그림엔터테인먼트」 → 「주식회사 태양빛」). 특수관계자 표의 다른 회사 이름은 그대로.
//   · 기수 · 연도를 이 건에 맞춘다(제6기 2022 → 제9기 2026 — 기수·연도의 차이가 따로다).
//   · 금액은 당기·전기 모두 비운다(다른 회사 숫자다). 재무제표 전기 열은 회사 제시 전기 재무제표로 채울 수 있다.
//   · 「감사받지 아니한 재무제표」·기타사항 문단은 그대로 — 초도 외감이라 이 회사에도 맞는다.
//   · 주석 서술의 연도(「2017년 6월 설립」)는 그 회사 역사라 올리지 않는다 — 사람이 고쳐 쓴다.
//
// noteSheet 가 이 파일을 들이므로 dsdRoll·noteSheet 를 들이지 않는다(모듈 고리).
import { slots, unescapeXml, assignGrid, hasInline, stripInline, type TableCell } from './dsdBlocks';
import { statementsSection } from './fsParse';

/** 붉은 글자(BGR) — dsdRoll.RED 와 같은 값. */
const RED = '0X0000FF';

export interface BorrowOpts {
  /** 이 건의 해 */ fy: number;
  /** 연도 차이(이 건 − 틀) */ dy: number;
  /** 기수 차이 */ dt: number;
  /** 틀의 회사 이름(바꿀 것) — 「더그림엔터테인먼트」 */ names: string[];
  /** 이 회사 이름 — 「태양빛」 */ to: string;
}

const TERM = /(제\s*)(\d{1,3})(\s*(?:\([당전]\))?\s*기)/g;
const YEARISH = /(?:19|20)\d{2}(?=\s*[년.\-/])/g;
const YMD = /((?:19|20)\d{2})(\s*[년.\-/]\s*\d{1,2}\s*[월.\-/]\s*\d{1,2})/g;
const HAS_TERM = /제\s*\d{1,3}\s*(?:\([당전]\))?\s*기/;
const HAS_YEAR = /(?:19|20)\d{2}/;

/** 기수·날짜뿐인 칸인가(dsdRoll.isTidyTerm 과 같은 생각). 「(감사받지 아니한 재무제표)」 꼬리도 봐준다. */
export function isTidyB(text: string): boolean {
  const t = (text ?? '').trim();
  if (!t || !(HAS_TERM.test(t) || HAS_YEAR.test(t))) return false;
  const rest = t.replace(/제\s*\d{1,3}\s*(?:\([당전]\))?\s*기/g, '')
    .replace(/(?:19|20)\d{2}\s*[년.\-/]?(\s*\d{1,2}\s*[월.\-/]?(\s*\d{1,2}\s*일?)?)?/g, '')
    .replace(/&amp;cr;|&cr;/g, '')
    .replace(/[\s()（）[\]<>「」·~∼-]/g, '')
    .replace(/감사받지아니한재무제표|현재|부터|까지|당기초|당기말|전기초|전기말|당기|전기|기초|기말/g, '');
  return rest.length <= 6;
}

export function borrowNames(text: string, o: BorrowOpts): string {
  let t = text ?? '';
  for (const n of o.names) if (n) t = t.split(n).join(o.to);
  return t;
}

/**
 * 칸 글자 하나 — 이름은 언제나, 기수·연도는 기수·날짜뿐인 칸만, `longDates` 면 긴 글의 온전한 날짜(YYYY년 MM월 DD일)도.
 * 주석 안은 longDates 를 끈다 — 서술 속 연도는 그 회사 역사다.
 */
export function borrowText(text: string, o: BorrowOpts, longDates = false): string {
  const t = borrowNames(text, o);
  // 연도 한 칸(「2022」) — 뒤에 「년」이 없어 아래 규칙이 못 잡는다
  if (/^\s*(?:19|20)\d{2}\s*$/.test(t)) return t.replace(/(?:19|20)\d{2}/, (y) => String(Number(y) + o.dy));
  if (isTidyB(t)) {
    return t.replace(TERM, (_m, h: string, n: string, tail: string) => `${h}${Number(n) + o.dt}${tail}`)
      .replace(YEARISH, (y) => String(Number(y) + o.dy));
  }
  return longDates ? t.replace(YMD, (_m, y: string, rest: string) => `${Number(y) + o.dy}${rest}`) : t;
}

/** 틀의 해·기수·회사 이름을 읽는다. 회사 이름은 「주식회사 X(이하 "회사")」에서. */
export function borrowSource(xml: string): { fy: number | null; term: number | null; names: string[] } {
  const s = xml ?? '';
  const per = /AUNIT="PERIODTO"[^>]*AUNITVALUE="((?:19|20)\d{2})\d{4}"/.exec(s);
  const fy = per ? Number(per[1])
    : (() => { const m = /제\s*\d{1,3}\s*(?:\(당\))?\s*기\s*((?:19|20)\d{2})\s*년\s*12\s*월\s*31\s*일/.exec(s); return m ? Number(m[1]) : null; })();
  const t = /제\s*(\d{1,3})\s*(?:\(당\))?\s*기/.exec(s);
  const names = new Map<string, number>();
  for (const m of s.matchAll(/(?:주식회사|\(주\)|㈜)\s*([^\s(（<>&"“]{2,30})\s*\(\s*이하/g)) names.set(m[1], (names.get(m[1]) ?? 0) + 1);
  // PEF·SPC — 「오큘러스제1호사모투자 합자회사(이하」·「이니어스인프라하유한회사(이하」. 법인격은 떼고 이름만.
  for (const m of s.matchAll(/([^\s(（<>&"“;]{2,30}?)\s?(?:합자회사|유한책임회사|유한회사)\s*\(\s*이하/g)) names.set(m[1], (names.get(m[1]) ?? 0) + 1);
  return { fy, term: t ? Number(t[1]) : null, names: [...names.keys()] };
}

function numAttr(attrs: string, name: string): number | null {
  const m = new RegExp(`${name}="(-?\\d+)"`, 'i').exec(attrs ?? '');
  return m ? Number(m[1]) : null;
}

/** 금액 글자 — 「1,234」·「(1,234)」·「-1,234」. 「-」 한 글자는 금액으로 치지 않고 둔다. */
const AMOUNT = /^\s*\(?-?[\d,]*\d[\d,]*\)?\s*$/;
const fmtAmt = (n: number) => (n === 0 ? '-' : n < 0 ? `(${Math.abs(n).toLocaleString('en-US')})` : n.toLocaleString('en-US'));
/** 과목 이름 — 번호·띄어쓰기·주석 표시·꼬리 괄호를 뗀다. 「Ⅰ.매출액&lt;주석12&gt;」 → 「매출액」. */
export const cleanLabel = (s: string) => (s ?? '').replace(/<[^>]*>/g, '').replace(/\s/g, '')
  .replace(/^([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[IVX]+|\d+|\(\d+\))[.)]?/, '').replace(/\(.*?\)$/, '');

/** 재무제표 한 줄(회사 제시 전기 재무제표) — fsXlsx 의 FsLine 중 쓰는 것만. */
export interface PriorLine { statement: string; label: string; cur?: number }

export interface BorrowResult {
  xml: string;
  /** 이름·기수·날짜를 바꾼 칸 */ terms: number;
  /** 비운 재무제표 금액 칸 */ amounts: number;
  /** 회사 제시 전기 금액을 넣은 칸 */ priorFilled: number;
  /** 틀에 같은 줄이 없어 못 넣은 전기 과목 */ priorLeft: string[];
  leftovers: { text: string; why: string }[];
}

const sameStmt = (a: string, b: string) => {
  const k = (x: string) => (/재무상태|대차대조/.test(x) ? 'BS' : /손익/.test(x) ? 'PL' : /현금흐름/.test(x) ? 'CF' : /자본변동/.test(x) ? 'CE' : x);
  return k(a) === k(b);
};

/**
 * 재무제표·표지·감사보고서를 다른 회사 틀에서 이 회사로. `skip` = ④ 가 엑셀 값으로 갈아끼울 주석 자리.
 * `prior`(회사 제시 전기 재무제표)가 있으면 전기 열을 과목 이름이 같은 줄에 채운다 — 틀에 없는 과목은 알린다(편집기에서 줄을 더한다).
 * `stmtAt` — 과목 칸 글자가 시작하는 자리 → 표 이름(fsParse.parseStatements 의 at·statement).
 */
export function borrowStatements(
  xml: string, o: BorrowOpts, skip?: Set<number>, mark = false,
  prior?: PriorLine[] | null, stmtAt?: Map<number, string>,
): BorrowResult {
  const s = xml ?? '';
  const edits: { start: number; end: number; raw: string }[] = [];
  const leftovers: { text: string; why: string }[] = [];
  let terms = 0;

  slots(s).forEach((sl, i) => {
    const noteInline = !!skip?.has(i) && hasInline(sl.raw);
    if (skip?.has(i) && !noteInline) return;
    // 원문(XML) 그대로 바꾼다 — 칸 안의 꾸밈 태그(SPAN)를 살린다. 주석 안 꾸밈 문단은 이름만.
    // 다만 **꾸밈 태그로 싼 금액 칸**은 비운다 — ④ 가 손대지 않는 자리라 다른 회사 숫자가 그대로 나갔다
    // (태양빛 2026-11-29 사용자 파일: 「<SPAN USERMARK=" 0X000000">(437,665)</SPAN>」 등 더그림 금액이 남음).
    // 주석 목록에서 뺀 주석·외부감사 실시내용(인원·시간)도 그 회사 숫자다 — **숫자만 든 칸은 어디서나 비운다**.
    const plain = unescapeXml(stripInline(sl.raw)).trim();
    const next = plain && AMOUNT.test(plain) && !/^(19|20)\d{2}$/.test(plain) ? '' : noteInline ? borrowNames(sl.raw, o) : borrowText(sl.raw, o, true);
    if (next === sl.raw) return;
    edits.push({ start: sl.start, end: sl.end, raw: next });
    const tag = bumpTag(s, sl.start, o.dy, mark);
    if (tag) edits.push(tag);
    terms += 1;
  });
  for (const m of s.matchAll(/<TITLE\b[^>]*>([^<]*)<\/TITLE>/g)) {
    const body = m[1]; const next = borrowNames(body, o);
    if (next === body) continue;
    const start = m.index! + m[0].length - body.length - '</TITLE>'.length;
    edits.push({ start, end: start + body.length, raw: next }); terms += 1;
  }

  // 재무제표 금액 — 다 비우고, 전기 열은 회사 제시 전기 재무제표로.
  const sec = statementsSection(s);
  let amounts = 0, priorFilled = 0;
  const used = new Set<PriorLine>();
  if (sec) {
    for (const tm of sec.text.matchAll(/<TABLE\b[\s\S]*?<\/TABLE>/g)) {
      const tbl = tm[0];
      if (!/<TE\b/.test(tbl)) continue;
      const base = sec.at + tm.index!;
      const pri = new Set<number>();
      const headTr = /<TR\b[\s\S]*?<\/TR>/.exec(tbl);
      if (headTr && /<TH\b/.test(headTr[0])) {
        const cells: TableCell[] = [];
        for (const m of headTr[0].matchAll(/<TH\b([^>]*)>([\s\S]*?)<\/TH>/g)) {
          cells.push({ slot: -1, text: unescapeXml(m[2].replace(/<[^>]+>/g, '')).trim(), tag: 'TH', col: 0, colspan: numAttr(m[1], 'COLSPAN') ?? 1, rowspan: 1 });
        }
        assignGrid([cells]);
        for (const c of cells) if (/\(\s*전\s*\)/.test(c.text)) for (let j = 0; j < c.colspan; j += 1) pri.add(c.col + j);
      }
      for (const rm of tbl.matchAll(/<TR\b[\s\S]*?<\/TR>/g)) {
        const at = base + rm.index!;
        let n = 0; let label = ''; let stmt = ''; let wrote = false;
        for (const m of rm[0].matchAll(/<TE\b([^>]*)>([\s\S]*?)<\/TE>/g)) {
          const col = numAttr(m[1], 'ADELIM') ?? n; n += 1;
          const body = m[2];
          const start = at + m.index! + m[0].length - body.length - '</TE>'.length;
          if (col === 0) {
            label = cleanLabel(unescapeXml(body)); stmt = stmtAt?.get(start) ?? '';
            const next = borrowText(body, o, true);
            if (next !== body) { edits.push({ start, end: start + body.length, raw: next }); terms += 1; }
            continue;
          }
          if (!body.trim() || !AMOUNT.test(unescapeXml(body))) continue;
          // 전기 열 — 과목이 같은 회사 제시 전기 금액(한 줄에 한 번 — 세부·합계 두 칸이면 원래 숫자가 있던 앞 칸에).
          if (prior && pri.has(col) && !wrote && label) {
            const hit = prior.find((p) => !used.has(p) && p.cur != null && cleanLabel(p.label) === label && (!stmt || sameStmt(stmt, p.statement)));
            if (hit) {
              used.add(hit); wrote = true; priorFilled += 1;
              edits.push({ start, end: start + body.length, raw: fmtAmt(hit.cur!) });
              continue;
            }
          }
          edits.push({ start, end: start + body.length, raw: '' });
          amounts += 1;
        }
      }
    }
  }
  const priorLeft = (prior ?? []).filter((p) => !used.has(p) && p.cur != null && p.cur !== 0).map((p) => p.label);
  if (priorLeft.length) leftovers.push({ text: priorLeft.slice(0, 8).join(' · '), why: `전기 재무제표 과목 ${priorLeft.length}개는 틀에 같은 줄이 없어 넣지 못했습니다` });

  edits.sort((a, b) => b.start - a.start);
  let out = s;
  for (const e of edits) out = out.slice(0, e.start) + e.raw + out.slice(e.end);
  return { xml: out, terms, amounts, leftovers, priorFilled, priorLeft };
}

/** 여는 태그의 날짜 속성(AUNITVALUE="20221231")을 연도 차이만큼 — 글자만 바꾸면 편집기가 문서를 못 연다. 표시하라면 붉게. */
function bumpTag(xml: string, contentStart: number, dy: number, mark: boolean): { start: number; end: number; raw: string } | null {
  if (contentStart <= 0 || xml[contentStart - 1] !== '>') return null;
  const lt = xml.lastIndexOf('<', contentStart - 1);
  if (lt < 0) return null;
  const open = xml.slice(lt, contentStart);
  if (!/^<[A-Z][A-Z0-9-]*[\s>/]/.test(open)) return null;
  let next = open.replace(/AUNITVALUE="((?:19|20)\d{2})(\d{4})"/g, (_m, y: string, r: string) => `AUNITVALUE="${Number(y) + dy}${r}"`);
  if (mark) {
    const has = /USERMARK="([^"]*)"/.exec(next);
    if (has) { if (!has[1].split(/\s+/).includes(RED)) next = next.replace(/USERMARK="([^"]*)"/, (_m, v: string) => `USERMARK="${v.trim()} ${RED}"`); }
    else next = next.replace(/^<([A-Z][A-Z0-9-]*)/, (_m, t: string) => `<${t} USERMARK="${RED}"`);
  }
  return next === open ? null : { start: lt, end: contentStart, raw: next };
}
