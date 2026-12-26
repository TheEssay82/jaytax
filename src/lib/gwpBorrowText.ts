// 웹 조서 — **다른 회사 문장 가져오기**(사용자 2026-11-30 태양빛 초도 「모두 붙여 주셔도 됩니다」).
//
// 초도처럼 이어받을 작년 값이 없을 때, 같은 조서 기준으로 [확인]까지 한 다른 회사 웹 조서의 **문장·판단**을 빌린다.
// 원칙(조서마다 같다):
//   · **비어 있는 칸만** 채운다 — 이미 적은 것은 건드리지 않는다.
//   · 항목은 **이름(라벨·질문)으로** 짝짓는다 — 줄 차례가 달라도 맞는 줄에 들어간다.
//   · 금액·일정·장소처럼 **회사마다 다른 것은 가져오지 않는다**(2700A 기준 금액, 2110 감사일정, 8110ARP 증감 설명).
// 2120A 는 따로 「다른 회사 틀 빌리기」가 있고, 8110ARP 는 계정별 증감 설명이라 빌리지 않는다.
import { normLabel } from './gwpWeb';
import { borrow2110, type Paper2110 } from './gwpPaper2110';
import { norm2110A } from './gwpPaper2110A';
import type { Paper2301, RiskLine } from './gwpPaper2301';
import type { Paper2301G, FsRisk } from './gwpPaper2301G';
import type { PaperQA } from './gwpPaperQA';
import type { Paper2700, Paper2700A1 } from './gwpPaper2700A';

/** 문장을 빌릴 수 있는 웹 조서 */
export const BORROW_TEXT_CODES = ['2110A', '2110', '2301', '2520', '2530', '2700A-1', '2700A-2', '2700A-3', '2700A-4'];

export interface BorrowTextResult { data: unknown; filled: number }

const key = (s: string) => normLabel(s ?? '');
const blank = (s: string | null | undefined) => !String(s ?? '').trim();

/** 같은 이름의 짝 — 이름이 같은 것이 여럿이면 몇 번째인지로. */
function pairer<T>(list: T[], name: (x: T) => string) {
  const by = new Map<string, T[]>();
  for (const x of list) { const k = key(name(x)); by.set(k, [...(by.get(k) ?? []), x]); }
  const seen = new Map<string, number>();
  return (n: string): T | undefined => {
    const k = key(n); const i = seen.get(k) ?? 0; seen.set(k, i + 1);
    return by.get(k)?.[i];
  };
}

export function borrowText(code: string, cur: unknown, other: unknown): BorrowTextResult {
  let filled = 0;
  const take = (mine: string, theirs: string | undefined) => { if (blank(mine) && !blank(theirs)) { filled++; return theirs!; } return mine; };

  if (code === '2110') return borrow2110(cur as Paper2110, other as Paper2110);

  if (code === '2110A') {
    const c = norm2110A(cur), o = norm2110A(other);
    const find = pairer(o.rows, (r) => r.label);
    const rows = c.rows.map((r) => {
      if (r.heading) return r;
      const m = find(r.label);
      if (!m) return r;
      // 열은 이름으로 — 소규모 3열(중간·기말·검토)과 일반 7열이 섞여도 같은 이름 열끼리.
      return { ...r, vals: r.vals.map((v, k) => { const j = o.cols.indexOf(c.cols[k]); return j >= 0 ? take(v, m.vals[j]) : v; }) };
    });
    return { data: { ...c, rows }, filled };
  }

  if (code === '2301' && cur && typeof cur === 'object' && 'risks' in cur) {
    // 일반·K-IFRS 2301 — 재무제표 수준 위험. 위험 문구가 같은 줄, 없으면 같은 차례.
    const c = cur as Paper2301G, o = other as Paper2301G;
    // 이 회사에 줄이 하나도 없으면(새 양식 판 — 라이언로켓 2026-12-26) 채울 자리가 없다 — 그 회사 줄을 통째로 들인다.
    if (!(c.risks ?? []).length) {
      const risks = (o.risks ?? []).filter((r) => r.risk.trim()).map((r) => ({ ...r }));
      for (const r of risks) filled += [r.risk, r.sig, r.kind, r.affects, r.impact, r.control, r.response, r.note].filter((v) => v && v.trim()).length;
      return { data: { ...c, risks }, filled };
    }
    const find = pairer(o.risks ?? [], (r) => r.risk);
    const risks = c.risks.map((r, i): FsRisk => {
      const m = (r.risk.trim() ? find(r.risk) : undefined) ?? o.risks?.[i];
      if (!m) return r;
      return {
        ...r, risk: take(r.risk, m.risk), sig: (r.sig || (m.sig && ++filled ? m.sig : '')) as FsRisk['sig'],
        kind: take(r.kind, m.kind), affects: (r.affects || (m.affects && ++filled ? m.affects : '')) as FsRisk['affects'],
        impact: take(r.impact, m.impact), control: take(r.control, m.control), response: take(r.response, m.response), note: take(r.note, m.note),
      };
    });
    return { data: { ...c, risks }, filled };
  }

  if (code === '2301') {
    // 소규모 2301 — 회사 수준(entity)·계정(accounts) 줄을 이름으로. 경영진 주장은 비어 있을 때만 통째로.
    const c = cur as Paper2301, o = other as Paper2301;
    const fill = (mine: RiskLine[], theirs: RiskLine[]) => {
      const find = pairer(theirs ?? [], (r) => r.label);
      return mine.map((r): RiskLine => {
        const m = find(r.label);
        if (!m) return r;
        const asr = r.asr.length ? r.asr : (m.asr.length ? (filled++, m.asr) : r.asr);
        return { ...r, sig: (r.sig || (m.sig ? (filled++, m.sig) : '')) as RiskLine['sig'], asr, basis: take(r.basis, m.basis), proc: take(r.proc, m.proc) };
      });
    };
    return { data: { ...c, entity: fill(c.entity, o.entity), accounts: fill(c.accounts, o.accounts) }, filled };
  }

  if (code === '2520' || code === '2530') {
    // 질문·답 — 묶음+질문이 같은 항목의 답·조서번호(수행자는 이 회사 사람이라 빼다).
    const c = cur as PaperQA, o = other as PaperQA;
    const find = pairer(o.items ?? [], (x) => `${x.group}|${x.q}`);
    const items = c.items.map((x) => {
      const m = find(`${x.group}|${x.q}`);
      if (!m) return x;
      const text = take(x.text, m.text);
      return { ...x, text, ref: take(x.ref, m.ref), draft: text !== x.text ? true : x.draft };
    });
    return { data: { ...c, items, keeper: c.keeper ?? o.keeper ?? null }, filled };
  }

  if (code === '2700A-1') {
    const c = cur as Paper2700A1, o = other as Paper2700A1;
    const find = pairer(o.factors ?? [], (f) => f.label);
    const factors = c.factors.map((f) => {
      const m = find(f.label);
      if (!m) return f;
      return { ...f, level: (f.level || (m.level ? (filled++, m.level) : '')) as typeof f.level, reason: take(f.reason, m.reason) };
    });
    return { data: { ...c, factors, extra: take(c.extra, o.extra) }, filled };
  }

  if (/^2700A-[234]$/.test(code)) {
    // 중요성 — 기준·적용률·근거 문장만. 기준 금액·결정 금액·회계기간은 이 회사 것.
    const c = cur as Paper2700, o = other as Paper2700;
    const num = (mine: number | null, theirs: number | null) => { if (mine == null && theirs != null) { filled++; return theirs; } return mine; };
    return {
      data: {
        ...c,
        listed: take(c.listed, o.listed),
        bench: c.bench || o.bench,
        rate: num(c.rate, o.rate), pmRate: num(c.pmRate, o.pmRate), ctRate: num(c.ctRate, o.ctRate),
        reason: take(c.reason, o.reason), changeReason: c.changeReason, pmReason: take(c.pmReason, o.pmReason), ctReason: take(c.ctReason, o.ctReason),
      } as Paper2700,
      filled,
    };
  }

  return { data: cur, filled: 0 };
}
