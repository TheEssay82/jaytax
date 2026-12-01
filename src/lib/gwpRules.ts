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
//   none   : 왜곡표시 집계표 「해당사항 없음」 — 표마다 첫 줄(번호 1)의 양식 예시를 지우고 설명 칸에 「해당사항 없음」,
//            「예시)」 문단도 바꾼다(사용자 2026-12-02 「8100B 결론 해당사항없음」). 제목이 왜곡표시 집계표인 시트에서만.
import type { SheetData } from './xlsxRead';
import type { MarkCandidate } from './gwpBorrowMarks';
import { codeOf } from './gwpCatalog';

export interface Phrase {
  /** none = 왜곡표시 집계표 「해당사항 없음」(시트 전체 — after 는 쓰지 않는다) */
  kind: 'tick' | 'paren' | 'append' | 'none';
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
  if (p.kind === 'none') return null;                          // 시트 단위 — misstatementNone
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
  // 「왜곡표시 없음」은 번호가 아니라 시트 제목으로 — 2025 소규모 양식을 이어받은 판은 집계표가 아직 8100A 다(명진 FY2026).
  const noneRule = rules.find((r) => r.phrases.some((p) => p.kind === 'none'));
  for (const s of sheets) {
    const code = codeOf(s.name);
    if (s.hidden || !code || (ctx.want && !ctx.want(base(code)))) continue;
    if (noneRule) out.push(...misstatementNone(s, noneRule.phrases.find((p) => p.kind === 'none')!.label, '조서 규칙 — 왜곡표시 집계표'));
    const rule = ruleFor(rules, s.name, ctx.basis, ctx.fy);
    if (!rule?.phrases.length) continue;
    const phrases = rule.phrases.filter((p) => p.kind !== 'none' && (!p.when || (ctx.firstYear != null && (p.when === 'firstYear') === ctx.firstYear)));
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

// ── 왜곡표시 집계표 「해당사항 없음」 ─────────────────────────
export const NO_MISSTATEMENT = '해당사항 없음';
const NONE_NOTE = '해당사항 없음(감사 중 식별된 왜곡표시 없음)';
const colNum = (c: string) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const split = (ref: string) => { const m = /^([A-Z]+)(\d+)$/.exec(ref)!; return { col: m[1], row: Number(m[2]) }; };

/**
 * 왜곡표시 집계표(2026 소규모 8100B, 그 전·일반 양식 8100A)를 「해당사항 없음」으로.
 * 표마다 머리(A열 「번호」) 아래 첫 줄(A열 1)이 양식의 예시 줄이다 — 그 줄의 값(수식 아닌 것)을 지우고
 * 설명 칸(왜곡표시 내용 > 왜곡표시에 대한 설명 > 계정과목 > 현금흐름표 과목)에 「해당사항 없음」.
 * 「예시)」로 시작하는 문단은 「해당사항 없음(…)」으로 바꾼다. 다른 줄에도 값이 있으면(올해 왜곡표시일 수 있다) ⚠ 를 단다.
 */
export function misstatementNone(sheet: SheetData, label = '왜곡표시 없음', source = '조서 규칙'): MarkCandidate[] {
  const title = [...sheet.cells].filter(([r]) => split(r).row <= 3).map(([, v]) => v.text ?? '').join(' ');
  if (!/왜곡표시\s*집계표/.test(title)) return [];
  const out: MarkCandidate[] = [];
  const at = (ref: string) => sheet.cells.get(ref);
  const rowCells = (row: number) => [...sheet.cells].filter(([r]) => split(r).row === row);
  const heads = [...sheet.cells].filter(([r, v]) => split(r).col === 'A' && (v.text ?? '').replace(/\s/g, '') === '번호').map(([r]) => split(r).row);
  const PREF = ['왜곡표시내용', '왜곡표시에대한설명', '계정과목', '현금흐름표과목'];
  for (const h of heads) {
    // 설명 칸 — 머리 줄에서
    const hc = rowCells(h).map(([r, v]) => ({ col: split(r).col, t: (v.text ?? '').replace(/\s/g, '') }));
    const target = PREF.map((p) => hc.find((x) => x.t.startsWith(p))?.col).find(Boolean);
    if (!target) continue;
    // 첫 줄(A=1) — 머리 아래 6줄 안
    let first: number | null = null;
    for (let r = h + 1; r <= h + 6; r++) { const a = at(`A${r}`); if (a && (a.num === 1 || (a.text ?? '').trim() === '1')) { first = r; break; } }
    if (first == null) continue;
    // 이 표의 다른 줄에 값이 있나(합계 줄 전까지)
    let other = false;
    for (let r = first + 1; r <= first + 30; r++) {
      // 표의 끝 — A열에 번호가 아닌 글(합계·다음 표 제목·※ 안내)이 오면.
      const a = (at(`A${r}`)?.text ?? '').trim();
      if (a && !/^\d+$/.test(a)) break;
      if (rowCells(r).some(([ref, v]) => split(ref).col !== 'A' && v.formula == null && !/^\s*\(단위/.test(v.text ?? '')
        && ((v.text ?? '').trim() || (v.num != null && v.num !== 0)))) { other = true; break; }
    }
    const warn = other ? '다른 줄에도 왜곡표시가 적혀 있음 — 올해 것인지 확인' : undefined;
    for (const [ref, v] of rowCells(first)) {
      const { col } = split(ref);
      if (col === 'A' || v.formula != null) continue;
      if (col === target) continue;
      const has = (v.text ?? '').trim() || (v.num != null && v.num !== 0);
      if (!has) continue;
      out.push({ sheet: sheet.name, ref, from: v.text ?? String(v.num), to: '', what: [`${label} — 예시 지움`], source, ...(warn ? { warn } : {}) });
    }
    const tRef = `${target}${first}`;
    const cur = (at(tRef)?.text ?? '').trim();
    if (cur !== NO_MISSTATEMENT) out.push({ sheet: sheet.name, ref: tRef, from: cur, to: NO_MISSTATEMENT, what: [label], source, ...(warn ? { warn } : {}) });
  }
  // 「예시)」 문단
  for (const [ref, v] of sheet.cells) {
    if (v.formula != null || !/^\s*예시\)/.test(v.text ?? '')) continue;
    out.push({ sheet: sheet.name, ref, from: v.text!, to: NONE_NOTE, what: [`${label} — 예시 문단`], source });
  }
  return out.sort((a, b) => split(a.ref).row - split(b.ref).row || colNum(split(a.ref).col) - colNum(split(b.ref).col));
}
