// 다른 회사 엑셀 조서에서 「체크 표시·덧붙인 글」 가져오기(사용자 2026-12-01, 태양빛 초도에서 드러난 구멍 3번).
//
// 일반조서의 많은 칸은 양식 문장 안에 상자가 들어 있다 — 「모든항목에 해당하지 않음 [   ] / 해당하는 항목이 있음 [   ]」.
// 회사는 그 문장 칸을 고쳐 「[ V ]」를 넣고, 「관련조서번호 (  ERP  )」처럼 괄호를 채우거나 「기재 : …」 뒤에 글을 덧붙인다.
// 이월은 작년 우리 조서에서 이것을 그대로 가져오지만, 초도나 양식이 새로 들어온 시트는 빈 상자뿐이다.
// 여기서는 같은 조서 번호의 다른 회사 시트에서 **같은 양식 문장**을 찾아, 그 회사가 체크·채운 글을 후보로 내놓는다.
//
// 지키는 것:
//  · 우리 칸이 이미 손댄 칸(체크가 있거나 괄호가 채워졌거나 양식보다 긴 글)이면 건드리지 않는다.
//  · 같은 문장인지는 상자·괄호 속을 비운 꼴로 본다. 다른 회사 글은 그 꼴이 같거나(체크·괄호만 다름) 그 뒤에 글이 붙은 것만.
//  · 다른 회사 이름·금액·날짜가 든 후보는 표시해 기본으로 빼 둔다(사람이 보고 고른다). 사람 이름 칸(수행자)은 다루지 않는다.
import type { SheetData } from './xlsxRead';
import { codeOf } from './gwpCatalog';

export interface MarkCandidate {
  sheet: string;
  ref: string;
  from: string;
  to: string;
  /** 체크 · 괄호 · 덧붙임 */ what: string[];
  /** 다른 회사 이름·숫자 등 — 있으면 기본으로 빼 둔다 */ warn?: string;
  /** 가져온 쪽 시트 */ source: string;
  /** 글 대신 숫자로 쓸 때(날짜 일련번호·금액) — to 는 화면에 보일 글 */ num?: number;
  /** 날짜 서식을 줄 칸 */ date?: boolean;
}

const MARK = /\[\s*[vV√✔○●]\s*\]/;
const MARKS = /\[\s*[vV√✔○●]\s*\]/g;
/** 같은 양식 문장인지 볼 꼴 — 상자·괄호 속 비우고 빈칸 없앰 */
export const shapeKey = (s: string) => s.replace(/\[[^\]\n]*\]/g, '[]').replace(/\([^)\n]*\)/g, '()').replace(/\s+/g, '');
const filledParen = (s: string) => /\(\s*[^)\s][^)]*\)/.test(s);
const parenCount = (s: string) => (s.match(/\(\s*[^)\s][^)]*\)/g) ?? []).length;
const baseCode = (name: string) => (codeOf(name) ?? '').replace(/\(.*$/, '');
const small = (name: string) => /\(소규모\)/.test(name);

/** 우리 칸이 아직 양식 그대로인가 — 체크도 없고 괄호도 비어 있다. */
const untouched = (t: string) => !MARK.test(t) && !filledParen(t);

function companyTokens(entity: string): string[] {
  const core = entity.replace(/주식회사|㈜|\(주\)|\(유\)|유한회사|\s/g, '');
  return core.length >= 2 ? [core, core.slice(0, Math.min(4, core.length))] : [];
}

/** 시트 짝 — 같은 번호, 같은 양식(소규모 꼬리) 먼저, 보이는 것 먼저. */
export function pairSheet(target: SheetData, source: SheetData[]): SheetData | null {
  const c = baseCode(target.name);
  if (!c) return null;
  const same = source.filter((s) => baseCode(s.name) === c);
  return same.find((s) => s.name === target.name)
    ?? same.find((s) => small(s.name) === small(target.name) && !s.hidden)
    ?? same.find((s) => small(s.name) === small(target.name))
    ?? null;
}

export function borrowMarks(
  target: SheetData[], source: SheetData[],
  opts: { sourceEntity: string; want?: (code: string) => boolean },
): MarkCandidate[] {
  const out: MarkCandidate[] = [];
  const tokens = companyTokens(opts.sourceEntity);
  for (const t of target) {
    const c = baseCode(t.name);
    if (t.hidden || !c || (opts.want && !opts.want(c))) continue;
    const s = pairSheet(t, source);
    if (!s) continue;
    // 다른 회사 시트의 문장 꼴 → 칸(같은 꼴이 여럿이면 쓰지 않는다 — 어느 것인지 모른다)
    const byKey = new Map<string, string[]>();
    for (const [ref, v] of s.cells) {
      if (v.formula != null || !v.text || v.text.length < 6) continue;
      const k = shapeKey(v.text);
      byKey.set(k, [...(byKey.get(k) ?? []), ref]);
    }
    const keys = [...byKey.keys()];
    for (const [ref, v] of t.cells) {
      const from = v.text;
      if (v.formula != null || !from || from.length < 6 || !untouched(from)) continue;
      const k = shapeKey(from);
      // 같은 자리 먼저, 아니면 시트 안에 하나뿐인 같은 꼴(또는 그 꼴로 시작하는 글)
      let srcRef: string | undefined;
      const atSame = s.cells.get(ref)?.text;
      if (atSame && (shapeKey(atSame) === k || (k.length >= 20 && shapeKey(atSame).startsWith(k)))) srcRef = ref;
      if (!srcRef) {
        const exact = byKey.get(k);
        if (exact?.length === 1) srcRef = exact[0];
        else if (!exact && k.length >= 20) {
          const pre = keys.filter((x) => x.startsWith(k));
          if (pre.length === 1 && byKey.get(pre[0])!.length === 1) srcRef = byKey.get(pre[0])![0];
        }
      }
      if (!srcRef) continue;
      const to = s.cells.get(srcRef)!.text!;
      if (to === from) continue;
      const what: string[] = [];
      if ((to.match(MARKS) ?? []).length > 0) what.push('체크');
      if (filledParen(to) && parenCount(to) > parenCount(from)) what.push('괄호');
      if (shapeKey(to).length > k.length) what.push('덧붙임');
      if (!what.length) continue;                                   // 띄어쓰기만 다름
      const warns: string[] = [];
      const added = to.replace(/\s+/g, '');
      if (tokens.some((x) => added.includes(x) && !from.replace(/\s+/g, '').includes(x))) warns.push(`${opts.sourceEntity} 이름`);
      if (/\d{1,3}(,\d{3})+|\d+\s*(백만|천|억)원|20\d\d[.\-년]\s*\d/.test(to) && !/\d{1,3}(,\d{3})+|20\d\d[.\-년]\s*\d/.test(from)) warns.push('금액·날짜');
      // 계속감사 쪽에 체크한 것(「1101A 작성 [ V ]」) — 초도 회사에는 틀리다(태양빛 2026-12-01).
      if (/1101A[^[\n]*\[\s*[vV√✔]\s*\]/.test(to)) warns.push('계속감사에 체크');
      out.push({ sheet: t.name, ref, from, to, what, source: s.name, ...(warns.length ? { warn: warns.join(' · ') } : {}) });
    }
  }
  return out.sort((a, b) => a.sheet.localeCompare(b.sheet, 'en', { numeric: true }) || rowOf(a.ref) - rowOf(b.ref));
}
const rowOf = (ref: string) => Number(/\d+$/.exec(ref)?.[0] ?? 0);
