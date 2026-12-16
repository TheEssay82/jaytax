import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTidyTerm, bumpTermText, restOf, rollStatements, fixOpenTag, RED, rollSceRows, shortStart, fixMeetingDates, rollSceTables } from './dsdRoll.ts';

test('정형인 칸만 민다 — 본문 서술은 건드리지 않는다', () => {
  assert.equal(isTidyTerm('제 18 기'), true);
  assert.equal(isTidyTerm('제 18(당) 기 2025년 12월 31일 현재'), true);
  assert.equal(isTidyTerm('2025년 01월 01일'), true);
  assert.equal(isTidyTerm('2024.12.31(전기말)'), true);
  assert.equal(isTidyTerm('제 17(전) 기 2024년 01월 01일부터'), true);

  assert.equal(isTidyTerm('당사의 설립시 자본금은 520백만원이며, 2015년의 증자를 거쳐'), false);
  assert.equal(isTidyTerm('당사가 2025년 1월 1일로 개시하는 회계기간부터 신규로 적용한'), false);
  assert.equal(isTidyTerm('사채발행일 다음날 (2020년8월15일)로부터 상환만기일 전일까지'), false);
  assert.equal(isTidyTerm('구 분'), false, '기수도 연도도 없으면 대상이 아니다');
});

test('토큰을 빼면 남는 글자가 거의 없다 — 그것이 정형의 뜻', () => {
  assert.equal(restOf('제 18(당) 기 2025년 12월 31일 현재'), '');
  assert.equal(restOf('2024.01.01(전기초)'), '');
});

test('기수와 연도를 한 해 올린다', () => {
  assert.equal(bumpTermText('제 18 기'), '제 19 기');
  assert.equal(bumpTermText('제 18(당) 기'), '제 19(당) 기');
  assert.equal(bumpTermText('제 17(전) 기'), '제 18(전) 기');
  assert.equal(bumpTermText('제11(당)기말'), '제12(당)기말', '원본 띄어쓰기를 지킨다');
  assert.equal(bumpTermText('2025년 12월 31일'), '2026년 12월 31일');
  assert.equal(bumpTermText('2024.12.31'), '2025.12.31');
  assert.equal(bumpTermText('제 18(당) 기 2025년 01월 01일부터'), '제 19(당) 기 2026년 01월 01일부터');
});

const XML = `<DOCUMENT>
<SECTION-1 ACLASS="MANDATORY"><TITLE>(첨부)재 무 제 표</TITLE>
<TABLE><TBODY>
<TR><TD>제 18 기</TD></TR><TR><TD>2025년 01월 01일</TD></TR>
<TR><TD>2025년 12월 31일</TD></TR><TR><TD>제 17 기</TD></TR>
</TBODY></TABLE>
<P>◆click◆『재무상태표』 삽입</P>
<TABLE><THEAD><TR><TH>과 목</TH><TH COLSPAN="2">제 18(당) 기</TH><TH COLSPAN="2">제 17(전) 기</TH></TR></THEAD>
<TBODY>
<TR><TE ADELIM="0">현금및현금성자산</TE><TE ADELIM="1">46,180,910</TE><TE ADELIM="2"></TE><TE ADELIM="3">60,656,226</TE><TE ADELIM="4"></TE></TR>
<TR><TE ADELIM="0">I.유동자산</TE><TE ADELIM="1"></TE><TE ADELIM="2">24,350,610,492</TE><TE ADELIM="3"></TE><TE ADELIM="4">24,387,522,139</TE></TR>
<TR><TE ADELIM="0">비 고</TE><TE ADELIM="1">-</TE><TE ADELIM="2"></TE><TE ADELIM="3">-</TE><TE ADELIM="4"></TE></TR>
</TBODY></TABLE>
</SECTION-1>
<SECTION-2 ACLASS="MANDATORY"><TITLE>주석</TITLE>
<TABLE><TBODY><TR><TD>제 18(당) 기 2025년 01월 01일부터</TD></TR></TBODY></TABLE>
<P>1. 회사의 개요&amp;cr;&amp;cr;당사는 2015년에 증자하였습니다.</P>
</SECTION-2></DOCUMENT>`;

test('재무제표·표지를 밀고, 금액은 전기로 내리고 당기는 비운다', () => {
  const r = rollStatements(XML);
  assert.ok(r.xml.includes('<TD>제 19 기</TD>'));
  assert.ok(r.xml.includes('<TD>제 18 기</TD>'), '제17 은 제18 이 된다');
  assert.ok(r.xml.includes('2026년 01월 01일'));
  assert.ok(r.xml.includes('제 19(당) 기') && r.xml.includes('제 18(전) 기'));
  // 금액 — 전기 열에 작년 당기가 오고 당기는 빈다
  assert.ok(r.xml.includes('<TE ADELIM="3">46,180,910</TE>'), '전기로 내려와야 한다');
  assert.ok(r.xml.includes('<TE ADELIM="1"></TE>'), '당기는 비어야 한다');
  assert.ok(r.xml.includes('<TE ADELIM="4">24,350,610,492</TE>'));
  assert.ok(r.amounts > 0 && r.terms > 0);
});

test('본문 서술의 연도는 건드리지 않는다', () => {
  const r = rollStatements(XML);
  assert.ok(r.xml.includes('당사는 2015년에 증자하였습니다.'), '2016년이 되면 안 된다');
  assert.ok(r.leftovers.some((l) => l.why.includes('서술')));
});

test('④ 가 갈아끼울 자리는 밀지 않는다 — 두 해가 밀린다', () => {
  // 주석 절의 기간 표(자리 번호를 넣어 막아 본다)
  const plain = rollStatements(XML);
  assert.ok(plain.xml.includes('제 19(당) 기 2026년 01월 01일부터'), '막지 않으면 주석 머리도 밀린다');

  const idx = XML.split('<').length; // 넉넉한 자리 수
  const skip = new Set<number>();
  for (let i = 0; i < idx; i += 1) skip.add(i);
  const held = rollStatements(XML, 1, skip);
  assert.equal(held.terms, 0, '모두 막으면 기수를 하나도 밀지 않는다');
});

test('민 자리를 붉게 칠한다 — **새 요소를 만들지 않고** 여는 태그에 색을 더한다', () => {
  assert.equal(RED, '0X0000FF', '색은 BGR — 0XFF0000 은 파랑이다');
  // USERMARK 이 이미 있으면 뒤에 이어 붙인다
  const a = '<TD USERMARK="F-BT14 ">제 18 기</TD>';
  assert.equal(fixOpenTag(a, a.indexOf('제'), { mark: true })!.raw, '<TD USERMARK="F-BT14 0X0000FF">');
  // 없으면 새로 단다
  const b = '<TD WIDTH="10">제 18 기</TD>';
  assert.equal(fixOpenTag(b, b.indexOf('제'), { mark: true })!.raw, '<TD USERMARK="0X0000FF" WIDTH="10">');
  // 이미 칠해져 있고 밀 것도 없으면 손대지 않는다
  const c = '<TD USERMARK="0X0000FF">제 18 기</TD>';
  assert.equal(fixOpenTag(c, c.indexOf('제'), { mark: true }), null);

  const r = rollStatements(XML, 1, undefined, true);
  assert.equal(r.xml.includes('<SPAN'), false, '새 요소를 만들면 편집기가 문서를 열지 못한다');
  assert.ok(r.xml.includes('USERMARK="0X0000FF"'));
  assert.ok(r.xml.includes('당사는 2015년에 증자하였습니다.'), '안 민 자리는 칠하지 않는다');
});

test('칠하지 않으면 USERMARK 이 들어가지 않는다', () => {
  const r = rollStatements(XML);
  assert.equal(r.xml.includes('0X0000FF'), false);
});

test('짝인 날짜 속성도 함께 민다 — 안 밀면 편집기가 문서를 열지 못한다', () => {
  const a = '<TD AUNIT="PERIODTO" AUNITVALUE="20251231">2025년 12월 31일</TD>';
  assert.equal(
    fixOpenTag(a, a.indexOf('2025년'), { by: 1 })!.raw,
    '<TD AUNIT="PERIODTO" AUNITVALUE="20261231">',
  );
  // 날짜가 아닌 값은 손대지 않는다
  const b = '<TD AUNIT="WON" AUNITVALUE="1">(단위 : 원)</TD>';
  assert.equal(fixOpenTag(b, b.indexOf('('), { by: 1 }), null);
});

// 사용자 2026-12-16 파라다이스 — 짧은 첫 사업연도의 전기 시작일 · 자본변동표.
test('shortStart — 제1기(12.03 시작)를 밀면 전기 시작일은 작년 당기 시작일', () => {
  const p = { from: '2025-01-01', to: '2025-12-31' };
  assert.equal(shortStart('2024-12-03', '2025-12-03', p), '2025-01-01');
  assert.equal(shortStart('2024-12-31', '2025-12-31', p), null); // 끝일은 그대로
  assert.equal(shortStart('2025-01-01', '2026-01-01', p), null); // 당기 시작일도 그대로
});

test('rollStatements — 표지 전기 시작일 「2024년 12월 03일」 → 「2025년 01월 01일」(속성도)', () => {
  const xml = '<TD AUNIT="PERIODFROM" AUNITVALUE="20250101">2025년 01월 01일</TD><TD AUNIT="PERIODTO" AUNITVALUE="20251231">2025년 12월 31일</TD>'
    + '<TD AUNIT="PERIODFROM" AUNITVALUE="20241203">2024년 12월 03일</TD>';
  const r = rollStatements(xml);
  assert.match(r.xml, /AUNITVALUE="20250101">2025년 01월 01일<\/TD>$/);
  assert.match(r.xml, /AUNITVALUE="20260101">2026년 01월 01일/);
});

test('rollSceRows — 당기 묶음을 전기로, 새 당기 묶음(당기초 = 전기말 금액, 나머지 빈칸)', () => {
  const row = (l: string, a: string, b: string) => `<TR><TE ADELIM="0">${l}</TE><TE ADELIM="1">${a}</TE><TE ADELIM="6">${b}</TE></TR>`;
  const tbl = '<TABLE><THEAD><TR><TH>과목</TH><TH>자본금</TH><TH>총계</TH></TR></THEAD><TBODY>'
    + row('2024.12.03(전기초)', '-', '-') + row('출자금의 납입', '5,000', '5,000') + row('2024.12.31(전기말)', '5,000', '5,000')
    + row('2025.01.01(당기초)', '5,000', '5,000') + row('당기순이익', '-', '68') + row('2025.12.31(당기말)', '5,000', '5,068')
    + '</TBODY></TABLE>';
  const r = rollSceRows(tbl)!;
  const out = tbl.slice(0, r.start) + r.raw + tbl.slice(r.end);
  const labels = [...out.matchAll(/ADELIM="0">([^<]*)</g)].map((m) => m[1]);
  assert.deepEqual(labels, ['2025.01.01(전기초)', '당기순이익', '2025.12.31(전기말)', '2026.01.01(당기초)', '당기순이익', '2026.12.31(당기말)']);
  assert.ok(out.includes(row('2026.01.01(당기초)', '5,000', '5,068')));
  assert.ok(out.includes(row('2026.12.31(당기말)', '', '')));
  assert.ok(!out.includes('출자금의 납입'));
});

test('fixMeetingDates — 처리계산서 머리(당기 예정 · 전기 확정)와 총회 날짜를 새 해로', () => {
  const xml = '<TU AUNIT="PERIODFROM" AUNITVALUE="20260101">x</TU><TU AUNIT="PERIODTO" AUNITVALUE="20261231">x</TU>'
    + '<TABLE><THEAD><TR><TH ROWSPAN="2">과목</TH><TH>제 4(당) 기</TH><TH>제 3(전) 기</TH></TR>'
    + '<TR><TH>처리예\n<SPAN>정일: </SPAN>\n<SPAN>2026년 3월 31일</SPAN>\n</TH><TH>처리예&amp;cr;정일: &amp;cr;2026년 3월 31일</TH></TR></THEAD><TBODY></TBODY></TABLE>'
    + '<P>당사의 재무제표는 2026년 3월 31일의 주주총회에서 사실상 확정될 예정입니다.</P>';
  const r = fixMeetingDates(xml, false);
  assert.match(r.xml, /<TH>처리예정일: 2027년 3월 31일<\/TH><TH>처리확정일: 2026년 3월 31일<\/TH>/);
  assert.match(r.xml, /2027년 3월 31일의 주주총회/);
  assert.equal(fixMeetingDates(r.xml, false).fixed, 0); // 두 번 해도 그대로
});

test('fixMeetingDates — 「당사의 2025년 재무제표는 2026년 3월 31일자 정기사원총회」(오큘러스)', () => {
  const xml = '<TU AUNIT="PERIODFROM" AUNITVALUE="20260101">x</TU><TU AUNIT="PERIODTO" AUNITVALUE="20261231">x</TU>'
    + '<P>당사의 2025년 재무제표는 2026년 3월 31일자 정기사원총회에서 최종 승인될 예정입니다.</P>';
  assert.match(fixMeetingDates(xml, false).xml, /당사의 2026년 재무제표는 2027년 3월 31일자 정기사원총회/);
});

test('rollStatements — TD 로 된 자본변동표도 민다(날짜를 두 번 밀지 않는다, 블라인드)', () => {
  const row = (l: string, a: string) => `<TR><TD>${l}</TD><TD>${a}</TD></TR>`;
  const xml = '<SECTION-1><TITLE>재 무 제 표</TITLE><P>자 본 변 동 표</P><TABLE><THEAD><TR><TH>과목</TH><TH>총계</TH></TR></THEAD><TBODY>'
    + row('2024.01.01(전기초)', '1') + row('2024.12.31(전기말)', '2') + row('2025.01.01(당기초)', '2') + row('당기순이익', '5') + row('2025.12.31(당기말)', '7')
    + '</TBODY></TABLE></SECTION-1>';
  const mid = rollStatements(xml).xml;
  assert.ok(mid.includes(row('2024.01.01(전기초)', '1')), '① 에서는 자본변동표 날짜를 밀지 않는다');
  const out = rollSceTables(mid).xml;
  assert.ok(out.includes(row('2025.01.01(전기초)', '2') + '\n' + row('당기순이익', '5')), out);
  assert.ok(out.includes(row('2026.01.01(당기초)', '7')));
  assert.ok(out.includes(row('2026.12.31(당기말)', '')));
});

test('fixMeetingDates — 처분계산서 위 기간표(블라인드 주석 9)를 새 기수·날짜로 다시 쓴다', () => {
  const td = (v: string) => `<TD>${v}</TD>`;
  const xml = '<TU AUNIT="PERIODFROM" AUNITVALUE="20260101">x</TU><TU AUNIT="PERIODTO" AUNITVALUE="20261231">x</TU><P>제 4 기</P>'
    + '<TABLE><TBODY><TR>' + ['제3(당)기', '', '', '', '', ''].map(td).join('') + '</TR><TR>' + ['', '', '', ''].map(td).join('')
    + '</TR><TR>' + ['처분예정일', '', '', '', '', ''].map(td).join('') + '</TR></TBODY></TABLE>';
  const out = fixMeetingDates(xml, false).xml;
  assert.ok(out.includes(['제4(당)기', '2026년 1월 1일', '부터', '제3(전)기', '2025년 1월 1일', '부터'].map(td).join('')), out);
  assert.ok(out.includes(['2026년 12월 31일', '까지', '2025년 12월 31일', '까지'].map(td).join('')));
  assert.ok(out.includes(['처분예정일', '2027년 3월 31일', '', '처분확정일', '2026년 3월 31일', ''].map(td).join('')));
});

test('fixMeetingDates — 외부감사 실시내용 표(알파인기술투자 / 2015년)를 이 회사 · 이 회계기간으로', () => {
  const xml = '<TU AUNIT="PERIODFROM" AUNITVALUE="20260101">x</TU><TU AUNIT="PERIODTO" AUNITVALUE="20261231">x</TU>'
    + '<P>우리는 오큘러스제1호사모투자 합자회사(이하 "회사")의 재무제표를 감사하였습니다.</P>'
    + '<TE WIDTH="427" ACODE="SUB_COMPY" COLSPAN="4">알파인기술투자</TE>'
    + '<TU WIDTH="152" AUNIT="SUB_PERIODFROM" AUNITVALUE="20150101">2015년 01월 01일</TU>'
    + '<TU WIDTH="154" AUNIT="SUB_PERIODTO" AUNITVALUE="20151231">2015년 12월 31일</TU>';
  const out = fixMeetingDates(xml, false).xml;
  assert.match(out, /ACODE="SUB_COMPY" COLSPAN="4">오큘러스제1호사모투자 합자회사</);
  assert.match(out, /AUNIT="SUB_PERIODFROM" AUNITVALUE="20260101">2026년 01월 01일/);
  assert.match(out, /AUNIT="SUB_PERIODTO" AUNITVALUE="20261231">2026년 12월 31일/);
});
