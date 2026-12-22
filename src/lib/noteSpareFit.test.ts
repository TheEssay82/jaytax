import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planNotes, planFit, fitSpare } from './notePick.ts';
import { colName, type SheetPlan } from './noteSheet.ts';
import type { NoteBlocks } from './dsdBlocks.ts';
import type { SheetData } from './xlsxRead.ts';

// 넵튠 FY2026 ④(2026-12-22) — ② 는 여분 행 10 으로 떴는데 ④ 는 3 으로 읽어 둘째 표부터 행이 밀렸다.
// 표 뒤에 문단·표가 더 있어야 밀림이 드러난다.
function line(tag: 'TH' | 'TD', slot0: number, ...texts: string[]) {
  return texts.map((text, i) => ({ slot: slot0 + i, text, tag, col: i, colspan: 1, rowspan: 1 }));
}
const N: NoteBlocks = {
  no: 1, title: '재고자산', blocks: [
    { kind: 'table', unit: '원', rows: [line('TH', 20, '구분', '당기', '전기'), line('TD', 23, '상품', '100', '90'), line('TD', 26, '상품2', '1', '1'), line('TD', 29, '합계', '101', '91')], rowAt: [[0, 10], [10, 20], [20, 30], [30, 40]] },
    { kind: 'para', slot: 40, from: 0, parts: ['재고자산은 …'] },
    { kind: 'table', unit: '원', rows: [line('TH', 50, '구분', '당기', '전기'), line('TD', 53, '제품', '7', '6'), line('TD', 56, '제품2', '1', '1'), line('TD', 59, '합계', '8', '7')], rowAt: [[50, 60], [60, 70], [70, 80], [80, 90]] },
  ],
} as unknown as NoteBlocks;
const picked = [{ note: N, title: '재고자산' }];
const make = (n: number) => planNotes(picked, true, n);

/** ② 가 뜬 엑셀처럼 — 배치의 칸을 그대로 시트로. */
function asSheets(plans: SheetPlan[]): SheetData[] {
  return plans.map((p) => ({
    name: p.name,
    cells: new Map(p.cells.map((c) => [`${colName(c.col)}${c.row}`, c.num != null ? { num: c.num } : { text: c.text }])),
  }));
}

test('여분 행 — 엑셀이 10 으로 떴으면 화면 값 3 이어도 10 으로 읽는다', () => {
  const xl = asSheets(make(10));
  assert.ok(planFit(make(3), xl).hit < planFit(make(10), xl).hit, '3 으로 읽으면 A열 자리표가 어긋난다');
  const fit = fitSpare(make, xl, 3);
  assert.equal(fit.spare, 10);
  assert.equal(fit.changed, true);
  assert.deepEqual(fit.plans, make(10));
});

test('여분 행 — 화면 값과 엑셀이 같으면 그대로', () => {
  const fit = fitSpare(make, asSheets(make(3)), 3);
  assert.equal(fit.spare, 3);
  assert.equal(fit.changed, false);
});

test('여분 행 — 자리표가 없는 엑셀(남이 만든 파일)은 화면 값 그대로', () => {
  const fit = fitSpare(make, [{ name: make(3)[0].name, cells: new Map() }], 3);
  assert.equal(fit.spare, 3);
  assert.equal(fit.changed, false);
});

test('예전 배치(v3.160.6 까지)로 뜬 엑셀은 예전 배치로 읽는다 — 소계가 여럿인 표', () => {
  const M: NoteBlocks = {
    no: 2, title: '이연법인세', blocks: [
      { kind: 'table', unit: '원', rows: [line('TH', 100, '구분', '기초', '기말'), line('TD', 103, '가', '1', '2'), line('TD', 106, '나', '1', '2'), line('TD', 109, '소계', '2', '4'),
        line('TD', 112, '다', '1', '2'), line('TD', 115, '라', '1', '2'), line('TD', 118, '소계', '2', '4')],
        rowAt: [[100, 110], [110, 120], [120, 130], [130, 140], [140, 150], [150, 160], [160, 170]] },
      { kind: 'para', slot: 200, from: 0, parts: ['뒤 문단'] },
    ],
  } as unknown as NoteBlocks;
  const pk = [{ note: M, title: '이연법인세' }];
  const mk = (n: number, rules: 1 | 2 | 3) => planNotes(pk, true, n, 'sheets', null, null, false, rules);
  assert.notDeepEqual(mk(3, 3), mk(3, 1), '배치가 실제로 다르다');
  const fit = fitSpare(mk, asSheets(mk(3, 1)), 3);
  assert.equal(fit.rules, 1);
  assert.equal(fit.spare, 3);
  assert.equal(fit.rowsOk, true);
  assert.deepEqual(fit.plans, mk(3, 1));
});

test('v3.161.1 로 뜬 엑셀은 그 판으로 읽는다 — 글머리 「-」 표에 여분 줄이 깔렸던 때', () => {
  const B: NoteBlocks = {
    no: 3, title: '회계정책', blocks: [
      { kind: 'table', unit: '원', rows: [line('TD', 300, '-', '가 자산'), line('TD', 302, '-', '나 부채')], rowAt: [[300, 310], [310, 320]] },
      { kind: 'para', slot: 330, from: 0, parts: ['뒤 문단'] },
      { kind: 'table', unit: '원', rows: [line('TH', 340, '구분', '당기', '전기'), line('TD', 343, '가', '1', '2'), line('TD', 346, '나', '1', '2'), line('TD', 349, '합계', '2', '4')],
        rowAt: [[340, 350], [350, 360], [360, 370], [370, 380]] },
    ],
  } as unknown as NoteBlocks;
  const pk = [{ note: B, title: '회계정책' }];
  const mk = (n: number, rules: 1 | 2 | 3) => planNotes(pk, true, n, 'sheets', null, null, false, rules);
  assert.notDeepEqual(mk(3, 3), mk(3, 2), '배치가 실제로 다르다');
  const fit = fitSpare(mk, asSheets(mk(3, 2)), 3);
  assert.equal(fit.rules, 2);
  assert.equal(fit.rowsOk, true);
});
