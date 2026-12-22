// DSD 본문에서 **주석을 블록(문단·표) 단위로** 읽는다. 목록만 읽는 dsdParse 의 다음 단계다.
//
// 왜 「자리(slot)」를 함께 들고 다니는가: 나중에 엑셀에서 고친 값을 **DSD 의 제자리에 도로
// 넣어야** 하기 때문이다. 원본 XML 을 틀로 두고 글자만 갈아끼우면 표 너비·정렬 같은 속성이
// 하나도 상하지 않는다(2026-09-12 실측 — 읽고 그대로 다시 쓰면 원본과 바이트 단위로 같았다).
import {
  notesSection, noteHeadings, plainHead, INLINE, stripInline, hasInline,
  unescapeXml, escapeXml, splitParts, joinParts,
} from './dsdParse';

// 글 다루는 공용 함수는 dsdParse 에 모여 있다. 여기서도 쓸 수 있게 그대로 내보낸다.
export { unescapeXml, escapeXml, splitParts, joinParts, stripInline, hasInline };

/** 글자가 든 자리 하나. start/end 는 원본 XML 안의 위치다. */
export interface Slot { start: number; end: number; tag: string; raw: string; attrs: string }

/** 본문 글자 고침 하나 — 원본 XML 의 [start, end) 를 raw 로. */
export interface XmlEdit { start: number; end: number; raw: string }

/**
 * 고침 목록을 적용한 뒤의 자리 — 원본 자리 p 가 새 XML 에서 어디인가.
 *
 * ④ 의 줄 넣기·없애기(여분 줄·없앨 줄)는 **원본 글자 위치**로 기억돼 있다. 재무제표·표지를 먼저 고치면
 * (금액 비우기·회사 이름·「반기」 말) 글자 길이가 바뀌어 그 위치가 어긋나 XML 이 깨졌다(넵튠 00860 2026-12-22).
 * 고침들은 서로 겹치지 않는다. p 가 고침 끝이거나 뒤면 그 길이 차를 더하고, 고침 한가운데면 고침 시작으로 붙인다.
 */
export function posMapper(edits: XmlEdit[] | undefined): (p: number) => number {
  if (!edits || !edits.length) return (p) => p;
  const es = [...edits].sort((a, b) => a.start - b.start);
  return (p) => {
    let d = 0;
    for (const e of es) {
      if (e.end <= p && e.start < p) { d += e.raw.length - (e.end - e.start); continue; }
      if (e.start < p && p < e.end) return e.start + d;
      if (e.start >= p) break;
    }
    return p + d;
  };
}

/** 칸(TD·TH) 하나 — 글자가 안쪽 `<P>` 에 들어 있어도 속성을 여기서 읽는다. */
const CELL_RE = /<(T[DH])\b([^>]*)>[\s\S]*?<\/\1>/g;

/**
 * 안쪽에 태그가 더 없는 잎사귀 요소 — 여기에만 글자가 있다.
 *
 * 다만 **글자를 꾸미는 인라인 태그는 안에 들어 있어도 잎사귀로 본다.** 넵튠은 문단 일부를
 * `<SPAN USERMARK="0X000000">` 으로 감싸는데, 그것을 막으면 그 `<P>` 가 통째로 빠진다 —
 * 18. 리스 · 24. 법인세비용 · 30. 고객과의 계약에서 생기는 수익이 그렇게 사라졌다
 * (2026-09-13). 글자를 읽을 때는 `stripInline` 으로 태그를 벗긴다.
 */
const LEAF = new RegExp(
  `<(P|TD|TH|TU)\\b([^>]*)>((?:[^<>]|<(?:${INLINE})\\b[^>]*/?>|</(?:${INLINE})>)*)</\\1>`,
  'g',
);

export function slots(xml: string): Slot[] {
  const out: Slot[] = [];
  for (const m of (xml ?? '').matchAll(LEAF)) {
    // 글자는 여는 태그 끝과 닫는 태그 사이에 있다. 뒤에서부터 재면 속성 길이와 무관하다.
    const start = m.index! + m[0].length - `</${m[1]}>`.length - m[3].length;
    out.push({ start, end: start + m[3].length, tag: m[1], raw: m[3], attrs: m[2] });
  }
  return out;
}

/**
 * 문단 덩이 하나 = DSD 의 `<P>` 하나.
 *
 * **한 `<P>` 안에 눈에 보이는 문단이 여럿 들어 있다.** 「&cr;&cr;」(빈 줄)로 나뉜다 —
 * 명진 1번 주석은 `<P>` 하나에 네 문단이 들어 있었다. 엑셀에는 칸마다 하나씩 담아야
 * 읽고 고치기 쉬우므로 `parts` 로 갈라 둔다. DSD 로 되돌릴 때는 다시 빈 줄로 잇는다.
 *
 * 홑 「&cr;」는 같은 문단 안의 줄바꿈이라 가르지 않는다(예: 「2.2 측정기준」 다음 줄).
 */
export type Block =
  | {
    kind: 'para';
    slot: number;
    parts: string[];
    /** 원문에 적힌 제목 부분 그대로 — DSD 로 되돌릴 때 앞에 도로 붙인다. */
    lead?: string;
    /** 제목과 본문 사이의 공백까지 담은 원문 — 되돌릴 때 이것을 쓴다. */
    leadRaw?: string;
    /** 이 덩이가 원문 `<P>` 의 **몇 번째 문단부터**인가. 되돌릴 자리를 찾는 열쇠다. */
    from: number;
    /** `lead` 가 `parts[0]` 과 **같은 문단**에 있으면 0, 다음 문단이면 1. */
    leadShare?: boolean;
  }
  | {
    kind: 'table';
    /**
     * 행마다 원본 XML 의 `<TR>` 범위 — `[시작, 끝)`.
     *
     * **행을 늘리고 줄이려면 이것이 있어야 한다.** 늘릴 때는 항목 행 하나를 통째로 베껴
     * 뒤에 붙이고, 줄일 때는 그 범위를 지운다. 칸(slot) 단위로만 알면 `<TR>` 을 지을 수도
     * 없앨 수도 없다.
     *
     * 행 수와 길이가 같다. 찾지 못한 행은 `null` 이다.
     */
    rowAt?: ([number, number] | null)[];
    rows: TableCell[][];
    /** 이 표에 적용되는 표시 단위(천원·원·주 …). 앞선 「(단위: …)」 표에서 온다. */
    unit?: string;
    /** 이 표 자체가 「(단위: …)」 표지판인가. */
    isUnitMark?: boolean;
    /** 이 표가 당기 자료인가 전기 자료인가 — 「<당기>」 표지판에서 온다. */
    period?: '당기' | '전기';
    /**
     * 표지판에 적힌 그대로의 기간 말 — 「당반기」·「전반기」·「전기말」.
     * 같은 해 반기 보고서를 틀로 쓸 때(halfRoll) 「전기말」(잔액이라 그대로)과 「전반기」(흐름이라 다시 채움)를 가른다.
     */
    periodText?: string;
    /** 이 표 자체가 「<전기말>」처럼 기간만 적힌 한 칸 표인가 — 그 글자. 표지판(isUnitMark)으로 치지 않은 것도 있다. */
    markText?: string;
  };

/**
 * 표의 칸 하나. `tag` 가 TH 면 표 머리다 — 엑셀에서 음영을 줄 자리다.
 *
 * `col` 은 **격자에서의 열 번호**다. 칸 순서가 아니다 — DSD 표는 COLSPAN·ROWSPAN 을 쓰므로
 * 「세 번째 칸」이 「세 번째 열」이 아니다. 명진 5. 재고자산이 그랬다(2026-09-13):
 *   구 분(ROWSPAN 2) │ 총보유면적(COLSPAN 2) │ 당기(COLSPAN 2) │ 전기(COLSPAN 2)
 * 칸 순서로 보면 당기가 세 번째지만 실제 열은 4~5 다. 그걸 모르고 이월하면 값이 옆으로 샌다.
 */
export interface TableCell {
  /**
   * 이 칸 글자의 원본 XML 범위 `[시작, 끝)`.
   *
   * 행을 베낄 때 쓴다 — `<TR>` 을 통째로 떠서 이 자리만 갈아 끼우면 속성도 병합도
   * 그대로 따라온다. 칸을 하나하나 다시 짓는 것보다 안전하다.
   */
  at?: [number, number];
  slot: number; text: string; tag: string;
  col: number; colspan: number; rowspan: number;
  /** 한 칸에 `<P>` 가 여럿일 때의 나머지 자리 — 되돌릴 때 다 찾아가야 한다. */
  extra?: number[];
}

function attrNum(attrs: string, name: string): number {
  const m = new RegExp(`${name}="(\\d+)"`, 'i').exec(attrs ?? '');
  const v = m ? Number(m[1]) : 1;
  return Number.isFinite(v) && v >= 1 ? v : 1;
}

/**
 * 칸마다 격자 열 번호를 매긴다. 앞 줄에서 내려온 ROWSPAN 자리는 건너뛴다.
 */
export function assignGrid(rows: TableCell[][]): void {
  const held = new Map<number, number>();          // 열 → 남은 줄 수
  for (const line of rows) {
    let c = 0;
    for (const cell of line) {
      while ((held.get(c) ?? 0) > 0) c += 1;
      cell.col = c;
      for (let k = 0; k < cell.colspan; k += 1) {
        if (cell.rowspan > 1) held.set(c + k, cell.rowspan);
      }
      c += cell.colspan;
    }
    for (const [k, v] of [...held]) {
      if (v <= 1) held.delete(k);
      else held.set(k, v - 1);
    }
  }
}

/** 표의 열 개수 — 가장 오른쪽 칸이 끝나는 자리. */
export function gridWidth(rows: TableCell[][]): number {
  let w = 0;
  for (const line of rows) for (const c of line) w = Math.max(w, c.col + c.colspan);
  return w;
}

/**
 * 제목 글자들을 앞에서 소비하고 **남은 글**을 돌려준다. 못 맞추면 null.
 *
 * 제목은 공백을 다듬은 것이라 원문과 띄어쓰기가 다르다(「자    본」 → 「자 본」).
 * 그래서 공백은 건너뛰며 글자만 맞춰 본다.
 */
export function afterTitle(text: string, title: string): string | null {
  let i = 0;
  let j = 0;
  const t = text ?? '';
  const h = title ?? '';
  while (j < h.length) {
    if (/\s/.test(h[j])) { j += 1; continue; }
    while (i < t.length && /\s/.test(t[i])) i += 1;
    if (t[i] !== h[j]) return null;
    i += 1; j += 1;
  }
  return t.slice(i);
}

/**
 * 머리글 문단에서 **제목과 본문을 가른다.**
 *
 * 왜 필요한가: DSD 는 제목과 본문을 한 칸에 같이 담는다(2026-09-13 지적).
 *   `<P>4. 사용이 제한된 예금 등&cr;&cr;보고기간종료일 현재 … 없습니다.</P>`
 * 제목만 떼고 나머지를 버리면 **서술이 통째로 사라진다.** 실제로 명진 4·8·9·11번 주석의
 * 서술이 그렇게 빠졌다.
 *
 * 빈 줄로 나뉜 경우와, 「3. 유의적인 회계정책 당사가 …」처럼 한 덩이에 붙은 경우를 모두 본다.
 * `lead` 는 원문에 적힌 제목 부분 그대로다 — DSD 로 되돌릴 때 앞에 도로 붙인다.
 */
export function headingBody(text: string, title: string): { lead: string; leadRaw?: string; body: string[] } {
  const parts = splitParts(text);
  if (!parts.length) return { lead: (text ?? '').trim(), body: [] };
  const first = parts[0];
  const rest = parts.slice(1);

  const m = /^\s*\d{1,2}\s*\.\s*/.exec(first);
  if (m) {
    const tail = afterTitle(first.slice(m[0].length), title);
    if (tail != null && tail.trim()) {
      // `leadRaw` 는 **뒤 공백까지 원문 그대로**다. 되돌릴 때 이것을 앞에 도로 붙이면
      // 띄어쓰기가 한 칸도 어긋나지 않는다.
      const cut = first.length - tail.length + (tail.length - tail.trimStart().length);
      return {
        lead: first.slice(0, first.length - tail.length).trimEnd(),
        leadRaw: first.slice(0, cut),
        body: [tail.trim(), ...rest],
      };
    }
  }
  return { lead: first, body: rest };
}

export interface NoteBlocks { no: number; title: string; blocks: Block[] }

/**
 * 표지판에 적힌 **기간**. 「<당기>」·「(전기)」처럼 표 위에 놓인다.
 *
 * 알티스트 N10 퇴직급여가 그렇다 — 같은 표를 「<당기>」와 「<전기>」로 두 벌 둔다.
 * 이월할 때 어느 표를 비우고 어느 표에 옮겨 담을지 가르는 열쇠다.
 */
export function periodMark(rows: TableCell[][]): '당기' | '전기' | null {
  const flat = rows.flat().map((c) => c.text).join(' ');
  if (flat.length > 40) return null;
  if (/[<〈(（[]\s*당\s*기\s*[>〉)）\]]/.test(flat)) return '당기';
  if (/[<〈(（[]\s*전\s*기\s*[>〉)）\]]/.test(flat)) return '전기';
  // 반기 보고서의 표지판 — 「<당반기>」·「<당반기말>」·「<전반기>」(인코어 FY26 반기, 2026-11-28).
  // 연차 보고서에는 없는 말이라 넓혀도 옛 결과가 바뀌지 않는다.
  if (/[<〈(（[]\s*당\s*반\s*기\s*(?:말\s*)?[>〉)）\]]/.test(flat)) return '당기';
  if (/[<〈(（[]\s*전\s*반\s*기\s*(?:말\s*)?[>〉)）\]]/.test(flat)) return '전기';
  return null;
}

/**
 * 표지판에 적힌 그대로의 기간 말 — 「<전기말>」이면 「전기말」. 없으면 null.
 * 「<당기말>」·「<전기말>」은 periodMark 가 기간으로 치지 않지만(옛 결과를 지키려고) 반기 틀에서는 이 글자로 가른다.
 */
export function periodMarkText(rows: TableCell[][]): string | null {
  const flat = rows.flat().map((c) => c.text).join(' ');
  if (flat.length > 40) return null;
  const m = /[<〈(（[]\s*([당전]\s*(?:반\s*)?기\s*(?:말)?)\s*[>〉)）\]]/.exec(flat);
  return m ? m[1].replace(/\s/g, '') : null;
}

/** 「(단위: 천원)」 표지판이면 그 단위를, 아니면 null. */
const UNIT_MARK = /\(\s*단\s*위\s*[:：]?\s*([^)]{1,30})\)/;
/**
 * 문단 하나가 기간 표지판인가 — 「1) 당기」·「② 전기말」·「(2) 전기」.
 *
 * 「<당기>」 처럼 표로 적는 회사도 있고 문단으로 적는 회사도 있다. 넵튠 FY25 는 문단이
 * 28곳이다(2026-09-13 실측). 놓치면 전기 표가 당기 표에서 값을 못 받아, 이월할 때
 * 작년 값이 통째로 지워진다.
 *
 * 「(1) 당기법인세」처럼 뒤에 말이 더 붙으면 표지판이 아니다 — 딱 기간만 있을 때다.
 */
const PERIOD_PARA =
  /^\s*(?:[([]?\s*\d{1,2}\s*[).\]]|[\u2460-\u246E\u3260-\u327B\u24DB]|[-·▪])?\s*[<〈([]?\s*(당기|전기|당분기|전분기|당반기|전반기)(?:말)?\s*[>〉)\]]?\s*$/;
export function periodPara(text: string): '당기' | '전기' | null {
  const m = PERIOD_PARA.exec((text ?? '').replace(/\u00a0/g, ' '));
  if (!m) return null;
  return m[1].startsWith('당') ? '당기' : '전기';
}

export function unitMark(rows: TableCell[][]): string | null {
  const flat = rows.flat().map((c) => c.text).join(' ').trim();
  const m = UNIT_MARK.exec(flat);
  if (!m) return null;
  // 표지판은 그 말 말고는 거의 비어 있다. 알티스트처럼 「<당기>」가 같은 줄에 오기도 하므로
  // 짧은 나머지는 봐준다. 긴 문장 안에 든 「(단위: 천원)」은 표지판이 아니다.
  const rest = flat.replace(m[0], '').replace(/\s+/g, '').trim();
  if (rest.length > 12) return null;
  return m[1].replace(/\s+/g, '');
}

/**
 * 표마다 **표시 단위**를 매긴다.
 *
 * 단위는 회사가 아니라 **표마다** 붙는다(2026-09-12 실측) — 알티스트 FY25 한 부 안에
 * 「천원」 41개와 「원」 7개가 섞여 있었다. DSD 는 「(단위: 천원)」을 한 칸짜리 작은 표로
 * 데이터 표 바로 앞에 둔다. 그 표지판을 만나면 그 뒤 표들의 단위로 삼는다.
 *
 * 주석이 바뀌면 초기화한다 — 앞 주석의 단위가 뒤로 새면 ③ 대조에서 천 배가 어긋난다.
 */
function markUnits(notes: NoteBlocks[], innerUnits = false): void {
  for (const n of notes) {
    let cur: string | undefined;
    let per: '당기' | '전기' | undefined;
    let perText: string | undefined;
    for (const b of n.blocks) {
      if (b.kind === 'para') {
        // 표 바로 앞 문단이 「1) 당기」 하나뿐이면 그것이 표지판이다.
        const p = periodPara(b.parts[b.parts.length - 1] ?? '');
        if (p) per = p;
        continue;
      }
      if (b.kind !== 'table') continue;
      const u = unitMark(b.rows);
      const p = periodMark(b.rows);
      const pt = periodMarkText(b.rows);
      if (u || p) {
        if (u) { cur = u; b.unit = u; }
        if (p) per = p;
        if (pt) perText = pt;
        b.isUnitMark = true;
        continue;
      }
      // PEF·SPC 보고서는 표지판을 따로 두지 않고 **표 안 첫 줄**에 「(단위:천원)」을 넣는다(오큘러스 FY24·25).
      // 그 줄도 단위로 읽는다 — 못 읽으면 천원 표를 원으로 보고 ② 정산표 연결·③ 대조가 천 배 어긋난다.
      // ⚠️ PEF·SPC 보고서에만 — 일반회사(더그림 11번·휴식 유형자산)에도 같은 모양이 있지만, 이미 ② 엑셀을 만든 건이
      //    있어 규칙을 바꾸면 ④ 가 어긋난다(②③④ 같은 규칙). 일반회사는 다음 해 첫 ② 때 함께 넓힐 것(backlog).
      const inner = innerUnits && b.rows.length > 1 ? unitMark([b.rows[0]]) : null;
      if (inner) cur = inner;
      if (cur) b.unit = cur;
      // **기간 표지판은 바로 다음 표 하나만 거느린다.** 뒤따르는 표는 남남이다 —
      // 명진 12. 특수관계자는 「<전기>」 뒤에 자금거래·채권채무·담보제공 표가 줄줄이 오는데
      // 앞의 둘만 전기 자료다. 단위는 다르다 — 한 번 밝히면 그 아래로 쭉 간다.
      if (per) { b.period = per; per = undefined; }
      if (perText) { b.periodText = perText; perText = undefined; }
      // 「<전기말>」 한 칸짜리 표 — 옛 규칙은 표지판으로 치지 않으므로 그대로 두고 표시만 남긴다(반기 틀이 읽는다).
      if (pt) { b.markText = pt; perText = pt; }
    }
  }
}

/**
 * PEF(기관전용 사모집합투자기구·사모투자전문회사)·SPC(투자목적회사) 감사보고서인가 — 주석 1번 일반사항에 적혀 있다.
 * 이런 보고서만 표 안 첫 줄의 「(단위:천원)」을 단위로 읽는다(markUnits).
 */
export const FUND_RE = /사모집합투자기구|사모투자전문회사|투자목적회사|사모투자\s*합자회사/;
export function isFundReport(xml: string): boolean {
  return FUND_RE.test(notesSection(xml ?? ''));
}

/** 어느 구간에 속하는지 — 표/행의 범위를 찾는다. */
function owner(pos: number, spans: [number, number][]): number {
  for (let i = 0; i < spans.length; i += 1) {
    if (spans[i][0] <= pos && pos < spans[i][1]) return i;
  }
  return -1;
}

/**
 * 주석 절을 블록으로 가르고, 주석별로 묶는다.
 *
 * 표 안의 글자는 표 블록으로, 표 밖의 <P> 는 문단 블록으로 간다. 주석의 경계는 dsdParse 의
 * 머리글 규칙(번호가 차례로 올라갈 때만)을 그대로 쓴다 — 두 곳이 다르면 ①에서 본 목록과
 * 여기서 만드는 시트가 어긋난다.
 */
export function parseNoteBlocks(xml: string): NoteBlocks[] {
  const s = xml ?? '';
  const sec = notesSection(s);
  if (!sec) return [];
  const a0 = s.indexOf(sec);
  const a1 = a0 + sec.length;

  const tables: [number, number][] = [];
  for (const m of s.matchAll(/<TABLE\b[\s\S]*?<\/TABLE>/g)) {
    const i = m.index!;
    if (i >= a0 && i < a1) tables.push([i, i + m[0].length]);
  }
  const trs: [number, number][] = [];
  for (const m of s.matchAll(/<TR\b[\s\S]*?<\/TR>/g)) {
    const i = m.index!;
    if (i >= a0 && i < a1) trs.push([i, i + m[0].length]);
  }

  // 칸(TD·TH)의 범위와 속성. **글자는 안쪽 `<P>` 에 들어 있을 수 있다** —
  //   <TH ROWSPAN="2"><P>특수관계 구분</P></TH>
  // 그러면 잎사귀로 잡히는 것은 `<P>` 라서 TH 인 줄도, ROWSPAN 도 모른 채 지나갔다.
  // 명진 12. 특수관계자 표가 통째로 어긋난 까닭이다(2026-09-13 지적).
  const cellAt: [number, number][] = [];
  const cellTag: string[] = [];
  const cellAttr: string[] = [];
  for (const m of s.matchAll(CELL_RE)) {
    const i = m.index!;
    if (i < a0 || i >= a1) continue;
    cellAt.push([i, i + m[0].length]);
    cellTag.push(m[1]);
    cellAttr.push(m[2]);
  }

  // 주석 머리로 쓰이는 문단의 자리 — 목록 규칙과 같은 결과를 쓰려고 제목 문단을 먼저 찾는다.
  // **한 `<P>` 안의 어느 문단이든 주석 제목일 수 있다.** 알티스트 20. 부가가치는 앞 주석의
  // 서술 뒤에 빈 줄 둘을 두고 이어져 있었다 — 첫 문단만 보던 때는 통째로 빠졌다(2026-09-13).
  const paraSlots: { slot: number; part: number; text: string }[] = [];
  const all = slots(s);
  all.forEach((sl, i) => {
    if (sl.start < a0 || sl.start >= a1) return;
    if (sl.tag !== 'P') return;
    if (owner(sl.start, tables) !== -1) return;
    splitParts(unescapeXml(stripInline(sl.raw))).forEach((p, k) => {
      paraSlots.push({ slot: i, part: k, text: plainHead(p) });
    });
  });
  const heads = noteHeadings(paraSlots.map((p) => p.text));
  const headPos = new Map<number, { part: number; no: number; title: string }[]>();
  let hi = 0;
  for (const p of paraSlots) {
    if (hi >= heads.length) break;
    const m = /^\s*(\d{1,2})\s*\.\s*/.exec(p.text);
    // 번호만 같아서는 안 된다 — 제목 글자까지 맞아야 진짜 머리다.
    if (!m || Number(m[1]) !== heads[hi].no) continue;
    if (afterTitle(p.text.slice(m[0].length), heads[hi].title) == null) continue;
    const list = headPos.get(p.slot) ?? [];
    list.push({ part: p.part, ...heads[hi] });
    headPos.set(p.slot, list);
    hi += 1;
  }
  if (!headPos.size) return [];

  const notes: NoteBlocks[] = [];
  let cur: NoteBlocks | null = null;
  let curTbl = -1;
  let curTr = -1;
  let rows: TableCell[][] = [];
  let row: TableCell[] = [];
  let curCell = -1;
  // 밀어 넣는 행마다 그 행이 나온 `<TR>` 자리를 나란히 쌓는다 — ④ 가 베끼고 지울 때 쓴다.
  let rowAt: ([number, number] | null)[] = [];
  let rowTr = -1;

  const pushRow = () => {
    rows.push(row);
    rowAt.push(rowTr >= 0 && rowTr < trs.length ? trs[rowTr] : null);
    row = [];
  };

  const flushTable = () => {
    if (row.length) pushRow();
    if (rows.length && cur) {
      assignGrid(rows);                            // 칸 순서 → 격자 열 번호
      cur.blocks.push({ kind: 'table', rows, rowAt });
    }
    rows = []; rowAt = []; curTbl = -1; curTr = -1; rowTr = -1;
  };

  all.forEach((sl, i) => {
    if (sl.start < a0 || sl.start >= a1) return;
    const t = owner(sl.start, tables);
    const hs = headPos.get(i);
    if (hs?.length) {
      flushTable();
      const parts = splitParts(unescapeXml(stripInline(sl.raw)));
      // 첫 제목 앞의 문단은 **앞 주석의 것**이다.
      if (hs[0].part > 0 && cur) {
        const before = parts.slice(0, hs[0].part).filter((x) => x.trim());
        if (before.length) cur.blocks.push({ kind: 'para', slot: i, parts: before, from: 0 });
      }
      hs.forEach((h, k) => {
        cur = { no: h.no, title: h.title, blocks: [] };
        notes.push(cur);
        const end = k + 1 < hs.length ? hs[k + 1].part : parts.length;
        // 제목 뒤에 본문이 붙어 있으면 **살려서 첫 문단으로 넣는다.** 버리면 서술이 사라진다.
        const { lead, leadRaw, body } = headingBody(joinParts(parts.slice(h.part, end)), h.title);
        const share = body.length > 0 && body[0] !== parts[h.part + 1];
        if (body.length) {
          cur!.blocks.push({
            kind: 'para', slot: i, parts: body, lead, leadRaw,
            from: share ? h.part : h.part + 1, leadShare: share,
          });
        }
      });
      return;
    }
    if (!cur) return;                           // 첫 주석 앞의 것(기간·회사명 표)은 버린다
    if (t === -1) {
      flushTable();
      if (sl.tag === 'P') {
        const parts = splitParts(unescapeXml(stripInline(sl.raw)));
        if (parts.length) cur.blocks.push({ kind: 'para', slot: i, parts, from: 0 });
      }
      return;
    }
    if (t !== curTbl) {
      flushTable(); curTbl = t; curTr = owner(sl.start, trs); rowTr = curTr; curCell = -1;
    }
    const r = owner(sl.start, trs);
    if (r !== curTr) { if (row.length) pushRow(); curTr = r; rowTr = r; curCell = -1; }
    const ci = owner(sl.start, cellAt);
    // 한 칸에 `<P>` 가 여럿이면 **한 칸으로 합친다.** 따로 세면 열이 하나씩 밀린다.
    if (ci !== -1 && ci === curCell && row.length) {
      const last = row[row.length - 1];
      const add = unescapeXml(stripInline(sl.raw)).trim();
      if (add) last.text = last.text ? `${last.text}\n${add}` : add;
      (last.extra ??= []).push(i);
      return;
    }
    curCell = ci;
    const tag = ci === -1 ? sl.tag : cellTag[ci];
    const attrs = ci === -1 ? sl.attrs : cellAttr[ci];
    row.push({
      slot: i, text: unescapeXml(stripInline(sl.raw)).trim(), tag, at: [sl.start, sl.end],
      col: 0, colspan: attrNum(attrs, 'COLSPAN'), rowspan: attrNum(attrs, 'ROWSPAN'),
    });
  });
  flushTable();

  markUnits(notes, isFundReport(s));
  return notes;
}
