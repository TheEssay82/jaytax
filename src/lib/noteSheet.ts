// 주석 블록을 **엑셀 시트 한 장의 배치**로 옮긴다. 순수 규칙이라 테스트가 붙는다.
//
// 배치는 **명진 정산표가 이미 쓰고 있던 모양 그대로**다(2026-09-12 확인):
//
//   B2 = 주석명 │ C2 = 회사의 개요
//   C3         명진산업개발 주식회사(이하 "당사")은 …
//   C4         당사의 설립시 자본금은 520백만원이며 …
//   (빈 줄)
//   C8:E8      구 분 │ 주식수(주) │ 지분율
//   C9:E9      이 종 명 │ 32,000 │ 50%
//
// A열에는 **자리표**를 숨겨 둔다 — 이 칸이 DSD 의 몇 번째 글자칸인지다. 그게 있어야
// 엑셀에서 고친 값을 DSD 제자리에 도로 넣을 수 있다.
import { gridWidth, type Block, type NoteBlocks } from './dsdBlocks';
import { halfAll, halfHead } from './dsdHalf';
import { borrowText, type BorrowOpts } from './dsdBorrow';

/** 어떤 서식으로 그릴 칸인가 — xlsxStyles 의 이름과 같다. */
export type CellKind = 'label' | 'title' | 'para' | 'head' | 'text' | 'num' | 'input' | 'link'
  /** 노란 칸인데 정산표에 미리 연결한 것(noteWtbLink) — 파란 바탕 */
  | 'linked'
  /** 글을 적는 노란 칸 — 표 아래 여분 문단(2026-12-22) */
  | 'paraInput';

export interface SheetCell {
  /** 1부터 */ row: number;
  /** 1=A, 2=B, 3=C … */ col: number;
  text: string;
  /** 숫자로 넣을 값. 없으면 글자로 넣는다. */ num?: number;
  /** 엑셀 수식(= 없이). 있으면 num·text 대신 이것이 들어간다. */ formula?: string;
  /** 누르면 갈 시트 이름 — 목록 ↔ 주석 사이를 오간다. 파일 안 링크라 시트 이름이 열쇠다. */ link?: string;
  /** 그 시트의 어느 칸으로 가나. 없으면 B2. 종단형은 시트가 하나라 행까지 가리켜야 한다. */ linkAt?: string;
  kind?: CellKind;
  /**
   * 같은 해 반기 틀(halfRoll)에서 비운 칸 — 정산표 줄을 찾을 **열쇠 칸**. 이 칸 대신 같은 줄의 그 열(반기 값)로 정산표 줄을 찾는다.
   *   flow  열쇠가 전반기 값인가(정산표 전반기 열로 찾음) · 아니면 전기말 값(정산표 작년 열로 찾음)
   *   to    수식이 가리킬 정산표 열 — 'cur' 올해 수정후 · 'prev' 작년 수정후
   */
  key?: { col: number; flow: boolean; to: 'cur' | 'prev' };
}

/** 1=A, 2=B, … 27=AA */
/**
 * 주식수·지분율 머리글인가 — 천원 표에 있어도 원이 아니라 ÷1000 하면 안 된다(넵튠, 2026-12-22).
 * 「(주)」 하나만으로는 보지 않는다 — 「프리티비지(주)」 같은 회사 이름이 걸린다.
 */
export function isShareLabel(text: string): boolean {
  const t = text.replace(/\s/g, '');
  return /주식수|주수|지분율|%/.test(t) || /주식\(주\)$|^\(주\)$/.test(t);
}

export function colName(n: number): string {
  let out = '';
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    x = Math.floor((x - 1) / 26);
  }
  return out;
}

/**
 * 표시 단위에서 **원으로 되돌리는 배수**.
 *
 * 재무제표와 TB 는 모두 원이다. 주석이 천원 값만 들고 있으면 대사할 때마다 사람이 ÷1000 을
 * 해야 하고 반올림 때문에 등식이 깨진다. 그래서 **원을 원본으로 두고 표시를 ROUND 로 유도**한다
 * (사용자 설계 2026-09-13).
 *
 * 단위가 섞인 표(「천원,%」·「USD,JPY,천원」)는 열마다 뜻이 달라 손대지 않는다 — 잘못 걸면
 * 주식수나 비율이 천 배로 어긋난다.
 */
export function unitFactor(unit: string | undefined): number | null {
  if (unit === '천원') return 1000;
  if (unit === '백만원') return 1000000;
  return null;
}

/** 머리글이 「당기」쪽인가. 「당기순손익」처럼 다른 말은 아니다 — 딱 맞을 때만. */
const CUR_HEAD = /^(당기|당기말|당분기|제\d+\(당\)기말?)$/;
const PRI_HEAD = /^(전기|전기말|전분기|제\d+\(전\)기말?)$/;
export function periodOfHead(text: string): '당기' | '전기' | null {
  const t = (text ?? '').replace(/\s/g, '');
  if (CUR_HEAD.test(t)) return '당기';
  if (PRI_HEAD.test(t)) return '전기';
  return null;
}

/** 「제12(당)기」의 기수를 한 해 올린다. 기수가 없으면 그대로. */
/**
 * 기수 표기 — 「제 18(당) 기」·「제11(당)기말」·「제 18 기」.
 *
 * 앞뒤 토막을 따로 잡아 **원본 띄어쓰기를 그대로 둔다.** 「제12(당)기말」을 「제 13(당) 기말」로
 * 고쳐 쓰면 원본과 어긋난다.
 */
export const TERM_RE = /(제\s*)(\d{1,3})(\s*(?:\([당전]\))?\s*기(?:말)?)/g;

/** 기수를 한 해 올린다 — 연도는 건드리지 않는다. */
export function bumpTerm(text: string, by = 1): string {
  return (text ?? '').replace(TERM_RE, (_m, head: string, n: string, tail: string) =>
    `${head}${Number(n) + by}${tail}`);
}

/**
 * **정책 주석**인가 — 해가 바뀌어도 내용이 그대로인 주석이다.
 *
 * 「중요한 회계처리방침」·「유의적인 회계정책」 안에는 내용연수 표처럼 해마다 안 바뀌는 것이
 * 들어 있다. 이월할 때 이런 것까지 비우면 해마다 다시 적어야 한다.
 */
export function isPolicyNote(title: string): boolean {
  return /회계처리방침|회계정책|중요한\s*판단|추정\s*불확실성/.test(title ?? '');
}

/**
 * 합계 행인가 — **SUM 으로 묶어도 되는 줄**만 참이다.
 *
 * 「기말」·「당기말」은 합계가 아니다. 기초 + 증감 = 기말이라 SUM 으로 묶으면 두 배가 된다.
 */
export function isTotalLabel(text: string): boolean {
  return /^(합계|소계|총계|계)$/.test((text ?? '').replace(/\s/g, ''));
}

/** 배치 판 — {@link LayoutOptions.rules} */
export type LayoutRules = 1 | 2 | 3 | 4;

export interface SheetPlan {
  name: string;
  /**
   * 주석 제목 — 시트 이름과 별개다. 종단형에서는 시트 이름이 모두 같아 이것으로 주석을 가른다
   * (noteLink 의 짝 그룹·noteInherit 의 열쇠). 목록·대사표·보고서 시트에는 없다.
   */
  note?: string;
  cells: SheetCell[];
  /** 엑셀에서 병합할 자리 — 「D4:E4」 꼴. 원본이 덮은 만큼 덮는다. */ merges?: string[];
  /** 마지막 행 */ lastRow: number;
  /** 표마다의 구조 — ③ 검증과 ④ 되돌리기가 이걸 보고 일한다. */ tables?: TablePlan[];
  /** 되돌릴 자리 — 엑셀 칸 하나가 DSD 의 어느 글자칸인가. */ back?: BackRef[];
  /** 미리 깔아 둔 빈 줄 — 첫 열에 적으면 ④ 가 행을 하나 짓는다. */ spares?: SpareRow[];
  /** 통째로 뺄 수 있는 표 */ wholes?: WholeTable[];
  /** 표 아래 여분 문단 칸 — 적으면 ④ 가 표 뒤에 문단을 넣는다 */ paraSpares?: ParaSpare[];
  /** 여분 문단 칸이 없는 표 바로 아래의 빈 줄 — C열에 적은 글도 표 뒤 문단으로 넣는다 */ tails?: TableTail[];
  /** 첫 열을 지우면 없앨 행 — ④ 가 `<TR>` 을 지운다. */ drops?: DropRow[];
}

/**
 * 엑셀 칸 하나를 DSD 제자리로 되돌리는 데 필요한 것들.
 *
 * **자리표(A열)를 도로 읽지 않는다.** ④ 는 ② 와 똑같은 배치를 다시 지어 이 목록을 얻는다 —
 * 사람이 A열을 건드렸어도 흔들리지 않고, 배치 규칙을 두 벌 쓰지 않게 된다.
 */
export interface BackRef {
  /** 엑셀 주소 */ at: string;
  /** 원본 글자칸 번호 */ slot: number;
  /** 문단이면 원문 `<P>` 안의 몇 번째 문단인가 */ part?: number;
  /** 한 칸에 `<P>` 가 여럿이면 나머지 자리 */ extra?: number[];
  /** 원본에 적혀 있던 글자 — 안 바뀌었으면 그대로 쓴다(무손실) */ orig: string;
  /** 제목이 이 문단에 함께 들어 있으면 그 제목. 되돌릴 때 앞에 도로 붙인다. */ lead?: string;
  /** 천원 표면 1000 — 엑셀 표시값이 천원이다 */ factor?: number;
  /** 「원 단위 (입력)」 칸 주소 — 표시 칸에 값이 없으면 여기서 계산한다 */ srcAt?: string;
  /** 숫자 칸인가 — 모양(쉼표·괄호·붙임표)을 맞춰 써야 한다 */ isNum?: boolean;
  /** 표 머리글 칸 — 비워 두면 원본 머리글을 쓴다(빈칸이 아니라, 넵튠 28 2026-12-22) */ head?: boolean;
  /**
   * **이월하면서 우리가 비운 칸인가.**
   *
   * 비운 칸이 엑셀에서 안 채워진 채로 오면 DSD 에서도 **비워야 한다.** 원본을 그대로 두면
   * 당기 칸에 작년 숫자가 남아 「이월이 하나도 안 됐다」로 보인다(2026-09-13 지적).
   */
  blanked?: boolean;
}

/**
 * **여분 행** — 엑셀에 미리 깔아 두는 빈 줄. 거래처가 늘면 여기에 적는다.
 *
 * 왜 이렇게 하는가: 엑셀에서 행을 **직접 끼워 넣으면** 아래 칸이 전부 한 줄씩 밀린다.
 * 우리는 「엑셀 칸 ↔ DSD 자리」를 주소(C9 같은)로 붙들고 있어서, 한 줄만 밀려도 그 표
 * 아래가 통째로 어긋난다. 그래서 **자리는 고정해 두고 빈 줄을 미리 깐다.**
 *
 * 첫 열에 글자를 적으면 ④ 가 본보기 행을 통째로 베껴 `<TR>` 을 하나 짓는다.
 * 비워 두면 아무 일도 없다.
 */
export interface SpareRow {
  /** 베낄 본보기 `<TR>` 의 원본 범위 */ from: [number, number];
  /** 첫 열 엑셀 주소 — 여기에 글자가 있어야 행을 짓는다 */ labelAt: string;
  /** 이 표의 몇 번째 여분인가 — 차례대로 붙여야 순서가 맞는다 */ order: number;
  /** 이 시트에서 몇 번째 표인가 — 표를 통째로 뺄 때 같이 뺀다 */ table?: number;
  /** 본보기 칸마다 어디를 무엇으로 바꿀지 */
  cells: {
    /** 본보기 칸 글자의 원본 범위 */ start: number; end: number;
    /** 엑셀 주소 */ at: string;
    isNum?: boolean; factor?: number; srcAt?: string;
  }[];
}

/**
 * **없앨 수 있는 행** — 첫 열을 지우면 그 행이 사라진다.
 *
 * 첫 열(구분·거래처명)은 이월해도 비우지 않는다. 그래서 거기가 비어 있다는 것은
 * **사람이 일부러 지웠다**는 뜻이고, 「올해는 이 줄이 없다」로 읽는다. 덜 채운 것과
 * 헷갈리지 않는 유일한 신호다.
 */
export interface DropRow {
  /** 없앨 `<TR>` 의 원본 범위 */ at: [number, number];
  /** 첫 열 엑셀 주소 */ labelAt: string;
  /** 원본의 첫 열 글자 — 보고할 때 쓴다 */ origLabel: string;
  /** 이 시트에서 몇 번째 표인가 — 한 표의 몸통 줄이 다 지워지는지 볼 때 */ table?: number;
  /** 그 표의 몸통 줄 수(머리 제외) — 지울 줄이 이만큼이면 지우지 않는다(빈 표는 DART 편집기가 못 연다) */ body?: number;
}

/** **여분 문단 칸** — 표 바로 아래. 글이 있으면 ④ 가 그 표의 `</TABLE>` 뒤에 `<P>` 로 넣는다. */
export interface ParaSpare {
  /** 엑셀 주소(C열) */ at: string;
  /** 표 안의 아무 `<TR>` 원본 범위 — 둘러싼 `<TABLE>` 을 찾는 열쇠 */ tr: [number, number];
  /** 몇 번째 여분 문단인가 — 차례대로 넣는다 */ order: number;
  /** 이 시트에서 몇 번째 표인가 — 표를 통째로 빼면 같이 버린다 */ table: number;
}

/**
 * **표 바로 아래 빈 줄** — 여분 문단 칸 없이 뜬 엑셀(v3.167.0 전)에서도 각주를 적을 자리.
 *
 * 다음 문단 앞 한 줄 띄운 자리, 시트 끝 표면 그 아래 두 줄. 자리표(A열)가 없는 줄이라 적어도 줄 자리가
 * 밀리지 않는다. 위에서부터 이어진 칸만 읽는다(넵튠 v23 31. 영업비용 각주, 2026-12-22).
 */
export interface TableTail {
  /** 이 시트에서 몇 번째 표인가 */ table: number;
  /** 첫 줄·끝 줄(엑셀 행) */ from: number; until: number;
  /** 표 안의 아무 `<TR>` 원본 범위 */ tr: [number, number];
}

/**
 * **통째로 뺄 수 있는 표** — 단위 줄(없으면 머리 첫 칸)과 몸통 줄 첫 열을 모두 비우면 ④ 가 표를 뺀다.
 *
 * 해당 없는 주석 단락(넵튠 2.15 계정재분류)을 빼려는 자리다. 몸통 첫 열만 비우면 빈 표가 되므로
 * (DART 편집기가 못 연다) 「표째 뺀다」는 표시로 단위 줄까지 비우게 한다(2026-12-22).
 */
export interface WholeTable {
  /** 이 시트에서 몇 번째 표인가 */ table: number;
  /** 표 안의 아무 `<TR>` 원본 범위 — 둘러싼 `<TABLE>` 을 찾는 열쇠 */ tr: [number, number];
  /** 바로 앞 단위 줄 표의 `<TR>` — 같이 뺀다 */ unitTr?: [number, number];
  /** 비어 있어야 하는 표시 칸(단위 칸, 없으면 머리 첫 칸) */ signal: string[];
  /** 비어 있어야 하는 몸통 줄 첫 열 */ labels: string[];
  /** 보고할 이름 */ name: string;
}

/**
 * 표 한 장이 엑셀 어디에 어떻게 앉았는가.
 *
 * 배치를 만든 쪽만 아는 것들이다 — 어느 행이 머리고, 어느 행이 합계며, 어느 열이 숫자인지.
 * 검증할 때 이걸 다시 알아내려 들면 배치 규칙을 두 번 쓰게 되고 둘이 어긋난다.
 */
export interface TablePlan {
  /** 표 머리 행(엑셀 행 번호) */ headRows: number[];
  /** 자료 행 */ bodyRows: number[];
  /** 합계 행 — 없으면 null */ totalRow: number | null;
  /** 합계에 들어갈 항목 행 */ itemRows: number[];
  /** 숫자 열(엑셀 열 번호) */ numCols: number[];
  /** 「원 단위 (입력)」 블록의 첫 열 — 없으면 null */ srcBase: number | null;
  /** 「단수차이」 첫 열 — 없으면 null */ diffCol: number | null;
  /** 천원 표면 1000. 원 표면 null */ factor: number | null;
  /** 이 표에 매긴 표시 단위 */ unit?: string;
  /** 표지판 표인가 */ isUnitMark?: boolean;
  /** 이월해 넣은 값 — 「E9」 → 「150,000,000」. 사람이 고쳤는지 볼 때 쓴다. */
  carried: Map<string, string>;
}

/** 표 안의 「32,000」·「(57,670)」·「50%」를 어떻게 넣을지. 퍼센트·단위는 글자 그대로 둔다. */
export function asNumber(text: string): number | undefined {
  const s = (text ?? '').trim();
  if (!s || !/^[(]?-?[\d,]+(\.\d+)?[)]?$/.test(s)) return undefined;
  const neg = s.startsWith('(');
  const v = Number(s.replace(/[(),]/g, ''));
  if (!Number.isFinite(v)) return undefined;
  return neg ? -v : v;
}

/**
 * 「-」 한 글자 — 재무제표에서 **0** 을 뜻한다.
 *
 * 붙임표는 여러 모양으로 쓰인다(-, –, —, 전각 －). 숫자 사이에 낀 「1-2」 같은 것은 아니다.
 */
export function isDash(text: string): boolean {
  const s = (text ?? '').trim();
  return s.length > 0 && /^[-‐‑–—―－\s]+$/.test(s) && /[-‐‑–—―－]/.test(s);
}

/**
 * 엑셀 시트 이름으로 쓸 수 있게 다듬는다.
 * 31자 넘으면 자르고, 엑셀이 금지하는 글자(: \ / ? * [ ])는 뺀다. 겹치면 뒤에 번호를 붙인다.
 */
export function sheetName(title: string, used: Set<string>): string {
  let base = (title ?? '').replace(/[:\\/?*[\]]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!base) base = '주석';
  base = base.slice(0, 31);
  let name = base;
  let n = 2;
  while (used.has(name)) {
    const tail = `(${n})`;
    name = base.slice(0, 31 - tail.length) + tail;
    n += 1;
  }
  used.add(name);
  return name;
}

/** 자리표 — 「슬롯번호」 또는 문단이 여럿인 칸은 「슬롯번호#몇번째」. */
export function addrOf(slot: number, part?: number): string {
  return part == null ? String(slot) : `${slot}#${part}`;
}

/** 자리표를 도로 읽는다. 못 읽으면 null. */
export function parseAddr(s: unknown): { slot: number; part: number | null } | null {
  const m = /^(\d+)(?:#(\d+))?$/.exec(String(s ?? '').trim());
  if (!m) return null;
  return { slot: Number(m[1]), part: m[2] == null ? null : Number(m[2]) };
}

/**
 * 주석 하나를 시트 배치로.
 *
 * 문단은 붙여서 한 줄씩 놓고, **표 앞에는 빈 줄을 한 줄** 둔다 — 정산표가 그렇게 돼 있다.
 */
/**
 * 다음 해로 **이월**할 때 쓰는 설정.
 *
 * 감사조서의 관행 그대로다 — 당기 칸의 값을 전기로 밀고, 당기 칸은 **비워서 노랗게** 둔다.
 * 「채워 넣어라」는 표시다. 대부분의 주석은 재무제표에서 링크로 끌어오므로, 어디를 채워야
 * 하는지가 눈에 보여야 한다(사용자 설계 2026-09-13).
 */
export interface LayoutOptions {
  /** 참이면 이월한다. 새 사업연도 시트를 만들 때 쓴다. */ roll?: boolean;
  /**
   * 표마다 깔아 둘 **여분 행** 수. 0 이면 깔지 않는다.
   *
   * 거래처가 해마다 늘고 준다. 늘어난 만큼 적을 자리가 없으면 사람이 엑셀에서 행을 끼워
   * 넣게 되고, 그러면 아래 자리가 전부 밀려 되돌릴 수 없게 된다. 미리 깔아 두는 편이 낫다.
   */
  spare?: number;
  /**
   * **여분 문단** — 표마다 바로 아래에 깔 빈 문단 칸 수. 글을 적으면 ④ 가 표 바로 뒤에 `<P>` 를 넣는다
   * (각주 「(*) …」 자리, 넵튠 31. 영업비용 2026-12-22). 판 3 부터 깐다.
   */
  paraSpare?: number;
  /**
   * **배치 판** — 그때 뜬 엑셀을 ③④ 가 읽을 때만 바꾼다(notePick.fitSpare 가 알아서 고른다). 기본 3(지금).
   *  1 = v3.160.6 까지: 줄 넣기·없애기는 합계가 꼭 하나인 표에서만, 천원 표의 주식수 열도 ÷1000.
   *  2 = v3.161.1: 붙임표뿐인 줄도 여분 줄의 본보기로 썼다(넵튠 2. 글머리 표).
   * 판은 **줄 자리**(여분 줄)와 원 단위 칸만 가른다 — 첫 열을 비우지 않는 것·지울 줄 고르기처럼 자리가 안 바뀌는 고침은 모든 판에 쓴다.
   *  3 = 지금.
   */
  rules?: LayoutRules;
  /**
   * **같은 해 반기 보고서를 틀로** — 그 해(사업연도). roll 과 함께 켠다(dsdHalf 의 규칙).
   * 당기 칸은 비우고 전기로 밀지 않는다. 전기말 칸은 그대로, 전반기 칸은 비운다. 머리·서술의 반기 말을 기말 말로 바꾼다.
   */
  half?: number | null;
  /**
   * **다른 회사 보고서를 틀로**(dsdBorrow) — 초도 외감. roll 과 함께 켠다. 금액은 당기·전기 모두 비우고(다른 회사 숫자),
   * 회사 이름·기수·연도(기수·날짜뿐인 칸)를 이 건에 맞춘다. half 보다 앞선다.
   */
  borrow?: BorrowOpts | null;
  /**
   * **올해 사전작성본을 틀로** — roll 을 끄고 켠다. 글자·숫자를 그대로 옮기고(기수·연도도 그대로) **빈 칸만 노랗게** 둔다.
   * 다른 회사 틀로 만든 사전작성 DSD 를 편집기에서 고쳐(대표이사·주소·회사 개요) 다시 틀로 쓸 때(태양빛 2026-11-29 사용자 B안).
   */
  keep?: boolean;
}

/** 「D4」·「D4:E4」 — 행을 by 만큼 민다. */
export function shiftRef(ref: string, by: number): string {
  return ref.replace(/([A-Z]+)(\d+)/g, (_m, c: string, r: string) => `${c}${Number(r) + by}`);
}

/**
 * 우리가 지은 수식 안의 주소를 민다 — 「SUM(D9:D12)」·「IF(H9="","",ROUND(H9/1000,0))」.
 * 같은 시트 안의 A1 참조뿐이다(다른 시트 참조는 대사표에만 있고 대사표는 밀지 않는다).
 */
export function shiftFormula(f: string, by: number): string {
  return f.replace(
    /(^|[^A-Za-z0-9_$'])([A-Z]{1,3})(\d+)(?![0-9A-Za-z_(])/g,
    (_m, pre: string, c: string, r: string) => `${pre}${c}${Number(r) + by}`,
  );
}

/**
 * 배치 하나를 **아래로 민다** — 종단형(한 시트에 주석을 세로로)에 쓴다.
 *
 * 행이 든 자리를 빠짐없이 민다: 칸·병합·수식·표 구조·되돌릴 자리·여분 행·없앨 행·이월값.
 * 하나라도 빠지면 ③ 이 엉뚱한 줄을 보고 ④ 가 엉뚱한 줄을 되돌린다. 열은 건드리지 않는다.
 */
export function shiftPlan(plan: SheetPlan, by: number, name = plan.name): SheetPlan {
  if (by === 0 && name === plan.name) return plan;
  const sh = (s: string) => shiftRef(s, by);
  return {
    ...plan,
    name,
    cells: plan.cells.map((c) => ({
      ...c, row: c.row + by, ...(c.formula != null ? { formula: shiftFormula(c.formula, by) } : {}),
    })),
    merges: plan.merges?.map(sh),
    lastRow: plan.lastRow + by,
    tables: plan.tables?.map((t) => ({
      ...t,
      headRows: t.headRows.map((r) => r + by),
      bodyRows: t.bodyRows.map((r) => r + by),
      totalRow: t.totalRow == null ? null : t.totalRow + by,
      itemRows: t.itemRows.map((r) => r + by),
      carried: new Map([...t.carried].map(([k, v]) => [sh(k), v])),
    })),
    back: plan.back?.map((b) => ({ ...b, at: sh(b.at), ...(b.srcAt ? { srcAt: sh(b.srcAt) } : {}) })),
    spares: plan.spares?.map((s) => ({
      ...s, labelAt: sh(s.labelAt),
      cells: s.cells.map((c) => ({ ...c, at: sh(c.at), ...(c.srcAt ? { srcAt: sh(c.srcAt) } : {}) })),
    })),
    drops: plan.drops?.map((d) => ({ ...d, labelAt: sh(d.labelAt) })),
    wholes: plan.wholes?.map((w) => ({ ...w, signal: w.signal.map(sh), labels: w.labels.map(sh) })),
    paraSpares: plan.paraSpares?.map((x) => ({ ...x, at: sh(x.at) })),
    tails: plan.tails?.map((t) => ({ ...t, from: t.from + by, until: t.until + by })),
  };
}

/** 주석 목록 시트의 이름. 주석 시트의 「◀ 주석목록」이 여기로 간다. */
export const INDEX_SHEET = '주석목록(생성)';

/**
 * 주석 시트 맨 위의 **「◀ 주석목록」** — 누르면 목록 시트로 돌아간다.
 *
 * 1행 B열에 둔다. 배치는 2행부터 시작하고 ③ 검증·④ 되돌리기가 보는 자리도 2행부터라
 * 어디와도 겹치지 않는다(사용자 요청 2026-09-14).
 */
export function backLinkCell(): SheetCell {
  return { row: 1, col: 2, text: '◀ 주석목록', kind: 'link', link: INDEX_SHEET };
}

export function layoutNote(note: NoteBlocks, name: string, opts: LayoutOptions = {}): SheetPlan {
  const cells: SheetCell[] = [
    backLinkCell(),
    { row: 2, col: 2, text: '주석명', kind: 'label' },
    { row: 2, col: 3, text: `${note.no}. ${note.title}`, kind: 'title' },
  ];
  const merges: string[] = [];
  const tables: TablePlan[] = [];
  const back: BackRef[] = [];
  const spares: SpareRow[] = [];
  const drops: DropRow[] = [];
  // 「<전기>」 표는 같은 주석의 앞선 「<당기>」 표에서 값을 받아 온다 — 행 모양이 같을 때만.
  const bw = opts.roll === true && opts.borrow ? opts.borrow : null;
  const half = opts.roll === true && opts.half != null && !bw ? opts.half : null;
  /** 반기 틀이면 반기 말을 기말 말로, 다른 회사 틀이면 이름·기수·연도를 — 아니면 그대로 */
  const hx = (t: string) => (bw ? borrowText(t, bw) : half != null ? halfAll(t, half) : t);
  const prevOf = opts.roll === true && half == null && !bw ? pairCurrentTables(note) : new Map<Block, Map<number, string>[]>();
  let r = 3;
  let prevWasTable = false;
  const wholes: WholeTable[] = [];
  const paraSpares: ParaSpare[] = [];
  const tails: TableTail[] = [];
  /** 직전 표의 아래 빈 줄 — 다음 덩이가 어디서 시작하는지 보고 끝 줄을 정한다 */
  let tail: Omit<TableTail, 'until'> | null = null;
  const closeTail = (next: number) => { if (tail && next - 1 >= tail.from) tails.push({ ...tail, until: next - 1 }); tail = null; };
  /** 바로 앞이 단위 줄 표였으면 그 칸과 자리 */
  let pendingUnit: { at: string; tr: [number, number] } | null = null;

  for (const b of note.blocks) {
    if (b.kind === 'para') {
      pendingUnit = null;
      if (prevWasTable) r += 1;                       // 표 뒤에는 한 줄 띄운다
      closeTail(r);
      // 자리표는 **원문 `<P>` 안의 몇 번째 문단인가**를 가리킨다. 제목이 붙어 있던 문단이면
      // 그 자리를 그대로 쓰고(되돌릴 때 제목을 앞에 도로 붙인다), 아니면 다음 문단부터다.
      const many = b.from > 0 || b.parts.length > 1 || b.lead != null;
      b.parts.forEach((p, i) => {
        cells.push({ row: r, col: 1, text: addrOf(b.slot, many ? b.from + i : undefined) });
        cells.push({ row: r, col: 3, text: hx(p), kind: 'para' });
        back.push({
          at: `${colName(3)}${r}`, slot: b.slot, part: b.from + i, orig: p,
          lead: i === 0 && b.leadShare ? (b.leadRaw ?? b.lead) : undefined,
        });
        r += 1;
      });
      prevWasTable = false;
      continue;
    }

    // ── 표 ────────────────────────────────────────────────────────
    // **표지판은 이월하지 않는다.** 「(단위: 원)」·「<당기>」는 자료가 아니라 안내판이다.
    // 이것도 「전기 열이 없는 표」라서 통째로 비우는 규칙에 걸려 단위 글자가 지워지고
    // 노랗게 칠해졌다 — 명진 15. 부가가치계산(2026-09-13 지적).
    const roll = opts.roll === true && !b.isUnitMark && !(half != null && b.markText);
    r += 1;                                          // 표 앞에 빈 줄
    const blankRow = r - 1;
    const width = Math.max(gridWidth(b.rows), 1);
    const isHeadRow = b.rows.map((line) => line.length > 0 && line.every((c) => c.tag === 'TH'));
    // **TD 로 적힌 머리글**(판 4) — 맨 윗줄이 THEAD·TH 없이 글자만인 표(넵튠 18. 리스 「구 분 / 전기말 / 리스 해지
    // / 상각 / 당기말」). 숫자 줄로 보아 원 단위 노란 칸이 생기고 머리 글자가 ROUND 수식에 덮였다(2026-12-22).
    // 글자 칸이 둘 이상이고, 숫자·붙임표가 하나도 없고, 아래에 숫자 줄이 있을 때만 — 「사용권자산」 같은 한 칸 구분 줄은 아니다.
    if ((opts.rules ?? 4) >= 4 && b.rows.length >= 2 && !isHeadRow.some(Boolean)) {
      const textOnly = (line: typeof b.rows[number]) =>
        line.filter((c) => c.text.trim()).length >= 2
        && line.every((c) => !c.text.trim() || (asNumber(c.text) == null && !isDash(c.text)));
      const numBelow = b.rows.slice(1).some((line) => line.some((c) => asNumber(c.text) != null));
      if (textOnly(b.rows[0]) && numBelow) {
        isHeadRow[0] = true;
        // 「구분」이 ROWSPAN 으로 내려간 두 줄 머리(「할인율 변동」 / 「1%p 증가 · 1%p 감소」) — 그 아래 줄들도 머리.
        const down = Math.max(...b.rows[0].map((c) => c.rowspan || 1));
        for (let i = 1; i < down && i < b.rows.length; i += 1) {
          const line = b.rows[i];
          if (line.some((c) => c.text.trim()) && line.every((c) => !c.text.trim() || (asNumber(c.text) == null && !isDash(c.text)))) isHeadRow[i] = true;
          else break;
        }
      }
    }

    // 값은 **격자 열 번호**로 다룬다. 칸 순서로 다루면 COLSPAN 이 있는 표에서 옆으로 샌다.
    const orig = b.rows.map((line) => new Map(line.map((c) => [c.col, c.text])));

    // 어느 열이 숫자 열인가 — 그 열의 「-」는 0 으로 넣어야 합계가 잡힌다.
    //
    // **전부 「-」인 열도 숫자 열이다.** 명진 6. 유형자산의 취득·처분·대체가 그랬다 —
    // 작년에 움직임이 없어 전부 붙임표였는데, 숫자 열이 아니라고 보아 이월할 때
    // 비우지도 노랗게 칠하지도 않았다(2026-09-13 지적).
    const numericCol: number[] = [];
    const dashOnly = new Map<number, boolean>();
    b.rows.forEach((line, i) => {
      if (isHeadRow[i]) return;
      for (const c of line) {
        if (asNumber(c.text) != null) {
          if (!numericCol.includes(c.col)) numericCol.push(c.col);
          dashOnly.set(c.col, false);
        } else if (isDash(c.text)) {
          if (!dashOnly.has(c.col)) dashOnly.set(c.col, true);
        } else if (c.text.trim()) {
          dashOnly.set(c.col, false);
        }
      }
    });
    // 단, **첫 열(이름 열)의 「-」는 글머리**다 — 「- 특정 금융자산과 …」 같은 2열 글머리 표. 숫자 열로 보면
    // 이월할 때 비워져, ④ 가 「첫 열을 지웠다」로 읽고 줄을 다 지워 빈 표가 된다(넵튠 2., 2026-12-22).
    for (const [col, only] of dashOnly) if (only && col !== 0 && !numericCol.includes(col)) numericCol.push(col);
    numericCol.sort((a, x) => a - x);

    // **소수가 든 열은 천원 환산에서 뺀다.** 환율·배수·비율이 그렇다 — 원으로 부풀렸다가
    // 천원으로 되돌리면 1,422.22 가 1,422 로 깎인다(넵튠·알티스트 — 2026-09-13).
    const hasFrac = new Set<number>();
    b.rows.forEach((line, i) => {
      if (isHeadRow[i]) return;
      for (const c of line) {
        const n = asNumber(c.text);
        if (n != null && !Number.isInteger(n)) hasFrac.add(c.col);
      }
    });
    // **주식수·지분율 열도 뺀다.** 천원 표에 섞여 있어도 원이 아니다 — 1,093,237주를
    // ROUND(원/1000) 하면 1,093 이 된다(넵튠 14. 종속기업·25. 자본금 변동표, 2026-12-22).
    const shareCols = new Set<number>();
    b.rows.forEach((line, i) => {
      if (!isHeadRow[i]) return;
      for (const c of line) {
        if ((opts.rules ?? 4) === 1 || !isShareLabel(c.text)) continue;
        for (let k = 0; k < c.colspan; k += 1) shareCols.add(c.col + k);
      }
    });
    const srcCols = numericCol.filter((c) => !hasFrac.has(c) && !shareCols.has(c));
    // 행으로 놓인 주식수(「발행주식수」 줄)도 원 단위 칸을 두지 않는다 — 표시 칸에 바로 적는다.
    const shareRow = b.rows.map((line, i) => (opts.rules ?? 4) !== 1 && !isHeadRow[i] && isShareLabel(line[0]?.text ?? ''));

    // ── 이월: 당기 열과 전기 열을 격자에서 찾아 짝짓는다 ──────────────
    // 머리가 두 줄인 표(「당기」가 COLSPAN 으로 두 열을 덮고 그 아래 장부가액·공시지가)도
    // COLSPAN 을 펼쳐 두었으므로 덮는 열이 그대로 나온다.
    const curCols: number[] = [];
    const priCols: number[] = [];
    /** 반기 틀 — 열마다 당기 · 전반기(흐름) · 전기말(잔액) */
    const hk = new Map<number, 'cur' | 'flow' | 'end'>();
    b.rows.forEach((line, i) => {
      if (!isHeadRow[i]) return;
      for (const c of line) {
        if (half != null) {
          const k = halfHead(c.text);
          if (!k) continue;
          for (let j = 0; j < c.colspan; j += 1) { hk.set(c.col + j, k); (k === 'cur' ? curCols : priCols).push(c.col + j); }
          continue;
        }
        const p = periodOfHead(c.text);
        if (!p) continue;
        for (let k = 0; k < c.colspan; k += 1) (p === '당기' ? curCols : priCols).push(c.col + k);
      }
    });
    curCols.sort((a, x) => a - x);
    priCols.sort((a, x) => a - x);
    const pairs: [number, number][] = curCols.length === priCols.length && curCols.length > 0
      ? curCols.map((c, i) => [c, priCols[i]] as [number, number]) : [];
    // **당기 자료는 모두 비운다.** 전기로 이름 붙은 열만 남긴다(거기에 작년 당기 값이 내려온다).
    // 이자율·지분율·금액처럼 이름에 「당기」가 안 붙은 열도 결국 올해 값이라 채워 넣어야 한다 —
    // 명진 9. 차입금의 이자율이 작년 값 그대로 남아 있었다(2026-09-13 지적).
    // 반기 틀은 **전기말(잔액) 열만** 남긴다 — 전반기(흐름) 열은 기말에 1년 치로 다시 채운다.
    // 다른 회사 틀은 전기 열도 남기지 않는다 — 다른 회사 숫자다.
    const priSet = new Set(bw ? [] : half != null ? priCols.filter((c) => hk.get(c) === 'end') : priCols);
    // 머리에 「당기」가 **들어 있기만 해도** 올해 값이다 — 「당기말 현재 연이자율(%)」이 그렇다.
    // 짝을 지을 때는 딱 맞는 이름만 썼지만(안전), **비울 때는 느슨하게 본다.**
    // 알티스트 9. 차입금의 이자율이 글자라서 안 비워졌었다(2026-09-13 지적).
    const looseCur = new Set<number>();
    b.rows.forEach((line, i) => {
      if (!isHeadRow[i]) return;
      for (const c of line) {
        const t = c.text.replace(/\s/g, '');
        if (!/당기|당분기|당반기/.test(t) || /전기|전분기|전반기/.test(t)) continue;
        for (let k = 0; k < c.colspan; k += 1) looseCur.add(c.col + k);
      }
    });
    // 첫 열은 비우지 않는다 — 비어 있으면 ④ 가 「사람이 지웠다」로 읽어 줄을 없앤다.
    const blankCols = new Set<number>(
      roll
        ? [...new Set([...numericCol, ...looseCur])].filter((c) => !priSet.has(c) && c !== 0)
        : [],
    );
    // **전기 열이 하나도 없는 표는 통째로 올해 자료다.** 담보제공·보증 내역이 그렇다 —
    // 제공받은자·내용·성격까지 해마다 새로 적는다. 첫 열(구분)만 남기고 비운다.
    // 정책 주석은 빼 둔다 — 내용연수처럼 해마다 안 바뀌는 것이 들어 있다(2026-09-13 지적).
    // 반기 틀에서는 표지판이 가른다 — 「<전기말>」 표는 잔액이라 그대로, 「<전반기>」 표는 숫자만 비운다.
    const tp = half != null ? halfHead(b.periodText ?? '') : null;
    if (roll && half != null && tp === 'end') blankCols.clear();
    else if (roll && half != null && tp === 'flow') { /* 숫자 열만 — 위에서 이미 골랐다 */ }
    else if (roll && priCols.length === 0 && !isPolicyNote(note.title)) {
      for (let c = 1; c < width; c += 1) blankCols.add(c);
    }
    /** 비운 칸의 열쇠 — 어느 열(반기 값)로 정산표 줄을 찾고, 어느 정산표 열을 가리킬지(noteWtbLink.linkHalfToWtb) */
    const keyOf = (gc: number, excelOf: (g: number) => number | null): SheetCell['key'] | undefined => {
      if (half == null) return undefined;
      const i = curCols.indexOf(gc);
      if (i >= 0 && curCols.length === priCols.length) {
        const pc = priCols[i]; const at = excelOf(pc);
        return at == null ? undefined : { col: at, flow: hk.get(pc) === 'flow', to: 'cur' };
      }
      if (hk.get(gc) === 'flow' || tp === 'flow') {
        const at = excelOf(gc);
        return at == null ? undefined : { col: at, flow: true, to: 'prev' };
      }
      return undefined;
    };
    // 전기 표(「<전기>」 표지판)는 같은 주석의 당기 표에서 값을 받아 온다.
    const fromCurrent = roll ? prevOf.get(b) : undefined;
    const grid = !roll || half != null || bw ? orig
      : fromCurrent ?? rollGrid(orig, pairs, false, []);
    if (fromCurrent) blankCols.clear();

    const factor = b.isUnitMark ? null : unitFactor(b.unit);
    const dual = factor != null && srcCols.length > 0;
    const srcBase = 3 + width + 1;                   // 표 오른쪽에 한 칸 띄운다
    const diffCol = srcBase + srcCols.length + 1;

    // 합계 행 — 하나뿐이고 위에 항목이 둘 이상일 때만 SUM 으로 묶는다.
    const bodyIdx = b.rows.map((_, i) => i).filter((i) => !isHeadRow[i]);
    const totalIdx = bodyIdx.filter((i) => isTotalLabel(b.rows[i][0]?.text ?? ''));
    const sumAt = totalIdx.length === 1 ? totalIdx[0] : -1;
    const items = sumAt >= 0 ? bodyIdx.filter((i) => i < sumAt) : [];
    const canSum = items.length >= 2;

    // ── 여분 행 ────────────────────────────────────────────────
    // **본보기는 마지막 항목 행**이다 — 합계 바로 위. 그 행을 통째로 베껴 붙이므로 칸 수도
    // 병합도 그대로 따라온다. 표지판(「(단위: 천원)」)과 한 줄짜리 표에는 깔지 않는다.
    //
    // 합계가 하나가 아닌 표도 깐다(넵튠 24. 이연법인세·38. 특수관계자, 2026-12-22).
    //   · 「소계」가 여럿이면 소계마다 구간을 나눠 **각 소계 바로 위**에 — 본보기는 그 구간의 마지막 항목 행.
    //   · 합계가 없으면 마지막 항목 행 뒤에.
    //   · 마지막 소계 뒤의 꼬리(「차감후 …」)에는 깔지 않는다.
    // **위아래로 합친 칸(ROWSPAN)에 걸린 행은 본보기로도, 지울 행으로도 쓰지 않는다** — 칸 수가 어긋나
    // DART 편집기가 문서를 못 연다(2026-10-06 제이 N09·N18).
    const spanned = new Set<number>();
    b.rows.forEach((row, ri) => row.forEach((c) => {
      if ((c.rowspan ?? 1) > 1) for (let k = ri; k < ri + c.rowspan; k++) spanned.add(k);
    }));
    const sections: { items: number[]; total: number | null }[] = [];
    {
      let run: number[] = [];
      for (const i of bodyIdx) {
        if (totalIdx.includes(i)) { sections.push({ items: run, total: i }); run = []; } else run.push(i);
      }
      if (run.length) sections.push({ items: run, total: null });
    }
    const withNum = (i: number) => b.rows[i].some((c) => asNumber(c.text) != null || isDash(c.text));
    // 붙임표 말고 **실제 숫자**가 있는 줄 — 합계가 하나가 아닌 표에서 지울 줄·본보기를 고를 때(넵튠 2. 글머리 표).
    const withRealNum = (i: number) => b.rows[i].slice(1).some((c) => asNumber(c.text) != null);
    const models: number[] = [];
    if ((opts.rules ?? 4) === 1) {
      const m = items.length ? items[items.length - 1] : (bodyIdx.length >= 2 ? bodyIdx[bodyIdx.length - 1] : -1);
      if (m >= 0) models.push(m);
    } else if (sumAt >= 0) {
      if (items.length) models.push(items[items.length - 1]);
      else if (bodyIdx.length >= 2) models.push(bodyIdx[bodyIdx.length - 1]);
    } else if (totalIdx.length === 0) {
      if (bodyIdx.length >= 2 && ((opts.rules ?? 4) < 3 || withRealNum(bodyIdx[bodyIdx.length - 1]))) models.push(bodyIdx[bodyIdx.length - 1]);
    } else {
      for (const sec of sections) {
        if (sec.total == null || !sec.items.length) continue;
        const m = sec.items[sec.items.length - 1];
        if ((opts.rules ?? 4) === 2 ? withNum(m) : withRealNum(m)) models.push(m);
      }
    }
    const modelOk = models.filter((m) => b.rowAt?.[m] && ((opts.rules ?? 4) === 1 || !spanned.has(m)));
    const spareN = !b.isUnitMark && modelOk.length && (opts.spare ?? 0) > 0 ? Math.floor(opts.spare!) : 0;
    // 본보기 **뒤**에 깔린다. 그 아래 행은 그만큼 밀린다.
    const rowNo = b.rows.map((_, i) => r + i + spareN * modelOk.filter((m) => m < i).length);

    const carried = new Map<string, string>();
    if (dual) cells.push({ row: blankRow, col: srcBase, text: '원 단위 (입력)', kind: 'label' });

    b.rows.forEach((line, i) => {
      const head = isHeadRow[i];
      // 한 칸에 `<P>` 가 여럿이면 자리표도 여럿이다 — 되돌릴 때 다 찾아가야 한다.
      cells.push({
        row: rowNo[i], col: 1,
        text: line.map((c) => [c.slot, ...(c.extra ?? [])].map((x) => addrOf(x)).join('+')).join(' '),
      });

      for (const c of line) {
        const at = 3 + c.col;
        // 머리행이라도 **날짜가 든 칸은 이월한다** — 「처분예정일: 2026년 3월 31일」은 내년에
        // 전기 칸으로 내려가야 하고 당기 칸은 새로 적어야 한다(2026-09-13 지적).
        const dated = head && /\d{4}\s*년|\d{4}-\d{2}-\d{2}/.test(c.text);
        const rolls = !head || dated;
        // 기수를 올리는 것도 **이월할 때만** 한다 — 그대로 옮길 때는 「제12(당) 기」 그대로다.
        const val = hx(rolls ? (grid[i].get(c.col) ?? '') : (roll && half == null && !bw ? bumpTerm(c.text) : c.text));
        // 올해 사전작성본을 틀로(keep) — 밀지 않고 그대로 옮기되, **빈 칸은 채울 자리로 노랗게**(첫 열·머리·표지판 제외).
        const keepEmpty = opts.keep === true && opts.roll !== true && !head && c.col > 0 && !b.isUnitMark && !val.trim();
        const blank = keepEmpty || (rolls && (blankCols.has(c.col) || (dated && curCols.includes(c.col))));
        // 「-」는 재무제표에서 0 이다. 숫자 0 으로 넣고 화면에는 숫자꼴이 「-」로 보여 준다.
        const num = blank ? undefined
          : (!head && numericCol.includes(c.col) && isDash(val) ? 0 : asNumber(val));
        const cell: SheetCell = {
          row: rowNo[i], col: at, text: blank ? '' : val, num,
          kind: blank ? 'input' : head ? 'head' : num != null ? 'num' : 'text',
        };
        if (blank && !head) { const k = keyOf(c.col, (g) => 3 + g); if (k) cell.key = k; }
        if (!head && dual && !shareRow[i] && srcCols.includes(c.col) && (num != null || blank)) {
          const k = srcCols.indexOf(c.col);
          const src = `${colName(srcBase + k)}${rowNo[i]}`;
          // 여분 행도 합계에 든다 — 새 거래처를 적으면 합계가 저절로 따라와야 한다.
          const rng = `${colName(at)}${rowNo[items[0]]}:${colName(at)}${rowNo[items[items.length - 1]] + spareN}`;
          // 합계 행은 **표시값끼리 더한다**(㉮) — 보는 사람이 더해서 맞아야 한다.
          // 원 합계를 반올림한 값(㉯)과의 차이는 옆에 「단수차이」로 따로 보여 준다.
          cell.formula = canSum && i === sumAt
            ? `IF(COUNT(${rng})=0,"",SUM(${rng}))`
            : `IF(${src}="","",ROUND(${src}/${factor},0))`;
          cell.kind = 'num';
          delete cell.num;
        }
        cells.push(cell);
        // 되돌릴 자리 — 머리글도 적는다(해가 바뀌면 「제19(당)기」처럼 고쳐야 한다).
        back.push({
          at: `${colName(at)}${rowNo[i]}`, slot: c.slot, extra: c.extra, orig: c.text,
          factor: cell.formula != null && factor != null ? factor : undefined,
          srcAt: cell.formula != null && factor != null && srcCols.includes(c.col)
            ? `${colName(srcBase + srcCols.indexOf(c.col))}${rowNo[i]}` : undefined,
          isNum: !head && numericCol.includes(c.col),
          ...(head ? { head: true } : {}),
          blanked: blank,
        });
        // 이월해 넣은 값을 적어 둔다 — ③ 에서 사람이 고쳤는지 본다. 전기는 확정된 숫자다.
        // **수식이 걸린 칸은 빼 둔다.** 천원 표의 표시 열은 ROUND 수식이라 값이 없다 —
        // 그 표의 숫자는 오른쪽 「원 단위 (입력)」 칸에 앉는다.
        if (!head && !blank && val.trim() && cell.formula == null) {
          carried.set(`${colName(at)}${rowNo[i]}`, val);
        }
        // 병합 — 원본이 덮은 만큼 엑셀에서도 덮는다. 안 그러면 2단 머리가 어긋나 보인다.
        if (c.colspan > 1 || c.rowspan > 1) {
          merges.push(`${colName(at)}${rowNo[i]}:${colName(at + c.colspan - 1)}${rowNo[i] + c.rowspan - 1}`);
        }
      }

      // ── 오른쪽 원 단위 블록 ────────────────────────────────
      if (!dual) return;
      if (shareRow[i]) return;
      srcCols.forEach((gc, k) => {
        const col = srcBase + k;
        if (head) {
          const hit = line.find((c) => c.col <= gc && gc < c.col + c.colspan);
          cells.push({ row: rowNo[i], col, text: half != null || bw ? hx(hit?.text ?? '') : bumpTerm(hit?.text ?? ''), kind: 'head' });
          return;
        }
        // 합계 행은 비우지 않는다 — 항목만 채우면 합계가 저절로 따라와야 한다.
        if (blankCols.has(gc) && !(canSum && i === sumAt)) {
          const key = keyOf(gc, (g) => (srcCols.includes(g) ? srcBase + srcCols.indexOf(g) : null));
          cells.push({ row: rowNo[i], col, text: '', kind: 'input', ...(key ? { key } : {}) });
          return;
        }
        if (canSum && i === sumAt) {
          cells.push({
            row: rowNo[i], col, text: '', kind: 'num',
            formula: `SUM(${colName(col)}${rowNo[items[0]]}:${colName(col)}${rowNo[items[items.length - 1]] + spareN})`,
          });
          return;
        }
        const raw = grid[i].get(gc) ?? '';
        const num = asNumber(raw) ?? (isDash(raw) ? 0 : undefined);
        if (num == null) return;
        cells.push({ row: rowNo[i], col, text: '', num: num * factor, kind: 'num' });
        carried.set(`${colName(col)}${rowNo[i]}`, String(num * factor));
      });
    });

    // ── 단수차이 — 원 합계를 반올림한 값(㉯)과 표시 합계(㉮)의 차이 ──
    if (dual && canSum) {
      const headRow = isHeadRow.indexOf(true);
      if (headRow >= 0) cells.push({ row: rowNo[headRow], col: diffCol, text: '단수차이', kind: 'head' });
      srcCols.forEach((gc, k) => {
        // 당기 칸이 비면 표시 칸이 "" 라 뺄셈이 #VALUE! — 어느 쪽이든 비면 비워 둔다(넵튠 89곳, 2026-12-22)
        const src = `${colName(srcBase + k)}${rowNo[sumAt]}`;
        const shown = `${colName(3 + gc)}${rowNo[sumAt]}`;
        cells.push({
          row: rowNo[sumAt], col: diffCol + k, text: '', kind: 'num',
          formula: `IF(OR(${src}="",${shown}=""),"",ROUND(${src}/${factor},0)-${shown})`,
        });
      });
    }

    // ── 여분 행을 깔고, 없앨 수 있는 행을 적어 둔다 ────────────
    for (const modelIdx of spareN ? modelOk : []) {
      const modelAt = b.rowAt![modelIdx]!;
      const spareRow0 = rowNo[modelIdx] + 1;
      const model = b.rows[modelIdx];
      // 본보기 칸의 **원본 글자 범위**를 그대로 들고 간다 — ④ 가 `<TR>` 을 통째로 베낀 뒤
      // 이 자리만 갈아 끼운다. 병합도 속성도 손대지 않으니 모양이 흐트러지지 않는다.
      const modelCells = model.filter((c) => c.at != null);
      for (let k = 0; k < spareN; k += 1) {
        const row = spareRow0 + k;
        const colAt = (gc: number) => `${colName(3 + gc)}${row}`;
        for (const c of model) {
          cells.push({ row, col: 3 + c.col, text: '', kind: 'input' });
          if (c.colspan > 1) {
            merges.push(`${colName(3 + c.col)}${row}:${colName(3 + c.col + c.colspan - 1)}${row}`);
          }
        }
        // 오른쪽 원 단위 블록도 같이 깐다 — 천원 표는 거기에 숫자를 넣는다.
        if (dual) srcCols.forEach((_, j) => cells.push({ row, col: srcBase + j, text: '', kind: 'input' }));
        spares.push({
          from: modelAt,
          labelAt: colAt(model[0]?.col ?? 0),
          order: k,
          table: tables.length,
          cells: modelCells.map((cell) => {
            const isNum = numericCol.includes(cell.col);
            const k2 = dual ? srcCols.indexOf(cell.col) : -1;
            return {
              start: cell.at![0],
              end: cell.at![1],
              at: colAt(cell.col),
              isNum,
              factor: k2 >= 0 && factor != null ? factor : undefined,
              srcAt: k2 >= 0 ? `${colName(srcBase + k2)}${row}` : undefined,
            };
          }),
        });
      }
    }
    // 첫 열을 지우면 없앨 수 있는 행 — 항목 행만. 머리·합계·소계는 지울 수 없다.
    //
    // **숫자가 한 칸도 없는 행은 빼 둔다.** 머리를 `<TH>` 가 아니라 `<TD>` 로 짠 표가 흔한데
    // (린치핀 4. 매도가능증권), 그러면 「구 분 | 지분율 | 당기 | 전기」 줄이 몸통으로 보인다.
    // 거래처 행에는 금액이 있고 머리 행에는 없다 — 그것으로 가른다.
    //
    // 합계가 없거나 소계가 여럿인 표도 지울 수 있다(넵튠 25. 자본금 변동표·24.·38., 2026-12-22) —
    // 예전에는 합계가 꼭 하나일 때만 지워, 첫 열을 지워도 작년 이름이 남고 금액만 빈 줄이 나갔다.
    const dropFrom = sumAt >= 0 || (opts.rules ?? 4) === 1 ? items : bodyIdx.filter((i) => !totalIdx.includes(i));
    if (!b.isUnitMark && dropFrom.length >= 2) {
      const hasNum = numericCol.length > 0;
      for (const i of dropFrom) {
        const at = b.rowAt?.[i];
        const first = b.rows[i][0];
        if (!at || !first) continue;
        // 그 행의 첫 칸이 위 행에 붙어 있으면 b.rows[i][0] 은 금액 칸이다 — 이월하면 비므로 「지웠다」로 오인한다.
        if (first.col !== 0 || spanned.has(i)) continue;
        if (hasNum && !withNum(i)) continue;
        if (sumAt < 0 && !withRealNum(i)) continue;
        drops.push({
          at, labelAt: `${colName(3 + first.col)}${rowNo[i]}`, origLabel: first.text,
          table: tables.length, body: bodyIdx.length,
        });
      }
    }

    // ── 통째로 뺄 수 있는 표 ──────────────────────────────────
    if (b.isUnitMark) {
      const u = b.rows[0]?.[0];
      pendingUnit = u && u.text.trim() && b.rowAt?.[0] ? { at: `${colName(3 + u.col)}${rowNo[0]}`, tr: b.rowAt[0] } : null;
    } else {
      const anyTr = b.rowAt?.find((x) => x != null) ?? null;
      const labelRows = bodyIdx.filter((i) => b.rows[i][0]?.col === 0);
      const headFirst = b.rows.findIndex((line, i) => isHeadRow[i] && line[0]?.col === 0 && line[0].text.trim() !== '');
      const signal = pendingUnit ? [pendingUnit.at] : headFirst >= 0 ? [`${colName(3)}${rowNo[headFirst]}`] : [];
      if (anyTr && labelRows.length && signal.length) {
        wholes.push({
          table: tables.length, tr: anyTr, unitTr: pendingUnit?.tr, signal,
          labels: labelRows.map((i) => `${colName(3)}${rowNo[i]}`),
          name: (headFirst >= 0 ? b.rows[headFirst].map((c) => c.text.trim()).filter(Boolean).slice(0, 3).join(' · ') : b.rows[labelRows[0]][0].text.trim()).slice(0, 40),
        });
      }
      pendingUnit = null;
    }

    tables.push({
      headRows: b.rows.map((_, i) => i).filter((i) => isHeadRow[i]).map((i) => rowNo[i]),
      bodyRows: bodyIdx.map((i) => rowNo[i]),
      totalRow: sumAt >= 0 ? rowNo[sumAt] : null,
      itemRows: items.map((i) => rowNo[i]),
      numCols: (dual ? srcCols : numericCol).map((c) => 3 + c),
      srcBase: dual ? srcBase : null,
      diffCol: dual && canSum ? diffCol : null,
      factor,
      unit: b.unit,
      isUnitMark: b.isUnitMark,
      carried,
    });

    r += b.rows.length + spareN * modelOk.length;
    // ── 여분 문단 — 표 바로 아래(각주 자리) ──────────────────────
    const paraN = !b.isUnitMark && (opts.rules ?? 4) >= 3 ? Math.max(0, Math.floor(opts.paraSpare ?? 0)) : 0;
    const trAny = b.rowAt?.find((x) => x != null) ?? null;
    closeTail(r - b.rows.length - spareN * modelOk.length);
    if (!paraN && trAny && !b.isUnitMark) tail = { table: tables.length - 1, from: r, tr: trAny };
    if (paraN && trAny) {
      for (let k = 0; k < paraN; k += 1) {
        cells.push({ row: r, col: 2, text: '여분 문단', kind: 'label' });
        cells.push({ row: r, col: 3, text: '', kind: 'paraInput' });
        paraSpares.push({ at: `${colName(3)}${r}`, tr: trAny, order: k, table: tables.length - 1 });
        r += 1;
      }
    }
    prevWasTable = true;
  }
  closeTail(r + 2);                                   // 시트 끝 표는 아래 두 줄
  return { name, note: note.title, cells, merges, lastRow: Math.max(2, r - 1), tables, back, spares, drops, wholes, paraSpares, tails };
}

/**
 * 「<전기>」 표에 짝이 되는 「<당기>」 표의 값을 물려준다.
 *
 * 명진 6. 유형자산처럼 같은 표를 「<당기>」와 「<전기>」로 두 벌 두는 주석이 있다. 이월하면
 * **전기 표에는 작년 당기 표의 값**이 들어가야 한다. 행 수와 첫 열 이름이 같을 때만 짝으로 본다 —
 * 모양이 다르면 어느 줄이 어느 줄인지 알 수 없다.
 */
export function pairCurrentTables(note: NoteBlocks): Map<Block, Map<number, string>[]> {
  const out = new Map<Block, Map<number, string>[]>();
  let cur: Block | null = null;
  const key = (b: Block) => (b.kind !== 'table' ? '' : b.rows.map((r) => r[0]?.text.replace(/\s/g, '') ?? '').join('|'));
  for (const b of note.blocks) {
    if (b.kind !== 'table' || b.isUnitMark) continue;
    if (b.period === '당기') { cur = b; continue; }
    if (b.period === '전기' && cur && cur.kind === 'table' && key(cur) === key(b)) {
      out.set(b, cur.rows.map((line) => new Map(line.map((c) => [c.col, c.text]))));
    }
  }
  return out;
}

/**
 * 값을 한 해 민다 — **전기 ← 당기, 당기는 빈칸.**
 *
 * 격자 열 번호로 다룬다. 칸 순서로 다루면 COLSPAN 이 있는 표에서 값이 옆으로 샌다.
 * 머리행은 손대지 않는다 — 「당기말」·「전기말」은 해가 바뀌어도 그대로인 이름이다.
 */
export function rollGrid(
  rows: Map<number, string>[],
  pairs: [number, number][],
  wholeCurrent: boolean,
  curCols: number[],
): Map<number, string>[] {
  return rows.map((line) => {
    const out = new Map(line);
    for (const [cur, pri] of pairs) out.set(pri, line.get(cur) ?? '');
    for (const [cur] of pairs) out.set(cur, '');
    if (!pairs.length) {
      const targets = wholeCurrent ? [...line.keys()] : curCols;
      for (const c of targets) {
        const v = line.get(c) ?? '';
        if (asNumber(v) != null || isDash(v)) out.set(c, '');
      }
    }
    return out;
  });
}

/**
 * 작년 보고서에 없던 주석 — **빈 서식 한 장.**
 *
 * 주석을 새로 넣는 일은 드물지만, ①에서 목록에 더해 두면 ②가 자리를 만들어 주어야 한다.
 * 그래야 「JAYTAX 에서 범위를 정하고 엑셀을 만든다」가 끝까지 성립한다(사용자 확정 2026-09-13).
 *
 * A열 자리표를 비워 둔다 — **원본에 대응할 자리가 없다는 뜻**이다. DSD 를 만들 때
 * 이 시트는 제자리 치환이 아니라 새로 붙이는 쪽으로 간다.
 */
export function layoutNewNote(no: number | null, title: string, name: string): SheetPlan {
  const head = no != null ? `${no}. ${title}` : title;
  const cells: SheetCell[] = [
    backLinkCell(),
    { row: 2, col: 2, text: '주석명', kind: 'label' },
    { row: 2, col: 3, text: head, kind: 'title' },
    { row: 3, col: 2, text: '새 주석', kind: 'label' },
    {
      row: 3, col: 3, kind: 'para',
      text: '작년 보고서에 없던 주석입니다. 노란 칸에 서술을 적고, 표가 필요하면 아래에 만들어 주십시오.',
    },
  ];
  for (let i = 0; i < NEW_NOTE_LINES; i += 1) cells.push({ row: 5 + i, col: 3, text: '', kind: 'input' });
  return { name, note: title, cells, merges: [], lastRow: 4 + NEW_NOTE_LINES, tables: [] };
}

/** 빈 주석 시트에 마련해 두는 서술 줄 수. */
export const NEW_NOTE_LINES = 8;

/**
 * 주석 목록 시트 — 정산표가 이미 쓰던 「주석번호 · 주석제목 · 사용여부」 그대로.
 *
 * **제목을 누르면 그 주석 시트로 간다.** 주석이 스무 장이면 탭을 눈으로 찾는 일이 만만치
 * 않다(사용자 요청 2026-09-14). 이 시트는 ② 가 **주석 1번 왼쪽**에 놓는다.
 */
export function layoutIndex(
  rows: { no: number | null; title: string; enabled: boolean; sheet: string; at?: string }[],
): SheetPlan {
  const cells: SheetCell[] = [
    { row: 2, col: 2, text: '주석번호', kind: 'head' },
    { row: 2, col: 3, text: '주석제목', kind: 'head' },
    { row: 2, col: 4, text: '사용여부', kind: 'head' },
    { row: 2, col: 5, text: '시트', kind: 'head' },
  ];
  rows.forEach((x, i) => {
    const r = 3 + i;
    if (x.no != null) cells.push({ row: r, col: 2, text: String(x.no), num: x.no, kind: 'num' });
    cells.push({ row: r, col: 3, text: x.title, kind: 'link', link: x.sheet, ...(x.at ? { linkAt: x.at } : {}) });
    cells.push({ row: r, col: 4, text: x.enabled ? 'O' : 'X', kind: 'text' });
    cells.push({ row: r, col: 5, text: x.sheet, kind: 'text' });
  });
  return { name: INDEX_SHEET, cells, lastRow: 2 + rows.length };
}
