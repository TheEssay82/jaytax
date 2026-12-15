// 주석 노란(당기) 칸을 **올해 정산표에 미리 연결**한다 — 중간감사 때 기말 주석 껍데기를 만들어 두려고(사용자 2026-10-05).
//
// 짝 찾는 법: 작년 감사보고서의 주석 숫자는 이월 정산표의 「전기」 열 숫자와 같다(이월이 작년 확정 숫자를 전기로 민다).
// 그래서 노란 칸의 **작년 값**과 같은 금액이 놓인 정산표 줄을 찾아, 그 줄의 **당기 칸**을 가리키는 수식을 넣는다.
// 정산표 이월의 「전기 금액으로 짝 찾기」와 같은 생각이다.
//
//   찾는 곳 ① 보고서BS·보고서PL — 「11기 | 10기」 열. 재무제표 줄이라 주석이 가리키는 자리다(사람도 주석을 여기 건다).
//          ② WBS·WPL·WMS — 계정 줄 하나, 자산 + 바로 아래 차감계정(순액), 과목 묶음 합(SUMIF).
//   ①에서 하나로 정해지면 ①, 아니면 ②에서 하나일 때만. 둘 이상이면 넣지 않는다(헛연결보다 빈칸이 낫다).
//
// 기초 칸(2026-12-16 사용자 「모든 회사에 맞게」, 알엑스씨): 당기 기초 = 작년 기말이다. 같은 표의 짝 기말 칸(열 머리가 기초면 같은 줄의
// 「기말」 열, 줄 이름이 기초면 같은 열의 「기말」 줄)의 작년 값으로 정산표 잔액 줄을 찾아 그 줄의 **전기 열**(작년 수정후)을 가리킨다.
// 넣지 않는 칸: 증감(취득·처분·상각…) 칸과 현금흐름 주석 —
// 흐름이 우연히 잔액과 같은 일이 많다(제이 매도가능증권 취득 = 기말 잔액). 단 손익(PL) 줄과는 흐름도 잇는다(상각비 ↔ 감가상각비).
// 천원 주석은 원으로 적혀 있으므로 정산표 값을 천원에서 반올림해 맞춘다.
import { colName, INDEX_SHEET, type SheetPlan, type SheetCell } from './noteSheet';
import { readLayout } from './wtbRoll';
import type { SheetData } from './xlsxRead';
import { excelSerial } from './xlsxCells';

export interface WtbSource {
  /** 작년(전기) 값 — 원 */ v: number;
  /** 당기 칸을 가리키는 수식(= 없이) */ f: string;
  /** 사람이 읽을 이름 「보고서BS 현금및현금성자산」 */ what: string;
  /** 보고서 시트(재무제표 줄)인가 */ rep: boolean;
  /** 손익 쪽인가 — 흐름 칸과도 이을 수 있다 */ pl: boolean;
  /** 같은 줄의 전기 칸(작년 수정후)을 가리키는 수식 — 기초 칸용 */ fp?: string;
}

export interface WtbLink { sheet: string; at: string; note: string; label: string; value: number; to: string; what: string }

const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const colNum = (s: string) => [...s].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const FLOW = /기초|취득|처분|설정|증가|감소|대체|상각|전입|환입|사용|배당|발행|상환|유입|유출|변동|손상|평가|인수|매각|재분류|신규|회수|지급|납부/;
const OPENING = /기초|전기초|당기초|(^|\D)0?1[.\-/]0?1(\D|$)|1월1일/;
/** 날짜·연도가 적힌 줄(자본변동 표의 「2024년 12월 31일」) — 어느 해 잔액인지 이월 뒤에 믿을 수 없다. */
const DATED = /(19|20)\d\d(년|[.\-/])/;
/** 차이 칸 — 「단수차이」 */
const DIFF = /차이/;
/** 잔액이 아닌 숫자를 다루는 주석 — 약정·우발·담보·보험 금액이 잔액과 우연히 같다(제이 출자약정 = 투자예수금). */
const SKIP_NOTE = /현금흐름|약정|우발|담보|보증|보험/;
const sq = (s: string) => s.replace(/\s+/g, '');

/**
 * 정산표에서 짝 후보를 모은다. prevYear = 작년(이월 정산표의 전기 열 해).
 * fund — PEF·SPC 보고서(notePef.isFundPlans)일 때만 켜는 읽기(「제 4(당) 기」 머리·두 칸 금액·본문 아래 손계산 빼기).
 * 일반회사 정산표에 켜면 후보가 늘고 줄어 연결이 바뀐다(아비즈 −54 · 헬릭스 −43, 2026-12-15 실측) — 넓히려면 그때 회사별로 다시 잴 것.
 */
export function wtbSources(book: SheetData[], prevYear: number | null, opts: { fund?: boolean } = {}): WtbSource[] {
  const fund = opts.fund === true;
  const out: WtbSource[] = [];
  for (const sh of book) {
    const cell = (c: number, r: number) => sh.cells.get(`${colName(c)}${r}`);
    if (/^보고서/.test(sh.name)) {
      const terms = new Map<number, number>(); let hr = 0;
      for (const [ref, c] of sh.cells) {
        const m = (fund ? /^\s*(?:제\s*)?(\d{1,3})\s*(?:\(\s*[당전]\s*\))?\s*기\s*$/ : /^\s*(?:제\s*)?(\d{1,3})\s*기\s*$/).exec(c.text ?? ''); // 「11기」 · PEF 「제 4(당) 기」
        if (m) { terms.set(Number(m[1]), colNum(/^[A-Z]+/.exec(ref)![0])); hr = Math.max(hr, Number(/\d+$/.exec(ref)![0])); }
      }
      if (terms.size < 2) continue;
      const cur = Math.max(...terms.keys()); const cc = terms.get(cur)!, pc = terms.get(cur - 1);
      if (pc == null) continue;
      const pl = /PL|손익/.test(sh.name);
      // 머리글 한 칸이 금액 두 칸을 덮는 모양(PEF 「제 4(당) 기 | (빈칸) | 제 3(전) 기」 — 세부 과목 B열, 소계·총계 C열).
      // 당기 머리가 전기 머리 왼쪽에 붙어 있고 사이가 비었으면 그 폭만큼 같은 거리로 짝짓는다.
      const width = fund && pc > cc && ![...terms.values()].some((x) => x > cc && x < pc) ? Math.min(pc - cc, 2) : 1;
      const labOf = (r: number) => Array.from({ length: Math.min(pc, cc) - 1 }, (_, i) => cell(i + 1, r)?.text ?? '').join(' ').replace(/\s+/g, ' ').trim();
      // 재무제표 본문은 과목 이름이 빈 줄에서 끝난다 — 그 아래는 검증(true)·손계산 칸이다
      // (PEF 보고서BS 아래 이익잉여금 맞추기·기준가격, 보고서PL 아래 가중평균좌수 계산).
      let end = Infinity;
      if (fund) for (const [ref, c] of sh.cells) {
        const r = Number(/\d+$/.exec(ref)![0]);
        if (r > hr && r < end && !labOf(r) && (c.num != null || /^(true|false)$/i.test(c.text ?? ''))) end = r;
      }
      for (const [ref, c] of sh.cells) {
        const r = Number(/\d+$/.exec(ref)![0]);
        const k = colNum(/^[A-Z]+/.exec(ref)![0]) - pc;
        if (k < 0 || k >= width || r <= hr || r >= end || !c.num) continue;
        const lab = labOf(r);
        out.push({ v: c.num, f: `${q(sh.name)}!${colName(cc + k)}${r}`, fp: `${q(sh.name)}!${colName(pc + k)}${r}`, what: `${sh.name} ${lab}`.trim(), rep: true, pl });
      }
      continue;
    }
    const L = readLayout(sh); if (!L) continue;
    const pc = prevYear != null ? L.history.get(prevYear) : undefined;
    if (pc == null) continue;
    out.push(...tableSources(sh, L, pc, L.adj));
  }
  return out;
}

/**
 * 정산표 표 한 장(WBS·WPL·WMS)의 짝 후보 — `keyCol` 의 값으로 줄을 찾고 `toCol` 칸을 가리킨다.
 * 계정 줄 하나 · 자산 + 바로 아래 차감계정(순액) · 과목 묶음 합(SUMIF).
 */
function tableSources(sh: SheetData, L: NonNullable<ReturnType<typeof readLayout>>, pc: number, toCol: number): WtbSource[] {
  const out: WtbSource[] = [];
  const cell = (c: number, r: number) => sh.cells.get(`${colName(c)}${r}`);
  {
    const pl = L.kind !== 'BS';
    const num = (r: number) => cell(pc, r)?.num ?? 0;
    const txt = (c: number | null, r: number) => (c == null ? '' : (cell(c, r)?.text ?? '').trim());
    const adj = (r: number) => `${q(sh.name)}!${colName(toCol)}${r}`;
    const adjP = (r: number) => `${q(sh.name)}!${colName(pc)}${r}`;   // 작년 수정후 열(history)
    const groups = new Map<string, number[]>();
    L.accounts.forEach((r, i) => {
      const v = num(r);
      if (v) out.push({ v, f: adj(r), fp: adjP(r), what: `${sh.name} ${txt(L.acct, r)}`, rep: false, pl });
      const r2 = L.accounts[i + 1];                                   // 자산 + 바로 아래 차감계정
      if (r2 != null && /누계액|충당금|손상차손|현재가치할인|국고보조금/.test(txt(L.acct, r2)) && !/누계액|충당금/.test(txt(L.acct, r))) {
        const s = v + num(r2);
        if (s) out.push({ v: s, f: `${adj(r)}+${adj(r2)}`, fp: `${adjP(r)}+${adjP(r2)}`, what: `${sh.name} ${txt(L.acct, r)} − ${txt(L.acct, r2)}`, rep: false, pl });
      }
      const g = txt(L.fsli, r); if (g) groups.set(g, [...(groups.get(g) ?? []), r]);
    });
    if (L.fsli != null) {
      const fc = colName(L.fsli), ac = colName(toCol), pcl = colName(pc);
      for (const [g, rows] of groups) {
        if (rows.length < 2) continue;
        const v = rows.reduce((s, r) => s + num(r), 0);
        const key = `${q(sh.name)}!${fc}:${fc},"${g.replace(/"/g, '""')}"`;
        if (v) out.push({ v, f: `SUMIF(${key},${q(sh.name)}!${ac}:${ac})`, fp: `SUMIF(${key},${q(sh.name)}!${pcl}:${pcl})`, what: `${sh.name} 과목 「${g}」 합`, rep: false, pl });
      }
    }
  }
  return out;
}

/**
 * 같은 해 반기 틀(dsdHalf)의 짝 후보 셋 — 반기 정산표를 이어 만든 중간 정산표(📒 정산표 관리 「같은 해 반기 정산표에서 시작」)에서.
 *   end       전기말 값(작년 수정후 열)으로 줄을 찾아 → 올해 수정후   · 잔액 주석의 당기 칸
 *   halfCur   전반기 값(작년 6월 30일 열)으로 줄을 찾아 → 올해 수정후 · 흐름 주석의 당기 칸
 *   halfPrev  전반기 값으로 줄을 찾아 → 작년 수정후                    · 흐름 주석의 전기 칸(전반기 → 전기 1년 치)
 * 보고서 시트는 쓰지 않는다 — 반기 정산표의 보고서 열이 무슨 기간인지 틀마다 다르다.
 */
export interface HalfSources { end: WtbSource[]; halfCur: WtbSource[]; halfPrev: WtbSource[] }
export function wtbHalfSources(book: SheetData[], fy: number): HalfSources {
  const out: HalfSources = { end: [], halfCur: [], halfPrev: [] };
  const half = excelSerial(`${fy - 1}-06-30`);
  for (const sh of book) {
    if (/^보고서/.test(sh.name)) continue;
    const L = readLayout(sh); if (!L) continue;
    const pc = L.history.get(fy - 1);
    if (pc == null) continue;
    if (L.kind === 'BS') out.end.push(...tableSources(sh, L, pc, L.adj));
    let hc: number | null = null;
    for (let c = Math.max(L.acct, L.fsli ?? 0) + 1; c < L.cur; c += 1) {
      if (sh.cells.get(`${colName(c)}${L.yearRow}`)?.num === half) { hc = c; break; }
    }
    if (hc == null) continue;
    out.halfCur.push(...tableSources(sh, L, hc, L.adj));
    out.halfPrev.push(...tableSources(sh, L, hc, pc));
  }
  return out;
}

/** 금액 하나에 맞는 후보 — 하나로 정해지면 그것, 여럿이면 'many', 없으면 null. */
function matchOne(v: number, flow: boolean, src: WtbSource[]): WtbSource | 'many' | null {
  const k = v % 1000 === 0 ? 1000 : 1;
  const hit = src.filter((s) => (!flow || s.pl) && Math.round(Math.abs(s.v) / k) * k === Math.abs(v));
  const uniq = (xs: WtbSource[]) => [...new Map(xs.map((x) => [x.f, x])).values()];
  const rep = uniq(hit.filter((s) => s.rep));
  const pick = rep.length ? rep : uniq(hit);
  return pick.length === 1 ? pick[0] : pick.length > 1 ? 'many' : null;
}

/**
 * 같은 해 반기 틀의 노란 칸을 정산표에 미리 잇는다. 칸마다 layoutNote 가 적어 둔 **열쇠**(SheetCell.key)를 본다 —
 * 당기 칸은 같은 줄의 전기말·전반기 값으로, 전반기 칸은 제 값으로 정산표 줄을 찾는다(올해 반기 값은 중간 정산표에 없다).
 * 거르는 규칙(기초·날짜·차이 줄, 약정·현금흐름 주석, 흐름 줄은 손익 줄과만)은 linkToWtb 와 같다.
 */
export function linkHalfToWtb(rolled: SheetPlan[], plain: SheetPlan[], src: HalfSources):
  { plans: SheetPlan[]; links: WtbLink[]; ambiguous: number } {
  const links: WtbLink[] = []; let ambiguous = 0;
  const plans = rolled.map((p, i) => {
    const pl = plain[i];
    if (!pl || SKIP_NOTE.test(p.note ?? p.name)) return p;
    const was = new Map(pl.cells.map((c) => [`${c.row}:${c.col}`, c]));
    const label = new Map<number, string>();
    for (const c of p.cells) if (c.col === 3 && c.kind !== 'input' && c.text) label.set(c.row, c.text.trim());
    const heads = p.cells.filter((c) => c.kind === 'head');
    const headOf = (c: SheetCell) => heads.filter((h) => h.col === c.col && h.row < c.row).map((h) => h.text).join(' ');
    const cells = p.cells.map((c) => {
      if (c.kind !== 'input' || c.formula != null || !c.key) return c;
      const v = was.get(`${c.row}:${c.key.col}`)?.num;
      if (v == null || Math.abs(v) < 10000) return c;
      const lab = label.get(c.row) ?? '', head = headOf(c);
      const L = sq(lab), Hd = sq(head);
      if (OPENING.test(L) || /기초/.test(Hd) || DATED.test(L) || DIFF.test(Hd)) return c;
      const flow = FLOW.test(L) || FLOW.test(Hd);
      const list = !c.key.flow ? src.end : c.key.to === 'cur' ? src.halfCur : src.halfPrev;
      const s = matchOne(v, flow, list);
      if (s === 'many') { ambiguous++; return c; }
      if (!s) return c;
      const f = Math.sign(s.v) === Math.sign(v) ? s.f : `-(${s.f})`;
      links.push({ sheet: p.name, at: `${colName(c.col)}${c.row}`, note: p.note ?? p.name, label: [lab, head].filter(Boolean).join(' · '), value: v, to: f, what: s.what });
      return { ...c, formula: f, kind: 'linked' as const };
    });
    return { ...p, cells };
  });
  return { plans, links, ambiguous };
}

/** 과목 이름만 — 번호·괄호 꼬리·띄어쓰기를 뗀다(「V.당기순이익(손실)」 → 「당기순이익」). */
const bare = (t: string) => sq(t).replace(/^([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[IVX]+|\d+|\(\d+\))[.)]?/, '').replace(/\(.*?\)$/, '');

/**
 * 같은 금액 줄이 여럿일 때 하나로 좁힌다 — 좁히지 못하면 그대로 돌려준다(→ 비워 둔다).
 *   ① 주석 줄 이름과 과목 이름이 같은 것(「당기순이익」 ↔ 「V.당기순이익(손실)」 — 법인세차감전순이익과 금액이 같다).
 *   ② 같은 시트의 바로 위아래 줄 — 과목이 하나뿐인 소계와 그 과목(「I.원본」·「원본」). 어느 쪽이든 같은 값이다.
 */
function settle(xs: WtbSource[], label: string): WtbSource[] {
  if (xs.length < 2) return xs;
  const L = bare(label);
  if (L.length >= 2) {
    const named = xs.filter((x) => bare(x.what.replace(/^\S+\s*/, '')) === L);
    if (named.length === 1) return named;
  }
  // 보고서 시트의 「Ⅰ.원본 / 원본」 — 과목 하나뿐인 묶음의 소계와 그 과목. 묶음(소계) 쪽을 고른다.
  const HEAD = /^([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[IVX]+)\.|^\(\d+\)/;
  if (xs.length === 2 && xs.every((x) => x.rep)) {
    const at = xs.map((x) => /^(.*)!([A-Z]+)(\d+)$/.exec(x.f));
    if (at[0] && at[1] && at[0][1] === at[1][1]) {
      const [u, d] = Number(at[0][3]) < Number(at[1][3]) ? [0, 1] : [1, 0];
      const name = (x: WtbSource) => sq(x.what.replace(/^\S+\s*/, ''));
      const gap = Number(at[d]![3]) - Number(at[u]![3]);
      if (gap >= 1 && gap <= 3 && HEAD.test(name(xs[u])) && !HEAD.test(name(xs[d]))) return [xs[u]];
    }
  }
  return xs;
}

/**
 * rolled = 이월한 배치(노란 칸이 당기), plain = 이월하지 않은 배치(같은 자리에 작년 값). 자리는 둘이 같다(noteLink 참고).
 * 이미 수식이 든 노란 칸(표준주석엑셀에서 이어받은 것)은 건드리지 않는다.
 */
export function linkToWtb(rolled: SheetPlan[], plain: SheetPlan[], src: WtbSource[], opts: { fund?: boolean } = {}):
  { plans: SheetPlan[]; links: WtbLink[]; ambiguous: number } {
  const links: WtbLink[] = []; let ambiguous = 0;
  const plans = rolled.map((p, i) => {
    const pl = plain[i];
    if (!pl || SKIP_NOTE.test(p.note ?? p.name)) return p;
    const was = new Map(pl.cells.map((c) => [`${c.row}:${c.col}`, c]));
    const label = new Map<number, string>();
    for (const c of p.cells) if (c.col === 3 && c.kind !== 'input' && c.text) label.set(c.row, c.text.trim());
    const heads = p.cells.filter((c) => c.kind === 'head');
    const headOf = (c: SheetCell) => heads.filter((h) => h.col === c.col && h.row < c.row).map((h) => h.text).join(' ');
    // 머리 줄 — 이 칸 위에서 가장 가까운 머리(표 하나의 머리). 「<당기>」·「<전기>」 두 표가 한 시트에 있어도 제 표의 머리만 본다.
    const nearHead = (c: SheetCell) => heads.filter((h) => h.col === c.col && h.row < c.row).sort((a, b) => b.row - a.row)[0];
    const inputs = p.cells.filter((x) => x.kind === 'input');
    /** 당기 기초 칸 — 짝 기말 칸의 작년 값으로 정산표 잔액 줄을 찾아 그 줄의 전기 열(작년 수정후)에 잇는다. */
    const opening = (c: SheetCell, lab: string, head: string): SheetCell => {
      let partner: SheetCell | undefined;
      if (/기초/.test(sq(head))) {
        // 열 머리가 기초 → 같은 줄, 같은 머리 줄의 「기말」 열(가장 가까운 것).
        const hr = nearHead(c)?.row;
        partner = inputs.filter((x) => x.row === c.row && x.col !== c.col && nearHead(x)?.row === hr && /기말/.test(sq(nearHead(x)?.text ?? '')) && !/기초/.test(sq(nearHead(x)?.text ?? '')))
          .sort((a, b) => Math.abs(a.col - c.col) - Math.abs(b.col - c.col))[0];
      } else {
        // 줄 이름이 기초 → 같은 열, 아래로 가장 가까운 「기말」 줄(다음 기초 줄 전까지).
        const rows = [...label.entries()].filter(([r]) => r > c.row).sort((a, b) => a[0] - b[0]);
        const stop = rows.find(([, t]) => OPENING.test(sq(t)))?.[0] ?? Infinity;
        const end = rows.find(([r, t]) => r < stop && /기말/.test(sq(t)) && !DATED.test(sq(t)))?.[0];
        if (end != null) partner = inputs.find((x) => x.row === end && x.col === c.col);
      }
      if (!partner) return c;
      const v = was.get(`${partner.row}:${partner.col}`)?.num;
      if (v == null || Math.abs(v) < 10000) return c;
      const k = v % 1000 === 0 ? 1000 : 1;
      const hit = src.filter((s) => s.fp && !s.pl && Math.round(Math.abs(s.v) / k) * k === Math.abs(v));
      const uniq = (xs: WtbSource[]) => [...new Map(xs.map((x) => [x.fp, x])).values()];
      const rep = uniq(hit.filter((s) => s.rep));
      const pick = rep.length ? rep : uniq(hit);
      if (pick.length !== 1) { if (pick.length > 1) ambiguous++; return c; }
      const s = pick[0];
      const f = Math.sign(s.v) === Math.sign(v) ? s.fp! : `-(${s.fp})`;
      links.push({ sheet: p.name, at: `${colName(c.col)}${c.row}`, note: p.note ?? p.name, label: [lab, head].filter(Boolean).join(' · ') + ' (작년 기말)', value: v, to: f, what: `${s.what} · 전기` });
      return { ...c, formula: f, kind: 'linked' as const };
    };
    const cells = p.cells.map((c) => {
      if (c.kind !== 'input' || c.formula != null) return c;
      const lab = label.get(c.row) ?? '', head = headOf(c);
      const L = sq(lab), Hd = sq(head);
      if (DATED.test(L) || DIFF.test(Hd)) return c;
      // 기초 칸은 제 작년 값(작년 기초)이 0 이어도 짝 기말로 잇는다 — 작년에 새로 생긴 계정.
      if (OPENING.test(L) || /기초/.test(Hd)) return opening(c, lab, head);
      const v = was.get(`${c.row}:${c.col}`)?.num;
      if (v == null || Math.abs(v) < 10000) return c;
      const flow = FLOW.test(L) || FLOW.test(Hd);
      const k = v % 1000 === 0 ? 1000 : 1;
      const hit = src.filter((s) => (!flow || s.pl) && Math.round(Math.abs(s.v) / k) * k === Math.abs(v));
      const uniq = (xs: WtbSource[]) => [...new Map(xs.map((x) => [x.f, x])).values()];
      const rep = uniq(hit.filter((s) => s.rep));
      const pick = opts.fund ? settle(rep.length ? rep : uniq(hit), lab) : (rep.length ? rep : uniq(hit));
      if (pick.length !== 1) { if (pick.length > 1) ambiguous++; return c; }
      const s = pick[0];
      const f = Math.sign(s.v) === Math.sign(v) ? s.f : `-(${s.f})`;
      links.push({ sheet: p.name, at: `${colName(c.col)}${c.row}`, note: p.note ?? p.name, label: [lab, head].filter(Boolean).join(' · '), value: v, to: f, what: s.what });
      return { ...c, formula: f, kind: 'linked' as const };
    });
    return { ...p, cells };
  });
  return { plans, links, ambiguous };
}

/** 「정산표 연결」 확인 시트 — 무엇을 어디에 이었는지. 칸을 누르면 그 주석 칸으로 간다. */
export function linkListSheet(links: WtbLink[], name = '정산표연결'): SheetPlan {
  const cells: SheetCell[] = [
    { row: 1, col: 2, text: '◀ 주석목록', kind: 'link', link: INDEX_SHEET },
    { row: 2, col: 2, text: '정산표연결', kind: 'title' },
    { row: 3, col: 2, text: `작년 금액이 같은 정산표 줄을 찾아 당기 칸에 수식을 걸었습니다(${links.length}칸, 파란 칸). 틀린 짝은 그 칸을 지우고 노란 칸처럼 채우십시오.`, kind: 'para' },
    ...['주석', '칸', '항목', '작년 값', '연결한 정산표 줄', '수식'].map((t, k) => ({ row: 5, col: 2 + k, text: t, kind: 'head' as const })),
  ];
  links.forEach((l, i) => {
    const r = 6 + i;
    cells.push(
      { row: r, col: 2, text: l.note, kind: 'text' },
      { row: r, col: 3, text: l.at, kind: 'link', link: l.sheet, linkAt: l.at },
      { row: r, col: 4, text: l.label, kind: 'text' },
      { row: r, col: 5, text: '', num: l.value, kind: 'num' },
      { row: r, col: 6, text: l.what, kind: 'text' },
      { row: r, col: 7, text: `=${l.to}`, kind: 'text' },
    );
  });
  return { name, cells, lastRow: 5 + links.length };
}

/**
 * 정산표에 붙어 있는 **옛 작업 시트** 후보 — 정산표 표(WBS·WPL·WMS)·보고서·자본변동표·현금흐름표·A500 이 아니고,
 * 남은 시트의 수식이 가리키지 않는 시트. refBy 가 있으면 지울 수 없다(그 시트가 #REF! 가 된다).
 */
export function leftoverSheets(book: SheetData[], drop: Set<string> = new Set()): { name: string; refBy: string[]; core: boolean }[] {
  const core = (sh: SheetData) => /^(보고서|SCE|SCF|WCF|A500|WBS|WPL|WMS)/i.test(sh.name) || !!readLayout(sh);
  return book.map((sh) => {
    const refBy = book.filter((o) => o.name !== sh.name && !drop.has(o.name)).filter((o) => [...o.cells.values()].some((c) =>
      c.formula && (c.formula.includes(`${q(sh.name)}!`) || new RegExp(`(^|[^A-Za-z0-9_가-힣.'])${sh.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}!`).test(c.formula)))).map((o) => o.name);
    return { name: sh.name, refBy, core: core(sh) };
  });
}
