import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SheetData, CellValue } from './xlsxRead.ts';
import { paPkgRead } from './paPkgRead.ts';

// 종속회사 연결 패키지 꼴의 가짜 통합문서(실물 숫자 · 이름 없음).
type V = string | number | CellValue | null;
function sheet(name: string, rows: Record<number, V[]>): SheetData {
  const cells = new Map<string, CellValue>();
  for (const [r, vals] of Object.entries(rows)) vals.forEach((v, i) => {
    if (v == null || v === '') return;
    cells.set(`${String.fromCharCode(65 + i)}${r}`, typeof v === 'number' ? { num: v } : typeof v === 'string' ? { text: v } : v);
  });
  return { name, cells };
}
const cover = sheet('Cover', { 7: [null, '회사명', '가나게임즈'], 8: [null, '회계기간', 46023, '~', 46203], 21: [null, '(회사명 선택)'], 22: [null, '다른회사'] });
const tb = (assets: number) => sheet('TB', {
  1: ['■', '정산표(TB)'],
  3: [null, null, null, '계정과목', 'Code', '당기(수정 전)', '수정분개', '당기', '전기'],
  4: [null, 'BS'],
  5: [null, '자산', null, null, null, assets, 0, assets, 90],
  7: [null, null, '현금및현금성자산', '현금및현금성자산', '110101', 40, 0, 40, 30],
  20: [null, '부채', null, null, null, 60, 0, 60, 50],
  30: [null, '자본', null, null, null, 40, 0, 40, 40, 100, 90],
  40: [null, 'PL'],
  41: [null, '영업이익', null, null, null, -5, 0, -5, 3],
  42: [null, '기타수익'],
  45: [null, '당기순이익', null, null, null, -7, 0, -7, 2],
});

test('패키지 — Cover 회사 · 기간, TB 당기(수정 후) 합계 줄, 차대 일치', () => {
  const r = paPkgRead([cover, tb(100)], ['Cover', 'BSPL(2026)', 'TB']);
  assert.equal(r.company, '가나게임즈', '아래 회사 고르기 목록이 아니라 회사명 칸');
  assert.equal(r.periodFrom, '2026-01-01');
  assert.equal(r.periodTo, '2026-06-30');
  assert.deepEqual([r.assets, r.liabilities, r.equity, r.operatingIncome, r.netIncome], [100, 60, 40, -5, -7]);
  assert.equal(r.balanced, true);
  assert.deepEqual(r.sheets, ['Cover', 'BSPL(2026)', 'TB']);
  assert.deepEqual(r.unread, []);
});

test('패키지 — 자산 ≠ 부채 + 자본이면 balanced false', () => {
  assert.equal(paPkgRead([cover, tb(101)]).balanced, false);
});

test('패키지 — 양식이 다르면(해외 법인) 읽지 못함만 남기고 숫자는 null', () => {
  const r = paPkgRead([sheet('수정집계', { 1: ['x'] })]);
  assert.deepEqual(r.unread, ['Cover 시트 없음', 'TB 시트 없음']);
  assert.equal(r.assets, null);
  assert.equal(r.balanced, null);
});
