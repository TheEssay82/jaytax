import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPledges, readBills, parseMinutes, minutesFromGrid, fillMinutesTable, normDate, buildPledgeXlsx } from './repCollateral';

const doc = (notes: string) => `<DOCUMENT><SECTION-2><TITLE>주석</TITLE><P>1. 회사의 개요</P><P>개요입니다.</P>${notes}</SECTION-2></DOCUMENT>`;

// 명진·휴식 모양 — 담보 주석에 (1) 회사 채무 담보 · (2) 제공받은 보증 · (3) 타인에게 제공 · 특수관계자 주석에도 같은 표
const DSD = doc(`
<P>2. 담보제공자산 등</P>
<P>(1) 보고기간종료일 현재 당사의 채무를 위하여 담보로 제공되어 있는 자산의 내역은 다음과 같습니다.</P>
<TABLE><TBODY><TR><TD COLSPAN="4">(단위: 원)</TD></TR>
<TR><TH>담보제공자산</TH><TH>설정금액</TH><TH>관련차입금</TH><TH>담보설정자</TH></TR>
<TR><TD>재고자산</TD><TD>18,900,000,000</TD><TD>13,810,000,000</TD><TD>기업은행</TD></TR></TBODY></TABLE>
<P>(2) 보고기간종료일 현재 당사가 타인으로부터 제공받은 담보 및 보증의 내역은 다음과 같습니다.</P>
<TABLE><TBODY><TR><TH>제공자</TH><TH>금액</TH></TR><TR><TD>대표이사</TD><TD>1,200,000,000</TD></TR></TBODY></TABLE>
<P>또한, 당사는 서울보증보험으로부터 지급보증 245백만원을 제공받고 있습니다.</P>
<P>(3) 보고기간종료일 현재 당사가 타인에게 제공한 담보 및 보증의 내역은 다음과 같습니다.</P>
<TABLE><TBODY><TR><TH>제공받은자</TH><TH>금액</TH></TR><TR><TD>대표이사 등</TD><TD>8,400,000,000</TD></TR></TBODY></TABLE>
<P>3. 특수관계자 공시</P>
<P>(1) 당사가 특수관계자를 위하여 제공한 담보는 다음과 같습니다.</P>
<TABLE><TBODY><TR><TH>제공받은자</TH><TH>금액</TH></TR><TR><TD>대표이사 등</TD><TD>8,400,000,000</TD></TR></TBODY></TABLE>
<P>4. 우발채무와 약정사항</P>
<P>(1) 당사는 서울보증보험으로부터 이행보증을 제공받고 있습니다.</P>
`);

test('별첨1 담보 — 회사가 제공한 덩이만, 제공받은 것·특수관계자 주석은 빼고', () => {
  const p = readPledges(DSD)!;
  assert.deepEqual(p.notes, ['2. 담보제공자산 등']);
  assert.equal(p.none, false);
  const sum = p.pieces.map((x) => (x.kind === 'p' ? x.text.slice(0, 3) : `t:${x.unit}:${x.rows[x.rows.length - 1].map((c) => c.text).join('|')}`));
  assert.deepEqual(sum, ['(1)', 't:원:재고자산|18,900,000,000|13,810,000,000|기업은행', '(3)', 't:null:대표이사 등|8,400,000,000']);
});

test('별첨1 담보 — 「없습니다」 뿐이거나 제공받은 것뿐이면 해당사항 없음', () => {
  const none = readPledges(doc(`<P>2. 담보제공자산 등</P><P>(1) 당기말 현재 회사의 채무를 위하여 담보로 제공되어 있는 자산은 없습니다.</P><P>(2) 당기말 현재 회사가 타인으로부터 제공받은 지급보증은 다음과 같습니다.</P><TABLE><TBODY><TR><TH>제공자</TH></TR><TR><TD>서울보증</TD></TR></TBODY></TABLE>`))!;
  assert.equal(none.none, true);
  assert.equal(none.pieces.length, 1);
  // 담보 주석이 없으면 우발·약정 주석에서(알티스트) · 거기도 제공받은 것뿐이면 none
  const rx = readPledges(doc(`<P>2. 우발채무와 주요 약정사항</P><P>(1) 회사는 서울보증보험으로부터 지급보증을 제공받고 있습니다.</P>`))!;
  assert.deepEqual([rx.pieces.length, rx.none], [0, true]);
  assert.equal(readPledges(doc('<P>2. 차입금</P><P>없음</P>')), null);
});

test('별첨2 견질어음 — 「견질」 덩이만, 없으면 빈 배열', () => {
  assert.equal(readBills(DSD).pieces.length, 0);
  const b = readBills(doc(`<P>2. 우발채무</P><P>(1) 기타 약정입니다.</P><P>(2) 당기말 현재 회사는 차입금과 관련하여 백지어음 1매를 견질로 제공하고 있습니다.</P>`));
  assert.deepEqual([b.notes, b.pieces.map((x) => x.kind === 'p' && x.text.slice(0, 3))], [['2. 우발채무'], ['(2)']]);
});

test('별첨5 의사록 — 엑셀 붙여넣기(빈 구분·일자는 윗줄 것, 머리줄 건너뜀)', () => {
  const rows = parseMinutes('구분\t일자\t안건 제목\t내용 요약\t통과 여부\n주주총회\t2026.03.27\t제25기 재무제표 승인\t원안 승인\t가결\n\t\t이사 선임\t홍길동\t가결\n이사회\t26/02/10\t재무제표 승인\t\t가결\n\t2026-05-02\t차입 승인\t기업은행 10억\t가결\n');
  assert.deepEqual(rows.map((r) => `${r.kind}|${r.date}|${r.title}`), [
    '주주총회|2026-03-27|제25기 재무제표 승인', '주주총회|2026-03-27|이사 선임', '이사회|2026-02-10|재무제표 승인', '이사회|2026-05-02|차입 승인',
  ]);
  assert.equal(normDate('2026년 3월 5일'), '2026-03-05');
});

const T = (s: string) => `<w:tc><w:p><w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:pPr>${s ? `<w:r><w:rPr><w:b/><w:sz w:val="18"/></w:rPr><w:t>${s}</w:t></w:r>` : ''}</w:p></w:tc>`;
const TR = (...c: string[]) => `<w:tr>${c.map(T).join('')}</w:tr>`;
const TBL = `<w:tbl>${TR('구분', '일자', '안건 제목', '내용 요약', '통과 여부')}${TR('(주주총회)', '', '', '', '')}${TR('', '', '', '', '')}${TR('(이사회)', '', '', '', '')}${TR('', '', '', '', '')}${TR('', '', '', '', '')}</w:tbl>`;
const rowsOf = (x: string) => [...x.matchAll(/<w:tr>([\s\S]*?)<\/w:tr>/g)].map((r) => [...r[1].matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map((c) => [...c[1].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((t) => t[1]).join('')).join('|'));

test('별첨5 의사록 표 채우기 — 주주총회·이사회 묶음, 같은 날 안건은 일자 한 번', () => {
  const x = fillMinutesTable(TBL, parseMinutes('이사회\t2026-02-10\t재무제표 승인\t\t가결\n\t\t영업보고 승인\t\t가결'))!;
  assert.deepEqual(rowsOf(x), [
    '구분|일자|안건 제목|내용 요약|통과 여부',
    '(주주총회)||해당사항 없음||',
    '(이사회)|2026.02.10|재무제표 승인||가결',
    '||영업보고 승인||가결',
  ]);
  assert.ok(x.includes('<w:r><w:rPr><w:sz w:val="18"/></w:rPr><w:t xml:space="preserve">재무제표 승인'), '머리줄 글자 크기, 굵기는 뺌');
  assert.equal(fillMinutesTable('<w:tbl>' + TR('번호', '내용') + TR('1', '') + TR('2', '') + '</w:tbl>', []), null);
});

test('별첨5 의사록 엑셀 — 머리줄 칸 이름으로(순서 달라도), 날짜 일련번호, (이사회) 구분 줄, 제목 줄·합계 건너뜀', () => {
  const grid: unknown[][] = [
    ['주주총회 및 이사회 의사록 목록'],
    [''],
    ['No', '개최일', '회의 구분', '부의 안건', '결의 내용', '가부'],
    [1, 46108, '정기주주총회', '제25기 재무제표 승인의 건', '원안대로 승인', '가결'],
    [2, '', '', '이사 보수한도 승인의 건', '5억원', '가결'],
    ['(이사회)'],
    [3, new Date(2026, 1, 10), '', '재무제표 승인', '', '가결'],
    ['', '', '', '합계', '', ''],
  ];
  assert.deepEqual(minutesFromGrid(grid).map((r) => `${r.kind}|${r.date}|${r.title}|${r.summary}|${r.pass}`), [
    '주주총회|2026-03-27|제25기 재무제표 승인의 건|원안대로 승인|가결',
    '주주총회|2026-03-27|이사 보수한도 승인의 건|5억원|가결',
    '이사회|2026-02-10|재무제표 승인||가결',
  ]);
  // 구분 칸이 없는 시트 — 시트 이름에서 받은 기본 구분
  assert.deepEqual(minutesFromGrid([['일자', '안건'], ['2026.05.02', '차입 승인']], '이사회').map((r) => `${r.kind}|${r.date}|${r.title}`), ['이사회|2026-05-02|차입 승인']);
});

test('별첨파일 담보및지급보증명세서 — 주석 문단·표 그대로, 없으면 해당사항 없음', async () => {
  const mod = await import('exceljs');
  const ExcelJS = ((mod as unknown as { default?: unknown }).default ?? mod) as typeof import('exceljs');
  const load = async (b: Uint8Array) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(b.buffer as ArrayBuffer); return wb.worksheets[0]; };
  const ws = await load(await buildPledgeXlsx('가나', '2026-12-31', readPledges(DSD)!));
  const v = (r: number, c: number) => String(ws.getCell(r, c).value ?? '');
  assert.equal(v(1, 1), '담보 및 지급보증 명세서');
  assert.match(v(2, 1), /가나 · 2026\.12\.31 현재/);
  assert.match(v(4, 1), /^\(1\) 보고기간종료일/);
  assert.equal(v(5, 4), '(단위: 원)');
  assert.deepEqual([v(6, 1), v(7, 1), v(7, 2)], ['담보제공자산', '재고자산', '18,900,000,000']);
  assert.equal(ws.getCell(7, 2).alignment?.horizontal, 'right');
  const none = await load(await buildPledgeXlsx('가나', '2026-12-31', { notes: [], pieces: [], none: true }));
  assert.equal(String(none.getCell(4, 1).value), '해당사항 없음');
});
