// 회사 제시 재무제표 엑셀(더존 「재무상태표(과목별)」·「손익계산서(과목별)」)을 **DSD 재무제표와 같은 줄 모양**(FsLine)으로 읽는다.
//
// 초도 외감은 전기 감사보고서가 없다(태양빛 FY2026, 2026-11-29). 일반조서 2120A 분석적절차·2700A-2 계획단계 중요성은
// 전기 DSD 의 재무제표를 읽는데, 그 자리에 회사가 낸 전기 재무제표(미감사) 엑셀을 넣는다 — 같은 FsLine 이라 뒤 코드는 그대로다.
//
// 모양(태양빛 실물):
//   과목 | 제 8(당)기[2025/01/01 ~ 2025/12/31] |   | 제 7(전)기[2024/01/01 ~ 2024/12/31] |
//        | 금액(세부)                          | 금액(합계) | 금액(세부) | 금액(합계)
//   건물            | 2,903,843,084 |               | …
//   감가상각누계액  |   242,730,208 | 2,661,112,876 | …   ← 차감 계정은 세부 칸이 제 금액, 합계 칸은 순액
// 차감 계정은 DSD 처럼 음수로 둔다(DSD 는 「(242,730,208)」).
import { readWorkbook, type SheetData } from './xlsxRead';
import type { FsLine } from './fsParse';

const norm = (s: unknown) => String(s ?? '').replace(/\s+/g, '');
const colNum = (c: string) => [...c].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
const colName = (n: number) => { let s = ''; let x = n; while (x > 0) { const r = (x - 1) % 26; s = String.fromCharCode(65 + r) + s; x = Math.floor((x - 1) / 26); } return s; };
const rowOf = (ref: string) => Number(/\d+$/.exec(ref)![0]);
const colOf = (ref: string) => /^[A-Z]+/.exec(ref)![0];

/** 재무상태표의 차감 계정 — 세부 칸 금액을 음수로. */
const CONTRA = /감가상각누계액$|대손충당금$|손상차손누계액$|현재가치할인차금$|^(정부|국고)보조금|평가충당금$/;
/** 쪽 머리·덧줄 — 줄로 치지 않는다. */
const SKIP = /^\(당기순이익\)$|^당기:|^전기:|^\(단위/;

function numOf(v: { num?: number; text?: string } | undefined): number | undefined {
  if (v?.num != null) return v.num;
  const t = (v?.text ?? '').replace(/[\s,원]/g, '');
  const m = /^(\()?(-)?(\d+(?:\.\d+)?)(\))?$/.exec(t);
  return m ? (m[1] || m[2] ? -Number(m[3]) : Number(m[3])) : undefined;
}

/** 머리의 「[2025/01/01 ~ 2025/12/31]」 끝 날짜 → 「2025-12-31」. */
function endOf(text: string): string | null {
  const ds = [...(text ?? '').matchAll(/((?:19|20)\d{2})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{1,2})/g)];
  const m = ds[ds.length - 1];
  return m ? `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}` : null;
}

export interface FsXlsx {
  lines: FsLine[];
  /** 당기 열 머리의 끝 날짜 — 이 재무제표가 어느 해 것인가 */ periodEnd: string | null;
  /** 읽은 표 — 재무상태표·손익계산서 */ statements: string[];
}

/** 시트 하나 — 「과목」 머리가 있는 재무제표. 아니면 null. */
export function fsLinesFromSheet(sh: SheetData): { statement: string; lines: FsLine[]; periodEnd: string | null } | null {
  let headRow = 0, labelCol = 0;
  for (const [ref, v] of sh.cells) {
    if (/^(과목|계정과목)$/.test(norm(v.text)) && (!headRow || rowOf(ref) < headRow)) { headRow = rowOf(ref); labelCol = colNum(colOf(ref)); }
  }
  if (!headRow) return null;
  const head = (c: number) => sh.cells.get(`${colName(c)}${headRow}`)?.text ?? '';
  let curCol = 0, priCol = 0;
  for (let c = labelCol + 1; c <= labelCol + 12; c++) {
    const t = norm(head(c));
    if (!curCol && /\(당\)기|^당기/.test(t)) curCol = c;
    else if (curCol && !priCol && /\(전\)기|^전기/.test(t)) priCol = c;
  }
  if (!curCol) return null;
  const curEnd = priCol || curCol + 2, priEnd = priCol ? priCol + (priCol - curCol) : 0;
  const all = [...sh.cells.values()].map((v) => norm(v.text)).join('|');
  const statement = /자산총계|부채및자본총계/.test(all) ? '재무상태표'
    : /제조원가|당기총제조비용/.test(all) && !/매출액/.test(all) ? '제조원가명세서'
      : /매출액|영업이익|영업손실|당기순이익|당기순손실/.test(all) ? '손익계산서' : null;
  if (!statement) return null;
  const pick = (r: number, from: number, to: number, contra: boolean) => {
    for (let c = from; c < to; c++) {
      const n = numOf(sh.cells.get(`${colName(c)}${r}`));
      if (n != null) return contra && n !== 0 ? -Math.abs(n) : n;
    }
    return undefined;
  };
  const maxRow = Math.max(...[...sh.cells.keys()].map(rowOf));
  const lines: FsLine[] = [];
  for (let r = headRow + 1; r <= maxRow; r++) {
    const raw = (sh.cells.get(`${colName(labelCol)}${r}`)?.text ?? '').replace(/\s+$/, '');
    const body = raw.trim().replace(/\s+/g, ' ');
    if (!body || SKIP.test(norm(body)) || /^(과목|금액)$/.test(norm(body))) continue;
    // 깊이 — 대분류(자산·Ⅰ.) 0, (1) 1, 그 아래 계정 2. 들여쓰기가 없는 ERP 도 번호로 가른다.
    const level = /^[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]/.test(body) || /^(자산|부채|자본)$/.test(norm(body)) || /총계$/.test(norm(body)) ? 0
      : /^\(\d+\)/.test(body) ? 1 : 2;
    const contra = statement === '재무상태표' && CONTRA.test(norm(body));
    const cur = pick(r, curCol, curEnd, contra);
    const pri = priCol ? pick(r, priCol, priEnd, contra) : undefined;
    // 라벨은 DSD 처럼 번호와 과목 사이를 붙인다 — 「Ⅰ. 유동자산」 → 「Ⅰ.유동자산」, 「(1)  당좌자산」 → 「(1)당좌자산」.
    const label = body.replace(/^([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\.|\(\d+\)|\d+\.)\s+/, '$1');
    lines.push({ statement, label, notes: [], level, cur, pri, at: -1 });
  }
  return { statement, lines, periodEnd: endOf(head(curCol)) };
}

/** 엑셀 파일 하나(시트 여럿일 수 있음) — 재무제표 시트를 모두 읽는다. */
export function fsLinesFromXlsx(bytes: Uint8Array): FsXlsx {
  const out: FsXlsx = { lines: [], periodEnd: null, statements: [] };
  for (const sh of readWorkbook(bytes)) {
    const r = fsLinesFromSheet(sh);
    if (!r) continue;
    out.lines.push(...r.lines);
    out.statements.push(r.statement);
    out.periodEnd ??= r.periodEnd;
  }
  return out;
}

/** 여러 파일(재무상태표·손익계산서가 따로 온 경우)을 한 벌로. */
export function mergeFs(list: FsXlsx[]): FsXlsx {
  return {
    lines: list.flatMap((x) => x.lines),
    periodEnd: list.map((x) => x.periodEnd).find((x) => x) ?? null,
    statements: list.flatMap((x) => x.statements),
  };
}
