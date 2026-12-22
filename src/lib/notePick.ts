// ① 이 정한 주석 목록과 작년 DSD 를 맞춰 **시트 배치**를 만든다.
//
// ② 만들기와 ③ 검증이 **반드시 같은 결과**를 내야 한다. ③ 은 「어디에 무엇이 있어야 하는가」를
// 다시 지어내서 엑셀과 대 보는 방식이라, 규칙이 한 줄이라도 다르면 온 자리가 어긋난 것처럼 보인다.
// 그래서 고르는 규칙을 한곳에 둔다.
import type { NoteBlocks } from './dsdBlocks';
import { colName, layoutNote, layoutNewNote, sheetName, shiftPlan, type LayoutRules, type SheetPlan } from './noteSheet';
import type { SheetData } from './xlsxRead';
import type { BorrowOpts } from './dsdBorrow';

export interface NoteWant {
  title: string;
  no: number | null;
  enabled: boolean;
}

export interface Picked {
  /** 작년 DSD 에서 찾은 것. 못 찾았으면 null — 새로 넣는 주석이다. */ note: NoteBlocks | null;
  /** ① 에서 정한 제목 */ title: string;
}

/**
 * 엑셀 **시트 구성** — ① 작업 건을 만들 때 정하고, ② ③ ④ 가 함께 읽는다(사용자 결정 2026-09-14).
 *
 *   sheets — 주석마다 시트 한 장. 「N01 회사의 개요」 꼴. 원래 방식이다.
 *   long   — 주석을 **한 시트에 세로로** 내린다. 시트를 오가지 않고 훑어 내려가며 채우는
 *            사람이 있어 내부 의견으로 나왔다.
 *
 * 왜 작업 건에 두는가: 셋이 각자 고르면 시트 이름과 칸 주소가 어긋나 온통 못 찾았다고 나온다.
 * 「여분 행」과 「주석 목록」도 같은 까닭으로 한곳에서 정한다.
 */
export type SheetLayout = 'sheets' | 'long';

/** 종단형에서 주석이 전부 앉는 시트 이름. */
export const LONG_SHEET = '주석(생성)';
/** 종단형에서 주석 사이에 두는 빈 줄 수. */
export const LONG_GAP = 2;

/** 이 이름이 이 구성의 주석 시트인가 — ③ ④ 가 엑셀에서 어느 시트를 읽을지 정한다. */
export function isNoteSheet(name: string, layout: SheetLayout): boolean {
  return layout === 'long' ? name === LONG_SHEET : /^N\d\d /.test(name);
}

/** 구성을 모르고도 주석 시트인가 — 등록된 옛 엑셀을 읽을 때 쓴다. */
export function isAnyNoteSheet(name: string): boolean {
  return isNoteSheet(name, 'sheets') || isNoteSheet(name, 'long');
}

export const LAYOUT_LABEL: Record<SheetLayout, string> = {
  sheets: '주석별 시트',
  long: '한 시트 종단형',
};

/** 이름이 달라도 같은 주석 — 이익이 나면 처분계산서, 결손이면 처리계산서(태양빛이 더그림 틀을 빌림, 2026-11-29). */
const SAME_NOTE: string[][] = [['이익잉여금처분계산서', '결손금처리계산서', '이익잉여금처분계산서(결손금처리계산서)']];
const sameKey = (t: string) => { const k = t.replace(/\s/g, ''); return SAME_NOTE.find((g) => g.includes(k))?.[0] ?? k; };

/**
 * 켜 둔 주석만, ① 이 정한 제목·차례대로. 제목이 먼저, 없으면 번호로 찾는다.
 * `byNo: false` — 번호로 찾지 않는다. 다른 회사 틀은 번호가 남남이라 새로 넣은 「단기매매증권」(5번)이 틀의 5번 「유형자산」을 잡는다.
 */
export function pickNotes(blocks: NoteBlocks[], want: NoteWant[], opts: { byNo?: boolean } = {}): Picked[] {
  const byNo = new Map(blocks.map((b) => [b.no, b]));
  const byTitle = new Map(blocks.map((b) => [b.title.replace(/\s/g, ''), b]));
  const bySame = new Map(blocks.map((b) => [sameKey(b.title), b]));
  return want.filter((x) => x.enabled).map((n) => ({
    note: byTitle.get(n.title.replace(/\s/g, '')) ?? bySame.get(sameKey(n.title))
      ?? (opts.byNo !== false && n.no != null ? byNo.get(n.no) : undefined) ?? null,
    title: n.title,
  }));
}

/**
 * 파일에 든 주석을 **전부** - 다 적힌 DSD 를 그대로 검증할 때 쓴다.
 *
 * ① 의 목록으로 거르지 않는 까닭: 검증 대상이 **그 파일**이지 우리가 세운 계획이 아니다.
 * 남이 지어 준 주석이나 초도감사 보고서는 ① 에 목록이 아직 없을 수도 있다.
 */
export function pickAll(blocks: NoteBlocks[]): Picked[] {
  return blocks.map((b) => ({ note: b, title: b.title }));
}

/**
 * 고른 것을 시트 배치로. 시트 이름은 「N01 회사의 개요」 꼴이고 차례가 곧 주석 번호다.
 *
 * `spare` 는 표마다 깔아 둘 **여분 행** 수다. ② ③ ④ 가 **반드시 같은 값**을 써야 한다 —
 * 여분 행은 아래 행을 밀어내므로, 하나만 달라도 그 표 아래가 통째로 어긋난다.
 *
 * `layout` 이 종단형이면 **주석마다의 배치를 그대로 두고 행만 아래로 민다.** 시트 이름은
 * 모두 `LONG_SHEET` 가 된다. 배치 하나가 주석 하나라는 것은 변하지 않는다 — ③ 이 주석마다
 * 보고하고 ④ 가 주석마다 되돌리는 규칙이 그대로 살아 있어야 하기 때문이다. 시트 XML 로 만들
 * 때만 `sheetsToInject` 로 같은 이름끼리 합친다.
 */
/**
 * 여분 줄 설정 — 숫자 하나면 표의 여분 행만. 여분 문단(표 아래)까지 깔려면 `{ rows, paras }`.
 * **②③④ 와 ② 안의 보조 배치(링크 배우기)가 모두 같은 값을 넘겨야** 줄 자리가 맞는다.
 */
export type Spare = number | { rows: number; paras?: number };
export const spareRows = (s: Spare) => (typeof s === 'number' ? s : s.rows);
export const spareParas = (s: Spare) => (typeof s === 'number' ? 0 : s.paras ?? 0);

export function planNotes(
  picked: Picked[], roll: boolean, spare: Spare = 0, layout: SheetLayout = 'sheets',
  /** 같은 해 반기 보고서를 틀로 — 그 해. ②③④ 가 같은 값을 써야 한다(dsdHalf). */ half: number | null = null,
  /** 다른 회사 보고서를 틀로(dsdBorrow) — ②③④ 가 같은 값을 써야 한다. */ borrow: BorrowOpts | null = null,
  /** 올해 사전작성본을 틀로 — roll 을 끄고 빈 칸만 노랗게. ②③④ 가 같은 값을 써야 한다. */ keep = false,
  /** 배치 판(noteSheet.LayoutRules) — 예전에 뜬 엑셀을 읽을 때만 바꾼다(fitSpare). */ rules: LayoutRules = 4,
): SheetPlan[] {
  const used = new Set<string>();
  const plans = picked.map(({ note, title }, i) => {
    const name = sheetName(`N${String(i + 1).padStart(2, '0')} ${title}`, used);
    return note ? layoutNote({ ...note, title }, name, { roll: keep ? false : roll, spare: spareRows(spare), paraSpare: spareParas(spare), half, borrow, keep, rules }) : layoutNewNote(i + 1, title, name);
  });
  if (layout !== 'long') return plans;
  let base = 0;
  return plans.map((p) => {
    const out = shiftPlan(p, base, LONG_SHEET);
    base = out.lastRow + LONG_GAP;
    return out;
  });
}

/** 여분 행으로 고를 수 있는 값 — 화면(DsdShell)의 칸과 같다. */
export const SPARE_MAX = 10;
/** 여분 문단으로 고를 수 있는 값 — 화면(DsdShell)의 칸과 같다. */
export const PARA_MAX = 5;

/** 예전 배치 판의 이름 — ③④ 가 알릴 때 */
export const RULES_LABEL: Record<LayoutRules, string> = { 1: '예전 배치(v3.160.6 까지)·', 2: '예전 배치(v3.161.1)·', 3: '예전 배치(v3.167.2 까지)·', 4: '' };

/**
 * 배치가 엑셀과 얼마나 맞나 — **A열 자리표**(「700#1」「702 703」 꼴)를 같은 주소에서 몇 개 찾나.
 *
 * A열은 ② 가 DSD 자리 번호를 적어 두는 칸이다. 여분 행 수가 다르면 둘째 표부터 행이 밀려
 * 자리표가 다른 주소에 있다.
 */
export function planFit(plans: SheetPlan[], sheets: SheetData[]): { hit: number; of: number; rowsOk: boolean } {
  const by = new Map(sheets.map((s) => [s.name, s]));
  const norm = (f: string) => f.replace(/\s|\$/g, '').toUpperCase();
  let hit = 0, of = 0, rowMiss = 0;
  const marks = new Map<SheetData, Set<string>>();
  const marksOf = (sh: SheetData | undefined) => {
    if (!sh) return new Set<string>();
    let m = marks.get(sh);
    if (!m) {
      m = new Set();
      for (const [k, v] of sh.cells) if (/^A\d+$/.test(k)) { const t = String(v.text ?? v.num ?? '').trim(); if (t) m.add(t); }
      marks.set(sh, m);
    }
    return m;
  };
  for (const p of plans) {
    const s = by.get(p.name);
    for (const c of p.cells) {
      const v = s?.cells.get(`${colName(c.col)}${c.row}`);
      // 수식 칸 — 원 단위 칸 자리·합계 범위가 배치마다 다르다. 엑셀이 수식 대신 값을 두었으면
      // (회사 엔진이 숫자로 채운 파일) 이 칸으로는 가르지 않는다.
      if (c.formula) {
        if (!v?.formula) continue;
        of++;
        if (norm(v.formula) === norm(c.formula)) hit++;
        continue;
      }
      // A열 자리표, 그리고 B열 「여분 문단」 표시 — 여분 줄과 여분 문단이 같은 줄 수를 만들어도 가른다.
      const mark = (c.col === 1 && c.text && !c.link) || (c.col === 2 && c.kind === 'label' && c.text === '여분 문단');
      if (!mark) continue;
      // 줄을 통째로 비운 것(A열 자리표까지) — 문단·표를 빼려고 사람이 지운 줄이다. 판정에서 뺀다(넵튠 v23 2.15).
      // 그 자리표가 시트 어디에도 없을 때만 — 다른 줄에 있으면 배치가 밀린 것이다.
      if (c.col === 1 && !String(v?.text ?? v?.num ?? '').trim() && !marksOf(s).has(c.text.trim())) {
        const C = s?.cells.get(`C${c.row}`);
        if (!C || (C.num == null && !String(C.text ?? '').trim())) continue;
      }
      of++;
      if (v && String(v.text ?? v.num ?? '').trim() === c.text.trim()) hit++;
      else rowMiss++;
    }
  }
  // 수식은 사람이 고쳐 둘 수 있다(주식수 칸의 ROUND 를 지운 넵튠) — 줄 자리(A열)가 맞는지만 따로 본다.
  return { hit, of, rowsOk: rowMiss === 0 };
}

/**
 * **엑셀이 어떤 배치로 만들어졌나** — 여분 행 0 ~ {@link SPARE_MAX}, 그리고 예전 배치 판(rules 1·2)까지
 * 다 대 보고 가장 잘 맞는 것.
 *
 * 여분 행 수는 화면에만 있고 저장되지 않는다(새로 열면 3). ② 에서 10 으로 뜬 엑셀을 ③④ 에서
 * 3 으로 읽으면 둘째 표부터 행이 밀려 본문 문단이 표 줄로 들어가고 엑셀 숫자가 엉뚱한 칸에
 * 앉는다(넵튠 FY2026 ④, 2026-12-22). 배치 규칙을 고친 뒤에도 그 전에 뜬 엑셀은 그때 규칙으로 읽는다.
 * 지금 값이 다른 값만큼 맞으면 지금 값을 둔다.
 */
export function fitSpare(
  make: (spare: { rows: number; paras: number }, rules: LayoutRules) => SheetPlan[], sheets: SheetData[], current: Spare,
): { spare: number; paras: number; plans: SheetPlan[]; changed: boolean; rules: LayoutRules; rowsOk: boolean } {
  const c0 = { rows: spareRows(current), paras: spareParas(current) };
  const cur = make(c0, 4);
  const base = planFit(cur, sheets);
  if (base.hit === base.of) return { spare: c0.rows, paras: c0.paras, plans: cur, changed: false, rules: 4, rowsOk: true };
  let best = { s: c0, plans: cur, hit: 2 * base.hit - base.of, rowsOk: base.rowsOk, rules: 4 as LayoutRules };
  for (const rules of [4, 3, 2, 1] as LayoutRules[]) {
    // 여분 문단은 판 3 부터 — 그 전 판의 엑셀에는 없다.
    for (let q = 0; q <= (rules >= 3 ? PARA_MAX : 0); q++) {
      for (let n = 0; n <= SPARE_MAX; n++) {
        if (n === c0.rows && q === c0.paras && rules === 4) continue;
        const plans = make({ rows: n, paras: q }, rules);
        const f = planFit(plans, sheets);
        // 맞은 수에서 어긋난 수를 뺀다 — 맞은 수만 보면 엑셀에 없는 「여분 문단」 줄을 더 깐 배치가 비긴다.
        const hit = 2 * f.hit - f.of;
        if (hit > best.hit) best = { s: { rows: n, paras: q }, plans, hit, rowsOk: f.rowsOk, rules };
      }
    }
  }
  return {
    spare: best.s.rows, paras: best.s.paras, plans: best.plans,
    changed: best.s.rows !== c0.rows || best.s.paras !== c0.paras || best.rules !== 4,
    rules: best.rules, rowsOk: best.rowsOk,
  };
}

/**
 * 시트 XML 로 만들 배치 — **같은 이름은 한 장으로** 합친다.
 *
 * 종단형은 주석 열여덟 개가 한 시트를 나눠 쓴다. 따로 넣으면 「주석(생성)(2)」처럼 이름이
 * 붙어 열여덟 장이 된다. 주석별 시트 구성에서는 그대로 돌려준다.
 */
export function sheetsToInject(plans: SheetPlan[]): SheetPlan[] {
  const by = new Map<string, SheetPlan>();
  for (const p of plans) {
    const had = by.get(p.name);
    if (!had) { by.set(p.name, { ...p }); continue; }
    by.set(p.name, {
      name: p.name,
      cells: [...had.cells, ...p.cells],
      merges: [...(had.merges ?? []), ...(p.merges ?? [])],
      lastRow: Math.max(had.lastRow, p.lastRow),
      tables: [...(had.tables ?? []), ...(p.tables ?? [])],
      back: [...(had.back ?? []), ...(p.back ?? [])],
      spares: [...(had.spares ?? []), ...(p.spares ?? [])],
      drops: [...(had.drops ?? []), ...(p.drops ?? [])],
    });
  }
  return [...by.values()];
}
