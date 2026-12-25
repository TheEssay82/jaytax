// 재무제표와 표지를 **다음 해로 민다** — 기수·연도를 올리고 금액을 전기로 내린다.
//
// 주석은 ② 가 엑셀에서 이월해 ④ 가 갈아끼운다. 그런데 재무제표와 표지는 엑셀에 올리지
// 않으므로 손대지 않았고, 그래서 「제 18(당) 기 2025년」이 그대로 남았다(사용자 지적 2026-09-13).
//
// **본문 속 연도는 절대 건드리지 않는다.** 「2015년의 증자를 거쳐」를 2016년으로 바꾸면
// 보고서를 망친다. 그래서 **칸 전체가 기수·날짜뿐인 것**만 민다 — 토큰을 빼고 남는 글자가
// 몇 자 안 될 때다. 실측으로 정형과 서술이 깨끗하게 갈렸다(명진 35:5 · 알티스트 62:11).
import { slots, unescapeXml, escapeXml, assignGrid, type TableCell, type XmlEdit } from './dsdBlocks';
import { statementsSection } from './fsParse';
import { periodOfHead, bumpTerm, TERM_RE } from './noteSheet';
import { documentPeriod, auditeeName } from './dsdParse';

/** 기수·연도·날짜 토큰 — 이것만 밀고 나머지 글자는 손대지 않는다. */
const TERM = TERM_RE;
const YMD = /((?:19|20)\d{2})(\s*[년.\-/]\s*\d{1,2}\s*[월.\-/]\s*\d{1,2}\s*[일]?)/g;
const YEAR = /((?:19|20)\d{2})(\s*년)/g;

/** 토큰을 뺀 나머지 글자 — 짧으면 「정형」이다. */
export function restOf(text: string): string {
  return (text ?? '')
    .replace(TERM, '').replace(YMD, '').replace(YEAR, '')
    .replace(/[\s()（）[\]<>「」·~∼-]/g, '')
    .replace(/현재|부터|까지|당기초|당기말|전기초|전기말|당기|전기|기초|기말/g, '');
}

/**
 * 이 칸이 기수·날짜뿐인가 — 밀어도 되는 자리인가.
 *
 * `g` 플래그가 붙은 정규식으로 `test` 를 부르면 `lastIndex` 가 남아 **다음 칸을 건너뛴다.**
 * 명진에서 「제 18(당) 기」 한 칸이 그렇게 안 밀렸다(2026-09-13). 여기서는 `g` 없는 사본을 쓴다.
 */
const HAS_TERM = /제\s*\d{1,3}\s*(?:\([당전]\))?\s*기/;
const HAS_YEAR = /(?:19|20)\d{2}/;
export function isTidyTerm(text: string): boolean {
  const t = (text ?? '').trim();
  if (!t) return false;
  if (!HAS_TERM.test(t) && !HAS_YEAR.test(t)) return false;
  return restOf(t).length <= 6;
}

/**
 * 기수와 연도를 한 해 올린다.
 *
 * 연도는 **네 자리 수 하나당 한 번만** 민다. 「2025년 12월 31일」을 날짜 규칙으로 밀고 연도
 * 규칙으로 또 밀면 2027년이 된다(2026-09-13). 뒤에 「년·.·-·/」가 오는 네 자리만 잡는다.
 * 기수는 주석 쪽과 **같은 규칙**을 쓴다(noteSheet.bumpTerm) — 두 벌이면 어긋난다.
 */
const YEARISH = /(?:19|20)\d{2}(?=\s*[년.\-/])/g;
export function bumpTermText(text: string, by = 1): string {
  return bumpTerm(text ?? '', by).replace(YEARISH, (y) => String(Number(y) + by));
}

function numAttr(attrs: string, name: string): number | null {
  const m = new RegExp(`${name}="(-?\\d+)"`, 'i').exec(attrs ?? '');
  return m ? Number(m[1]) : null;
}

/**
 * 글자에 색을 입히는 DSD 문법.
 *
 * `USERMARK` 이 서식 지시자다 — 실물에서 `0X0000FF` · `0X9D3272` · `B`(굵게) ·
 * `BC0XDCDCDC`(배경) 가 쓰이고, 공백으로 이어 붙인 것도 있다(`F-BT12 B 0X000000`).
 *
 * **색은 RGB 가 아니라 BGR 이다**(윈도 COLORREF · `0x00BBGGRR`). `0XFF0000` 을 넣었더니
 * 편집기에서 **파랗게** 나왔다(2026-09-13 실물). 그래서 붉은 글자는 `0X0000FF` 다 —
 * 넵튠 원본의 그 값도 파랑이 아니라 빨강이었다.
 *
 * **새 요소를 만들지 않는다.** 처음에는 `<SPAN>` 으로 감쌌는데 편집기가 문서를 열지 못했다.
 * 원본의 `<SPAN>` 은 **예외 없이 `<P>` 안**에 있는데 우리는 `<TD>` 안에 바로 넣었다.
 * 그래서 **여는 태그에 이미 붙어 있는 USERMARK 에 색을 더하는** 쪽으로 바꿨다 —
 * `<P USERMARK="B">` · `<TD … USERMARK="F-BT14 ">` 가 실물에 있으니 구조가 그대로다.
 */
/** 작년 보고서의 당기 — 「당기 시작일 · 끝일」(YYYY-MM-DD). */
type Period = { from: string; to: string };

/**
 * 짧은 첫 사업연도를 한 해 밀면 **전기 시작일이 틀린다.**
 * 파라다이스 제2기 보고서의 전기(제1기)는 2024.12.03 부터였다. 한 해 밀면 「제2기 2025.12.03 부터」가
 * 되는데, 제3기 보고서의 전기(제2기)는 2025.01.01 부터다(사용자 2026-12-16).
 * 밀기 전 날짜가 작년 당기 시작일보다 앞이고, 민 날짜가 작년 당기 **안쪽**(시작일과 끝일 사이)에 떨어지면
 * 그것은 작년 당기 시작일이어야 한다. 끝일(12.31)은 끝일과 같아 걸리지 않는다.
 */
export function shortStart(old: string, bumped: string, period?: Period | null): string | null {
  if (!period) return null;
  return old < period.from && bumped > period.from && bumped < period.to ? period.from : null;
}

/** 글자 속 날짜를 하나씩 밀어 놓은 뒤 — 짧은 첫 사업연도의 시작일만 작년 당기 시작일로 고친다(자릿수는 원래대로). */
const YMD3 = /((?:19|20)\d{2})(\s*[년.\-/]\s*)(\d{1,2})(\s*[월.\-/]\s*)(\d{1,2})/g;
function fixShortStartText(bumpedText: string, by: number, period?: Period | null): string {
  if (!period) return bumpedText;
  const pad = (n: string, w: number) => n.padStart(w, '0');
  return bumpedText.replace(YMD3, (all, y: string, a: string, m: string, b: string, d: string) => {
    const iso = (yy: number) => `${yy}-${pad(m, 2)}-${pad(d, 2)}`;
    const fix = shortStart(iso(Number(y) - by), iso(Number(y)), period);
    if (!fix) return all;
    const [fy, fm, fd] = fix.split('-');
    return `${fy}${a}${m.length === 1 ? String(Number(fm)) : fm}${b}${d.length === 1 ? String(Number(fd)) : fd}`;
  });
}

export const RED = '0X0000FF';

/**
 * 글자칸의 **여는 태그**를 손본다 — 색을 더하고, 짝인 날짜 속성을 함께 민다.
 *
 * DSD 는 기간을 **글자와 속성 두 곳에** 적는다.
 *
 *     <TD AUNIT="PERIODTO" AUNITVALUE="20251231">2025년 12월 31일</TD>
 *
 * 글자만 밀고 속성을 두면 편집기가 **문서를 열지 못한다**(2026-09-13 실물). 밀 때는 둘 다
 * 밀어야 한다. 날짜가 아닌 값(`WON`=1 · `ASK_FIN`=O)은 손대지 않는다.
 *
 * 한 칸에 대해 **고침은 하나만** 만든다 — 여는 태그 범위가 겹치면 깨진다.
 */
export function fixOpenTag(
  xml: string, contentStart: number, opts: { mark?: boolean; by?: number; period?: Period | null } = {},
): { start: number; end: number; raw: string } | null {
  if (contentStart <= 0 || xml[contentStart - 1] !== '>') return null;
  const lt = xml.lastIndexOf('<', contentStart - 1);
  if (lt < 0) return null;
  const open = xml.slice(lt, contentStart);
  if (!/^<[A-Z][A-Z0-9-]*[\s>/]/.test(open)) return null;

  let next = open;
  const by = opts.by ?? 1;
  // 짝인 날짜 속성 — YYYYMMDD 일 때만
  next = next.replace(/AUNITVALUE="(\d{8})"/g, (_m, v: string) => {
    const old = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
    const bumped = `${Number(v.slice(0, 4)) + by}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
    const fix = shortStart(old, bumped, opts.period);
    return `AUNITVALUE="${(fix ?? bumped).replace(/-/g, '')}"`;
  });

  if (opts.mark) {
    const has = /USERMARK="([^"]*)"/.exec(next);
    if (has) {
      if (!has[1].split(/\s+/).includes(RED)) {
        next = next.replace(/USERMARK="([^"]*)"/, (_m, v: string) => `USERMARK="${v.trim()} ${RED}"`);
      }
    } else {
      next = next.replace(/^<([A-Z][A-Z0-9-]*)/, (_m, t: string) => `<${t} USERMARK="${RED}"`);
    }
  }
  return next === open ? null : { start: lt, end: contentStart, raw: next };
}

export interface RollResult {
  xml: string;
  /** 적용한 고침(원본 자리) — writeNotes 가 줄 넣기 자리를 옮기는 데 쓴다 */ edits: XmlEdit[];
  /** 기수·연도를 민 칸 수 */ terms: number;
  /** 금액을 전기로 내린 칸 수 */ amounts: number;
  /** 손대지 않았으니 사람이 봐야 할 곳 */ leftovers: { text: string; why: string }[];
}

/**
 * 재무제표·표지를 다음 해로 민다.
 *
 * `skip` 에는 **④ 가 엑셀 값으로 갈아끼울 자리**를 넣는다. 거기는 ② 가 이미 한 해 밀어
 * 두었으므로 여기서 또 밀면 두 해가 밀린다. 반대로 주석 절이라도 ④ 가 손대지 않는 곳
 * (주석 머리의 「제 18(당) 기 2025년 …」 기간 표)은 여기서 밀어야 한다.
 */
export function rollStatements(
  xml: string, by = 1, skip?: Set<number>, mark = false, opts: { amounts?: boolean } = {},
): RollResult {
  const s = xml ?? '';

  const edits: { start: number; end: number; raw: string }[] = [];
  const leftovers: { text: string; why: string }[] = [];
  let terms = 0;

  // ── ① 기수·연도 ────────────────────────────────────────────
  const period = documentPeriod(s);
  // 자본변동표는 줄 묶음째 따로 민다(rollSceTables, 주석을 쓴 뒤) — 그 안의 날짜 칸(「2025.01.01(당기초)」)을 여기서 밀면 두 번 밀린다.
  const sce: { start: number; end: number; raw: string; amounts: number }[] = [];
  const sec0 = by === 1 ? statementsSection(s) : null;
  if (sec0) {
    for (const tm of sec0.text.matchAll(/<TABLE\b[\s\S]*?<\/TABLE>/g)) {
      const r = rollSceRows(tm[0], mark);
      if (r) sce.push({ ...r, start: sec0.at + tm.index! + r.start, end: sec0.at + tm.index! + r.end });
    }
  }
  const inSce = (at: number) => sce.some((r) => at >= r.start && at < r.end);
  const all = slots(s);
  all.forEach((sl, i) => {
    if (skip?.has(i)) return;
    if (inSce(sl.start)) return;
    const t = unescapeXml(sl.raw).trim();
    if (!HAS_TERM.test(t) && !HAS_YEAR.test(t)) return;
    if (!isTidyTerm(t)) {
      if (leftovers.length < 40) leftovers.push({ text: t.slice(0, 60), why: '서술이라 손대지 않았습니다' });
      return;
    }
    const next = fixShortStartText(bumpTermText(t, by), by, period);
    if (next === t) return;
    const head = /^\s*/.exec(sl.raw)![0];
    const tail = /\s*$/.exec(sl.raw)![0];
    edits.push({ start: sl.start, end: sl.end, raw: head + escapeXml(next) + tail });
    // **짝인 날짜 속성도 함께 민다.** 그리고 민 자리를 붉게 — 무엇이 바뀌었는지 보이게.
    const tag = fixOpenTag(s, sl.start, { mark, by, period });
    if (tag) edits.push(tag);
    terms += 1;
  });

  // ── ② 재무제표 금액 — 당기를 전기로 내리고 당기는 비운다 ────
  // ④·② 는 opts.amounts=false 로 부르고 주석을 다 쓴 뒤 rollStatementAmounts 로 민다 — 금액을 옮기면 글자 길이가 바뀌어
  // writeNotes 의 줄 넣기·없애기(원본 글자 위치로 기억)가 어긋난다(넵튠 00860 완성본이 깨진 것 2026-12-22).
  let amounts = 0;
  if (opts.amounts !== false) {
    const m = moveAmounts(s, sce);
    edits.push(...m.edits);
    amounts = m.amounts;
    leftovers.push(...m.leftovers);
    if (terms > 0 && amounts === 0 && m.hasAmounts) leftovers.push(NO_AMOUNTS);
  }
  edits.sort((a, b) => b.start - a.start);
  let out = s;
  for (const e of edits) out = out.slice(0, e.start) + e.raw + out.slice(e.end);
  return { xml: out, terms, amounts, leftovers, edits };
}

/** 금액을 하나도 못 내렸을 때 남기는 말 — 작년 숫자가 당기 칸에 그대로 남는다(00860 TD 표 사고 2026-12-22). */
const NO_AMOUNTS = { text: '재무제표', why: '재무제표 금액을 전기로 하나도 내리지 못했습니다(당기 칸에 작년 금액이 남아 있을 수 있음)' };

/** 재무제표 절의 금액 칸 — 당기 열을 전기 열로 내리고 당기는 비우는 고침들. 자본변동표(sce 범위)는 뺀다. */
function moveAmounts(s: string, sce: { start: number; end: number }[]): {
  edits: { start: number; end: number; raw: string }[]; amounts: number; leftovers: { text: string; why: string }[]; hasAmounts: boolean;
} {
  const edits: { start: number; end: number; raw: string }[] = [];
  const leftovers: { text: string; why: string }[] = [];
  const sec = statementsSection(s);
  let amounts = 0;
  if (sec) {
    for (const tm of sec.text.matchAll(/<TABLE\b[\s\S]*?<\/TABLE>/g)) {
      const tbl = tm[0];
      const base = sec.at + tm.index!;
      // 자본변동표는 여기서 손대지 않는다 — 줄을 더하면 뒤 칸 번호가 밀려 ④ 의 주석 채우기가 엉뚱한 칸에 쓴다(블라인드 TD 표).
      // 주석을 다 쓴 뒤 rollSceTables 로 민다.
      if (sce.some((r) => r.start >= base && r.end <= base + tbl.length)) continue;
      // 감사보고서(00760)의 재무제표는 TE 표, 감사전 재무제표(00860)는 TD 표다(넵튠 FY2025 제출본 2026-12-22).
      const te = /<TE\b/.test(tbl);
      if (!te && !/<TD\b/.test(tbl)) continue;

      // 머리행에서 당기·전기 열을 딴다
      const cur: number[] = [];
      const pri: number[] = [];
      const trs = [...tbl.matchAll(/<TR\b[\s\S]*?<\/TR>/g)];
      const headTr = trs[0];
      if (headTr && /<TH\b/.test(headTr[0])) {
        const cells: TableCell[] = [];
        for (const m of headTr[0].matchAll(/<TH\b([^>]*)>([\s\S]*?)<\/TH>/g)) {
          cells.push({
            slot: -1, text: unescapeXml(m[2].replace(/<[^>]+>/g, '')).trim(), tag: 'TH',
            col: 0, colspan: numAttr(m[1], 'COLSPAN') ?? 1, rowspan: 1,
          });
        }
        assignGrid([cells]);
        for (const c of cells) {
          const p = periodOfHead(c.text);
          if (!p) continue;
          for (let k = 0; k < c.colspan; k += 1) (p === '당기' ? cur : pri).push(c.col + k);
        }
      }
      cur.sort((a, b) => a - b);
      pri.sort((a, b) => a - b);
      if (cur.length === 0 || cur.length !== pri.length) {
        // TD 표는 표지·제목·「별첨 주석은…」 같은 글자 표가 대부분이라 조용히 넘긴다.
        if (!te) continue;
        // 자본변동표처럼 당기·전기가 열로 갈리지 않는 표는 손대지 않는다.
        leftovers.push({ text: (tbl.match(/<TE[^>]*>([^<]{1,20})/)?.[1] ?? '표').trim(), why: '당기·전기가 열로 나뉘지 않아 손대지 않았습니다' });
        continue;
      }

      // 줄마다 칸의 열 번호 — TE 는 ADELIM, TD·TH 는 COLSPAN·ROWSPAN 격자를 펼쳐 매긴다.
      const lines: { col: number; raw: string; start: number; end: number; tag: string }[][] = [];
      const grid: TableCell[][] = [];
      for (const rm of trs) {
        const at = base + rm.index!;
        const line: { col: number; raw: string; start: number; end: number; tag: string }[] = [];
        const g: TableCell[] = [];
        // TE 표는 예전 그대로 TE 칸만(ADELIM 이 열 번호), TD 표는 격자를 펼치려고 TD·TH 를 다 센다.
        for (const m of rm[0].matchAll(te ? /<(TE)\b([^>]*)>([\s\S]*?)<\/\1>/g : /<(TD|TH)\b([^>]*)>([\s\S]*?)<\/\1>/g)) {
          const body = m[3];
          const start = at + m.index! + m[0].length - body.length - `</${m[1]}>`.length;
          line.push({ col: numAttr(m[2], 'ADELIM') ?? line.length, raw: body, start, end: start + body.length, tag: m[1] });
          g.push({ slot: -1, text: '', tag: m[1] === 'TH' ? 'TH' : 'TD', col: 0, colspan: numAttr(m[2], 'COLSPAN') ?? 1, rowspan: numAttr(m[2], 'ROWSPAN') ?? 1 });
        }
        lines.push(line);
        grid.push(g);
      }
      if (!te) {
        assignGrid(grid);
        lines.forEach((line, i) => line.forEach((c, k) => { c.col = grid[i][k].col; }));
      }
      for (const line of lines) {
        if (!te && line.some((c) => c.tag === 'TH')) continue;   // TD 표의 머리행
        const by2 = new Map(line.filter((c) => c.tag !== 'TH').map((c) => [c.col, c]));
        cur.forEach((c, i) => {
          const from = by2.get(c);
          const to = by2.get(pri[i]);
          if (!from || !to) return;
          if (to.raw !== from.raw) { edits.push({ start: to.start, end: to.end, raw: from.raw }); amounts += 1; }
          if (from.raw.trim()) { edits.push({ start: from.start, end: from.end, raw: '' }); amounts += 1; }
        });
      }
    }
  }

  const hasAmounts = !!sec && /<T[DE]\b[^>]*>\s*\(?\d{1,3}(?:,\d{3})+\)?\s*<\/T[DE]>/.test(sec.text);
  return { edits, amounts, leftovers, hasAmounts };
}

/**
 * 재무제표 금액만 한 해 민다 — **주석을 다 쓴 뒤에** 부른다(rollStatements(…, { amounts: false }) → writeNotes → 여기 → rollSceTables).
 * 금액을 하나도 못 내렸는데 금액 칸이 있으면 leftovers 에 알린다.
 */
export function rollStatementAmounts(xml: string): { xml: string; amounts: number; leftovers: { text: string; why: string }[] } {
  const s = xml ?? '';
  const sec0 = statementsSection(s);
  const sce: { start: number; end: number }[] = [];
  if (sec0) {
    for (const tm of sec0.text.matchAll(/<TABLE\b[\s\S]*?<\/TABLE>/g)) {
      const r = rollSceRows(tm[0]);
      if (r) sce.push({ start: sec0.at + tm.index! + r.start, end: sec0.at + tm.index! + r.end });
    }
  }
  const m = moveAmounts(s, sce);
  if (m.amounts === 0 && m.hasAmounts) m.leftovers.push(NO_AMOUNTS);
  let out = s;
  for (const e of m.edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.raw + out.slice(e.end);
  return { xml: out, amounts: m.amounts, leftovers: m.leftovers };
}

/** 여는 태그에 붉은 글자를 더한다(새 요소를 만들지 않는다 — RED 설명 참고). */
function redOpen(open: string): string {
  const has = /USERMARK="([^"]*)"/.exec(open);
  if (has) return has[1].split(/\s+/).includes(RED) ? open : open.replace(/USERMARK="([^"]*)"/, (_m, v: string) => `USERMARK="${v.trim()} ${RED}"`);
  return open.replace(/^<([A-Z][A-Z0-9-]*)/, (_m, t: string) => `<${t} USERMARK="${RED}"`);
}

/**
 * 자본변동표를 한 해 민다(사용자 2026-12-16 파라다이스 — 「자본변동표가 업데이트되지 않았습니다」).
 *
 * 자본변동표는 당기·전기가 열이 아니라 줄 묶음이다 — 「2024.01.01(전기초) … 2024.12.31(전기말)」
 * 「2025.01.01(당기초) … 2025.12.31(당기말)」.
 *   · 작년 당기 묶음을 그대로 **전기 묶음**으로(말만 당기초→전기초 · 당기말→전기말, 날짜·금액 그대로).
 *   · 같은 줄로 **새 당기 묶음**을 붙인다 — 날짜는 한 해 밀고, 금액은 비우되 **당기초 = 전기말 금액**.
 *   · 작년 전기 묶음은 버린다.
 * 「(당기초)」「(당기말)」 줄을 못 찾으면 null(손대지 않음).
 */
/** 자본변동표 줄 이름 속 날짜 — 「2025.01.01」·「2025년 1월 1일」 */
const SCE_DATE = /(?:19|20)\d{2}\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}/;

export function rollSceRows(tbl: string, mark = false): { start: number; end: number; raw: string; amounts: number } | null {
  // 금액 칸은 보통 TE, 손으로 만든 표는 TD 다(블라인드 2026-12-16).
  const rows = [...tbl.matchAll(/<TR\b[\s\S]*?<\/TR>/g)].filter((m) => /<T[ED]\b/.test(m[0]));
  if (rows.length < 2) return null;
  const label = (r: string) => unescapeXml((/<(T[ED])\b[^>]*>([\s\S]*?)<\/\1>/.exec(r)?.[2] ?? '').replace(/<[^>]+>/g, '')).replace(/\s+/g, '');
  const at = (re: RegExp) => rows.findIndex((m) => re.test(label(m[0])));
  let pOpen = at(/전기초/);
  let cOpen = at(/당기초/);
  let cClose = at(/당기말/);
  if (cOpen < 0 && cClose < 0) {
    // 「당기초·당기말」 대신 날짜로 묶음을 가르는 표 — 「2025.01.01(기초자본) … 2025.12.31(기말자본)」(넵튠 감사전 재무제표 2026-12-22).
    // 날짜가 든 줄 가운데 마지막이 당기말, 그 앞의 「기초」 줄이 당기초, 맨 앞 날짜 줄이 전기초다.
    const dated = rows.map((m, i) => ({ i, t: label(m[0]) })).filter((x) => SCE_DATE.test(x.t));
    const close = dated[dated.length - 1];
    const open = close ? [...dated].reverse().find((x) => x.i < close.i && /기초/.test(x.t)) : undefined;
    if (!close || !open || !/기말/.test(close.t)) return null;
    cClose = close.i;
    cOpen = open.i;
    pOpen = dated[0].i < cOpen && /기초/.test(dated[0].t) ? dated[0].i : -1;
  }
  if (cOpen < 0 || cClose <= cOpen || (pOpen >= 0 && pOpen > cOpen)) return null;
  const first = pOpen >= 0 ? pOpen : cOpen;

  const cellRe = /(<T[ED]\b[^>]*>)([\s\S]*?)(<\/T[ED]>)/g;
  const cellsOf = (r: string) => [...r.matchAll(cellRe)].map((m) => m[2]);
  const closing = cellsOf(rows[cClose][0]);

  // 한 줄 다시 쓰기 — k 번째 칸(0 = 과목)에 무엇을 넣을지.
  const rewrite = (r: string, put: (k: number, body: string, open: string) => { body: string; red: boolean }) => {
    let k = -1;
    return r.replace(cellRe, (_m, open: string, body: string, close: string) => {
      k += 1;
      const v = put(k, body, open);
      return (v.red && mark ? redOpen(open) : open) + v.body + close;
    });
  };
  const relabel = (body: string, f: (t: string) => string) => {
    // 과목 칸 글자만 — 안쪽 서식 태그는 그대로 두고 글자 부분만 바꾼다.
    return body.replace(/(^|>)([^<]+)/g, (_m, g: string, t: string) => g + escapeXml(f(unescapeXml(t))));
  };

  let amounts = 0;
  const prior: string[] = [];
  const cur: string[] = [];
  for (let i = cOpen; i <= cClose; i += 1) {
    const r = rows[i][0];
    prior.push(rewrite(r, (k, body) => (k === 0
      ? { body: relabel(body, (t) => t.replace(/당기초/g, '전기초').replace(/당기말/g, '전기말')), red: false }
      : { body, red: false })));
    cur.push(rewrite(r, (k, body) => {
      if (k === 0) return { body: relabel(body, (t) => bumpTermText(t, 1)), red: true };
      if (i === cOpen) { const v = closing[k] ?? ''; if (v !== body) amounts += 1; return { body: v, red: true }; }
      if (body.trim()) amounts += 1;
      return { body: '', red: false };
    }));
  }
  const start = rows[first].index!;
  const end = rows[cClose].index! + rows[cClose][0].length;
  return { start, end, raw: [...prior, ...cur].join('\n'), amounts };
}

/**
 * 처분·처리계산서 머리와 「…총회에서 확정될 예정」 날짜를 새 해에 맞춘다(사용자 2026-12-16 에스티·파라다이스).
 *
 * 한 해 밀면 작년 당기 「처리예정일: 2026년 3월 31일」이 전기 칸으로 그대로 가고, 당기 칸은 비거나 그대로 남았다.
 * 그런데 새 보고서는 **당기 = 처리예정일(올해 결산 뒤 총회) · 전기 = 처리확정일(작년 결산 뒤 총회)** 이다.
 * 날짜의 월·일은 표에 있던 것을 쓰고, 연도는 새 회계기간 끝일 **다음에 오는** 그 월·일로 정한다
 * (12월 결산 3월 총회 → 당기 2027.3.31 · 전기 2026.3.31). 재무제표 확정일 문장(2.10 등)의 총회 날짜도 같은 규칙.
 * 회계기간은 문서의 PERIODTO(이미 민 뒤)에서 읽는다. 못 읽으면 손대지 않는다.
 */
export function fixMeetingDates(
  xml: string, mark = true,
  /** 사람이 직접 적은 머리 글자(빈칸·줄바꿈 뺀 꼴, dsdWrite.meetingKey) — 그대로 둔다(넵튠 28, 2026-12-22). */
  keep: readonly string[] = [],
): { xml: string; fixed: number } {
  const period = documentPeriod(xml);
  if (!period) return { xml, fixed: 0 };
  const end = period.to; // YYYY-MM-DD
  const after = (m: number, d: number) => {
    const mmdd = `${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const y = Number(end.slice(0, 4));
    return mmdd > end.slice(5) ? y : y + 1;
  };
  let fixed = 0;
  const DATE = /((?:19|20)\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/;
  const plainOf = (h: string) => unescapeXml(h.replace(/<[^>]+>/g, '')).replace(/&cr;/g, '');

  let out = xml.replace(/<TABLE\b[\s\S]*?<\/TABLE>/g, (tbl) => {
    if (!/(처리|처분)\s*(예\s*정|확\s*정)\s*일/.test(plainOf(tbl).replace(/\s+/g, ''))) return tbl;
    const rows = [...tbl.matchAll(/<TR\b[\s\S]*?<\/TR>/g)];
    const hi = rows.findIndex((r) => /(처리|처분)(예정|확정)일/.test(plainOf(r[0]).replace(/\s+/g, '')));
    if (hi < 0) return tbl;
    const head = rows[hi][0];
    const cells = [...head.matchAll(/(<TH\b[^>]*>)([\s\S]*?)(<\/TH>)/g)];
    if (cells.length < 2) return tbl;
    const [c1, c2] = cells.slice(-2);
    const txt = plainOf(head).replace(/\s+/g, '');
    const word = /처분(예정|확정)일/.test(txt) ? '처분' : '처리';
    // 날짜의 월·일은 **사람이 직접 적지 않은 칸**에서 — 적은 칸(keep)은 그 사람 몫이라 다른 칸의 기준이 아니다.
    const own = [c1, c2].filter((c) => !keep.includes(plainOf(c[2]).replace(/\s+/g, '')));
    const md = DATE.exec(own.map((c) => plainOf(c[2])).join(' ')) ?? DATE.exec(plainOf(head));
    if (!md) return tbl;
    const m = Number(md[2]); const d = Number(md[3]);
    // 머리 첫 줄에서 당기·전기 차례 — 「(전)」이 앞이면 바꾼다.
    const top = hi > 0 ? plainOf(rows[hi - 1][0]) : '';
    const priorFirst = /전\s*\)?\s*기[\s\S]*당\s*\)?\s*기/.test(top) && top.search(/\(전\)|전기/) < top.search(/\(당\)|당기/);
    const yCur = after(m, d);
    const curText = `${word}예정일: ${yCur}년 ${m}월 ${d}일`;
    const priText = `${word}확정일: ${yCur - 1}년 ${m}월 ${d}일`;
    const [cur, pri] = priorFirst ? [c2, c1] : [c1, c2];
    const rew = new Map<number, string>();
    const keyOf = (h: string) => plainOf(h).replace(/\s+/g, '');
    for (const [c, t, isCur] of [[cur, curText, true], [pri, priText, false]] as const) {
      const now = keyOf(c[2]);
      if (now === t.replace(/\s+/g, '')) continue;
      // 사람이 엑셀 머리 칸에 직접 적은 글자는 그대로 — 날짜 +1년·첫 줄 버리기 없이.
      if (keep.includes(now)) continue;
      // 「당   기&cr;(처리예정일: 2026년 3월 26일)」처럼 **다른 글자가 함께 든 칸**은 칸을 다시 쓰지 않고
      // 날짜·예정/확정·당/전 낱말만 고친다 — 통째로 쓰면 첫 줄·괄호·<P> 가 사라진다(넵튠 28).
      const rest = now.replace(/[()（）:：]/g, '').replace(/(처리|처분)(예정|확정)일/, '').replace(/(?:19|20)\d{2}년\d{1,2}월\d{1,2}일/, '');
      if (rest) {
        const [y2, word1, word2] = isCur ? [yCur, '예', '당'] : [yCur - 1, '확', '전'];
        let raw = c[2]
          .replace(/((?:처리|처분)\s*)(예|확)(\s*정\s*일)/, `$1${word1}$3`)
          .replace(/(^|[>\s(（])(당|전)(\s*\)?\s*기)/, `$1${word2}$3`);
        const dm = /((?:19|20)\d{2})(\s*년\s*)(\d{1,2})(\s*월\s*)(\d{1,2})(\s*일)/.exec(raw);
        if (dm) raw = raw.slice(0, dm.index) + `${y2}${dm[2]}${m}${dm[4]}${d}${dm[6]}` + raw.slice(dm.index + dm[0].length);
        if (raw === c[2]) continue;
        rew.set(c.index!, (mark ? redOpen(c[1]) : c[1]) + raw + c[3]);
        fixed += 1;
        continue;
      }
      rew.set(c.index!, (mark ? redOpen(c[1]) : c[1]) + t + c[3]);
      fixed += 1;
    }
    if (!rew.size) return tbl;
    let h2 = head;
    for (const c of [c1, c2].sort((a, b) => b.index! - a.index!)) {
      const r = rew.get(c.index!);
      if (r) h2 = h2.slice(0, c.index!) + r + h2.slice(c.index! + c[0].length);
    }
    return tbl.slice(0, rows[hi].index!) + h2 + tbl.slice(rows[hi].index! + head.length);
  });

  // 「2026년 3월 31일의 주주총회에서 … 확정될 예정」 — 서술 속이지만 이 자리만은 새 해 총회 날짜다.
  out = out.replace(/((?:19|20)\d{2})(\s*년\s*)(\d{1,2})(\s*월\s*)(\d{1,2})(\s*일\s*(?:자|에\s*개최(?:될|예정인)\s*)?\s*의?\s*(?:정기\s*)?(?:주주|사원|조합원)?\s*총회)/g,
    (all, y: string, a: string, mm: string, b: string, dd: string, rest: string) => {
      const yy = after(Number(mm), Number(dd));
      // **작년 총회 날짜만**(한 해 모자란 것) — 「2016년 10월 25일 주주총회를 거쳐 합병」 같은 옛 일은 그대로(넵튠 주석 1, 2026-12-26).
      if (Number(y) !== yy - 1) return all;
      fixed += 1;
      return `${yy}${a}${mm}${b}${dd}${rest}`;
    });
  // 처분·처리계산서 위 **기간표**(블라인드·오큘러스 주석 9) — 「제3(당)기 | 2025년 1월 1일 | 부터 | 제2(전)기 | … 」
  // 「… 까지」 · 「처분예정일 | 2026년 3월 31일 | | 처분확정일 | 2025년 3월 31일 |」. ② 이월이 금액 칸처럼 비워 버려 통째로 다시 쓴다.
  const term = Number(/제\s*(\d{1,3})\s*(?:\(당\))?\s*기/.exec(out.replace(/<[^>]+>/g, ''))?.[1] ?? 0);
  if (term > 1) {
    const ymd = (iso: string) => `${Number(iso.slice(0, 4))}년 ${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일`;
    const minus = (iso: string) => `${Number(iso.slice(0, 4)) - 1}${iso.slice(4)}`;
    out = out.replace(/<TABLE\b[\s\S]*?<\/TABLE>/g, (tbl) => {
      const rows = [...tbl.matchAll(/<TR\b[\s\S]*?<\/TR>/g)];
      if (rows.length !== 3) return tbl;
      const cellRe = /(<T[DE]\b[^>]*>)([\s\S]*?)(<\/T[DE]>)/g;
      const cnt = rows.map((r) => [...r[0].matchAll(cellRe)].length);
      if (cnt[0] !== 6 || cnt[1] !== 4 || cnt[2] !== 6) return tbl;
      const first = plainOf([...rows[0][0].matchAll(cellRe)][0][2]).replace(/\s+/g, '');
      const third = plainOf([...rows[2][0].matchAll(cellRe)][0][2]).replace(/\s+/g, '');
      const w = /^(처분|처리)예정일$/.exec(third);
      if (!/^제\d+\(당\)기$/.test(first) || !w) return tbl;
      const md = DATE.exec(plainOf(tbl));
      const m = md ? Number(md[2]) : 3; const d = md ? Number(md[3]) : 31;
      const yCur = after(m, d);
      const want = [
        [`제${term}(당)기`, ymd(period.from), '부터', `제${term - 1}(전)기`, ymd(minus(period.from)), '부터'],
        [ymd(period.to), '까지', ymd(minus(period.to)), '까지'],
        [`${w[1]}예정일`, `${yCur}년 ${m}월 ${d}일`, '', `${w[1]}확정일`, `${yCur - 1}년 ${m}월 ${d}일`, ''],
      ];
      let changed = false;
      let t2 = tbl;
      for (let ri = 2; ri >= 0; ri -= 1) {
        const r = rows[ri];
        let k = -1;
        const nr = r[0].replace(cellRe, (all, open: string, body: string, close: string) => {
          k += 1;
          const v = want[ri][k];
          if (plainOf(body).replace(/\s+/g, '') === v.replace(/\s+/g, '')) return all;
          changed = true; fixed += 1;
          return (mark && v ? redOpen(open) : open) + escapeXml(v) + close;
        });
        t2 = t2.slice(0, r.index!) + nr + t2.slice(r.index! + r[0].length);
      }
      return changed ? t2 : tbl;
    });
  }

  // 「외부감사 실시내용」 표의 회사명·감사대상 사업연도 — PEF·SPC 8곳이 모두 옛 틀의 「알파인기술투자 / 2014년」을 달고 있었다
  // (사용자 2026-12-16 「앱에서 자동으로 고치게」). 회사명은 감사의견 첫 문장의 이름, 기간은 문서의 회계기간으로.
  const who = auditeeName(out);
  if (who) {
    out = out.replace(/(<T[DEU]\b[^>]*ACODE="SUB_COMPY"[^>]*>)([^<]*)(<)/g, (all, a: string, v: string, b: string) => {
      if (unescapeXml(v).replace(/\s+/g, '') === who.replace(/\s+/g, '')) return all;
      fixed += 1;
      return (mark ? redOpen(a) : a) + escapeXml(who) + b;
    });
  }
  const kor = (iso: string) => `${iso.slice(0, 4)}년 ${iso.slice(5, 7)}월 ${iso.slice(8, 10)}일`;
  for (const [unit, iso] of [['SUB_PERIODFROM', period.from], ['SUB_PERIODTO', period.to]] as const) {
    out = out.replace(new RegExp(`(<T[DEU]\\b[^>]*AUNIT="${unit}"\\s+AUNITVALUE=")(\\d{8})("[^>]*>)([^<]*)(<)`, 'g'),
      (all, a: string, v: string, b: string, _t: string, c: string) => {
        const want = iso.replace(/-/g, '');
        if (v === want) return all;
        fixed += 1;
        return a + want + b + kor(iso) + c;
      });
  }

  // 「당사의 2025년 재무제표는 … 총회에서 … 승인될 예정」 — 재무제표 연도는 새 회계기간 끝 연도(오큘러스·블라인드 13. 확정일).
  const ye = Number(end.slice(0, 4));
  out = out.replace(/(당사의\s*)((?:19|20)\d{2})(\s*년\s*재무제표는)/g, (all, a: string, y: string, b: string) => {
    if (Number(y) >= ye) return all;
    fixed += 1;
    return `${a}${ye}${b}`;
  });
  return { xml: out, fixed };
}

/**
 * 재무제표 절의 자본변동표를 한 해 민다 — **주석을 다 쓴 뒤에** 부른다(rollStatements 뒤 · writeNotes 뒤).
 * TD 로 된 표는 줄이 늘면 칸 번호(slots)가 밀리므로 칸 번호로 쓰는 일을 모두 마친 다음이어야 한다.
 */
export function rollSceTables(xml: string, mark = false): { xml: string; amounts: number } {
  const sec = statementsSection(xml);
  if (!sec) return { xml, amounts: 0 };
  const hits: { start: number; end: number; raw: string; amounts: number }[] = [];
  for (const tm of sec.text.matchAll(/<TABLE\b[\s\S]*?<\/TABLE>/g)) {
    const r = rollSceRows(tm[0], mark);
    if (r) hits.push({ ...r, start: sec.at + tm.index! + r.start, end: sec.at + tm.index! + r.end });
  }
  let out = xml;
  let amounts = 0;
  for (const h of hits.sort((a, b) => b.start - a.start)) { out = out.slice(0, h.start) + h.raw + out.slice(h.end); amounts += h.amounts; }
  return { xml: out, amounts };
}
