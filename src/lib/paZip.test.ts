import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PaFile, PaRequest } from './paApi.ts';
import { paSafeName, paZipEntries, paZipRoot } from './paZip.ts';
import { parseNotifyEmails } from './paRequest.ts';

// 가짜 요청 건(실물 이름 없음).
let seq = 0;
const file = (name: string, side: '회사' | '인덕', at: string): PaFile => ({
  id: `f${++seq}`, requestId: 'r', path: `room/x/${seq}`, name, size: 10, byName: null, bySide: side, byId: null, at,
});
const req = (kind: 'req' | 'pkg', no: number, content: string, files: PaFile[]): PaRequest => ({
  id: `${kind}${no}`, roomKey: 'room', kind, no, category: '', content, reason: '', target: '', dueText: '', dueDate: null,
  status: '제출', statusAt: null, statusBy: null, closed: false, memo: '', files, msgs: [],
});

test('압축 경로 — 요청 번호 폴더 · 패키지 폴더, 회사 파일만, 같은 이름은 (2)', () => {
  const rows = [
    req('pkg', 1, '가회사', [file('패키지.xlsx', '회사', '2026-12-02')]),
    req('req', 10, '리스 계약서', [file('계약.pdf', '회사', '2026-12-01')]),
    req('req', 2, '시산표(12월 말)', [
      file('TB.xlsx', '회사', '2026-12-03'),
      file('tb.xlsx', '회사', '2026-12-05'),
      file('검토표.xlsx', '인덕', '2026-12-04'),
    ]),
    req('req', 3, '빈 건', [file('인덕만.xlsx', '인덕', '2026-12-01')]),
  ];
  assert.deepEqual(paZipEntries(rows, 'R').map((e) => e.zipPath), [
    'R/No.02 시산표(12월 말)/TB.xlsx',
    'R/No.02 시산표(12월 말)/tb (2).xlsx',
    'R/No.10 리스 계약서/계약.pdf',
    'R/패키지/가회사/패키지.xlsx',
  ]);
});

test('이름 다듬기 · 뿌리 폴더', () => {
  assert.equal(paSafeName('a/b:c*?.  '), 'a_b_c_');
  assert.equal(paSafeName('   '), '_');
  assert.equal(paZipRoot({ name: '㈜시험', fy: 2026, period: '온기', scope: '연결' }, '2026-12-22'), '㈜시험_FY2026_온기_연결_회사자료_20261222');
});

test('알림 메일 칸 나누기 — 쉼표·줄바꿈, 겹침 하나, 틀린 주소', () => {
  assert.deepEqual(parseNotifyEmails('a@x.com, b@y.co.kr;\nA@X.com  oops'), { emails: ['a@x.com', 'b@y.co.kr'], bad: ['oops'] });
  assert.deepEqual(parseNotifyEmails('  '), { emails: [], bad: [] });
});
