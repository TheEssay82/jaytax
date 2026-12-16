// 계획단계 맞추기 — 이월한 계획조서의 날짜·연도·팀·숫자를 올해 것으로(사용자 2026-12-04 더그림). 순수 모듈.
//
// 이월본은 작년 글을 그대로 들고 온다. 해마다 손으로 고치던 칸을 JAYTAX 가 아는 값으로 후보를 낸다(「☑ 체크·문구 가져오기」에서 골라 넣음):
//   ① 2110-1 감사업무팀 토의(TPE) — 토의일 = 감사계획일, 토의참여자 = 업무수행이사 + 다른 회계사 둘, 논의된 문제 「○○○○ 감사계획」 연도
//   ③ kick-off meeting 회의록 — 일시 = 감사계획일, 감사일정: 계획 수립일 · 중간(당해) · 재고·현금실사(다음해, 없으면 n/a) · 기말(다음해)
//   ④ 2110-2 계약후 감사위험 재평가 — 당기 감사유형(표지 수임구분), 전기 감사보고서일자(전기 DSD), 계약후 뉴스 확인 3회 시점
//   ⑤ 2120B 재무비율분석 — 당기·전기 입력칸을 2120A(위험평가 분석적절차) 금액으로
// 값의 출처: 2110 웹 조서 「감사일정」, 당기 세팅의 업무수행이사, 2120A 웹 조서 줄, 전기 DSD.
import type { SheetData } from './xlsxRead';
import type { MarkCandidate } from './gwpBorrowMarks';
import { excelSerial } from './xlsxCells';

/** 감사팀 회계사 — 업무수행이사를 뺀 둘이 토의참여자(사용자 2026-12-04 「올해는 조현규가 업무수행이사이므로 업무수행이사, 정우철, 김준성」). */
export const AUDIT_CPAS = ['조현규', '정우철', '김준성'];

export interface PlanContext {
  fy: number;
  partner: string | null;
  firstYear: boolean | null;
  /** 2110 감사일정 — 라벨 → 값(「감사계획」 2026-04-23, 「중간감사」 2026년 11월 …) */
  schedule: Record<string, string>;
  /** 전기 감사보고서일 「2026-03-20」 */ priorReportDate?: string | null;
  /** 2120A 줄 — 금액은 원 */ fsRows?: { label: string; fsli?: string; group?: string; sec?: string; pl?: boolean; cur: number | null; prev: number | null }[];
}

const split = (r: string) => { const m = /^([A-Z]+)(\d+)$/.exec(r)!; return { col: m[1], row: Number(m[2]) }; };
const colNum = (c: string) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colName = (n: number) => { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const right = (ref: string, k = 1) => { const { col, row } = split(ref); return `${colName(colNum(col) + k)}${row}`; };
const norm = (s: string) => s.replace(/\s/g, '');
const textAt = (s: SheetData, ref: string) => s.cells.get(ref)?.text ?? '';

/** 「2026-04-23」 → { y, m, d } */
function ymdOf(iso: string | undefined): { y: number; m: number; d: number } | null {
  const m = /(20\d{2})\D+(\d{1,2})\D+(\d{1,2})/.exec(iso ?? '');
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
}
/** 「2026년 11월」·「2027년 1월초」 → 달 */
const monthOf = (t: string | undefined) => Number(/(\d{1,2})\s*월/.exec(t ?? '')?.[1] ?? NaN);
const isNA = (t: string | undefined) => !t || /^\s*(n\/?a|해당\s*없음|-)\s*$/i.test(t);
/** 글 안의 20XX 해를 모두 y 로 */
const setYear = (t: string, y: number) => t.replace(/20\d{2}/g, String(y));

const cand = (s: SheetData, ref: string, to: string, what: string, extra: Partial<MarkCandidate> = {}): MarkCandidate | null => {
  const from = s.cells.get(ref)?.text ?? (s.cells.get(ref)?.num != null ? String(s.cells.get(ref)!.num) : '');
  if (extra.num != null ? s.cells.get(ref)?.num === extra.num : from === to) return null;
  return { sheet: s.name, ref, from, to, what: [what], source: '계획단계 맞추기', ...extra };
};
/** 일정 글에 일수가 없고 작년 글에 「(1일 동안)」이 있으면 그 꼴을 이어 붙인다 */
const withDays = (sched: string, cur: string) => {
  if (/일\s*(동안|간)/.test(sched)) return sched;
  const tail = /\(\s*\d+\s*일\s*동안\s*\)\s*$/.exec(cur)?.[0];
  return tail ? `${sched}${tail}` : sched;
};
const planLabel = (s: Record<string, string>, re: RegExp) => Object.entries(s).find(([k]) => re.test(norm(k)))?.[1];

// ── ① 2110-1 TPE ──────────────────────────────────────
export function refresh2110_1(sheet: SheetData, ctx: PlanContext): MarkCandidate[] {
  const plan = ymdOf(planLabel(ctx.schedule, /감사계획/));
  const others = ctx.partner ? AUDIT_CPAS.filter((x) => x !== ctx.partner).slice(0, 2) : [];
  const people = others.length ? `업무수행이사, ${others.join(', ')}` : null;
  const out: (MarkCandidate | null)[] = [];
  for (const [ref, v] of sheet.cells) {
    const t = v.text ?? '';
    if (v.formula != null || !/토의일\s*:/.test(t)) continue;
    if (norm(t) === '토의일:') {                                    // 소규모 양식 — 라벨 칸 오른쪽이 값
      const vRef = right(ref);
      if (plan) out.push(cand(sheet, vRef, `${plan.y}.${plan.m}.${plan.d}`, '토의일 = 감사계획일'));
      const row = split(ref).row;
      const lab = (k: number, re: RegExp) => { const r = `${split(ref).col}${row + k}`; return re.test(norm(textAt(sheet, r))) ? right(r) : null; };
      const pRef = lab(1, /^토의참여자/); if (pRef && people) out.push(cand(sheet, pRef, people, '토의참여자'));
      const qRef = lab(2, /^논의된문제/);
      if (qRef) { const cur = textAt(sheet, qRef); if (!cur.trim() || /^\s*20\d{2}\s*감사계획\s*$/.test(cur)) out.push(cand(sheet, qRef, `${ctx.fy} 감사계획`, '논의된 문제 연도')); }
      continue;
    }
    // 일반 양식 — 한 칸에 여러 줄
    let to = t;
    if (plan) to = to.replace(/토의일\s*:[^\n\r]*/, `토의일: ${plan.y}.${plan.m}.${plan.d}`);
    if (people) to = to.replace(/토의참여자\s*:[^\n\r]*/, `토의참여자: ${people}`);
    to = to.replace(/(논의된\s*문제\s*:\s*)20\d{2}(\s*감사계획)/, `$1${ctx.fy}$2`);
    out.push(cand(sheet, ref, to, 'TPE 토의일·참여자·연도'));
  }
  return out.filter((x): x is MarkCandidate => !!x);
}

// ── ③ kick-off meeting 회의록 ─────────────────────────
export function refreshKickoff(sheet: SheetData, ctx: PlanContext): MarkCandidate[] {
  const planIso = planLabel(ctx.schedule, /감사계획/);
  const plan = ymdOf(planIso);
  const mid = planLabel(ctx.schedule, /중간감사/);
  const inv = planLabel(ctx.schedule, /재고/);
  const fin = planLabel(ctx.schedule, /기말감사/);
  const out: (MarkCandidate | null)[] = [];
  for (const [ref, v] of sheet.cells) {
    if (v.formula != null) continue;
    const label = norm(v.text ?? '');
    const vRef = right(ref);
    const cur = textAt(sheet, vRef);
    if (/^일시:?$/.test(label) && plan) {
      const serial = excelSerial(`${plan.y}-${String(plan.m).padStart(2, '0')}-${String(plan.d).padStart(2, '0')}`);
      if (serial != null) out.push(cand(sheet, vRef, `${plan.y}-${plan.m}-${plan.d}`, '일시 = 감사계획일', { num: serial, date: true }));
    } else if (/^-?감사계획수립/.test(label) && plan) {
      const tail = /까지\s*$/.test(cur) ? '까지' : '';
      out.push(cand(sheet, vRef, `${plan.y}년 ${plan.m}월 ${plan.d}일${tail}`, '감사계획 수립일'));
    } else if (/^-?중간감사/.test(label)) {
      // 2110 감사일정이 있으면 그 날짜가 먼저 — 작년 글의 연도만 바꾸면 날·일수가 작년 그대로 남는다(사용자 2026-12-16 알엑스씨)
      if (mid && !isNA(mid)) out.push(cand(sheet, vRef, withDays(mid, cur), '중간감사(2110 감사일정)'));
      else if (cur.trim() && /20\d{2}/.test(cur)) out.push(cand(sheet, vRef, setYear(cur, ctx.fy), '중간감사 연도'));
    } else if (/^-?(재고실사|현금실사)/.test(label)) {
      const isInv = /재고/.test(label);
      if (isInv && inv && !isNA(inv)) out.push(cand(sheet, vRef, withDays(inv, cur), '재고실사(2110 감사일정)'));
      else if (/20\d{2}/.test(cur)) out.push(cand(sheet, vRef, setYear(cur, ctx.fy + 1), `${isInv ? '재고' : '현금'}실사 다음해`));
      else if (!cur.trim()) out.push(cand(sheet, vRef, 'n/a', `${isInv ? '재고' : '현금'}실사 해당 없음`));
    } else if (/^-?기말감사/.test(label)) {
      if (fin && !isNA(fin)) out.push(cand(sheet, vRef, withDays(fin, cur), '기말감사(2110 감사일정)'));
      else if (/20\d{2}/.test(cur)) out.push(cand(sheet, vRef, setYear(cur, ctx.fy + 1), '기말감사 다음해'));
    }
  }
  return out.filter((x): x is MarkCandidate => !!x);
}

// ── ④ 2110-2 계약후 감사위험 재평가 ───────────────────
export function refresh2110_2(sheet: SheetData, ctx: PlanContext): MarkCandidate[] {
  const plan = ymdOf(planLabel(ctx.schedule, /감사계획/));
  const midM = monthOf(planLabel(ctx.schedule, /중간감사/));
  const finM = monthOf(planLabel(ctx.schedule, /기말감사/));
  const out: (MarkCandidate | null)[] = [];
  for (const [ref, v] of sheet.cells) {
    if (v.formula != null) continue;
    const t = v.text ?? '';
    const label = norm(t);
    if (label === '당기감사유형' && ctx.firstYear != null) {
      out.push(cand(sheet, right(ref), ctx.firstYear ? '초도감사' : '계속감사', '당기 감사유형(표지 수임구분)'));
    } else if (label === '감사보고서일자' && ctx.priorReportDate) {
      const serial = excelSerial(ctx.priorReportDate);
      if (serial != null) out.push(cand(sheet, right(ref), ctx.priorReportDate, '전기 감사보고서일(전기 DSD)', { num: serial, date: true }));
    } else if (/^감사계획전\(/.test(label) && plan) {
      out.push(cand(sheet, ref, `감사계획전(${plan.m}월 ${plan.d}일)`, '뉴스 확인 — 감사계획일'));
    } else if (/^중간감사전\(/.test(label) && !Number.isNaN(midM)) {
      out.push(cand(sheet, ref, t.replace(/\(\s*\d{1,2}\s*월[^)]*\)/, `( ${midM}월  일)`), '뉴스 확인 — 중간감사 달(날짜는 채움)'));
    } else if (/^(입증감사전|기말감사전)\(/.test(label) && !Number.isNaN(finM)) {
      out.push(cand(sheet, ref, t.replace(/\(\s*\d{1,2}\s*월[^)]*\)/, `( ${finM}월  일)`), '뉴스 확인 — 기말감사 달(날짜는 채움)'));
    }
  }
  return out.filter((x): x is MarkCandidate => !!x);
}

// ── ⑤ 2120B 재무비율분석 ──────────────────────────────
type FsRow = NonNullable<PlanContext['fsRows']>[number];
/** 2120A 줄 → 2120B 입력 항목(원). 못 구하면 null. */
export function ratioInputs(rows: FsRow[], which: 'cur' | 'prev'): Record<string, number | null> {
  const v = (r: FsRow) => r[which] ?? 0;
  // 2120A 줄은 계정 단위(합계 줄 없음) — 묶음(group)·구분(sec)으로 더한다.
  const lab = (r: FsRow) => norm(r.label).replace(/^[IVXⅠ-Ⅹ]+\./, '');
  const g = (r: FsRow) => norm(r.group ?? '');
  const sum = (rs: FsRow[]) => (rs.some((r) => r[which] != null) ? rs.reduce((n, r) => n + v(r), 0) : null);
  const bs = rows.filter((r) => !r.pl);
  const pl = rows.filter((r) => r.pl);
  const by = (pool: FsRow[], re: RegExp) => sum(pool.filter((r) => re.test(lab(r))));
  const assets = bs.filter((r) => /자산/.test(r.sec ?? ''));
  const liabs = bs.filter((r) => /부채/.test(r.sec ?? ''));
  const caRows = assets.filter((r) => /유동자산/.test(g(r)) && !/비유동/.test(g(r)));
  const ca = sum(caRows);
  const nca = sum(assets.filter((r) => !caRows.includes(r)));
  const inv = by(caRows, /^재고자산/);
  const clRows = liabs.filter((r) => /유동부채/.test(g(r)) && !/비유동/.test(g(r)));
  const cl = sum(clRows);
  const ncl = sum(liabs.filter((r) => !clRows.includes(r)));
  const eq = sum(bs.filter((r) => /자본/.test(r.sec ?? '')));
  const plg = (re: RegExp) => sum(pl.filter((r) => re.test(g(r))));
  const sales = plg(/매출액|영업수익/);
  const cogs = plg(/매출원가/);
  const sga = plg(/판매비와관리비|판관비/);
  // 2단계 표시(영업수익 − 영업비용, 태양빛 FY2026 사용자 2026-12-11) — 매출원가·판관비 묶음 없이 「영업비용」 하나.
  const opex = cogs == null && sga == null ? plg(/영업비용/) : null;
  const nonOpIn = plg(/영업외수익|기타수익|금융수익/);
  const nonOpOut = plg(/영업외비용|기타비용|금융비용|금융원가/);
  const tax = sum(pl.filter((r) => /법인세비용|법인세등/.test(lab(r))));
  const interest = by(pl, /^이자비용/);
  const fin = plg(FIN) ?? interest;   // 금융비용 = 2120A 금융비용 묶음의 계정 합(구성은 옆 칸에 계정명으로, 사용자 2026-12-04)
  const op = sales != null ? sales - (opex ?? (cogs ?? 0) + (sga ?? 0)) : null;
  const pretax = op != null ? op + (nonOpIn ?? 0) - (nonOpOut ?? 0) : null;
  const net = pretax != null ? pretax - (tax ?? 0) : null;
  const one = (re: RegExp, pool = bs) => by(pool, re);
  return {
    유동자산: ca, 당좌자산: ca != null ? ca - (inv ?? 0) : null, 매출채권: one(/^(매출채권|대손충당금-매출채권)$/, caRows), 재고자산: inv, 비유동자산: nca,
    장기매출채권: one(/장기매출채권/), 총자산: ca != null || nca != null ? (ca ?? 0) + (nca ?? 0) : null,
    유동부채: cl, 단기차입금: one(/^단기차입금/), 유동성장기부채: one(/유동성장기/), 비유동부채: ncl, 사채: one(/^사채/),
    전환사채등신종사채: one(/전환사채|신종사채|신주인수권부사채/), 장기차입금: one(/^장기차입금/), '자기자본(자본총계)': eq,
    매출액: sales, 매출총이익: sales != null ? sales - (cogs ?? 0) : null, 영업손익: op, 이자비용: interest, 금융비용: fin,
    법인세차감전순이익: pretax, 당기순이익: net,
  };
}

const FIN = /금융비용|금융원가/;
/** 2120A 금융비용 묶음의 계정들 — 2120B 금융비용 옆에 이름·금액으로 적는다. */
export function financeParts(rows: FsRow[], which: 'cur' | 'prev'): string {
  const parts = rows.filter((r) => r.pl && FIN.test(norm(r.group ?? '')) && r[which]);
  const list = parts.length ? parts : rows.filter((r) => r.pl && /^이자비용/.test(norm(r.label)) && r[which]);
  return list.map((r) => `${norm(r.label)} ${r[which]!.toLocaleString('ko-KR')}`).join(' + ') || '없음';
}

export function refresh2120B(sheet: SheetData, ctx: PlanContext): MarkCandidate[] {
  if (!ctx.fsRows?.length) return [];
  const cur = ratioInputs(ctx.fsRows, 'cur'), prev = ratioInputs(ctx.fsRows, 'prev');
  const out: (MarkCandidate | null)[] = [];
  for (const [ref, v] of sheet.cells) {
    if (v.formula != null || !v.text) continue;
    const { col } = split(ref);
    if (col !== 'I' && col !== 'K') continue;                       // I = 당기 항목(값 J) · K = 전기 항목(값 L)
    const key = Object.keys(cur).find((k) => norm(k) === norm(v.text!));
    if (!key) continue;
    const val = (col === 'I' ? cur : prev)[key];
    const curRef = right(ref);
    // 2120A 에 그 계정이 없으면 0 — 작년 숫자가 남지 않게(빈 칸은 그대로)
    const n = val ?? (sheet.cells.get(curRef)?.num != null ? 0 : null);
    if (n == null) continue;
    out.push(cand(sheet, curRef, n.toLocaleString('ko-KR'), `${col === 'I' ? '당기' : '전기'} ${key}(2120A)`, { num: Math.round(n) }));
    // 전기 열 항목 이름이 비어 있는 줄(I 만 있는 줄)은 L 에도 전기 값
    if (col === 'I' && !sheet.cells.get(right(ref, 2))?.text && prev[key] != null) {
      out.push(cand(sheet, right(ref, 3), prev[key]!.toLocaleString('ko-KR'), `전기 ${key}(2120A)`, { num: Math.round(prev[key]!) }));
    }
    // 금융비용 줄 — 무엇을 더했는지 옆 칸(M)에 계정명으로
    if (col === 'I' && key === '금융비용') {
      out.push(cand(sheet, right(ref, 4), `금융비용 구성 — 당기: ${financeParts(ctx.fsRows, 'cur')} / 전기: ${financeParts(ctx.fsRows, 'prev')}`, '금융비용 구성 계정'));
    }
  }
  return out.filter((x): x is MarkCandidate => !!x);
}

/** 판의 보이는 시트에서 네 조서를 찾아 후보를 모은다. */
export function planRefresh(sheets: SheetData[], ctx: PlanContext, want?: (code: string) => boolean): MarkCandidate[] {
  const out: MarkCandidate[] = [];
  const ok = (c: string) => !want || want(c);
  for (const s of sheets) {
    if (s.hidden) continue;
    if (/^2110-1/.test(s.name) && ok('2110-1')) out.push(...refresh2110_1(s, ctx));
    else if (/kick-?off/i.test(s.name) && ok('2110')) out.push(...refreshKickoff(s, ctx));
    else if (/^2110-2/.test(s.name) && ok('2110-2')) out.push(...refresh2110_2(s, ctx));
    else if (/^2120B/.test(s.name) && ok('2120B')) out.push(...refresh2120B(s, ctx));
  }
  return out;
}

/** 전기 DSD 본문에서 감사보고서일 — 보고 기간 다음 해 1~6월 날짜 가운데 첫 것(감사인의 감사보고서 끝). */
export function reportDateFromDsd(contentsXml: string, periodEndYear: number): string | null {
  const text = contentsXml.replace(/<[^>]+>/g, ' ');
  for (const m of text.matchAll(/(20\d{2})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일/g)) {
    const [y, mo, d] = [+m[1], +m[2], +m[3]];
    if (y === periodEndYear + 1 && mo >= 1 && mo <= 6) return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  return null;
}
