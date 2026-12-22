// ④ 엑셀에서 채운 글자를 **DSD 제자리에 도로 넣는다.**
//
// 원본 XML 을 틀로 두고 **글자만 갈아끼운다.** 표 너비·정렬·글꼴 같은 속성이 하나도 상하지
// 않는다(2026-09-12 실측 — 읽고 그대로 다시 쓰면 원본과 바이트 단위로 같았다).
//
// **바뀐 칸만 새로 쓴다.** 안 바뀐 칸은 원본 글자를 그대로 둔다 — 숫자 모양이 칸마다 조금씩
// 다른데(「-」·「(9,386,468)」·전각 공백) 전부 새로 찍으면 원본과 달라진다.
//
// 자리는 **② 와 똑같은 배치를 다시 지어** 얻는다(SheetPlan.back). 엑셀 A열의 자리표를 도로
// 읽지 않는다 — 사람이 그 열을 건드렸어도 흔들리지 않는다.
import { unzipSync, strFromU8, strToU8 } from 'fflate';
import { repackZip } from './dsdZip';
import { slots, escapeXml, unescapeXml, hasInline, posMapper, type XmlEdit } from './dsdBlocks';
import {
  asNumber, isDash, colName,
  type SheetPlan, type BackRef, type SpareRow,
} from './noteSheet';
import type { SheetData, CellValue } from './xlsxRead';
import { numOf } from './noteVerify';

/** 기록 한 줄이 줄(행)이 아니라 문단·표인가 — ④ 가 따로 다 보여 준다. */
export const isBlockLog = (s: string) => / — (문단|표) 「/.test(s);

/** 처리·처분 예정일·확정일 머리 글자를 비교할 꼴 — 빈칸·줄바꿈(`&cr;` 글자 포함) 없앰. fixMeetingDates 와 같게. */
export const meetingKey = (t: string) => t.replace(/&(?:amp;)?cr;/g, '').replace(/\s+/g, '');
const MEETING = /(처리|처분)\s*(예\s*정|확\s*정)\s*일/;

export interface WriteResult {
  /**
   * 사람이 **직접 적은** 처리예정일·확정일 머리 글자(meetingKey 꼴) — fixMeetingDates 가 손대지 않는다.
   * ② 가 밀어 둔 글자 그대로면 여기 없다(그건 자동으로 새 해 날짜로 고친다, 넵튠 28 2026-12-22).
   */
  keepHeads: string[];
  /** 새 본문 XML */ xml: string;
  /** 글자를 바꾼 칸 수 */ changed: number;
  /** 아직 안 채운 칸 */ blank: BackRef[];
  /** 손대지 못한 칸과 그 까닭 */ skipped: { at: string; why: string }[];
  /** 새로 지은 행의 첫 열 글자 — 거래처가 늘었을 때. 넣은 문단은 「시트 — 문단 「…」」(isBlockLog). */ added: string[];
  /** 없앤 행의 첫 열 글자 — 거래처가 줄었을 때. 뺀 문단·표는 「시트 — 문단·표 「…」」(isBlockLog). */ removed: string[];
}

/**
 * 숫자를 DSD 가 쓰는 모양으로.
 *
 * 원본이 어떻게 적었는지를 본떠 쓴다 — 0 을 「-」로 적던 칸은 「-」로, 음수를 괄호로 적던 칸은
 * 괄호로. 원본이 없거나 모양을 알 수 없으면 쉼표만 찍는다.
 */
/** 음수를 어떻게 적나 — 「(1,000)」·「△1,000」·「-1,000」. */
export type NegStyle = '(' | '△' | '▲' | '-';

/** 원본 글자의 음수 꼴 — 음수가 아니면 null. */
export function negStyleOf(text: string): NegStyle | null {
  const o = (text ?? '').trim();
  if (/^\(\s*[\d,.]+\s*\)$/.test(o)) return '(';
  if (/^△\s*[\d,.]/.test(o)) return '△';
  if (/^▲\s*[\d,.]/.test(o)) return '▲';
  if (/^-\s*[\d,.]*\d/.test(o)) return '-';
  return null;
}

/** 여러 글자에서 가장 많이 쓴 음수 꼴 — 하나도 없으면 null. */
export function negStyleIn(texts: Iterable<string>): NegStyle | null {
  const n = new Map<NegStyle, number>();
  for (const t of texts) { const k = negStyleOf(t); if (k) n.set(k, (n.get(k) ?? 0) + 1); }
  let best: NegStyle | null = null, most = 0;
  for (const [k, v] of n) if (v > most) { best = k; most = v; }
  return best;
}

export function numText(
  v: number, orig: string,
  /** 원본 칸이 음수가 아니었을 때 쓸 꼴 — 같은 표 → 같은 주석 → 문서 전체에서 찾은 것(넵튠 25., 2026-12-22) */ negStyle?: NegStyle | null,
): string {
  const o = (orig ?? '').trim();
  // **0 은 붙임표로 쓴다.** 회계 표는 0 을 「-」로 적는다 — 명진 원본에 맨 「0」 칸은 하나도
  // 없고 붙임표가 142곳이다(2026-09-13 실측). 원본이 딱 「0」이라 적었을 때만 0 으로 쓴다.
  if (v === 0) return o === '0' ? '0' : (isDash(o) ? o : '-');
  const neg = v < 0;
  // **소수 자릿수는 원본대로.** 지분율 「100.00」을 「100」으로 쓰면 원본과 어긋난다
  // (알티스트 20곳 — 2026-09-13).
  const dec = /[.]([0-9]+)/.exec(o)?.[1].length ?? 0;
  const body = Math.abs(v).toLocaleString('en-US', {
    minimumFractionDigits: dec, maximumFractionDigits: Math.max(dec, 10),
  });
  if (!neg) return body;
  const style = negStyleOf(o) ?? (/^\s*\(.*\)\s*$/.test(o) ? '(' : null) ?? negStyle ?? '-';
  return style === '(' ? `(${body})` : `${style}${body}`;
}

/** 엑셀에서 온 글자를 DSD 에 넣을 꼴로 — 줄바꿈은 `\n` 하나로 맞춘다. */
function clean(s: string): string {
  return (s ?? '').replace(/\r\n?/g, '\n');
}

/** 이 칸에 넣을 글자 — 못 정하면 null(원본을 그대로 둔다). */
function textFor(ref: BackRef, cells: Map<string, CellValue>, neg?: NegStyle | null): string | null {
  // **이월하면서 비운 칸**이 아직 안 채워졌으면 DSD 에서도 비운다. 원본을 두면 당기 칸에
  // 작년 숫자가 남는다.
  // 단, **머리글**은 원본을 둔다 — 빈 머리글은 표가 아니다. 날짜는 뒤에서 fixMeetingDates 가 새 해로 민다.
  if (ref.blanked && isBlank(ref, cells)) return ref.head ? null : '';
  const cell = cells.get(ref.at);
  // 천원 표의 표시 칸은 ROUND 수식이다. 값이 있으면 그것을, 없으면 원 단위 칸에서 셈한다.
  if (ref.factor != null) {
    const shown = numOf(cell);
    if (shown != null) return numText(shown, ref.orig, neg);
    const src = ref.srcAt ? numOf(cells.get(ref.srcAt)) : undefined;
    if (src == null) return null;
    return numText(Math.round(src / ref.factor), ref.orig, neg);
  }
  if (!cell) return null;
  if (cell.num != null) return numText(cell.num, ref.orig, neg);
  const t = (cell.text ?? '').trim();
  if (!t) return null;
  // 글자로 적힌 숫자도 숫자 모양으로 맞춘다 — 「1,234」를 그대로 두면 원본과 어긋날 수 있다.
  if (ref.isNum) {
    const n = asNumber(t);
    if (n != null) return numText(n, ref.orig, neg);
  }
  return clean(t);
}

/** 한 칸이 비어 있는가 — 채워 넣을 자리인데 아직 안 찼는가. */
function isBlank(ref: BackRef, cells: Map<string, CellValue>): boolean {
  if (ref.factor != null) {
    return numOf(cells.get(ref.at)) == null && (!ref.srcAt || numOf(cells.get(ref.srcAt)) == null);
  }
  const cell = cells.get(ref.at);
  if (!cell) return true;
  if (cell.num != null) return false;
  return (cell.text ?? '').trim() === '';
}

/**
 * `<P>` 하나를 **원문 그대로** 문단 조각으로 나눈다.
 *
 * `splitParts` 는 조각마다 앞뒤 공백을 떼어 낸다. 그것으로 다시 지으면 안 고친 문단의 끝
 * 공백까지 사라져 원본과 어긋난다(명진에서 33글자 차이가 났다 — 2026-09-13).
 * 여기서는 **자르지 않는다.** 바꿀 조각만 갈아끼우고 나머지는 손대지 않는다.
 */
export function splitRaw(raw: string): string[] {
  const re = /(?:&amp;cr;|&cr;)[ \t]*(?:(?:&amp;cr;|&cr;)[ \t]*)+/g;
  const out: string[] = [];
  let last = 0;
  for (const m of (raw ?? '').matchAll(re)) {
    out.push(raw.slice(last, m.index!), m[0]);
    last = m.index! + m[0].length;
  }
  out.push(raw.slice(last));
  return out;                                        // 홀수 자리가 조각, 짝수 자리가 경계
}

/** 글자가 든 조각의 자리들 — `splitParts` 가 주는 차례와 맞는다. */
function bodyIndexes(pieces: string[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < pieces.length; i += 2) {
    if (pieces[i].replace(/&amp;cr;|&cr;/g, ' ').replace(/&[a-z]+;/g, ' ').trim()) out.push(i);
  }
  return out;
}

/**
 * 엑셀 칸에서 글자를 꺼낸다 — 여분 행의 칸도 같은 규칙으로 읽는다.
 *
 * `textFor` 는 `BackRef` 를 받는데 여분 행에는 원본 자리가 없다. 필요한 것(숫자인가,
 * 천원인가, 원 단위 칸은 어디인가)만 추려 빌려 쓴다.
 */
function spareText(
  c: SpareRow['cells'][number], cells: Map<string, CellValue>, neg?: NegStyle | null,
): string | null {
  return textFor(
    { at: c.at, slot: -1, orig: '', isNum: c.isNum, factor: c.factor, srcAt: c.srcAt },
    cells, neg,
  );
}

const rowOf = (addr: string) => Number(/\d+$/.exec(addr)?.[0] ?? 0);

/** 자리 p 를 둘러싼 `<TABLE>…</TABLE>` 의 범위(뒤따르는 줄바꿈 하나까지). 못 찾으면 null. */
function tableAround(xml: string, p: number): [number, number] | null {
  let s0 = p;
  for (;;) {
    s0 = xml.lastIndexOf('<TABLE', s0 - 1);
    if (s0 < 0) return null;
    if (/^<TABLE[\s>]/.test(xml.slice(s0, s0 + 7))) break;
  }
  const close = xml.indexOf('</TABLE>', p);
  if (close < 0) return null;
  let e0 = close + '</TABLE>'.length;
  if (xml[e0] === '\n') e0 += 1;
  return [s0, e0];
}

/** 자리(글자 범위)를 둘러싼 `<P>…</P>` 의 범위(뒤따르는 줄바꿈 하나까지). */
function paraAround(xml: string, start: number, end: number): [number, number] | null {
  const s0 = xml.lastIndexOf('<P', start);
  if (s0 < 0 || !/^<P[\s>]/.test(xml.slice(s0, s0 + 3))) return null;
  if (xml.slice(end, end + 4) !== '</P>') return null;
  let e0 = end + 4;
  if (xml[e0] === '\n') e0 += 1;
  return [s0, e0];
}

/**
 * 칸마다 쓸 **음수 꼴** — 원본 칸이 양수였거나 새로 지은 줄이면 원본에서 꼴을 알 수 없다.
 * 같은 표 → 같은 주석 → 문서 전체에서 가장 많이 쓴 꼴을 쓴다. 작년에 양수였던 「주식선택권의 행사」
 * 자리에 (80,000,000) 을 적었더니 「-80,000,000」으로 나가 같은 표의 괄호와 어긋났다(넵튠 25., 2026-12-22).
 */
export function negStyles(plans: SheetPlan[]): Map<SheetPlan, (row: number) => NegStyle | null> {
  const nums = (p: SheetPlan) => (p.back ?? []).filter((r) => r.isNum);
  const doc = negStyleIn(plans.flatMap((p) => nums(p).map((r) => r.orig)));
  const out = new Map<SheetPlan, (row: number) => NegStyle | null>();
  for (const p of plans) {
    const note = negStyleIn(nums(p).map((r) => r.orig)) ?? doc;
    const starts = (p.tables ?? [])
      .map((t) => Math.min(...t.headRows, ...t.bodyRows))
      .filter((n) => Number.isFinite(n))
      .sort((a, b) => a - b);
    const tableOf = (row: number) => { let k = -1; for (let i = 0; i < starts.length; i += 1) if (starts[i] <= row) k = i; return k; };
    const byTable = new Map<number, string[]>();
    for (const r of nums(p)) {
      const k = tableOf(rowOf(r.at));
      byTable.set(k, [...(byTable.get(k) ?? []), r.orig]);
    }
    const style = new Map<number, NegStyle | null>();
    for (const [k, list] of byTable) style.set(k, negStyleIn(list));
    out.set(p, (row) => style.get(tableOf(row)) ?? note);
  }
  return out;
}

/**
 * **행을 짓고 지운다** — 거래처가 늘고 줄 때.
 *
 * 짓기: 여분 행의 첫 열에 글자가 있으면 본보기 `<TR>` 을 통째로 떠서 칸 글자만 갈아 끼우고
 *       본보기 **뒤에** 붙인다. 속성(ACOPY·WIDTH·COLSPAN)과 병합이 그대로 따라온다.
 * 지우기: 항목 행의 첫 열을 지웠으면 그 `<TR>` 을 통째로 없앤다. 첫 열은 이월해도 비우지
 *       않으므로, 비어 있다는 것은 **사람이 일부러 지웠다**는 뜻이다.
 *
 * 되돌리는 자리(start/end)는 모두 **원본 XML 기준**이라, 글자 갈아끼우기와 한 목록에 담아
 * 뒤에서부터 한꺼번에 적용한다.
 */
function rowEdits(
  xml: string, plan: SheetPlan, cells: Map<string, CellValue>, at: (p: number) => number = (p) => p,
  neg: (row: number) => NegStyle | null = () => null,
): { edits: { start: number; end: number; raw: string }[]; added: string[]; removed: string[]; skipped: { at: string; why: string }[] } {
  const edits: { start: number; end: number; raw: string }[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  const skipped: { at: string; why: string }[] = [];

  // ── 표 통째로 빼기 ─────────────────────────────────────────
  // 단위 칸(없으면 머리 첫 칸)과 몸통 첫 열이 모두 비면 표째(앞 단위 줄 표까지) 뺀다(넵튠 2.15, 2026-12-22).
  const emptyAt = (a: string) => { const v = cells.get(a); return !v || (v.num == null && !(v.text ?? '').trim()); };
  const wholeGone = new Set<number>();
  for (const w of plan.wholes ?? []) {
    if (!w.signal.every(emptyAt) || !w.labels.every(emptyAt)) continue;
    const ranges: [number, number][] = [];
    for (const tr of [w.tr, w.unitTr]) {
      if (!tr) continue;
      const r = tableAround(xml, at(tr[0]));
      if (r) ranges.push(r);
    }
    if (!ranges.length) continue;
    wholeGone.add(w.table);
    for (const [s0, e0] of ranges) edits.push({ start: s0, end: e0, raw: '' });
    removed.push(`${plan.name} — 표 「${w.name}」`);
  }

  // ── 지우기 ────────────────────────────────────────────────
  const gone = new Set<string>();
  const want = (plan.drops ?? []).filter((d) => d.table == null || !wholeGone.has(d.table)).filter((d) => {
    const t = (cells.get(d.labelAt)?.text ?? '').trim();
    if (t || cells.get(d.labelAt)?.num != null) return false;
    return d.origLabel.trim() !== '';                  // 원래 비어 있던 줄은 건드리지 않는다
  });
  // **한 표의 몸통 줄을 다 지우게 되면 지우지 않는다** — 빈 표는 DART 편집기가 못 연다(넵튠 2., 2026-12-22).
  const perTable = new Map<number, number>();
  for (const d of want) if (d.table != null) perTable.set(d.table, (perTable.get(d.table) ?? 0) + 1);
  const whole = new Set<number>();
  for (const d of want) {
    if (d.table == null || d.body == null || whole.has(d.table)) continue;
    if ((perTable.get(d.table) ?? 0) >= d.body) {
      whole.add(d.table);
      skipped.push({ at: `${plan.name}!${d.labelAt}`, why: '이 표의 줄을 모두 지우게 되어 지우지 않았습니다 — 표를 통째로 없애려면 편집기에서 지우십시오.' });
    }
  }
  for (const d of want) {
    if (d.table != null && whole.has(d.table)) continue;
    const key = `${d.at[0]}`;
    if (gone.has(key)) continue;
    gone.add(key);
    edits.push({ start: at(d.at[0]), end: at(d.at[1]), raw: '' });
    removed.push(d.origLabel);
  }

  // ── 짓기 ──────────────────────────────────────────────────
  // 한 본보기에 여럿이 붙을 수 있다. **차례대로 이어 붙여야** 순서가 맞는다.
  const made = new Map<number, { order: number; raw: string }[]>();
  for (const sp of plan.spares ?? []) {
    if (sp.table != null && wholeGone.has(sp.table)) continue;
    const label = spareText(sp.cells.find((c) => c.at === sp.labelAt) ?? sp.cells[0], cells);
    if (label == null || !label.trim()) continue;
    if (gone.has(`${sp.from[0]}`)) continue;           // 본보기를 지웠으면 베낄 것이 없다
    const f0 = at(sp.from[0]);
    let raw = xml.slice(f0, at(sp.from[1]));
    // 뒤에서부터 갈아 끼운다 — 앞을 먼저 바꾸면 뒤 자리가 밀린다.
    const inner = sp.cells
      .map((c) => ({ ...c, rel0: at(c.start) - f0, rel1: at(c.end) - f0 }))
      .filter((c) => c.rel0 >= 0 && c.rel1 <= raw.length)
      .sort((a, b2) => b2.rel0 - a.rel0);
    for (const c of inner) {
      const t = spareText(c, cells, neg(rowOf(c.at)));
      raw = raw.slice(0, c.rel0) + escapeXml(t ?? '') + raw.slice(c.rel1);
    }
    const list = made.get(sp.from[0]) ?? [];
    list.push({ order: sp.order, raw });
    made.set(sp.from[0], list);
    added.push(label.trim());
  }
  // ── 여분 문단 — 표 바로 뒤에 `<P>` 를 넣는다(각주 자리) ─────────────
  const paras = new Map<number, { order: number; raw: string; label: string }[]>();
  // 여분 문단 칸이 없는 표 — 바로 아래 빈 줄의 C열(위에서부터 이어진 칸)도 같은 자리로 본다.
  const tailCells: { at: string; tr: [number, number]; order: number; table: number }[] = [];
  for (const t of plan.tails ?? []) {
    for (let row = t.from; row <= t.until; row += 1) {
      const v = cells.get(`C${row}`);
      if (!v || (v.num == null && !(v.text ?? '').trim())) break;
      tailCells.push({ at: `C${row}`, tr: t.tr, order: 100 + row - t.from, table: t.table });
    }
  }
  for (const ps of [...(plan.paraSpares ?? []), ...tailCells]) {
    if (wholeGone.has(ps.table)) continue;
    const t = clean(cells.get(ps.at)?.text ?? (cells.get(ps.at)?.num != null ? String(cells.get(ps.at)!.num) : '')).trim();
    if (!t) continue;
    const r = tableAround(xml, at(ps.tr[0]));
    if (!r) { skipped.push({ at: `${plan.name}!${ps.at}`, why: '이 여분 문단을 넣을 표를 찾지 못했습니다.' }); continue; }
    const list = paras.get(r[1]) ?? [];
    list.push({ order: ps.order, raw: `<P>${escapeXml(t)}</P>\n`, label: t });
    paras.set(r[1], list);
  }
  for (const [end, list] of paras) {
    list.sort((a2, b2) => a2.order - b2.order);
    edits.push({ start: end, end, raw: (xml[end - 1] === '\n' ? '' : '\n') + list.map((x) => x.raw).join('') });
    for (const x of list) added.push(`${plan.name} — 문단 「${x.label.replace(/\n/g, ' ').slice(0, 20)}…」`);
  }
  for (const [from, list] of made) {
    const sp = (plan.spares ?? []).find((x) => x.from[0] === from)!;
    list.sort((a, b2) => a.order - b2.order);
    // 본보기 **뒤**에 붙인다 — 합계 행 바로 위다.
    edits.push({ start: at(sp.from[1]), end: at(sp.from[1]), raw: list.map((x) => x.raw).join('') });
  }
  return { edits, added, removed, skipped };
}

/**
 * 주석 절의 글자를 갈아끼운다.
 *
 * 한 `<P>` 에 문단이 여럿이면 **한꺼번에** 써야 한다 — 자리가 하나뿐이라 따로 쓰면 마지막
 * 것만 남는다. 그래서 자리(slot)별로 모아서 처리한다.
 */
export function writeNotes(
  xml: string, plans: SheetPlan[], sheets: SheetData[],
  /** 배치를 지은 원본에 먼저 적용한 고침들(rollStatements·halfStatements·borrowStatements 의 edits) — 줄 넣기·없애기 자리를 옮긴다 */
  before?: XmlEdit[],
): WriteResult {
  const at = posMapper(before);
  const all = slots(xml);
  const bySheet = new Map(sheets.map((s) => [s.name, s]));
  const blankAll: BackRef[] = [];
  const keepHeads: string[] = [];
  /** 비워서 뺀 문단 칸 — 「안 채운 칸」이 아니다 */
  const deleted = new Set<string>();
  const skipped: { at: string; why: string }[] = [];
  const rowOps: { start: number; end: number; raw: string }[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  // 없앤 행 안의 칸은 글자를 갈아끼울 까닭이 없다 — 행째로 사라진다.
  const dead: [number, number][] = [];

  // 자리별로 모은다 — 문단은 여럿이 한 자리를 나눠 쓴다.
  const bag = new Map<number, { ref: BackRef; text: string | null }[]>();
  const negs = negStyles(plans);
  for (const plan of plans) {
    const sheet = bySheet.get(plan.name);
    if (!sheet) { skipped.push({ at: plan.name, why: '엑셀에서 이 시트를 찾지 못했습니다.' }); continue; }
    const neg = negs.get(plan)!;
    const rows = rowEdits(xml, plan, sheet.cells, at, neg);
    rowOps.push(...rows.edits);
    added.push(...rows.added);
    removed.push(...rows.removed);
    skipped.push(...rows.skipped);
    for (const e of rows.edits) if (e.raw === '') dead.push([e.start, e.end]);
    for (const ref of plan.back ?? []) {
      if (isBlank(ref, sheet.cells)) blankAll.push({ ...ref, at: `${plan.name}!${ref.at}` });
      const text = textFor(ref, sheet.cells, neg(rowOf(ref.at)));
      if (ref.head && text && MEETING.test(text)) {
        const laid = plan.cells.find((c) => `${colName(c.col)}${c.row}` === ref.at)?.text ?? '';
        if (meetingKey(text) !== meetingKey(laid)) keepHeads.push(meetingKey(text));
      }
      const list = bag.get(ref.slot) ?? [];
      list.push({ ref: { ...ref, at: `${plan.name}!${ref.at}` }, text });
      bag.set(ref.slot, list);
    }
  }

  // 뒤에서부터 갈아끼운다 — 앞을 먼저 바꾸면 뒤 자리가 밀린다.
  const edits: { start: number; end: number; raw: string }[] = [];
  let changed = 0;
  for (const [slot, items] of bag) {
    const sl = all[slot];
    if (!sl) {
      for (const it of items) skipped.push({ at: it.ref.at, why: '원본에서 이 자리를 찾지 못했습니다.' });
      continue;
    }
    if (hasInline(sl.raw)) {
      if (items.some((it) => it.text != null && it.text !== it.ref.orig)) {
        for (const it of items) skipped.push({ at: it.ref.at, why: '글꼴·색 태그가 섞인 자리라 손대지 않았습니다.' });
      }
      continue;
    }

    const isPara = items.some((it) => it.ref.part != null);
    if (!isPara) {
      const it = items[0];
      if (it.text == null || it.text === it.ref.orig) continue;
      edits.push({ start: sl.start, end: sl.end, raw: escapeXml(it.text) });
      changed += 1;
      continue;
    }

    // 문단 — 바뀐 조각만 갈아끼운다.
    const pieces = splitRaw(sl.raw);
    const at = bodyIndexes(pieces);
    let hit = false;
    // **칸을 비운 문단은 뺀다**(넵튠 2.15 계정재분류, 2026-12-22). 제목이 붙은 조각은 빼지 않는다.
    const cut = new Set<number>();
    for (const it of items) {
      const p = it.ref.part ?? 0;
      if (p >= at.length || it.ref.lead || it.ref.blanked || !it.ref.orig.trim()) continue;
      if (it.text == null || !it.text.trim()) { cut.add(at[p]); deleted.add(it.ref.at); }
    }
    if (cut.size && cut.size === at.length) {
      const r = paraAround(xml, sl.start, sl.end);
      if (r) {
        edits.push({ start: r[0], end: r[1], raw: '' });
        removed.push(`${items[0].ref.at.split('!')[0]} — 문단 「${items.find((x) => x.ref.orig.trim())!.ref.orig.trim().slice(0, 20)}…」`);
        continue;
      }
      for (const it of items) deleted.delete(it.ref.at);
      cut.clear();
    }
    for (const it of items) {
      const p = it.ref.part ?? 0;
      if (it.text == null || p >= at.length || cut.has(at[p])) continue;
      const body = clean(it.ref.lead ? `${it.ref.lead}${it.text}` : it.text);
      const i = at[p];
      // 앞뒤의 공백과 **홑 줄바꿈(`&cr;`)까지** 원본 그대로 둔다. 홑 줄바꿈은 문단 경계가
      // 아니라 조각 안에 남는데, 엑셀 칸의 글자는 잘려 있어 되돌리면 사라진다.
      const head = /^(?:\s|&amp;cr;|&cr;)*/.exec(pieces[i])![0];
      const tail = /(?:\s|&amp;cr;|&cr;)*$/.exec(pieces[i])![0];
      const next = head + escapeXml(body) + tail;
      if (next === pieces[i]) continue;
      // **글이 안 바뀌었으면 원본 바이트를 그대로 둔다.** 같은 글자를 다르게 적는 자리가
      // 있다 — 「(이하 "당사")」를 세진식품은 `&quot;` 로, 린치핀은 `"` 로 적었다. 다시
      // 적으면 손대지도 않은 문단이 달라져 무손실 왕복이 깨진다(2026-09-13).
      if (unescapeXml(next) === unescapeXml(pieces[i])) continue;
      pieces[i] = next;
      hit = true;
      changed += 1;
    }
    if (cut.size) {
      // 뺀 조각은 앞의 빈 줄(구분자)과 함께 없앤다. 맨 앞 조각이면 다음 조각의 구분자를 없앤다.
      const toks: { sep: string; text: string; i: number }[] = [];
      for (let i = 0; i < pieces.length; i += 2) toks.push({ sep: i > 0 ? pieces[i - 1] : '', text: pieces[i], i });
      const kept = toks.filter((t) => !cut.has(t.i));
      if (kept.length && cut.has(0)) kept[0] = { ...kept[0], sep: '' };
      for (const t of toks) if (cut.has(t.i)) removed.push(`${items[0].ref.at.split('!')[0]} — 문단 「${unescapeXml(t.text).replace(/&cr;/g, '').trim().slice(0, 20)}…」`);
      edits.push({ start: sl.start, end: sl.end, raw: kept.map((t) => t.sep + t.text).join('') });
      changed += cut.size;
      continue;
    }
    if (!hit) continue;
    edits.push({ start: sl.start, end: sl.end, raw: pieces.join('') });
  }

  // 없앤 행 안의 칸 편집은 버린다 — 행째로 사라지니 겹쳐 쓰면 자리가 어긋난다.
  const inDead = (p: number) => dead.some(([a2, b2]) => a2 <= p && p < b2);
  // 뺀 표·줄·문단 안의 칸은 「안 채운 칸」이 아니다.
  const blank = blankAll.filter((b) => !deleted.has(b.at) && !(all[b.slot] && inDead(all[b.slot].start)));
  const all2 = [...edits.filter((e) => !inDead(e.start)), ...rowOps];
  // 뒤에서부터. 같은 자리면 **지우기(바꾸기)를 먼저**, 넣기를 나중에 — 넣기를 먼저 하면 바로 뒤의
  // 지우기가 넣은 글까지 지운다(표 뒤 여분 문단 + 다음 문단 빼기, 2026-12-22).
  all2.sort((a2, b2) => b2.start - a2.start || (b2.end - b2.start) - (a2.end - a2.start));
  let out = xml;
  for (const e of all2) out = out.slice(0, e.start) + e.raw + out.slice(e.end);
  return { xml: out, changed, blank, skipped, added, removed, keepHeads };
}

/**
 * 새 .dsd 한 개를 만든다 — 본문만 갈고 나머지 부품은 **바이트째** 그대로 옮긴다(dsdZip.repackZip).
 * 그림 이름(CP949·플래그 없음)을 문자열로 바꾸면 편집기가 못 연다(0x0078, 2026-12-22).
 */
export function buildDsd(src: Uint8Array, xml: string): Uint8Array {
  const next = strToU8(xml);
  const cur = unzipSync(src, { filter: (f) => f.name === 'contents.xml' })['contents.xml'];
  if (cur && cur.length === next.length && cur.every((b, i) => b === next[i])) return src.slice();
  return repackZip(src, { 'contents.xml': next });
}

/** .dsd 안의 본문 XML(노드에서도 쓰려고 여기 둔다). */
export function contentsOf(src: Uint8Array): string {
  const body = unzipSync(src)['contents.xml'];
  if (!body) throw new Error('DSD 안에 본문(contents.xml)이 없습니다.');
  return strFromU8(body);
}

/**
 * **엑셀 없이** 되돌릴 때 쓰는 값 — 배치 자체를 엑셀인 셈 친다.
 *
 * 감사 나가기 전에 **작년 DSD 하나만으로 다음 해 빈 서식**을 만들려는 자리다. 이월한 배치에는
 * 전기 칸에 작년 당기 값이 들어 있고 당기 칸은 비어 있으니, 그대로 되돌리면 그것이 빈 서식이다.
 *
 * 수식 칸은 값이 없다 — 천원 표의 표시 칸이 그렇다. 그 표의 숫자는 오른쪽 「원 단위 (입력)」
 * 칸에 원으로 앉아 있고, 되돌릴 때 거기서 천원으로 셈한다.
 */
export function sheetsFromPlans(plans: SheetPlan[]): SheetData[] {
  // 같은 시트를 나눠 쓰는 배치(종단형)는 한 장으로 합친다.
  const by = new Map<string, SheetData>();
  for (const p of plans) {
    const cells = by.get(p.name)?.cells ?? new Map<string, CellValue>();
    by.set(p.name, { name: p.name, cells });
    for (const c of p.cells) {
      if (c.formula != null) continue;
      const ref = `${colName(c.col)}${c.row}`;
      if (c.num != null) cells.set(ref, { num: c.num });
      else if (c.text) cells.set(ref, { text: c.text });
    }
  }
  return [...by.values()];
}
