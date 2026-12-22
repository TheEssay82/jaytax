// 재무제표·표지를 먼저 고쳐 글자 길이가 바뀌어도 ④ 의 줄 넣기·없애기(원본 위치)가 제자리에 가는지.
// 넵튠 00860 완성본이 깨진 것(2026-12-22)을 반기 틀·다른 회사 틀에서도 막는다. 숫자는 지어낸 것.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { posMapper, parseNoteBlocks } from './dsdBlocks.ts';
import { pickAll, planNotes } from './notePick.ts';
import { writeNotes, sheetsFromPlans } from './dsdWrite.ts';
import { borrowStatements, type BorrowOpts } from './dsdBorrow.ts';
import { halfStatements } from './dsdHalf.ts';
import { colName, type SheetPlan } from './noteSheet.ts';

test('posMapper — 고침 앞·끝·뒤·한가운데', () => {
  const at = posMapper([{ start: 2, end: 4, raw: 'abcde' }, { start: 10, end: 13, raw: '' }]);
  assert.equal(at(0), 0);
  assert.equal(at(2), 2, '고침 시작은 그대로');
  assert.equal(at(3), 2, '한가운데는 시작으로');
  assert.equal(at(4), 7, '고침 끝 = 새 끝');
  assert.equal(at(9), 12);
  assert.equal(at(13), 13, '지운 고침 뒤 — 시작(10)+앞 고침 차(3)');
  assert.equal(at(20), 20);
  assert.equal(posMapper(undefined)(5), 5);
});

/** 노란 칸을 채우고 여분 줄마다 「신규 거래처」를 적은 엑셀 */
function filled(plans: SheetPlan[]) {
  const sheets = sheetsFromPlans(plans);
  let spares = 0;
  for (const p of plans) {
    const sh = sheets.find((x) => x.name === p.name)!;
    for (const c of p.cells) if (c.kind === 'input' && c.formula == null) sh.cells.set(`${colName(c.col)}${c.row}`, { num: 500 });
    for (const sp of p.spares ?? []) {
      sh.cells.set(sp.labelAt, { text: '신규 거래처' });
      for (const c of sp.cells) if (c.at !== sp.labelAt) sh.cells.set(c.at, { num: 9 });
      spares += 1;
    }
  }
  return { sheets, spares };
}

function balanced(xml: string) {
  for (const t of ['TR', 'TD', 'TH', 'TE', 'TABLE', 'P']) {
    assert.equal((xml.match(new RegExp(`<${t}\\b`, 'g')) ?? []).length, (xml.match(new RegExp(`</${t}>`, 'g')) ?? []).length, t);
  }
  assert.doesNotMatch(xml, /<[A-Z][^>]*\d,\d{3}[^>]*>/, '여는 태그 안에 숫자가 박히지 않았다');
}

const skipOf = (plans: SheetPlan[]) => { const s = new Set<number>(); for (const p of plans) for (const b of p.back ?? []) s.add(b.slot); return s; };
const noteRows = (xml: string) => {
  const t = [...xml.matchAll(/<TABLE\b[\s\S]*?<\/TABLE>/g)].map((m) => m[0]).find((x) => x.includes('보증금'))!;
  return [...t.matchAll(/<TR\b[\s\S]*?<\/TR>/g)].map((m) => [...m[0].matchAll(/<T[DH]\b[^>]*>([\s\S]*?)<\/T[DH]>/g)].map((c) => c[1]));
};

test('다른 회사 틀 — 이름·금액을 먼저 바꿔도 지은 줄이 주석 표 제자리에', () => {
  const O: BorrowOpts = { fy: 2026, dy: 4, dt: 3, names: ['더그림엔터테인먼트'], to: '태양빛' };
  const xml = `<DOCUMENT><BODY>
<P>우리는 주식회사 더그림엔터테인먼트(이하 "회사")의 재무제표를 감사하였습니다.</P>
<SECTION-1><TITLE>재 무 제 표</TITLE>
<TABLE><TBODY><TR><TH>과 목</TH><TH>제 6(당) 기</TH><TH>제 5(전) 기</TH></TR>
<TR><TE ADELIM="0">유동자산</TE><TE ADELIM="1">1,234,567,890</TE><TE ADELIM="2">987,654,321</TE></TR></TBODY></TABLE>
</SECTION-1>
<SECTION-2><TITLE>주석</TITLE><P>1. 일반사항</P><P>주식회사 더그림엔터테인먼트는 게임 사업을 합니다.</P>
<P>2. 기타금융자산</P>
<TABLE><TBODY><TR><TH>구 분</TH><TH>당기말</TH><TH>전기말</TH></TR>
<TR><TD>보증금</TD><TD>300</TD><TD>200</TD></TR>
<TR><TD>대여금</TD><TD>400</TD><TD>100</TD></TR>
<TR><TD>합 계</TD><TD>700</TD><TD>300</TD></TR></TBODY></TABLE>
</SECTION-2></BODY></DOCUMENT>`;
  const plans = planNotes(pickAll(parseNoteBlocks(xml)), true, 1, 'wide', null, O);
  const { sheets, spares } = filled(plans);
  assert.ok(spares > 0);
  const rr = borrowStatements(xml, O, skipOf(plans));
  assert.notEqual(rr.xml.length, xml.length, '앞에서 길이가 바뀌어야 시험이 된다');
  const r = writeNotes(rr.xml, plans, sheets, rr.edits);
  assert.ok(r.added.length > 0);
  balanced(r.xml);
  const rows = noteRows(r.xml);
  assert.ok(rows.some((x) => x[0] === '신규 거래처'), '지은 줄');
  assert.equal(rows[rows.length - 1][0], '합 계', '합계는 맨 아래 그대로');
});

test('반기 틀 — 「반기」 말·금액을 먼저 바꿔도 지은 줄이 주석 표 제자리에', () => {
  const xml = `<DOCUMENT><BODY>
<P>제 3 기 반기 2026년 06월 30일 현재</P>
<SECTION-1><TITLE>반 기 재 무 제 표</TITLE>
<TABLE><TBODY><TR><TH>과 목</TH><TH>제 3 기 반기말</TH><TH>제 2 기말</TH></TR>
<TR><TE ADELIM="0">유동자산</TE><TE ADELIM="1">1,234,567,890</TE><TE ADELIM="2">987,654,321</TE></TR></TBODY></TABLE>
</SECTION-1>
<SECTION-2><TITLE>주석</TITLE><P>1. 일반사항</P><P>회사는 게임 사업을 합니다.</P>
<P>2. 기타금융자산</P>
<TABLE><TBODY><TR><TH>구 분</TH><TH>당반기말</TH><TH>전기말</TH></TR>
<TR><TD>보증금</TD><TD>300</TD><TD>200</TD></TR>
<TR><TD>대여금</TD><TD>400</TD><TD>100</TD></TR>
<TR><TD>합 계</TD><TD>700</TD><TD>300</TD></TR></TBODY></TABLE>
</SECTION-2></BODY></DOCUMENT>`;
  const plans = planNotes(pickAll(parseNoteBlocks(xml)), true, 1, 'wide', 2026);
  const { sheets, spares } = filled(plans);
  assert.ok(spares > 0);
  const hr = halfStatements(xml, 2026, skipOf(plans));
  assert.notEqual(hr.xml.length, xml.length, '앞에서 길이가 바뀌어야 시험이 된다');
  const r = writeNotes(hr.xml, plans, sheets, hr.edits);
  assert.ok(r.added.length > 0);
  balanced(r.xml);
  const rows = noteRows(r.xml);
  assert.ok(rows.some((x) => x[0] === '신규 거래처'), '지은 줄');
  assert.equal(rows[rows.length - 1][0], '합 계');
});
