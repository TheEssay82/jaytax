// 감사팀 발행요청 화면의 첫 탭 규칙 — 발행 담당만 「발행 처리」로 연다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultAuditInvoicePane, FINAL_APPROVER, canAdhocRequest } from './invoiceRoles';

test('발행 담당(김민섭)은 발행 처리 탭으로 연다', () => {
  assert.equal(FINAL_APPROVER, '김민섭');
  assert.equal(defaultAuditInvoicePane('김민섭'), 'issue');
});

test('그 밖의 사람은 요청 탭 — 회계사가 올리는 자리', () => {
  for (const n of ['정우철', '송현주', '조현규', '정남지', '김동주', '테스트-팀장']) {
    assert.equal(defaultAuditInvoicePane(n), 'request');
  }
});

test('이름이 아직 안 온 동안에는 요청 탭 — 화면이 뒤에 한 번 바로잡는다', () => {
  assert.equal(defaultAuditInvoicePane(''), 'request');
});

// ── 건별 발행요청 권한 ──────────────────────────────────────
test('건별 발행요청 — 김민섭·팀장·최고관리자와 송현주·김동주는 되고, 정남지·다른 회계사는 안 된다', () => {
  assert.equal(canAdhocRequest('김민섭', 'team_member', true), true);
  assert.equal(canAdhocRequest('아무개', 'team_lead', true), true);
  assert.equal(canAdhocRequest('아무개', 'superuser', true), true);
  assert.equal(canAdhocRequest('송현주', 'accountant', true), true);
  assert.equal(canAdhocRequest('김동주', 'team_member', true), true);
  assert.equal(canAdhocRequest('정남지', 'team_member', true), false);
  assert.equal(canAdhocRequest('조현규', 'accountant', true), false);
  assert.equal(canAdhocRequest('송현주', 'accountant', false), false);   // 읽기전용이면 누구도 안 된다
});
