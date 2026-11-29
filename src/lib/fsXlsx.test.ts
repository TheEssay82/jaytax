import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fsLinesFromSheet } from './fsXlsx.ts';
import { amountsFromFs } from './gwpPaper2700A.ts';
import type { SheetData } from './xlsxRead.ts';

/** 표 → 시트. 숫자는 num, 글자는 text. */
function sheet(rows: (string | number | null)[][]): SheetData {
  const cells = new Map<string, { text?: string; num?: number }>();
  rows.forEach((r, i) => r.forEach((v, j) => {
    if (v == null || v === '') return;
    const ref = `${String.fromCharCode(65 + j)}${i + 1}`;
    cells.set(ref, typeof v === 'number' ? { num: v } : { text: v });
  }));
  return { name: 'Sheet1', cells } as SheetData;
}

test('회사 제시 재무상태표(더존 과목별) — 태양빛 FY2025 꼴', () => {
  const r = fsLinesFromSheet(sheet([
    ['과목', '제 8(당)기[2025/01/01 ~ 2025/12/31]', '', '제 7(전)기[2024/01/01 ~ 2024/12/31]', ''],
    ['', '금액', '', '금액', ''],
    ['자산', null, null, null, null],
    ['    Ⅰ. 유동자산', null, '3,789,628,194', null, '2,544,003,299'],
    ['        (1)  당좌자산', null, '3,789,628,194', null, '2,544,003,299'],
    ['            보통예금', null, '198,401,528', null, '18,728,338'],
    ['            건물', '2,903,843,084', null, '2,600,629,077', null],
    ['            감가상각누계액', '242,730,208', '2,661,112,876', '170,134,131', '2,430,494,946'],
    ['자산총계', null, '12,418,289,865', null, '10,896,354,436'],
    ['(당기순이익)', null, null, null, null],
    ['            당기 :         536,908,276 원', null, null, null, null],
    ['자본총계', null, '2,412,206,916', null, '1,875,298,640'],
  ]))!;
  assert.equal(r.statement, '재무상태표');
  assert.equal(r.periodEnd, '2025-12-31');
  const by = new Map(r.lines.map((l) => [l.label, l]));
  assert.equal(by.get('Ⅰ.유동자산')?.cur, 3789628194);
  assert.equal(by.get('(1)당좌자산')?.level, 1);
  assert.equal(by.get('보통예금')?.pri, 18728338);
  assert.equal(by.get('건물')?.cur, 2903843084);
  // 차감 계정은 세부 칸 금액을 음수로(DSD 「(242,730,208)」 과 같게) — 합계 칸의 순액이 아니다.
  assert.equal(by.get('감가상각누계액')?.cur, -242730208);
  assert.ok(!r.lines.some((l) => /당기순이익|당기 :/.test(l.label)), '덧줄은 뺀다');
  assert.deepEqual(amountsFromFs(r.lines, '원'), { 총자산: 12418, 순자산: 2412 });
});

test('손익계산서 — 숫자 칸, 세전이익·매출액', () => {
  const r = fsLinesFromSheet(sheet([
    ['과 목', '제 8 (당)기  [2025/01/01 ~ 2025/12/31]', '', '제 7 (전)기  [2024/01/01 ~ 2024/12/31]', ''],
    ['Ⅰ. 매출액', null, 1053945551, null, 1203453884],
    ['         웹툰매출', 1002315551, null, 1203453884, null],
    ['Ⅷ. 법인세차감전이익', null, 536908276, null, -419646570],
    ['Ⅹ. 당기순이익', null, 536908276, null, -419646570],
  ]))!;
  assert.equal(r.statement, '손익계산서');
  assert.deepEqual(amountsFromFs(r.lines, '원'), { 세전계속사업이익: 537, 매출액: 1054 });
  assert.equal(r.lines.find((l) => l.label === 'Ⅷ.법인세차감전이익')?.pri, -419646570);
});

test('재무제표가 아닌 시트는 null', () => {
  assert.equal(fsLinesFromSheet(sheet([['이름', '금액'], ['가', 1]])), null);
});
