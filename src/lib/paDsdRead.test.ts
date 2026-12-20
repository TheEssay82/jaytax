import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paDsdRead } from './paDsdRead.ts';

// 「감사전 재무제표」(사전제출, 00860) 꼴의 작은 본문. 실물 숫자는 넣지 않는다.
const doc = (cur: string, prev: string) => `<DOCUMENT>
<DOCUMENT-NAME ACODE="00860">감사전 재무제표</DOCUMENT-NAME>
<SECTION-1><TITLE>재 무 제 표</TITLE><P>버릴 것</P></SECTION-1>
<SECTION-2><TITLE>주석</TITLE>
<P>1. 일반사항</P>
<P>주식회사 가나는 게임 사업을 영위하고 있습니다.</P>
<P>2. 기타금융자산</P>
<P>보고기간종료일 현재 기타금융자산의 내역은 다음과 같습니다.</P>
<TABLE><TBODY>
<TR><TH>구    분</TH><TH>당기말</TH><TH>전기말</TH></TR>
<TR><TD>유동</TD><TD></TD><TD></TD></TR>
<TR><TD>보증금</TD><TD>${cur}</TD><TD>${prev}</TD></TR>
<TR><TD>대여금</TD><TD>-</TD><TD>300</TD></TR>
</TBODY></TABLE>
</SECTION-2>
</DOCUMENT>`;

test('감사전 재무제표(00860)를 그대로 읽는다 — 문서 이름 · 주석 목록', () => {
  const r = paDsdRead(doc('100', '200'));
  assert.equal(r.docName, '감사전 재무제표');
  assert.deepEqual(r.notes.map((n) => [n.no, n.title]), [[1, '일반사항'], [2, '기타금융자산']]);
});

test('채움 — 공시본은 100%, 서술 주석은 null, 소제목 줄의 빈칸은 세지 않음', () => {
  const r = paDsdRead(doc('100', '200'));
  assert.equal(r.notes[0].fill, null, '숫자 칸 없는 서술 주석');
  assert.equal(r.notes[1].fill, 1, '「유동」 줄의 빈칸은 원래 빈 것');
  assert.equal(r.notes[1].filled, r.notes[1].cells);
});

test('채움 — 이월한 초안처럼 당기 칸이 비면 그만큼 내려간다', () => {
  const r = paDsdRead(doc('', '200'));
  const n = r.notes[1];
  assert.equal(n.cells, 4);
  assert.equal(n.filled, 3);
  assert.equal(n.fill, 0.75);
});
