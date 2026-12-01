// 일반조서 조서 규칙(gwp_paper_rule, 0217) — 조서마다 단계·갱신유형·적용조건과 고정 문구(설계 §4·§9, 사용자 2026-12-02).
//
// 같은 번호가 기준·양식 연도마다 다른 조서일 수 있다(설계 §11 — 2026 소규모 8100A 는 분석적절차, 왜곡표시 집계표는 8100B).
// 그래서 규칙은 (조서 기준 · 양식 연도 범위 · 번호)로 고른다: 기준이 맞는 규칙이 모든 기준(null) 규칙보다 먼저.
//
// 고정 문구는 시트에 바로 쓰지 않고 「후보」로 낸다 — 다른 회사 체크 가져오기(gwpBorrowMarks)와 같은 표에서 사람이 골라 넣는다.
//   tick   : 「after」 문구 바로 뒤 빈 상자 [   ] → [ V ], paren 이 있으면 그 뒤 빈 괄호 (   ) → ( paren )
//            when: firstYear(초도) · continuing(계속) — 표지의 수임구분으로 가른다
//   paren  : 「after」(조서번호) 뒤 빈 괄호마다 ( value )
//   append : 「after」(내용의 기재 :) 뒤 그 줄이 비어 있으면 value 를 적는다
import type { SheetData } from './xlsxRead';
import type { MarkCandidate } from './gwpBorrowMarks';
import { codeOf } from './gwpCatalog';

export interface Phrase {
  kind: 'tick' | 'paren' | 'append';
  after: string;
  paren?: string;
  value?: string;
  when?: 'firstYear' | 'continuing';
  label: string;
}
export interface PaperRule {
  /** 저장된 규칙이면 있다(새 규칙은 없음) */ id?: string;
  updatedAt?: string;
  updatedEmail?: string | null;
  basis: string | null;
  code: string;
  title: string | null;
  section: string | null;
  stages: string[];
  carry: string | null;
  applies: string | null;
  condition: string | null;
  note: string | null;
  phrases: Phrase[];
  sinceFy: number | null;
  untilFy: number | null;
  sort: number;
}

const base = (c: string) => c.replace(/\(.*$/, '');

/** 이 기준·양식 연도에서 그 번호의 규칙. 시트 이름·코드 어느 쪽이든 받는다(「1100(소규모)」 → 1100). */
export function ruleFor(rules: PaperRule[], code: string, basis: string | null | undefined, fy: number): PaperRule | null {
  const exact = codeOf(code) ?? code;
  const inYear = (r: PaperRule) => (r.sinceFy == null || r.sinceFy <= fy) && (r.untilFy == null || r.untilFy >= fy);
  const pick = (want: (r: PaperRule) => boolean) => {
    const hits = rules.filter((r) => want(r) && inYear(r));
    return hits.find((r) => r.basis && r.basis === basis) ?? hits.find((r) => !r.basis) ?? null;
  };
  // 번호가 같아도 해가 지나 없어진 규칙(3100 → 2026 삭제)은 다음 갈래로 넘기지 않는다.
  return pick((r) => r.code === exact) ?? pick((r) => r.code === base(exact)) ?? null;
}

/** 표지에 「초도감사」가 적혀 있으면 초도. 표지가 없으면 모른다(null). */
export function isFirstYear(sheets: SheetData[]): boolean | null {
  const cover = sheets.find((s) => /조서표지/.test(s.name));
  if (!cover) return null;
  return [...cover.cells.values()].some((v) => /초도감사/.test(v.text ?? ''));
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** 한 칸에 문구 하나 — 바뀌면 새 글, 아니면 null. */
export function applyPhrase(text: string, p: Phrase): string | null {
  const at = text.indexOf(p.after);
  if (at < 0) return null;
  const head = text.slice(0, at + p.after.length);
  let tail = text.slice(at + p.after.length);
  const lineEnd = tail.search(/\r?\n/);
  let line = lineEnd < 0 ? tail : tail.slice(0, lineEnd);
  const rest = lineEnd < 0 ? '' : tail.slice(lineEnd);
  if (p.kind === 'tick') {
    const box = /^([^[\n]*?)\[\s*\]/.exec(line);
    if (!box) return null;                                    // 이미 체크했거나 상자가 없다
    line = `${box[1]}[ V ]${line.slice(box[0].length)}`;
    if (p.paren) line = line.replace(/\(\s*\)/, `( ${p.paren} )`);
    tail = line + rest;
  } else if (p.kind === 'paren') {
    const re = new RegExp(`(${esc(p.after)}\\s*)\\(\\s*\\)`, 'g');
    const out = text.replace(re, `$1( ${p.value} )`);
    return out === text ? null : out;
  } else {
    if (line.trim()) return null;                              // 이미 적었다
    tail = ` ${p.value}${rest}`;
  }
  const out = head + tail;
  return out === text ? null : out;
}

/** 판의 보이는 조서 시트마다 규칙의 고정 문구 후보. */
export function phraseCandidates(
  sheets: SheetData[], rules: PaperRule[],
  ctx: { basis: string | null | undefined; fy: number; firstYear: boolean | null; want?: (code: string) => boolean },
): MarkCandidate[] {
  const out: MarkCandidate[] = [];
  for (const s of sheets) {
    const code = codeOf(s.name);
    if (s.hidden || !code || (ctx.want && !ctx.want(base(code)))) continue;
    const rule = ruleFor(rules, s.name, ctx.basis, ctx.fy);
    if (!rule?.phrases.length) continue;
    const phrases = rule.phrases.filter((p) => !p.when || (ctx.firstYear != null && (p.when === 'firstYear') === ctx.firstYear));
    for (const [ref, v] of s.cells) {
      if (v.formula != null || !v.text) continue;
      let to = v.text;
      const what: string[] = [];
      for (const p of phrases) {
        const n = applyPhrase(to, p);
        if (n != null) { to = n; what.push(p.label); }
      }
      if (what.length) out.push({ sheet: s.name, ref, from: v.text, to, what, source: `조서 규칙 ${rule.code}` });
    }
  }
  const rowOf = (r: string) => Number(/\d+$/.exec(r)?.[0] ?? 0);
  return out.sort((a, b) => a.sheet.localeCompare(b.sheet, 'en', { numeric: true }) || rowOf(a.ref) - rowOf(b.ref));
}

/** 표에 보일 한 줄 — 「계획 · 그대로」, 조건부면 조건까지. */
export function ruleLine(r: PaperRule | null): string {
  if (!r) return '';
  const st = r.stages.filter((x) => x && x !== '공통').join('·');
  const parts = [st, r.carry].filter(Boolean);
  if (r.applies && r.applies !== '항상') parts.push(r.applies === '조건부' ? `조건부${r.condition ? `(${r.condition.split(' · ')[0]})` : ''}` : r.applies);
  return parts.join(' · ');
}
