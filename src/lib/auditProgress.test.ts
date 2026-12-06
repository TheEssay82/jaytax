import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, fieldKeysOf, fieldParts, dartDue, reviewDue, reportDateOf, warningsOf, stepOf, countBy, EMPTY_REC } from './auditProgress.ts';

test('날짜 — 다트공시만료일은 주총 + 14, 심리요청 기한은 외감·상장만 주총 − 7', () => {
  assert.equal(addDays('2026-03-31', 14), '2026-04-14');   // 명진 작년: 주총 3/31 → 다트만료 4/14
  assert.equal(dartDue('2026-03-25'), '2026-04-08');       // 더그림
  assert.equal(reviewDue('외감', '2026-03-31'), '2026-03-24');
  assert.equal(reviewDue('임의', '2026-03-31'), null);
  assert.equal(reportDateOf({ ...EMPTY_REC, reviewDone: '2026-03-25' }), '2026-03-25');
  assert.equal(reportDateOf({ ...EMPTY_REC, reviewDone: '2026-03-25', reportDate: '2026-03-26' }), '2026-03-26');
});

test('필드 — 중간·재고·기말로 묶고 마지막 날이 지나면 완료', () => {
  assert.deepEqual(fieldKeysOf('중간&재고'), ['중간', '재고']);
  assert.deepEqual(fieldKeysOf('별도감사'), ['기말']);
  assert.deepEqual(fieldKeysOf('내부회계'), ['기말']);
  assert.deepEqual(fieldKeysOf('용역'), []);
  const f = fieldParts([{ task: '중간감사', days: ['2026-12-22', '2026-12-23'] }, { task: '개별감사', days: ['2027-02-03', '2027-02-02'] }], '2026-12-23');
  assert.deepEqual(f.map((x) => [x.key, x.from, x.to, x.started, x.done]), [['중간', '2026-12-22', '2026-12-23', true, false], ['기말', '2027-02-02', '2027-02-03', false, false]]);
});

test('점검 — 외감은 주총 7일 전 넘긴 심리요청 · 다트 만료를 빨강, 임의는 다트 없음', () => {
  const r = { ...EMPTY_REC, agmDate: '2026-03-31', reviewReq: '2026-03-25', dartOn: '2026-04-15' };
  assert.deepEqual(warningsOf('외감', r, '2026-05-01').map((w) => w.key), ['reviewReq', 'dartOn']);
  assert.deepEqual(warningsOf('임의', r, '2026-05-01').map((w) => w.key), []);
  assert.deepEqual(warningsOf('외감', { ...EMPTY_REC, invNa: false, invSent: 2, invRecv: 1 }, '2026-05-01').map((w) => w.text), ['타처재고 1곳 미수령']);
  assert.deepEqual(warningsOf('외감', { ...EMPTY_REC, invNa: true, invSent: 2 }, '2026-05-01'), []);
  // 미정(null)은 경고하지 않는다
  assert.deepEqual(warningsOf('외감', { ...EMPTY_REC, invSent: 2 }, '2026-05-01'), []);
  assert.equal(EMPTY_REC.invNa, null);
});

test('단계 — 임의는 인쇄로 발행 끝, 외감은 다트공시까지', () => {
  const base = { field: [], papersClosed: false };
  const printed = { ...EMPTY_REC, reviewReq: '2026-02-08', reviewDone: '2026-02-09', printedOn: '2026-03-09' };
  assert.equal(stepOf({ ...base, kind: 'PEF', rec: printed }), 5);
  assert.equal(stepOf({ ...base, kind: '외감', rec: printed }), 4);
  assert.equal(stepOf({ ...base, kind: '외감', rec: { ...printed, dartOn: '2026-04-07' } }), 5);
  assert.equal(stepOf({ ...base, kind: '외감', rec: EMPTY_REC, papersClosed: true }), 2);
  assert.equal(stepOf({ kind: '외감', rec: EMPTY_REC, papersClosed: false, field: [{ key: '중간', from: '2026-12-01', to: '2026-12-02', started: true, done: true }] }), 1);
  assert.equal(stepOf({ ...base, kind: '외감', rec: EMPTY_REC }), 0);
});

test('담당별 수 — 회사 많은 순, 비면 (미지정)', () => {
  const rows = [{ o: '정우철', s: 5 }, { o: '정우철', s: 0 }, { o: '', s: 2 }] as const;
  assert.deepEqual(countBy([...rows], (r) => r.o, (r) => r.s as 0 | 2 | 5), [['정우철', [1, 0, 0, 0, 0, 1]], ['(미지정)', [0, 0, 1, 0, 0, 0]]]);
});
