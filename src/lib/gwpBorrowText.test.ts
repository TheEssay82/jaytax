import { test } from 'node:test';
import assert from 'node:assert/strict';
import { borrowText } from './gwpBorrowText.ts';

test('2110A — 같은 이름 줄·같은 이름 열의 빈 칸만', () => {
  const cur = { cols: ['중간감사', '기말감사', '검토'], rows: [{ label: '(1) 감사계획의 수립', vals: ['', '김준성', ''] }, { label: '(2) 위험평가', heading: true, vals: [] }] };
  const other = { cols: ['중간감사', '기말감사', '검토'], rows: [{ label: '(1) 감사계획의 수립', vals: ['정우철', '정우철', '조현규'] }] };
  const r = borrowText('2110A', cur, other);
  assert.deepEqual((r.data as typeof cur).rows[0].vals, ['정우철', '김준성', '조현규']);
  assert.equal(r.filled, 2);
});

test('2520·2530 — 질문이 같은 항목의 답·조서번호(수행자는 빼고), 가져온 답은 초안 표시', () => {
  const cur = { items: [{ group: '', q: '1. 회계처리는 누가?', text: '', ref: '', performer: '김준성' }, { group: '', q: '2. 전산', text: '이미 씀', ref: '', performer: '' }] };
  const other = { items: [{ group: '', q: '2. 전산', text: '더존', ref: '2520A', performer: '정우철' }, { group: '', q: '1. 회계처리는 누가?', text: '외부 기장', ref: '', performer: '정우철' }], keeper: '외부' };
  const r = borrowText('2530', cur, other);
  const items = (r.data as typeof cur & { items: { draft?: boolean }[] }).items;
  assert.equal(items[0].text, '외부 기장');
  assert.equal(items[0].performer, '김준성');
  assert.equal(items[0].draft, true);
  assert.equal(items[1].text, '이미 씀');
  assert.equal(items[1].ref, '2520A');
});

test('2700A-2 — 기준·적용률·근거만, 금액은 가져오지 않음', () => {
  const cur = { period: '제9기', listed: '', amounts: { 세전계속사업이익: 537, 매출액: 1054, 총자산: 12418, 순자산: 2412 }, bench: '총자산', rate: null, materiality: null, reason: '', changeReason: '', pmRate: null, pmReason: '', ctRate: null, ctReason: '' };
  const other = { period: '제7기', listed: '일반외감', amounts: { 세전계속사업이익: 1, 매출액: 2, 총자산: 3, 순자산: 4 }, bench: '매출액', rate: 0.01, materiality: 99, reason: '자산 규모', changeReason: 'x', pmRate: 0.75, pmReason: '통상', ctRate: 0.05, ctReason: '통상' };
  const d = borrowText('2700A-2', cur, other).data as typeof cur;
  assert.equal(d.amounts.총자산, 12418);
  assert.equal(d.materiality, null);
  assert.equal(d.bench, '총자산');                  // 이미 고른 기준은 그대로
  assert.equal(d.rate, 0.01);
  assert.equal(d.pmRate, 0.75);
  assert.equal(d.reason, '자산 규모');
  assert.equal(d.changeReason, '');                // 전기와 다른 근거는 이 회사 것
});

test('2301(소규모) — 줄 이름으로 유의적 위험·경영진주장·근거', () => {
  const cur = { entity: [{ label: '부정위험', sig: '', asr: [], basis: '', proc: '' }], accounts: [] };
  const other = { entity: [{ label: '부정위험', sig: 'Y', asr: ['E', 'O'], basis: '감사기준 240', proc: '분개 테스트' }], accounts: [] };
  const d = borrowText('2301', cur, other).data as typeof cur;
  assert.deepEqual(d.entity[0], { label: '부정위험', sig: 'Y', asr: ['E', 'O'], basis: '감사기준 240', proc: '분개 테스트' });
});
