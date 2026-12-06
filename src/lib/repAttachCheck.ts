// 경영자확인서 별첨 1·2·5 전 거래처 점검표(엑셀) — 사용자 2026-12-07.
// 일반조서 관리의 그해 회사들을 한 번에 돌며, 확인서를 만들면 별첨 1·2·5 가 무엇으로 채워질지 한 파일로 본다.
//   요약 시트: 회사마다 DSD(당기·작년·없음) · 별첨1·2 상태와 출처 주석 · 별첨5 건수 · 확인할 점
//   별첨1·별첨2 시트: 옮길(작년 DSD 면 참고용) 주석 문단·표를 회사별로 그대로
//   별첨5 시트: 카드에 적은 의사록 줄
// 판정은 repStatement(실제로 만드는 쪽)와 같은 규칙 — 당기 DSD 일 때만 채우고, 제공한 담보·견질이 없으면 해당없음.
import type { Pledges, Bills, Minute } from './repCollateral';
import type { RpPiece } from './repRelated';
import type { AttachMode } from './repStatement';

export type DsdFrom = '당기DSD' | '전기DSD';
export interface CheckInput {
  company: string; kind: string;
  /** 사업연도 개시일 YYYY-MM-DD — 의사록 기간 확인 */ fyStart: string;
  dsd: { file: string; from: DsdFrom; pledges: Pledges | null; bills: Bills } | null;
  dsdErr?: string;
  /** 카드에서 고른 별첨 넣기(없으면 기본) */ attach: Record<number, AttachMode>;
  minutes: Minute[];
  /** 완성본을 만든 날 */ finalAt: string | null;
}
export type Fill = '채움' | '해당없음' | '비움' | '빔';
export interface CheckRow {
  company: string; kind: string; dsd: string;
  a1: { fill: Fill; why: string; notes: string };
  a2: { fill: Fill; why: string; notes: string };
  a5: { fill: Fill; why: string; g: number; b: number; out: number };
  todo: string[];
  finalAt: string | null;
}

/** 오늘(현지) YYYY-MM-DD — toISOString 은 UTC 라 오전 9시 전엔 어제가 된다 */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const T = (ps: RpPiece[]) => ps.filter((x) => x.kind === 't').length;

export function assess(c: CheckInput): CheckRow {
  const d = c.dsd;
  const cur = d?.from === '당기DSD';
  const todo: string[] = [];
  const dsd = c.dsdErr ? `읽기 실패: ${c.dsdErr}` : !d ? '없음' : `${cur ? '당기' : '작년'} · ${d.file}`;
  if (!d && !c.dsdErr) todo.push('일반조서에 감사보고서 DSD 가 없습니다(1차 전기 · 3차 당기)');
  else if (d && !cur) todo.push('당기 DSD 를 올리면 별첨1·2 가 올해 것으로 채워집니다');

  // 별첨1
  let a1: CheckRow['a1'];
  const p = d?.pledges ?? null;
  if (c.attach[1] === false) a1 = { fill: '해당없음', why: '카드에서 뺌', notes: p?.notes.join(' · ') ?? '' };
  else if (!d) a1 = { fill: '빔', why: 'DSD 없음 — Word 에서 채움', notes: '' };
  else if (!p) a1 = { fill: '빔', why: '담보·우발 주석이 없음 — Word 에서 채움', notes: '' };
  else if (p.none) a1 = { fill: c.attach[1] === true ? '빔' : '해당없음', why: c.attach[1] === true ? '제공한 담보·보증이 주석에 없는데 카드에서 넣기로 함' : '회사가 제공한 담보·보증 없음', notes: p.notes.join(' · ') };
  else if (cur) a1 = { fill: '채움', why: `문단·표 ${p.pieces.length}개(표 ${T(p.pieces)})`, notes: p.notes.join(' · ') };
  else a1 = { fill: '비움', why: `작년 DSD 에 있음(표 ${T(p.pieces)}) — 금액이 바뀌어 비워 둠`, notes: p.notes.join(' · ') };
  if (a1.fill === '빔' && c.attach[1] !== false) todo.push('별첨1 담보 표를 Word 에서 채우거나 해당없음으로');

  // 별첨2
  let a2: CheckRow['a2'];
  const b = d?.bills ?? null;
  const has = !!b?.pieces.length;
  if (c.attach[2] === false || (c.attach[2] === undefined && d && !has)) a2 = { fill: '해당없음', why: c.attach[2] === false ? '카드에서 뺌' : 'DSD 에 견질 언급 없음', notes: b?.notes.join(' · ') ?? '' };
  else if (!d) a2 = { fill: '빔', why: 'DSD 없음 — Word 에서 채움', notes: '' };
  else if (has && cur) a2 = { fill: '채움', why: `문단·표 ${b!.pieces.length}개`, notes: b!.notes.join(' · ') };
  else if (has) a2 = { fill: '비움', why: '작년 DSD 에 견질 있음 — 당기 DSD 로 채움', notes: b!.notes.join(' · ') };
  else a2 = { fill: '빔', why: '견질 언급 없는데 카드에서 넣기로 함', notes: '' };
  if (a2.fill === '빔') todo.push('별첨2 견질어음 표를 Word 에서 채우거나 해당없음으로');

  // 별첨5
  const g = c.minutes.filter((m) => m.kind === '주주총회').length;
  const out = c.minutes.filter((m) => !m.date || m.date < c.fyStart).length;
  let a5: CheckRow['a5'];
  if (c.attach[5] === false) a5 = { fill: '해당없음', why: '카드에서 뺌', g, b: c.minutes.length - g, out };
  else if (!c.minutes.length) a5 = { fill: '빔', why: '의사록 목록을 아직 적지 않음', g: 0, b: 0, out: 0 };
  else a5 = { fill: '채움', why: `주주총회 ${g} · 이사회 ${c.minutes.length - g}`, g, b: c.minutes.length - g, out };
  if (a5.fill === '빔') todo.push('카드 「별첨5 의사록 목록」 에 회의를 적기');
  if (out) todo.push(`별첨5 일자가 없거나 사업연도 전인 줄 ${out}개`);
  if (a5.fill === '채움' && !g) todo.push('별첨5 에 주주총회가 없습니다(정기주총 확인)');

  return { company: c.company, kind: c.kind, dsd, a1, a2, a5, todo, finalAt: c.finalAt };
}

// ── 엑셀 ────────────────────────────────────────────────
const FILL_COLOR: Record<Fill, string> = { 채움: 'FFE2F0D9', 해당없음: 'FFEDEDED', 비움: 'FFFFF2CC', 빔: 'FFFCE4D6' };

export async function buildAttachCheckXlsx(fy: number, rows: CheckRow[], inputs: CheckInput[]): Promise<Uint8Array> {
  const mod = await import('exceljs');
  const ExcelJS = ((mod as unknown as { default?: unknown }).default ?? mod) as typeof import('exceljs');
  const wb = new ExcelJS.Workbook();
  const font = { name: '맑은 고딕', size: 10 };
  const thin = { style: 'thin' as const, color: { argb: 'FFBFBFBF' } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };
  const head = (ws: import('exceljs').Worksheet, r: number, vals: string[]) => {
    const row = ws.getRow(r);
    vals.forEach((v, i) => Object.assign(row.getCell(i + 1), { value: v, font: { ...font, bold: true }, border: box, alignment: { horizontal: 'center', vertical: 'middle', wrapText: true }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } } }));
  };
  const put = (ws: import('exceljs').Worksheet, r: number, vals: (string | number)[], opt: { bold?: boolean; fills?: Record<number, string> } = {}) => {
    const row = ws.getRow(r);
    vals.forEach((v, i) => {
      const c = row.getCell(i + 1);
      Object.assign(c, { value: v, font: { ...font, bold: !!opt.bold }, border: box, alignment: { vertical: 'top', wrapText: true, horizontal: typeof v === 'number' ? 'right' : 'left' } });
      const f = opt.fills?.[i];
      if (f) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: f } };
    });
  };
  const title = (ws: import('exceljs').Worksheet, t: string, sub: string) => {
    Object.assign(ws.getCell('A1'), { value: t, font: { ...font, size: 14, bold: true } });
    Object.assign(ws.getCell('A2'), { value: sub, font: { ...font, color: { argb: 'FF7F7F7F' } } });
  };

  // 요약
  const s = wb.addWorksheet('요약', { views: [{ state: 'frozen', ySplit: 4, xSplit: 1 }] });
  title(s, `경영자확인서 별첨 1·2·5 점검표 — FY${fy}`, `${rows.length}개 회사 · 만든 날 ${localDay()} · 채움=확인서에 들어감 · 해당없음=별첨을 빼고 목록에 「해당사항 없음」 · 비움=작년 자료라 비워 둠 · 빔=채울 자료 없음(Word 에서)`);
  s.columns = [{ width: 24 }, { width: 7 }, { width: 34 }, { width: 9 }, { width: 34 }, { width: 24 }, { width: 9 }, { width: 28 }, { width: 9 }, { width: 22 }, { width: 46 }, { width: 11 }];
  head(s, 4, ['회사', '구분', '감사보고서 DSD', '별첨1 담보', '별첨1 내용', '별첨1 출처 주석', '별첨2 견질', '별첨2 내용', '별첨5 의사록', '별첨5 내용', '확인할 점', '완성본']);
  rows.forEach((r, i) => put(s, 5 + i, [r.company, r.kind, r.dsd, r.a1.fill, r.a1.why, r.a1.notes, r.a2.fill, r.a2.why, r.a5.fill, r.a5.why, r.todo.join('\n'), r.finalAt?.slice(0, 10) ?? ''],
    { fills: { 3: FILL_COLOR[r.a1.fill], 6: FILL_COLOR[r.a2.fill], 8: FILL_COLOR[r.a5.fill] } }));
  s.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4 + rows.length, column: 12 } };

  // 별첨1·2 상세 — 주석 문단은 한 줄, 표는 칸 그대로
  const detail = (name: string, pick: (c: CheckInput) => { notes: string[]; pieces: RpPiece[] } | null, note: string) => {
    const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 4 }] });
    title(ws, `${name} — 회사별로 옮길 주석`, note);
    ws.columns = [{ width: 22 }, { width: 8 }, ...Array.from({ length: 8 }, () => ({ width: 16 }))];
    head(ws, 4, ['회사', '기준', '내용 →']);
    let r = 5;
    for (const c of inputs) {
      const d = pick(c);
      if (!d?.pieces.length) continue;
      const base = c.dsd!.from === '당기DSD' ? '당기' : '작년 참고';
      put(ws, r++, [c.company, base, `「${d.notes.join('」·「')}」`], { bold: true, fills: { 0: 'FFF2F2F2', 1: 'FFF2F2F2', 2: 'FFF2F2F2' } });
      for (const x of d.pieces) {
        if (x.kind === 'p') { put(ws, r++, ['', '', x.text]); continue; }
        if (x.unit) put(ws, r++, ['', '', `(단위: ${x.unit})`]);
        for (const tr of x.rows) {
          const w: string[] = [];
          for (const cell of tr) w[cell.col] = cell.text.replace(/\s+/g, ' ').trim();
          const vals = ['', '', ...Array.from({ length: Math.max(w.length, 1) }, (_, k) => w[k] ?? '')];
          put(ws, r++, vals, { bold: tr.every((cell) => cell.tag === 'TH') });
        }
      }
      r++;
    }
    if (r === 5) put(ws, 5, ['', '', '옮길 주석이 있는 회사가 없습니다.']);
  };
  detail('별첨1 담보', (c) => c.dsd?.pledges && !c.dsd.pledges.none ? c.dsd.pledges : null, '당기 DSD 면 확인서에 그대로 들어가고, 작년 DSD 면 참고용입니다(확인서에는 비워 둠). 회사가 제공한 것만 — 제공받은 담보·보증은 뺐습니다.');
  detail('별첨2 견질', (c) => c.dsd?.bills.pieces.length ? c.dsd.bills : null, 'DSD 주석에서 「견질」 이 나오는 문단·표입니다.');

  // 별첨5
  const m = wb.addWorksheet('별첨5 의사록', { views: [{ state: 'frozen', ySplit: 4 }] });
  title(m, '별첨5 의사록 — 카드에 적은 목록', '사업연도 개시일 전이거나 일자가 빈 줄은 붉게 표시합니다.');
  m.columns = [{ width: 22 }, { width: 10 }, { width: 12 }, { width: 34 }, { width: 40 }, { width: 10 }];
  head(m, 4, ['회사', '구분', '일자', '안건 제목', '내용 요약', '통과 여부']);
  let r5 = 5;
  for (const c of inputs) {
    for (const x of [...c.minutes].sort((a, b) => (a.kind === b.kind ? a.date.localeCompare(b.date) : a.kind === '주주총회' ? -1 : 1))) {
      const bad = !x.date || x.date < c.fyStart;
      put(m, r5++, [c.company, x.kind, x.date, x.title, x.summary, x.pass], bad ? { fills: { 2: 'FFFCE4D6' } } : {});
    }
  }
  if (r5 === 5) put(m, 5, ['아직 의사록을 적은 회사가 없습니다.']);

  return new Uint8Array(await wb.xlsx.writeBuffer());
}
