import { test } from 'node:test';
import assert from 'node:assert/strict';
import { borrowText, borrowSource, isTidyB, cleanLabel, markPlaceholders, alignUnitHeads, borrowStatements, type BorrowOpts } from './dsdBorrow.ts';
import { pickNotes } from './notePick.ts';
import { parseNoteBlocks } from './dsdBlocks.ts';
import { layoutNote } from './noteSheet.ts';

// 태양빛 FY2026(제9기) ← 더그림엔터테인먼트 FY2022(제6기) 초도 보고서
const O: BorrowOpts = { fy: 2026, dy: 4, dt: 3, names: ['더그림엔터테인먼트'], to: '태양빛' };

test('이름은 어디서나, 기수·연도는 기수·날짜뿐인 칸만', () => {
  assert.equal(borrowText('주식회사 더그림엔터테인먼트', O), '주식회사 태양빛');
  assert.equal(borrowText('제 6 기 2022년 12월 31일 현재', O), '제 9 기 2026년 12월 31일 현재');
  assert.equal(borrowText('제 5 (전) 기&cr;(감사받지 아니한 재무제표)', O), '제 8 (전) 기&cr;(감사받지 아니한 재무제표)');
  // 주석 서술(longDates 끔) — 그 회사 역사라 연도를 올리지 않는다
  assert.equal(borrowText('주식회사 더그림엔터테인먼트(이하 "회사")는 2017년 6월 설립되어', O), '주식회사 태양빛(이하 "회사")는 2017년 6월 설립되어');
  // 감사보고서 긴 글(longDates) — 온전한 날짜만
  assert.equal(borrowText('주식회사 더그림엔터테인먼트의 2021년 12월 31일로 종료되는 재무제표는 감사받지 않았습니다.', O, true),
    '주식회사 태양빛의 2025년 12월 31일로 종료되는 재무제표는 감사받지 않았습니다.');
  // 특수관계자 표의 다른 회사 이름은 그대로
  assert.equal(borrowText('(주)제이스튜디오', O), '(주)제이스튜디오');
  assert.equal(isTidyB('제 6(당) 기'), true);
  assert.equal(isTidyB('당사는 2017년에 설립되어 만화를 만듭니다'), false);
});

test('틀의 해·기수·회사 이름', () => {
  const xml = '<P>우리는 주식회사 더그림엔터테인먼트(이하 “회사”)의 재무제표를 감사하였습니다.</P>'
    + '<TD AUNIT="PERIODTO" AUNITVALUE="20221231">2022년 12월 31일</TD><TD>제 6 기</TD>';
  assert.deepEqual(borrowSource(xml), { fy: 2022, term: 6, names: ['더그림엔터테인먼트'] });
  assert.equal(cleanLabel('Ⅰ.매출액<주석12>'), '매출액');
  assert.equal(cleanLabel('1. 현금및현금성자산'), '현금및현금성자산');
});

const XML = `<DOCUMENT><SECTION-2><TITLE>주석</TITLE>
<P>1. 차입금</P>
<P>주식회사 더그림엔터테인먼트의 차입금은 다음과 같습니다.</P>
<TABLE><TBODY>
<TR><TH>구 분</TH><TH>당기</TH><TH>전기</TH></TR>
<TR><TD>신한은행</TD><TD>5,000,000</TD><TD>4,000,000</TD></TR>
</TBODY></TABLE>
<P>2. 결손금처리계산서</P>
<TABLE><TBODY><TR><TD>미처리결손금</TD><TD>1,000</TD></TR><TR><TD>합계</TD><TD>1,000</TD></TR></TBODY></TABLE>
</SECTION-2></DOCUMENT>`;

test('다른 회사 틀 배치 — 당기·전기 모두 비움, 이름 바꿈', () => {
  const notes = parseNoteBlocks(XML);
  const p = layoutNote(notes[0], 'N01', { roll: true, borrow: O });
  assert.equal(p.cells.find((c) => c.kind === 'para')?.text, '주식회사 태양빛의 차입금은 다음과 같습니다.');
  const row = p.cells.find((c) => c.text === '신한은행')!.row;
  assert.equal(p.cells.find((c) => c.row === row && c.col === 4)?.kind, 'input');
  assert.equal(p.cells.find((c) => c.row === row && c.col === 5)?.kind, 'input');   // 전기도 비움 — 다른 회사 숫자
});

test('다른 회사 틀은 번호로 짝짓지 않고, 처분계산서 ↔ 처리계산서는 같은 주석', () => {
  const blocks = parseNoteBlocks(XML);
  const p = pickNotes(blocks, [
    { title: '단기매매증권', no: 1, enabled: true },
    { title: '이익잉여금처분계산서', no: 2, enabled: true },
  ], { byNo: false });
  assert.equal(p[0].note, null);                       // 새 주석 — 틀 1번(차입금)을 잡지 않는다
  assert.equal(p[1].note?.title, '결손금처리계산서');
  // 옛 방식(번호로)은 그대로
  assert.equal(pickNotes(blocks, [{ title: '단기매매증권', no: 1, enabled: true }])[0].note?.title, '차입금');
});

test('다른 회사 숫자는 꾸밈 태그 안이든 주석 밖이든 비운다 — 연도 한 칸은 연도로 민다', async () => {
  const { borrowStatements } = await import('./dsdBorrow.ts');
  const xml = '<P>우리는 주식회사 더그림엔터테인먼트(이하 "회사")</P><TD><SPAN USERMARK=" 0X000000">(437,665)</SPAN></TD><TD>1,832</TD><TD>2022</TD><TD>제 6 기</TD>';
  const r = borrowStatements(xml, O);
  assert.ok(!/437,665|1,832/.test(r.xml));
  assert.ok(/<TD>2026<\/TD>/.test(r.xml) && /제 9 기/.test(r.xml) && /주식회사 태양빛/.test(r.xml));
});

test('올해 사전작성본을 틀로(keep) — 글자·기수 그대로, 빈 칸만 노랗게', () => {
  const xml = `<DOCUMENT><SECTION-2><TITLE>주석</TITLE>
<P>1. 차입금</P>
<P>주식회사 태양빛의 차입금은 다음과 같습니다.</P>
<TABLE><TBODY>
<TR><TH>구 분</TH><TH>제9(당)기</TH><TH>제8(전)기</TH></TR>
<TR><TD>신한은행</TD><TD></TD><TD>4,000,000</TD></TR>
</TBODY></TABLE>
</SECTION-2></DOCUMENT>`;
  const p = layoutNote(parseNoteBlocks(xml)[0], 'N01', { keep: true });
  const row = p.cells.find((c) => c.text === '신한은행')!.row;
  assert.equal(p.cells.find((c) => c.row === row && c.col === 4)?.kind, 'input');   // 빈 당기 → 노랑
  assert.equal(p.cells.find((c) => c.row === row && c.col === 5)?.num, 4000000);    // 있는 값 그대로(전기로 밀지 않음)
  assert.deepEqual(p.cells.filter((c) => c.kind === 'head').map((c) => c.text), ['구 분', '제9(당)기', '제8(전)기']);
});

test('PEF·SPC 이름 — 합자회사·유한회사 앞 이름만 바꿀 것으로 잡는다', () => {
  const x = '<P>오큘러스제1호사모투자 합자회사(이하 &quot;당사&quot;)는</P><P>이니어스인프라하유한회사(이하 "당사")는</P>';
  assert.deepEqual(borrowSource(x).names, ['오큘러스제1호사모투자', '이니어스인프라하']);
});

// NH이니어스현대 FY2026 제1기(2026-10-01 설립) ← PEF 초도 표준 틀(제3기 FY2025) — 사용자 2026-12-15
const NH: BorrowOpts = { fy: 2026, dy: 1, dt: -2, names: ['○○○'], to: '엔에이치투자증권이니어스현대투자제1호사모투자', from: '2026-10-01' };

test('제1기 — 기간 시작은 1월 1일이 아니라 작업 건의 시작일', () => {
  assert.equal(borrowText('제 3 기 2025년 01월 01일 부터', NH), '제 1 기 2026년 10월 01일 부터');
  assert.equal(borrowText('2025.01.01(당기초)', NH), '2026.10.01(당기초)');
  assert.equal(borrowText('제3기 2025년 1월 1일부터 2025년 12월 31일까지', NH), '제1기 2026년 10월 1일부터 2026년 12월 31일까지');
  // 시작일이 1월 1일이면 그대로
  assert.equal(borrowText('2025년 01월 01일 부터', { ...NH, from: '2026-01-01' }), '2026년 01월 01일 부터');
  // 속성(PERIODFROM)도 — 글자만 바꾸면 편집기·공시 기간이 어긋난다
  const x = '<TU AUNIT="PERIODFROM" AUNITVALUE="20250101">2025년 01월 01일</TU><TU AUNIT="PERIODTO" AUNITVALUE="20251231">2025년 12월 31일</TU>';
  const out = borrowStatements(x, NH).xml;
  assert.match(out, /AUNIT="PERIODFROM" AUNITVALUE="20261001">2026년 10월 01일</);
  assert.match(out, /AUNIT="PERIODTO" AUNITVALUE="20261231">2026년 12월 31일</);
});

test('표준 틀 이니셜(A사)·○○ 칸은 붉게 — 속성만, 글자·마디 수는 그대로', () => {
  const x = '<TD WIDTH="100">A사</TD><TD>(주)뮤즈엠</TD><P USERMARK="F-BT">Z2사 지분 100%</P><TD>○○</TD><TD>ABC사이트</TD>';
  const out = markPlaceholders(x);
  assert.match(out, /<TD USERMARK="0X0000FF" WIDTH="100">A사<\/TD>/);
  assert.match(out, /<TD>\(주\)뮤즈엠<\/TD>/);
  assert.match(out, /<P USERMARK="F-BT 0X0000FF">Z2사 지분 100%<\/P>/);
  assert.match(out, /<TD USERMARK="0X0000FF">○○<\/TD>/);
  assert.match(out, /<TD>ABC사이트<\/TD>/);
});

test('(단위 : 원) 머리 표 너비 = 아래 표 너비, 긴 회사 이름이면 과목 열을 넓힌다', () => {
  const head = (name: string) => '<TABLE ACLASS="EXTRACTION" WIDTH="765"><COLGROUP WIDTH="765"><COL WIDTH="300"></COL><COL WIDTH="465"></COL></COLGROUP><TBODY>'
    + '<TR><TD COLSPAN="2" WIDTH="756">제1기 2026년 12월 31일 현재</TD></TR>'
    + `<TR><TD WIDTH="291">${name}</TD><TU WIDTH="456" AUNIT="WON">(단위 : 원)</TU></TR></TBODY></TABLE>\n`;
  const fin = '<TABLE ACLASS="FINANCE" WIDTH="474"><COLGROUP WIDTH="474"><COL WIDTH="239"></COL><COL WIDTH="118"></COL><COL WIDTH="117"></COL></COLGROUP>'
    + '<THEAD><TR><TH ROWSPAN="1" WIDTH="230">과 목</TH><TH COLSPAN="2" WIDTH="226">제 1(당) 기</TH></TR></THEAD><TBODY><TR><TE WIDTH="230">Ⅰ.운용수익</TE><TE WIDTH="109"></TE><TE WIDTH="108"></TE></TR></TBODY></TABLE>';
  const short = alignUnitHeads(head('태양빛') + fin);
  assert.match(short, /<TABLE ACLASS="EXTRACTION" WIDTH="474"><COLGROUP WIDTH="474"><COL WIDTH="384"><\/COL><COL WIDTH="90">/);
  assert.match(short, /<TD COLSPAN="2" WIDTH="465">/);
  assert.match(short, /<TD WIDTH="375">태양빛<\/TD><TU WIDTH="81"/);
  assert.match(short, /<TABLE ACLASS="FINANCE" WIDTH="474">/);   // 짧은 이름이면 아래 표는 그대로
  const long = alignUnitHeads(head('엔에이치투자증권이니어스현대투자제1호사모투자합자회사') + fin);
  const w = Number(/<TABLE ACLASS="FINANCE" WIDTH="(\d+)"/.exec(long)![1]);
  assert.ok(w > 474);
  assert.match(long, new RegExp(`<TABLE ACLASS="EXTRACTION" WIDTH="${w}"`));
  assert.match(long, new RegExp(`<COL WIDTH="${239 + w - 474}"></COL><COL WIDTH="118">`));
  assert.match(long, new RegExp(`<TE WIDTH="${230 + w - 474}">Ⅰ.운용수익`));
});
