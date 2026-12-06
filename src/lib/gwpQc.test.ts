import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseQc, judge, clientKey, codesIn, colLetter, exportText, yearEndSummary } from './gwpQc.ts';
import type { Catalog } from './gwpCatalog.ts';

const rows: unknown[][] = [
  ['회사명 : 인덕회계법인'],
  ['계약서번호', '거래처명', '상세내역', '감사대상기간', '', '담당이사', '책임회계사', '감사위험재평가', '감사전략계획서', '통제환경', '통제의운영효과성테스트'],
  ['', '', '', '부터', '까지', '', '', '2110-2', '2110-1', '2511,2512,2513,2530,2531,2531A', '3150'],
  ['26-0914-0009', '(주)태양빛', '외감(기타)', '2026-01-01', '2026-12-31', '조현규', '정우철'],
  ['26-0000-0001', '(주)다른회사', '코스닥', '2026-01-01', '2026-12-31', '김기종', '문점식'],
];

test('품질관리실 파일 — 머리·번호 줄을 찾아 열과 회사 줄을 읽는다', () => {
  const q = parseQc(rows);
  assert.deepEqual(q.columns.map((c) => [c.col, c.codes.join(',')]), [[7, '2110-2'], [8, '2110-1'], [9, '2511,2512,2513,2530,2531,2531A'], [10, '3150']]);
  assert.equal(q.rows[0].rowNo, 4);
  assert.deepEqual([q.rows[0].clientName, q.rows[0].partner, q.rows[0].cpa, q.rows[0].periodTo], ['(주)태양빛', '조현규', '정우철', '2026-12-31']);
  assert.deepEqual(q.partners, ['조현규', '김기종']);
  assert.equal(clientKey('주식회사 윤성에프앤씨'), '윤성에프앤씨');
  assert.deepEqual(codesIn('2520, 2532, 2533(신설)'), ['2520', '2532', '2533']);
  assert.equal(colLetter(7), 'H');
});

test('판정 — 시트+작성일+올림 완료 = O, 부모 줄 작성일을 따른다, 3150 은 해당없음', () => {
  const cat = {
    sheets: [
      { name: '2511', code: '2511', kind: 'paper', hidden: false }, { name: '2512', code: '2512', kind: 'paper', hidden: false },
      { name: '2110-2', code: '2110-2', kind: 'paper', hidden: false }, { name: '3150(소규모)', code: '3150(소규모)', kind: 'paper', hidden: false },
    ],
    index: [{ row: 16, code: '2110-2', date: '' }, { row: 22, code: '2511', date: '2026-11-30' }, { row: 37, code: '3150', date: '' }],
  } as unknown as Catalog;
  const q = parseQc(rows);
  const col = (code: string) => q.columns.find((c) => c.codes.includes(code))!;
  const ctl = judge(col('2511'), cat, true);
  assert.equal(ctl.mark, 'O');                                   // 2512 는 2511 줄 작성일
  assert.match(ctl.note, /시트 없음: 2513·2530·2531·2531A/);
  assert.equal(judge(col('2511'), cat, false).mark, '작성완료');
  assert.equal(judge(col('2110-2'), cat, true).mark, '작성중');
  assert.equal(judge(col('2110-1'), cat, true).mark, '없음');
  assert.deepEqual(judge(col('3150'), cat, true), { mark: '해당없음', note: '통제 의존 안 함 — 실증절차 중심' });
  assert.equal(judge(col('2110-1'), null, true).mark, '자료 없음');
  assert.equal(exportText({ mark: '작성완료', note: '' }), '');
});

test('갈음 — 2110-1 을 별도 파일(docx)로 올리는 회사는 시트가 없어도 작성으로(명진·주원)', () => {
  const q = parseQc(rows);
  const col = q.columns.find((c) => c.codes.includes('2110-1'))!;
  const cat = { sheets: [], index: [] } as unknown as Catalog;
  assert.equal(judge(col, cat, true).mark, '없음');
  assert.deepEqual(judge(col, cat, true, { '2110-1': 'docx' }), { mark: 'O', note: '2110-1 별도 파일(docx)로 갈음' });
  assert.equal(judge(col, cat, false, { '2110-1': 'docx' }).mark, '작성완료');
});

test('기말단계 — 판 전체를 센다: 보이는 조서 시트·탭 색·작성일', () => {
  const cat = {
    sheets: [
      { name: '2110-2', code: '2110-2', kind: 'paper', hidden: false, tab: 'FF00B050' },
      { name: '2511', code: '2511', kind: 'paper', hidden: false, tab: 'FFFFFF00' },
      { name: '2512', code: '2512', kind: 'paper', hidden: false },
      { name: '2513', code: '2513', kind: 'paper', hidden: false, tab: 'FFFF0000' },
      { name: '2514', code: '2514', kind: 'paper', hidden: false, tab: 'theme:3' },
      { name: '5100', code: '5100', kind: 'paper', hidden: true, tab: 'FF00B050' },
      { name: '조서목록', code: null, kind: 'index', hidden: false },
    ],
    index: [{ row: 16, code: '2110-2', date: '2027-02-10' }, { row: 22, code: '2511', date: '2027-02-11' }],
  } as unknown as Catalog;
  assert.deepEqual(yearEndSummary(cat), { papers: 5, green: 1, yellow: 1, red: 1, none: 1, other: 1, dated: 5 });   // 2512 는 2511 줄 작성일, 숨은 5100 은 안 셈
  assert.equal(yearEndSummary(null), null);
});
