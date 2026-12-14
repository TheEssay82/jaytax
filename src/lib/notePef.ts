/**
 * PEF·SPC 주석 — 노란 칸에 **계산식**을 넣는다(② 주석 엑셀 준비, 2026-12-15).
 *
 * 정산표에 줄이 없는 숫자들이다. 정산표 연결(noteWtbLink)이 순자산·원본·당기순이익을 이어 주면,
 * 나머지는 그 칸들로 셈이 된다:
 *   · 기준가격      = 순자산 ÷ 총출자좌수
 *   · 좌당순이익    = 당기순이익 ÷ 가중평균유통출자좌수
 *   · 가중평균좌수  = Σ(출자좌수 × 일수) ÷ Σ일수 — 구간표. 일수는 「2025.01.01~2025.11.20」 글자에서 센다
 *   · 처분계산서    = 전기이월(작년 차기이월) · Ⅰ = 세부 합 · Ⅲ = Ⅰ − Ⅱ
 *   · 약정금비율    = 사원 출자약정금 ÷ 합계 × 100
 *
 * **노란 칸만** 바꾼다 — 정산표에 이은 파란 칸·표준주석엑셀에서 받은 수식(noteInherit)은 그대로 둔다.
 * 바꾼 칸은 흰 바탕 수식 칸(합계 SUM 과 같은 'num')이 된다. 사람이 덮어써도 ④ 는 엑셀 값을 그대로 쓴다.
 *
 * 소수 자릿수는 **작년 칸대로** 반올림한다 — ④ 는 엑셀 값의 자릿수를 다 쓰므로(numText) 반올림하지
 * 않으면 1.94153… 이 그대로 들어간다.
 */
import { colName, type SheetCell, type SheetPlan } from './noteSheet.ts';
import { FUND_RE } from './dsdBlocks.ts';

const sq = (s?: string) => (s ?? '').replace(/\s+/g, '');

class Grid {
  private at = new Map<string, number>();
  cells: SheetCell[];
  constructor(cells: SheetCell[]) { this.cells = cells; cells.forEach((c, i) => this.at.set(`${c.row}:${c.col}`, i)); }
  get(r: number, c: number): SheetCell | undefined { const i = this.at.get(`${r}:${c}`); return i == null ? undefined : this.cells[i]; }
  label(r: number): string { return sq(this.get(r, 3)?.text); }
  /** 노란 칸이면 수식을 넣는다. 아니면 그대로 */
  set(r: number, c: number, formula: string): boolean {
    const i = this.at.get(`${r}:${c}`);
    if (i == null || this.cells[i].kind !== 'input') return false;
    this.cells[i] = { ...this.cells[i], formula, kind: 'num', text: '', num: undefined };
    return true;
  }
  isInput(r: number, c: number): boolean { return this.get(r, c)?.kind === 'input'; }
  rows(): number[] { return [...new Set(this.cells.map((c) => c.row))].sort((a, b) => a - b); }
  /** 그 줄에서 첫 노란 칸 열 — 당기 칸 */
  firstInput(r: number): number | null {
    const cs = this.cells.filter((c) => c.row === r && c.col > 3 && c.kind === 'input').map((c) => c.col);
    return cs.length ? Math.min(...cs) : null;
  }
  find(re: RegExp, from = 0): number | null { for (const r of this.rows()) if (r > from && re.test(this.label(r))) return r; return null; }
}

/** 작년 값의 소수 자릿수 — 같은 줄 오른쪽(전기) 숫자에서. 못 찾으면 dflt */
function decimalsAt(g: Grid, r: number, col: number, dflt: number): number {
  for (const c of g.cells) {
    if (c.row !== r || c.col <= col || c.kind !== 'num' || c.num == null || c.formula) continue;
    const m = /\.(\d+)$/.exec(String(c.num));
    return m ? m[1].length : dflt;
  }
  return dflt;
}

/** 「50,100,000,000좌」 같은 글자 칸도 숫자로 */
const asNum = (ref: string) => `(SUBSTITUTE(SUBSTITUTE(${ref},"좌",""),",","")*1)`;

function basePrice(g: Grid): number {
  const net = g.find(/^순자산/), units = g.find(/^총출자좌수/), price = g.find(/^기준가격/);
  if (net == null || units == null || price == null) return 0;
  const col = g.firstInput(price); if (col == null) return 0;
  const C = colName(col), d = decimalsAt(g, price, col, 4);
  return g.set(price, col, `IFERROR(ROUND(${C}${net}/${asNum(`${C}${units}`)},${d}),"")`) ? 1 : 0;
}

/** 「2025.01.01~2025.11.20」 → 일수. 엑셀이 읽게 ISO 날짜로 바꿔 뺀다 */
const daysOf = (ref: string) =>
  `IFERROR(DATEVALUE(SUBSTITUTE(TRIM(MID(${ref},FIND("~",${ref})+1,20)),".","-"))-DATEVALUE(SUBSTITUTE(TRIM(LEFT(${ref},FIND("~",${ref})-1)),".","-"))+1,"")`;

function perUnit(g: Grid): number {
  let n = 0;
  const ni = g.find(/^당기순이익/), wa = g.find(/^가중평균(유통)?출자좌수$/), eps = g.find(/^좌당순(이익|손실)/);
  // 구간표 — 「출자좌수 | 일수 | 가중평균출자좌수」 머리 아래 날짜 구간 줄
  let head: number | null = null, cU = 0, cD = 0, cW = 0;
  for (const r of g.rows()) {
    const hs = g.cells.filter((c) => c.row === r && c.kind === 'head');
    const u = hs.find((c) => sq(c.text) === '출자좌수'), d = hs.find((c) => sq(c.text) === '일수'), w = hs.find((c) => /^가중평균/.test(sq(c.text)));
    if (u && d && w) { head = r; cU = u.col; cD = d.col; cW = w.col; break; }
  }
  let curWeighted: string | null = null;
  if (head != null) {
    const body: number[] = [];
    for (const r of g.rows()) { if (r <= head) continue; if (!/^\d{4}[./-]\d{1,2}[./-]\d{1,2}~/.test(g.label(r))) break; body.push(r); }
    for (const r of body) if (g.set(r, cD, daysOf(`C${r}`))) n++;
    // 가중평균 칸은 묶음의 첫 줄에만 있다(아래 줄은 병합) — 다음 가중평균 칸 앞까지가 한 묶음
    const starts = body.filter((r) => g.get(r, cW));
    starts.forEach((s, i) => {
      const end = (i + 1 < starts.length ? starts[i + 1] : body[body.length - 1] + 1) - 1;
      const U = colName(cU), D = colName(cD);
      if (g.set(s, cW, `IFERROR(ROUND(SUMPRODUCT(${U}${s}:${U}${end},${D}${s}:${D}${end})/SUM(${D}${s}:${D}${end}),0),"")`)) n++;
      curWeighted = `${colName(cW)}${s}`;
    });
  }
  if (wa != null && curWeighted) {
    const col = g.firstInput(wa);
    if (col != null) {
      // 작년 칸이 「…좌」 글자였으면 글자로 이어 쓴다
      const prevText = g.cells.some((c) => c.row === wa && c.col > col && /좌\s*$/.test(c.text ?? ''));
      if (g.set(wa, col, prevText ? `IF(${curWeighted}="","",TEXT(${curWeighted},"#,##0")&"좌")` : curWeighted)) n++;
    }
  }
  if (ni != null && wa != null && eps != null) {
    const col = g.firstInput(eps);
    if (col != null) {
      // 「0.2780」 은 숫자로 0.278 — 셋째 자리로 줄지 않게 넷째 자리는 지킨다
      const C = colName(col), d = Math.max(decimalsAt(g, eps, col, 4), 4);
      if (g.set(eps, col, `IFERROR(ROUND(${C}${ni}/${asNum(`${C}${wa}`)},${d}),"")`)) n++;
    }
  }
  return n;
}

/**
 * 이익잉여금처분계산서·결손금처리계산서(PEF) · 미처분이익잉여금·미처리결손금(SPC — 처분 없이 Ⅰ → Ⅱ 차기이월).
 *   Ⅰ 소계 = 세부 합 · (Ⅲ 이 있으면) Ⅱ 소계 = 세부 합, Ⅲ = Ⅰ − Ⅱ · (Ⅱ 가 차기이월이면) Ⅱ = Ⅰ
 *   전기이월 = 작년 차기이월(마지막 줄의 전기 소계 — 당기 소계 칸 오른쪽 첫 숫자). 첫해라 전기 칸이 없으면 둔다.
 */
function appropriation(g: Grid): number {
  let n = 0;
  const ROMAN = /^(Ⅰ|Ⅱ|Ⅲ|Ⅳ|Ⅴ|I|II|III|IV|V)\./;
  const R1 = g.find(/^(Ⅰ|I)\./), R2 = R1 == null ? null : g.find(/^(Ⅱ|II)\./, R1), R3 = R2 == null ? null : g.find(/^(Ⅲ|III)\./, R2);
  if (R1 == null || R2 == null) return 0;
  // 당기 두 칸 — 세부(왼쪽)·소계(오른쪽). Ⅰ 줄의 노란 칸 둘(천원 주석은 오른쪽 원 단위 입력 칸)
  const ins = g.cells.filter((c) => c.row === R1 && c.col > 3 && c.kind === 'input').map((c) => c.col).sort((a, b) => a - b);
  if (ins.length < 2) return 0;
  const [dC, sC] = ins; const D = colName(dC), S = colName(sC);
  const details = (a: number, b: number) => g.rows().filter((r) => r > a && r < b && !!g.label(r) && !ROMAN.test(g.label(r)));
  const d1 = details(R1, R2);
  if (d1.length && g.set(R1, sC, `SUM(${D}${d1[0]}:${D}${d1[d1.length - 1]})`)) n++;
  let last = R2;
  if (R3 != null) {
    const d2 = details(R2, R3);
    if (d2.length && g.set(R2, sC, `SUM(${D}${d2[0]}:${D}${d2[d2.length - 1]})`)) n++;
    if (/차기이월/.test(g.label(R3)) && g.set(R3, sC, `${S}${R1}-${S}${R2}`)) n++;
    last = R3;
  } else if (/차기이월/.test(g.label(R2)) && g.set(R2, sC, `${S}${R1}`)) n++;
  const carry = d1.find((r) => /^(\d+\.)?전기이월/.test(g.label(r)));
  const prev = g.cells.find((c) => c.row === last && c.col > sC && c.kind === 'num' && c.num != null && !c.formula);
  if (carry != null && prev && g.set(carry, dC, `${colName(prev.col)}${last}`)) n++;
  return n;
}

/** 「사원명 | 출자약정금 | 약정금비율」 표 — 비율을 셈으로 */
function commitment(g: Grid): number {
  let n = 0;
  for (const r of g.rows()) {
    const hs = g.cells.filter((c) => c.row === r && c.kind === 'head');
    const amt = hs.find((c) => /^출자약정금/.test(sq(c.text))), ratio = hs.find((c) => /약정금비율|출자비율|지분율/.test(sq(c.text)));
    if (!amt || !ratio) continue;
    const body: number[] = [];
    for (const x of g.rows()) { if (x <= r) continue; if (!g.label(x)) break; body.push(x); if (/^합계$|^계$|^합 ?계/.test(g.label(x))) break; }
    const tot = body.find((x) => /^합계$|^계$/.test(g.label(x)));
    if (tot == null) continue;
    const members = body.filter((x) => x < tot), A = colName(amt.col), P = colName(ratio.col);
    if (!members.length) continue;
    if (g.set(tot, amt.col, `SUM(${A}${members[0]}:${A}${members[members.length - 1]})`)) n++;
    const d = 2; // 「0.20」 — 숫자로 읽으면 0.2 라 작년 칸에서 자릿수를 셀 수 없다. 비율은 소수 둘째 자리
    for (const m of members) if (g.set(m, ratio.col, `IF(N(${A}$${tot})=0,"",ROUND(${A}${m}/${A}$${tot}*100,${d}))`)) n++;
    if (g.set(tot, ratio.col, `SUM(${P}${members[0]}:${P}${members[members.length - 1]})`)) n++;
  }
  return n;
}

/** PEF·SPC 보고서인가 — 주석 글(일반사항)에 펀드·투자목적회사라고 적혀 있다(dsdBlocks.isFundReport 와 같은 말). */
export function isFundPlans(plans: SheetPlan[]): boolean {
  return plans.slice(0, 3).some((p) => p.cells.some((c) => c.kind === 'para' && FUND_RE.test(c.text ?? '')));
}

/**
 * PEF·SPC 주석 계산식 — 정산표 연결(linkToWtb) 다음에 부른다. 노란 칸 몇 개를 수식으로 바꿨는지 함께.
 * 일반회사 보고서에는 부르지 않는다(isFundReport).
 */
export function pefFormulas(plans: SheetPlan[]): { plans: SheetPlan[]; filled: number } {
  let filled = 0;
  const out = plans.map((p) => {
    const t = sq(p.note ?? '');
    if (!t) return p;
    const g = new Grid([...p.cells]);
    let n = 0;
    if (/기준가격/.test(t)) n += basePrice(g);
    if (/좌당순(이익|손실)/.test(t)) n += perUnit(g);
    if (/(이익잉여금처분|결손금처리)계산서|미처분이익잉여금|미처리결손금/.test(t)) n += appropriation(g);
    n += commitment(g);
    filled += n;
    return n ? { ...p, cells: g.cells } : p;
  });
  return { plans: out, filled };
}
