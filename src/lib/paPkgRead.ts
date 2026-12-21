// 결산지원 방 ③ 종속회사 연결 패키지(설계 §6 3단계) — 패키지 엑셀에서 받은 것을 확인할 만큼만 읽는다.
//
// 넵튠 연결 패키지(FY2026 2Q 실물): Cover(회사명 · 회계기간) · TB(「계정과목 · Code · 당기(수정 전) · 수정분개 · 당기 · 전기」,
// 맨 앞 칸에 자산 · 부채 · 자본 · 영업이익 · 당기순이익 합계 줄) · BSPL · 주석별 시트. 해외 법인(KADP India)은 시트 구성이 달라
// TB 가 없다 — 그때는 「TB 시트 없음」으로 두고 시트 목록만 남긴다. 셀 주소가 아니라 시트 이름 · 머리글 · 줄 이름으로 찾는다.
import type { SheetData, CellValue } from './xlsxRead';

export interface PaPkgResult {
  company: string;
  periodFrom: string | null;
  periodTo: string | null;
  /** TB 당기(수정 후) — 없으면 null */
  assets: number | null; liabilities: number | null; equity: number | null;
  operatingIncome: number | null; netIncome: number | null;
  /** 자산 = 부채 + 자본 (1 미만 차이) — 숫자가 없으면 null */
  balanced: boolean | null;
  /** 계산값이 비어 있던 칸이 있었나 */
  uncached: boolean;
  sheets: string[];
  unread: string[];
}

const squash = (s: string) => s.replace(/\s+/g, '');
const txt = (v: CellValue | undefined) => (v?.text ?? (v?.num != null ? String(v.num) : '')).trim();
function colNum(c: string): number { let n = 0; for (const ch of c) n = n * 26 + ch.charCodeAt(0) - 64; return n; }
const iso = (n: number) => new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000).toISOString().slice(0, 10);

type Grid = Map<number, Map<number, CellValue>>;
function grid(s: SheetData): Grid {
  const g: Grid = new Map();
  for (const [a, v] of s.cells) {
    const m = /^([A-Z]+)(\d+)$/.exec(a);
    if (!m) continue;
    const r = Number(m[2]);
    if (!g.has(r)) g.set(r, new Map());
    g.get(r)!.set(colNum(m[1]), v);
  }
  return g;
}
const rows = (g: Grid) => [...g.keys()].sort((a, b) => a - b);

/** names — 통합문서의 시트 이름 전부(읽은 시트만 넘길 때). */
export function paPkgRead(sheets: SheetData[], names?: string[]): PaPkgResult {
  const by = (name: string) => sheets.find((s) => squash(s.name).toLowerCase() === name.toLowerCase());
  const out: PaPkgResult = {
    company: '', periodFrom: null, periodTo: null,
    assets: null, liabilities: null, equity: null, operatingIncome: null, netIncome: null,
    balanced: null, uncached: false, sheets: names ?? sheets.map((s) => s.name), unread: [],
  };

  const cover = by('Cover');
  if (cover) {
    const g = grid(cover);
    for (const r of rows(g).slice(0, 20)) {
      const cells = [...g.get(r)!.entries()].sort((a, b) => a[0] - b[0]);
      const i = cells.findIndex(([, v]) => /^회사명$/.test(squash(txt(v))));
      if (i >= 0 && !out.company) out.company = txt(cells[i + 1]?.[1]);
      const j = cells.findIndex(([, v]) => /^회계기간$/.test(squash(txt(v))));
      if (j >= 0) {
        const ds = cells.slice(j + 1).map(([, v]) => v.num).filter((n): n is number => n != null && n > 30000);
        if (ds[0] != null) out.periodFrom = iso(ds[0]);
        if (ds[1] != null) out.periodTo = iso(ds[1]);
      }
    }
  } else out.unread.push('Cover 시트 없음');

  const tb = by('TB');
  if (!tb) { out.unread.push('TB 시트 없음'); return out; }
  const g = grid(tb);
  // 머리 줄 — 「당기」(수정 후) 칸. 「당기(수정 전)」이 아닌 것.
  let head = 0; let cur = 0;
  for (const r of rows(g).slice(0, 15)) {
    for (const [c, v] of g.get(r)!) if (squash(txt(v)) === '당기') { head = r; cur = c; }
    if (cur) break;
  }
  if (!cur) { out.unread.push('TB — 「당기」 머리를 찾지 못함'); return out; }
  const want: [keyof PaPkgResult, RegExp][] = [
    ['assets', /^자산(총계)?$/], ['liabilities', /^부채(총계)?$/], ['equity', /^자본(총계)?$/],
    ['operatingIncome', /^영업(이익|손실)(\((손실|이익)\))?$/], ['netIncome', /^(당기|반기|분기)?순(이익|손실)(\((손실|이익)\))?$|^당기순이익$/],
  ];
  const got = new Set<string>();
  for (const r of rows(g).filter((x) => x > head)) {
    const row = g.get(r)!;
    // 합계 줄 — 계정 칸 왼쪽(머리 「계정과목」 앞)의 첫 글자 칸
    const first = [...row.entries()].sort((a, b) => a[0] - b[0]).find(([c, v]) => c < cur && txt(v) !== '');
    if (!first) continue;
    const t = squash(txt(first[1]));
    for (const [k, re] of want) {
      if (got.has(k) || !re.test(t)) continue;
      const v = row.get(cur);
      if (v?.num != null) (out[k] as number | null) = v.num;
      else if (v?.formula != null) out.uncached = true;
      else (out[k] as number | null) = 0;   // 빈 칸 = 0(패키지는 값 없는 줄을 비워 둔다)
      got.add(k);
    }
  }
  if (!got.has('assets') || !got.has('liabilities') || !got.has('equity')) out.unread.push('TB — 자산 · 부채 · 자본 합계 줄을 찾지 못함');
  if (out.assets != null && out.liabilities != null && out.equity != null) out.balanced = Math.abs(out.assets - out.liabilities - out.equity) < 1;
  return out;
}
