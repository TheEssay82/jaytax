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
  // 메일 프로그램에서 붙인 꼴(가짜 주소)
  assert.deepEqual(parseNotifyEmails('홍길동님_가나<hong@gana.kr>, 가나재무팀<fin@gana.kr>, 김갑동 <kim@induk.kr>'),
    { emails: ['hong@gana.kr', 'fin@gana.kr', 'kim@induk.kr'], bad: [] });
  assert.deepEqual(parseNotifyEmails('이름만<>, 이상한<abc>'), { emails: [], bad: ['abc'] });
});

test('메일 결재 미리보기 — 건수 · 종류 · 방 주소만, 메모 글 없음', async () => {
  const { paMailPreview } = await import('./paRequest.ts');
  const r = paMailPreview({
    recipientKey: 'a@x.com',
    rooms: [{ key: 'gana-2026-fy-sep', name: '가나 FY2026 온기 · 별도' }, { key: 'gana-2026-fy-con', name: '가나 FY2026 온기 · 연결' }],
    items: [
      { kind: 'pa_notice', detail: '공지 글', roomKey: 'gana-2026-fy-sep', at: '1' },
      { kind: 'pa_supplement', detail: 'No.3', roomKey: 'gana-2026-fy-sep', at: '2' },
      { kind: 'pa_msg', detail: '비밀 메모', roomKey: 'gana-2026-fy-con', at: '3' },
      { kind: 'pa_supplement', detail: 'No.4', roomKey: 'gana-2026-fy-sep', at: '4' },
    ],
  });
  assert.equal(r.subject, '[인덕회계법인] 결산지원 방 — 새 알림 4건 (가나)');
  assert.match(r.text, /새 알림 4건이 있습니다 \(보완 요청 2건 · 인덕회계법인 메모 1건 · 공지 1건\)/);
  assert.match(r.text, /https:\/\/www\.jaytax\.co\.kr\/pa_gana-2026-fy-con/);
  assert.doesNotMatch(r.text, /비밀 메모|No\.3/);
});
