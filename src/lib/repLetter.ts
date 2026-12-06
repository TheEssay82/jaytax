// 경영자확인서 — 공통 조각(사용자 2026-12-06). 본문(서면진술서)은 repStatement.ts.
//   · applyEdits — Word 가 「2025」 를 「202」「5」 처럼 run 여러 개로 쪼개 두어도 문단 글자 단위로 바꾸고 서식은 첫 run 에 남긴다
//   · 거래 금융기관 명세 줄(조회서 메뉴 → 작년 명세서 모양) · 묶음 파일 이름(작년 실물 그대로)

export interface Edit { start: number; end: number; text: string }

/**
 * run 글자들에 바꾸기를 적용한다 — 바꾼 글자는 시작 글자가 있던 run 에 넣고, 걸친 다른 run 에서는 그 글자를 뺀다.
 * edits 는 겹치지 않아야 한다.
 */
export function applyEdits(runs: string[], edits: Edit[]): string[] {
  const es = [...edits].sort((a, b) => a.start - b.start);
  const out: string[] = [];
  let pos = 0;
  for (const r of runs) {
    let s = '';
    for (let i = 0; i < r.length; i++) {
      const at = pos + i;
      const e = es.find((x) => at >= x.start && at < x.end);
      if (!e) s += r[i];
      else if (at === e.start) s += e.text;
    }
    pos += r.length;
    out.push(s);
  }
  return out;
}

// ── 금융기관명세서 ─────────────────────────────────────────
export interface BankRow { no: number; name: string; branch: string; address: string; note: string }

/** 조회서 메뉴의 조회처 → 작년 명세서 줄(NO · 거래금융기관명 · 거래지점명 · 주소 · 비고). 전자조회는 주소 칸에 「전자조회」 */
export function bankRows(items: { seq: number; institution: string; is_electronic: boolean; address: string | null; dept: string | null }[]): BankRow[] {
  return [...items].sort((a, b) => a.seq - b.seq).map((it, i) => ({
    no: i + 1,
    name: it.institution,
    branch: it.is_electronic ? '' : (it.dept ?? ''),
    address: it.is_electronic ? '전자조회' : (it.address ?? ''),
    note: '',
  }));
}

// ── 파일 이름 — 작년 실물 그대로 ─────────────────────────────
export type RepKind = 'letter' | 'bank' | 'rp' | 'adj' | 'fs' | 'signed';
const safe = (s: string) => s.replace(/[\\/:*?"<>|]/g, '').replace(/^(주식회사|㈜|\(주\))\s*/, '').trim();
const yy = (fy: number) => String(fy % 100).padStart(2, '0');

/** 묶음 안 파일 이름 — 작년 「경영자확인서(국문)_일반기업회계기준_<회사>_FY25.docx」 · 「FS감사_경영자확인서 별첨파일_…」 */
export function repFileName(kind: RepKind, company: string, fy: number, std: string, ext: string): string {
  const co = safe(company);
  const tail = `_${co}_FY${yy(fy)}.${ext}`;
  switch (kind) {
    case 'letter': return `경영자확인서(국문)_${std}${tail}`;
    case 'bank': return `FS감사_경영자확인서 별첨파일_금융기관명세서${tail}`;
    case 'rp': return `FS감사_경영자확인서 별첨파일_특수관계자명세서${tail}`;
    case 'adj': return `FS감사_경영자확인서 별첨파일_수정사항집계표${tail}`;
    case 'fs': return `FS감사_경영자확인서 별첨파일_재무제표및주석${tail}`;
    case 'signed': return `경영자확인서(날인본)_${co}_FY${yy(fy)}.${ext}`;
  }
}
export const extOf = (name: string) => (/\.([A-Za-z0-9]+)$/.exec(name)?.[1] ?? 'bin').toLowerCase();
