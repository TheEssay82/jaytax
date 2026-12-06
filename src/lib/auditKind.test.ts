import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickKind, kindFromNote, usesLobby, kindLabel } from './auditKind.ts';

test('감사 구분 — 기말감사일정이 먼저, 없으면 계약 비고, 둘 다 없으면 외감', () => {
  assert.equal(pickKind(['PEF'], ['임의']), 'PEF');
  assert.equal(pickKind(['용역', '임의'], []), '임의');
  assert.equal(pickKind([], ['청구관리 메모', '임의']), '임의');
  assert.equal(pickKind([], ['코스닥 · 지정감사(법인배정)']), '상장');
  assert.equal(pickKind([], ['']), '외감');
  assert.equal(kindFromNote('외감'), '외감');
  assert.equal(kindFromNote('청구관리_FY26 35행'), null);
});

test('Lobby 는 상장·외감만, PEF·SPC 는 PAPER 로 보인다', () => {
  assert.equal(usesLobby('외감'), true);
  assert.equal(usesLobby('상장'), true);
  assert.equal(usesLobby('임의'), false);
  assert.equal(usesLobby('SPC'), false);
  assert.equal(kindLabel('PEF'), 'PAPER(PEF)');
  assert.equal(kindLabel('임의'), '임의');
});
