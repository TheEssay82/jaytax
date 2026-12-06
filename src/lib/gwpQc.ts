// Audit Lobby 진행(옛 이름 품질관리실 진행) — 담당이사별 확인 파일 「감사필수절차수행및조서화확인_담당이사명.xlsx」(사용자 2026-12-02). 순수 모듈.
//
// 품질관리실은 FY2026 외감 회사마다 필수 조서의 작성과 Audit Lobby 업로드를 담당이사별로 확인받는다(기한 2027-01-20).
// 열 = 2110-2 · 2110-1 · 2100A · 2700A · 2120A · 2301·2302 · 2511~2531A · 2520·2532·2533 · 3150.
// JAYTAX 는 최신 판의 시트와 조서목록 작성일로 「작성」을, gwp_lobby 의 「올림 완료」로 「업로드」를 본다.
// 둘 다 됐을 때만 「O」 — 품질관리실 열 머리가 「수행조서화 및 오딧로비 업로드 확인」이다.
import type { Catalog } from './gwpCatalog';
import { indexRowResolver } from './gwpRoll';
import { tabStateOf } from './xlsxMark';

export interface QcColumn { col: number; label: string; codes: string[]; text: string }
export interface QcRow { rowNo: number; contractNo: string; clientName: string; detail: string; periodFrom: string; periodTo: string; partner: string; cpa: string }
export interface QcSheet { columns: QcColumn[]; rows: QcRow[]; partners: string[]; headerRow: number }

const s = (v: unknown) => String(v ?? '').trim();
/** 「2301, 2302」·「2511,2512,2513,2530,2531,2531A」·「2533(신설)」 → 번호들 */
export const codesIn = (t: string) => [...t.matchAll(/\b(\d{4}[A-Z]?(?:-\d)?)/g)].map((m) => m[1]);

/** 시트 행들(0부터) → 열 정의와 회사 줄. 번호 줄(「2110-2」가 있는 줄)과 「계약서번호」 머리 줄로 찾는다. */
export function parseQc(rows: unknown[][]): QcSheet {
  const headerRow = rows.findIndex((r) => (r ?? []).some((c) => s(c).replace(/\s/g, '') === '계약서번호'));
  const codeRow = rows.findIndex((r, i) => i >= headerRow && (r ?? []).some((c) => /^2110-2$/.test(s(c))));
  if (headerRow < 0 || codeRow < 0) throw new Error('감사필수절차수행및조서화확인 파일 모양이 아닙니다 — 「계약서번호」 머리와 「2110-2」 번호 줄을 찾지 못했습니다.');
  const head = rows[headerRow] ?? [];
  const at = (name: string) => head.findIndex((c) => s(c).replace(/\s/g, '') === name);
  const iNo = at('계약서번호'), iName = at('거래처명'), iDetail = at('상세내역'), iPartner = at('담당이사'), iCpa = at('책임회계사');
  const iFrom = head.findIndex((c) => /감사대상기간/.test(s(c)));
  const columns: QcColumn[] = [];
  (rows[codeRow] ?? []).forEach((c, k) => {
    const t = s(c); const codes = codesIn(t);
    if (!codes.length) return;
    const label = s(head[k]) || t;
    columns.push({ col: k, label: label.replace(/\s+/g, ' '), codes, text: t });
  });
  const out: QcRow[] = [];
  for (let i = codeRow + 1; i < rows.length; i++) {
    const r = rows[i] ?? [];
    const name = s(r[iName]);
    if (!name || !s(r[iNo])) continue;
    out.push({
      rowNo: i + 1, contractNo: s(r[iNo]), clientName: name, detail: s(r[iDetail]),
      periodFrom: s(r[iFrom]), periodTo: s(r[iFrom + 1]), partner: s(r[iPartner]), cpa: s(r[iCpa]),
    });
  }
  return { columns, rows: out, partners: [...new Set(out.map((r) => r.partner).filter(Boolean))], headerRow: headerRow + 1 };
}

/** 「(주)태양빛」·「주식회사 윤성에프앤씨」 → 「태양빛」·「윤성에프앤씨」(JAYTAX 거래처 이름과 대 본다) */
export const clientKey = (n: string) => n.replace(/\(주\)|㈜|주식회사|\(유\)|유한회사|\s/g, '').replace(/\(구,.*?\)/g, '');

export type Mark = 'O' | '해당없음' | '작성완료' | '작성중' | '없음' | '자료 없음';
export interface Cell { mark: Mark; note: string }

const base = (c: string) => c.replace(/\(.*$/, '');
/** 이 열이 받아 주는 시트 번호 — 소규모 양식이면 2100A 자리에 2100(소규모)도. */
function accepts(codes: string[]): string[] {
  const out = new Set(codes);
  if (codes.includes('2100A')) out.add('2100');
  return [...out];
}

/**
 * 최신 판 카탈로그로 열 하나를 판정한다.
 *  · 보이는 시트가 있고 조서목록 작성일이 찍혔으면 「작성완료」, 시트만 있으면 「작성중」, 없으면 「없음」
 *  · 여러 번호 열(2511~2531A)은 보이는 시트가 모두 작성일이면 완료 — 없는 번호는 비고로
 *  · 3150 은 통제에 의존하지 않으면(시트가 없거나 작성일 없음) 「해당없음」
 *  · 「작성완료」이고 Audit Lobby 「올림 완료」면 「O」
 */
export function judge(col: QcColumn, cat: Catalog | null, uploaded: boolean, overrides: Record<string, string> = {}): Cell {
  // 갈음 — 이 조서는 워크북 시트 대신 별도 파일(docx)로 Audit Lobby 에 올린다(명진·주원 2110-1, 사용자 2026-12-02).
  const alt = col.codes.find((c) => overrides[c] === 'docx');
  if (alt) return { mark: uploaded ? 'O' : '작성완료', note: uploaded ? `${alt} 별도 파일(docx)로 갈음` : `${alt} 별도 파일(docx)로 갈음 / Audit Lobby 업로드 전` };
  if (!cat) return { mark: '자료 없음', note: 'JAYTAX 일반조서 판 없음' };
  const want = accepts(col.codes);
  const shown = cat.sheets.filter((x) => !x.hidden && x.kind === 'paper' && want.includes(base(x.code ?? '')));
  // 조서목록 작성일 — 머리 링크와 같은 줄(제 줄이 없으면 윗 조서 줄: 2302→2301, 2512→2511, 2533→2532).
  const rowFor = indexRowResolver(cat);
  const dated = (code: string) => { const row = rowFor(code); return !!row && cat.index.some((r) => r.row === row && !!r.date); };
  if (col.codes.includes('3150')) {
    const ok = shown.length > 0 && shown.every((x) => dated(base(x.code!)));
    if (!ok) return { mark: '해당없음', note: '통제 의존 안 함 — 실증절차 중심' };
  }
  if (!shown.length) return { mark: '없음', note: `${col.codes.join('·')} 시트 없음` };
  const codesShown = [...new Set(shown.map((x) => base(x.code!)))];
  const undated = codesShown.filter((c) => !dated(c));
  const missing = col.codes.filter((c) => !codesShown.includes(c) && !(c === '2100A' && codesShown.includes('2100')));
  const note = [undated.length ? `작성일 없음: ${undated.join('·')}` : '', missing.length ? `시트 없음: ${missing.join('·')}` : ''].filter(Boolean).join(' / ');
  if (undated.length) return { mark: '작성중', note };
  return { mark: uploaded ? 'O' : '작성완료', note: uploaded ? note : [note, 'Audit Lobby 업로드 전'].filter(Boolean).join(' / ') };
}

/**
 * 기말단계 판(사용자 2026-12-06) — 기말에는 일반조서 **판 전체**가 새로 올라가므로 조서별 칸 대신 판 하나를 센다.
 *  · papers — 보이는 조서 시트 수
 *  · green/yellow/red — 시트 탭 색(초록 확인 · 노랑 수정함 · 빨강 손 안 댐)
 *  · none/other — 탭 색이 아예 없는 시트 · 초록·노랑·빨강이 아닌 색(하늘색·테마색 등). 빨강과 따로 센다(v3.113.1)
 *  · dated — 조서목록 작성일이 찍힌 시트(부모 줄 작성일을 따름 — judge 와 같은 규칙)
 */
export interface YearEndSummary { papers: number; green: number; yellow: number; red: number; none: number; other: number; dated: number }
export function yearEndSummary(cat: Catalog | null): YearEndSummary | null {
  if (!cat) return null;
  const shown = cat.sheets.filter((x) => !x.hidden && x.kind === 'paper');
  const rowFor = indexRowResolver(cat);
  const dated = (code: string) => { const row = rowFor(code); return !!row && cat.index.some((r) => r.row === row && !!r.date); };
  let green = 0, yellow = 0, red = 0, none = 0, other = 0, d = 0;
  for (const x of shown) {
    const t = tabStateOf(x.tab);
    if (t === 'green') green++; else if (t === 'yellow') yellow++; else if (t === 'red') red++;
    else if (!x.tab) none++; else other++;
    if (x.code && dated(base(x.code))) d++;
  }
  return { papers: shown.length, green, yellow, red, none, other, dated: d };
}

/** 품질관리실 파일에 쓸 글 — 「O」·「해당없음」만 적고 나머지는 비운다(사람이 확인할 것). */
export const exportText = (c: Cell) => (c.mark === 'O' ? 'O' : c.mark === '해당없음' ? '해당없음' : '');

/** 열 번호(0부터) → 엑셀 열 글자 */
export function colLetter(k: number): string {
  let n = k + 1, out = '';
  while (n > 0) { const r = (n - 1) % 26; out = String.fromCharCode(65 + r) + out; n = Math.floor((n - 1) / 26); }
  return out;
}
