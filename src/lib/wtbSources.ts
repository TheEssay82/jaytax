// 정산표 이월 — 회사 자료(재무제표·시산표·제조원가명세서 파일) 읽기.
// 📒 정산표 관리 화면(WtbRollCard)과 전 거래처 다시 돌려 보기 검사(scripts/wtb-regress.ts)가 같은 길로 읽게 화면에서 떼어 냈다(2026-12-18).
import { readWorkbook, type SheetData } from './xlsxRead';
import { tbFromSheet, fsFromSheet, suggestMcPairs, type TbLine } from './wtbRoll';

export type SrcKind = 'TB' | 'BS' | 'PL' | 'MC' | 'skip';
export type SrcSheet = { key: string; file: string; sheet: SheetData; kind: SrcKind };

/** 「제 11기 2026년 08월 31일 현재」·「제 15기 당기: 2026년 08월 31일」·「… ~ 2026년 08월 31일」 → 2026-08-31 */
export function dateOf(sh: SheetData): string | null {
  for (const v of [...sh.cells.values()].slice(0, 80)) {
    // 「2026년 6월 30일 현재」 또는 「제 2(당)기[2026/01/01 ~ 2026/06/30]」(인코어 — 빗금·점·붙임표 날짜) — 마지막 날짜가 기준일.
    const all = [...(v.text ?? '').matchAll(/(\d{4})\s*(?:년\s*|[./-])(\d{1,2})\s*(?:월\s*|[./-])(\d{1,2})\s*일?/g)];
    if (all.length && /현재|까지|당기|~/.test(v.text ?? '')) { const m = all[all.length - 1]; return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`; }
  }
  return null;
}
// 제목 칸만 본다 — 긴 문장(에스씨티 「감사보고서」 시트 본문 「…손익계산서, 재산목록…」)은 제목이 아니다.
const has = (sh: SheetData, re: RegExp) => re.test(sh.name.replace(/\s/g, ''))
  || [...sh.cells.values()].slice(0, 60).some((v) => { const t = (v.text ?? '').replace(/\s/g, ''); return t.length <= 30 && re.test(t); });
/** 시트 종류 — 제목(앞쪽 칸 글자)·시트 이름으로. */
export function kindOf(sh: SheetData, file = ''): SrcKind {
  if (has(sh, /합계잔액시산표|^시산표$/)) return 'TB';
  if (has(sh, /원가명세서|^WMS/i)) return 'MC';   // 제조원가 · 도급원가(에스씨티 공사원가) · 공사원가 명세서
  if (has(sh, /재무상태표|대차대조표/)) return 'BS';
  if (has(sh, /손익계산서|포괄손익/)) return 'PL';
  // 시트에 제목이 없는 더존 내려받기(명진 「제조원가명세서(과목별)_20261207.xlsx」의 Sheet1) — 파일 이름으로.
  const f = file.replace(/\s/g, '');
  if (/원가명세서/.test(f)) return 'MC';
  if (/재무상태표|대차대조표/.test(f)) return 'BS';
  if (/손익계산서/.test(f)) return 'PL';
  return 'skip';
}
export const nameKey = (s: string) => s.replace(/[\s_\-.()]/g, '').toUpperCase();

/** 회사 자료 파일 하나 → 시트마다 종류. .xls 는 못 읽는다(부르는 쪽이 거른다). */
export function readSourceFile(name: string, bytes: Uint8Array): SrcSheet[] {
  const mine: SrcSheet[] = [];
  for (const sh of readWorkbook(bytes)) {
    if (!sh.cells.size) continue;
    mine.push({ key: `${name}::${sh.name}`, file: name, sheet: sh, kind: kindOf(sh, name) });
  }
  // 한 파일에 손익계산서가 여럿(알엑스씨 결산명세서 「PL」 요약 + 「월별PL」 세목, 2026-12-16) — 둘 다 넣으면 손익이 두 배가 된다.
  //   계정 줄이 가장 많은(세목까지 나눈) 시트 하나만 쓰고 나머지는 「쓰지 않음」(고칠 수 있음). 정산표 WPL 이 세목으로 되어 있다.
  const pls = mine.filter((x) => x.kind === 'PL');
  if (pls.length > 1) {
    const n = (x: SrcSheet) => { try { return fsFromSheet(x.sheet, 'PL').filter((t) => !t.subtotal).length; } catch { return -1; } };
    const best = pls.reduce((a, b) => (n(b) > n(a) ? b : a));
    for (const x of pls) if (x !== best) x.kind = 'skip';
  }
  return mine;
}

/** 재무상태표·시산표에서 읽은 기준일(첫 것). */
export function closingOf(srcs: SrcSheet[]): string | null {
  return srcs.filter((s) => s.kind === 'BS' || s.kind === 'TB').map((s) => dateOf(s.sheet)).find(Boolean) ?? null;
}

/** 회사 자료 → 시산표 줄. 시산표가 있으면 재무상태표·손익계산서는 쓰지 않는다(겹친다). 제조원가명세서는 늘 따로. */
export function buildTb(srcs: SrcSheet[]): { tb: TbLine[]; errs: string[]; hasTb: boolean } {
  const out: TbLine[] = [];
  const errs: string[] = [];
  const hasTb = srcs.some((s) => s.kind === 'TB');
  for (const s of srcs) {
    try {
      if (s.kind === 'TB') out.push(...tbFromSheet(s.sheet).map((t) => ({ ...t, src: 'TB' })));
      else if ((s.kind === 'BS' || s.kind === 'PL') && !hasTb) out.push(...fsFromSheet(s.sheet, s.kind, s.kind));
      else if (s.kind === 'MC') out.push(...fsFromSheet(s.sheet, 'MC', `MC:${s.key}`));
    } catch (e) { errs.push(`${s.file} · ${s.sheet.name}: ${e instanceof Error ? e.message : '읽지 못함'}`); }
  }
  return { tb: out, errs, hasTb };
}

/**
 * 제조원가 표 ↔ 회사 자료 시트 — 이름이 같으면 저절로, 하나씩뿐이면 그것끼리. 사람이 고친 것(old)은 그대로.
 *   이름이 다르면(더그림 「유튜브원가」 ↔ 「영상원가명세서」) 작년 금액이 맞는 시트로(suggestMcPairs) — 짝이 비어 원가표가 통째로 0 이 되던 것(2026-11-19).
 */
export function autoMcPairs(priorBytes: Uint8Array | null, srcs: SrcSheet[], mcTables: { sheet: string; hidden: boolean }[], old: Record<string, string> = {}): Record<string, string> {
  const mcSrc = srcs.filter((s) => s.kind === 'MC');
  let byAmount: Record<string, string> = {};
  if (priorBytes && mcSrc.length) {
    try {
      const lines = mcSrc.flatMap((s) => { try { return fsFromSheet(s.sheet, 'MC', `MC:${s.key}`); } catch { return []; } });
      byAmount = suggestMcPairs(priorBytes, lines);
    } catch { byAmount = {}; }
  }
  const next: Record<string, string> = {};
  for (const t of mcTables) {
    if (old[t.sheet] !== undefined && (old[t.sheet] === '' || mcSrc.some((s) => s.key === old[t.sheet]))) { next[t.sheet] = old[t.sheet]; continue; }
    const same = mcSrc.find((s) => nameKey(s.sheet.name) === nameKey(t.sheet));
    const amt = byAmount[t.sheet]?.replace(/^MC:/, '');
    if (same) next[t.sheet] = same.key;
    else if (amt && mcSrc.some((s) => s.key === amt)) next[t.sheet] = amt;
    else if (mcSrc.length === 1 && mcTables.filter((x) => !x.hidden).length === 1 && !t.hidden) next[t.sheet] = mcSrc[0].key;
  }
  return next;
}
