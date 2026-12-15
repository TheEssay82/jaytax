// [인당] 지출결의서 1-c — 판 비교.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evDiffHeader, evDiffLines, evDiffSummary, type EvDiffLine, type EvDiffHeader } from './evDiff';

const L = (n: number, o: Partial<EvDiffLine> = {}): EvDiffLine => ({
  line_no: n, spend_date: '2026-10-02', vendor: '카카오택시', description: '업무 교통비',
  debit_account: '여비교통비', credit_account: '미지급금', supply: 10000, vat: 0, total: 10000, ...o,
});
const H = (o: Partial<EvDiffHeader> = {}): EvDiffHeader => ({ title: '신용카드 사용내역', amount: 30000, tradeType: 'TC 과세신용카드', planDate: '2026-10-20', memo: '', ...o });

test('같으면 바뀐 것 없음', () => {
  assert.deepEqual(evDiffHeader(H(), H()), []);
  assert.deepEqual(evDiffLines([L(1), L(2)], [L(1), L(2)]), []);
  assert.equal(evDiffSummary([], []), '바뀐 것 없음');
});

test('계정 반려 수정 — 계정만 바뀐 줄을 잡는다', () => {
  const d = evDiffLines([L(1), L(2)], [L(1), L(2, { debit_account: '접대비' })]);
  assert.equal(d.length, 1);
  assert.equal(d[0].kind, 'changed');
  if (d[0].kind === 'changed') assert.deepEqual(d[0].changes, [{ field: 'debit_account', label: '계정(차변)', before: '여비교통비', after: '접대비' }]);
  assert.equal(evDiffSummary([], d), '계정 1줄');
});

test('금액·줄 추가·삭제와 머리 합계', () => {
  const h = evDiffHeader(H(), H({ amount: 45000 }));
  assert.deepEqual(h, [{ field: 'amount', label: '합계', before: '30,000', after: '45,000' }]);
  const d = evDiffLines([L(1), L(2), L(3)], [L(1, { total: 25000, supply: 25000 }), L(2), L(4)]);
  assert.deepEqual(d.map((x) => `${x.kind}${x.lineNo}`), ['changed1', 'removed3', 'added4']);
  assert.equal(evDiffSummary(h, d), '머리 합계 · 금액 1줄 · 줄 추가 1 · 줄 삭제 1');
});
