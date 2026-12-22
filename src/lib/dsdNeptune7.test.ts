// 넵튠 FY2026 별도 시험(2026-12-22) 추가 요청 5·6·7 — 숫자는 모두 지어낸 것.
//  5. 천원 표의 주식수·지분율 열은 ÷1000 하지 않는다.
//  6. 원본 칸이 양수였어도 음수는 같은 표의 꼴(괄호 등)로 적는다.
//  7. 합계가 없거나 소계가 여럿인 표도 줄을 지우고, 여분 줄은 소계마다 그 위에 깐다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNoteBlocks } from './dsdBlocks.ts';
import { pickAll, planNotes } from './notePick.ts';
import { writeNotes, sheetsFromPlans, numText, negStyleOf } from './dsdWrite.ts';
import { colName, isShareLabel, type SheetPlan } from './noteSheet.ts';

const doc = (notes: string) => `<DOCUMENT><BODY><SECTION-2><TITLE>주석</TITLE>${notes}</SECTION-2></BODY></DOCUMENT>`;
const unit = '<TABLE><TBODY><TR><TD>(단위 : 천원)</TD></TR></TBODY></TABLE>';
const cell = (p: SheetPlan, addr: string) => p.cells.find((c) => `${colName(c.col)}${c.row}` === addr);
const tableRows = (xml: string, key: string) => {
  const t = [...xml.matchAll(/<TABLE\b[\s\S]*?<\/TABLE>/g)].map((m) => m[0]).find((x) => x.includes(key))!;
  return [...t.matchAll(/<TR\b[\s\S]*?<\/TR>/g)].map((m) => [...m[0].matchAll(/<T[DH]\b[^>]*>([\s\S]*?)<\/T[DH]>/g)].map((c) => c[1].trim()));
};

test('5 — 주식수·지분율 머리글', () => {
  for (const t of ['주식수(주)', '발행주식수', '지분율(%)', '보유 주수', '발행주식(주)']) assert.ok(isShareLabel(t), t);
  for (const t of ['자본금', '프리티비지(주)', '(주)님블뉴런', '장부금액']) assert.ok(!isShareLabel(t), t);
});

test('5 — 천원 표의 주식수 열에는 원 단위 칸·ROUND 수식이 없다', () => {
  const xml = doc(`<P>14. 종속기업투자</P>${unit}
<TABLE><TBODY><TR><TH>회사명</TH><TH>주식수(주)</TH><TH>당기말</TH><TH>전기말</TH></TR>
<TR><TD>가나(주)</TD><TD>1,234,567</TD><TD>5,000</TD><TD>4,000</TD></TR>
<TR><TD>다라(주)</TD><TD>8,900</TD><TD>3,000</TD><TD>2,000</TD></TR>
<TR><TD>합 계</TD><TD></TD><TD>8,000</TD><TD>6,000</TD></TR></TBODY></TABLE>`);
  const [p] = planNotes(pickAll(parseNoteBlocks(xml)), true, 0);
  const t = p.tables!.find((x) => !x.isUnitMark)!;
  assert.ok(t.srcBase != null, '금액 열은 원 단위 칸이 있다');
  const share = p.cells.filter((c) => c.col === 3 + 1 && c.formula);
  assert.equal(share.length, 0, '주식수 열(D)에는 ROUND 수식이 없다');
  const back = p.back!.find((b) => b.orig === '1,234,567')!;
  assert.equal(back.factor, undefined, '되돌릴 때도 1000 을 곱하거나 나누지 않는다');
  assert.ok(p.cells.some((c) => c.col === 3 + 2 && /ROUND/.test(c.formula ?? '')), '금액 열(E)은 ROUND 그대로');
});

test('5 — 행으로 놓인 주식수(「발행주식수」 줄)도 원 단위 칸이 없다', () => {
  const xml = doc(`<P>25. 자본금</P>${unit}
<TABLE><TBODY><TR><TH>구 분</TH><TH>당기말</TH><TH>전기말</TH></TR>
<TR><TD>발행주식수</TD><TD>4,000,000</TD><TD>3,900,000</TD></TR>
<TR><TD>자본금</TD><TD>2,000,000</TD><TD>1,950,000</TD></TR></TBODY></TABLE>`);
  const [p] = planNotes(pickAll(parseNoteBlocks(xml)), false, 0);
  const shares = p.back!.filter((b) => /^4,000,000|3,900,000$/.test(b.orig));
  assert.ok(shares.length && shares.every((b) => b.factor == null));
  const money = p.back!.find((b) => b.orig === '2,000,000')!;
  assert.equal(money.factor, 1000, '자본금 줄은 그대로 천원 환산');
});

test('6 — 음수 꼴 고르기', () => {
  assert.equal(negStyleOf('(1,000)'), '(');
  assert.equal(negStyleOf('△1,000'), '△');
  assert.equal(negStyleOf('-1,000'), '-');
  assert.equal(negStyleOf('-'), null, '붙임표는 0');
  assert.equal(negStyleOf('(*1)'), null);
  assert.equal(numText(-80, '50'), '-80', '꼴을 모르면 예전대로');
  assert.equal(numText(-80, '50', '('), '(80)', '같은 표의 꼴');
  assert.equal(numText(-80, '△5', '('), '△80', '원본 칸이 음수였으면 그 꼴이 먼저');
});

test('6 — 작년 양수 칸에 음수를 적으면 같은 표의 괄호로', () => {
  const xml = doc(`<P>25. 자본금 변동</P>${unit}
<TABLE><TBODY><TR><TH>구 분</TH><TH>주식발행초과금</TH><TH>합 계</TH></TR>
<TR><TD>기초</TD><TD>500</TD><TD>500</TD></TR>
<TR><TD>결손보전</TD><TD>(70)</TD><TD>(70)</TD></TR>
<TR><TD>주식선택권의 행사</TD><TD>30</TD><TD>30</TD></TR>
<TR><TD>기말</TD><TD>460</TD><TD>460</TD></TR></TBODY></TABLE>`);
  const [p] = planNotes(pickAll(parseNoteBlocks(xml)), false, 0);
  const sheets = sheetsFromPlans([p]);
  const sh = sheets[0];
  // 「주식선택권의 행사」 자리에 결손보전 -80 을 적는다(원 단위 칸)
  const back = p.back!.filter((b) => b.orig === '30');
  for (const b of back) {
    if (b.srcAt) sh.cells.set(b.srcAt, { num: -80000 });
    sh.cells.set(b.at, { num: -80 });
  }
  const r = writeNotes(xml, [p], sheets);
  const rows = tableRows(r.xml, '결손보전');
  assert.deepEqual(rows[3].slice(1), ['(80)', '(80)']);
});

/** 노란 칸을 채우고, 여분 줄마다 「신규」를 적는다. drop 로 준 이름의 줄은 첫 열을 지운다. */
function fill(p: SheetPlan, drop: string[] = []) {
  const sheets = sheetsFromPlans([p]);
  const sh = sheets[0];
  for (const c of p.cells) if (c.kind === 'input' && c.formula == null) sh.cells.set(`${colName(c.col)}${c.row}`, { num: 5 });
  for (const d of p.drops ?? []) if (drop.includes(d.origLabel)) sh.cells.set(d.labelAt, { text: '' });
  return { sheets, sh };
}

const MULTI = doc(`<P>24. 이연법인세</P>
<TABLE><TBODY><TR><TH>구 분</TH><TH>기초</TH><TH>기말</TH></TR>
<TR><TD>미지급비용</TD><TD>10</TD><TD>11</TD></TR>
<TR><TD>대손충당금</TD><TD>20</TD><TD>21</TD></TR>
<TR><TD>소 계</TD><TD>30</TD><TD>32</TD></TR>
<TR><TD>상표권</TD><TD>(5)</TD><TD>(6)</TD></TR>
<TR><TD>사용권자산</TD><TD>(7)</TD><TD>(8)</TD></TR>
<TR><TD>소 계</TD><TD>(12)</TD><TD>(14)</TD></TR>
<TR><TD>차감후 이연법인세</TD><TD>18</TD><TD>18</TD></TR></TBODY></TABLE>`);

test('7 — 소계가 여럿인 표: 소계마다 그 위에 여분 줄, 꼬리에는 없다', () => {
  const [p] = planNotes(pickAll(parseNoteBlocks(MULTI)), true, 1);
  assert.equal(p.spares!.length, 2, '소계 두 개 → 여분 두 벌');
  const { sheets, sh } = fill(p);
  for (const sp of p.spares!) sh.cells.set(sp.labelAt, { text: `신규${sp.from[0]}` });
  const r = writeNotes(MULTI, [p], sheets);
  const first = tableRows(r.xml, '미지급비용').map((x) => x[0]);
  assert.ok(first[3].startsWith('신규') && first[4] === '소 계', '첫 소계 바로 위');
  assert.ok(first[7].startsWith('신규') && first[8] === '소 계', '둘째 소계 바로 위');
  assert.equal(first[first.length - 1], '차감후 이연법인세', '꼬리는 맨 아래 그대로');
});

test('7 — 소계가 여럿인 표: 첫 열을 지우면 줄이 사라진다(소계는 못 지운다)', () => {
  const [p] = planNotes(pickAll(parseNoteBlocks(MULTI)), true, 0);
  assert.deepEqual(p.drops!.map((d) => d.origLabel), ['미지급비용', '대손충당금', '상표권', '사용권자산', '차감후 이연법인세']);
  const { sheets } = fill(p, ['대손충당금']);
  const r = writeNotes(MULTI, [p], sheets);
  assert.deepEqual(r.removed, ['대손충당금']);
  assert.ok(!tableRows(r.xml, '미지급비용').some((x) => x[0] === '대손충당금'));
});

const NOTOTAL = doc(`<P>25. 자본금 변동</P>
<TABLE><TBODY><TR><TH>구 분</TH><TH>주식수(주)</TH><TH>자본금</TH></TR>
<TR><TD>기초</TD><TD>1,000</TD><TD>500</TD></TR>
<TR><TD>주식선택권의 행사</TD><TD>10</TD><TD>5</TD></TR>
<TR><TD>주식선택권의 행사</TD><TD>20</TD><TD>10</TD></TR>
<TR><TD>기말</TD><TD>1,030</TD><TD>515</TD></TR></TBODY></TABLE>`);

test('7 — 합계 없는 표: 첫 열을 지우면 줄이 사라지고, 여분 줄은 마지막 항목 뒤에', () => {
  const [p] = planNotes(pickAll(parseNoteBlocks(NOTOTAL)), true, 1);
  assert.equal(p.spares!.length, 1);
  const { sheets, sh } = fill(p);
  // 둘째 「주식선택권의 행사」 줄만 지운다
  const d = p.drops!.filter((x) => x.origLabel === '주식선택권의 행사')[1];
  sh.cells.set(d.labelAt, { text: '' });
  sh.cells.set(p.spares![0].labelAt, { text: '신규' });
  const r = writeNotes(NOTOTAL, [p], sheets);
  assert.equal(r.removed.length, 1);
  const first = tableRows(r.xml, '기초').map((x) => x[0]);
  assert.deepEqual(first, ['구 분', '기초', '주식선택권의 행사', '기말', '신규']);
});

//  8. 첫 열이 글머리 「-」인 표가 통째로 비어 DART 편집기에서 안 열림(7번의 회귀).
const BULLET = doc(`<P>2. 중요한 회계정책</P><P>재무제표는 다음을 제외하고 역사적 원가로 작성되었습니다.</P>
<TABLE><TBODY><TR><TD>-</TD><TD>특정 금융자산과 금융부채</TD></TR>
<TR><TD>-</TD><TD>확정급여제도와 공정가치로 측정되는 사외적립자산</TD></TR></TBODY></TABLE>
<P>뒤 문단</P>`);

const noEmptyTable = (xml: string) => {
  assert.doesNotMatch(xml, /<TBODY>\s*<\/TBODY>/, '빈 TBODY');
  for (const t of xml.match(/<TABLE\b[\s\S]*?<\/TABLE>/g) ?? []) assert.match(t, /<TR\b/, '줄 없는 TABLE');
};

test('8 — 첫 열의 글머리 「-」는 비우지 않고, 지울 줄도 아니다', () => {
  const [p] = planNotes(pickAll(parseNoteBlocks(BULLET)), true, 3);
  const dash = p.back!.filter((b) => b.orig === '-');
  assert.equal(dash.length, 2);
  assert.ok(dash.every((b) => !b.blanked), '이월해도 비우지 않는다');
  assert.ok(dash.every((b) => cell(p, b.at)?.kind !== 'input'), '노란 칸이 아니다');
  assert.equal(p.drops!.length, 0, '붙임표만 있는 줄은 지울 줄이 아니다');
  assert.equal(p.spares!.length, 0);
  const r = writeNotes(BULLET, [p], sheetsFromPlans([p]));
  assert.equal(r.removed.length, 0);
  assert.equal((r.xml.match(/<TD>-<\/TD>/g) ?? []).length, 2, '글머리 그대로');
  noEmptyTable(r.xml);
});

test('8 — 한 표의 몸통 줄을 모두 지우게 되면 지우지 않고 알린다', () => {
  const [p] = planNotes(pickAll(parseNoteBlocks(NOTOTAL)), true, 0);
  const { sheets, sh } = fill(p);
  for (const d of p.drops!) sh.cells.set(d.labelAt, { text: '' });
  const r = writeNotes(NOTOTAL, [p], sheets);
  assert.equal(r.removed.length, 0);
  assert.ok(r.skipped.some((x) => /모두 지우게/.test(x.why)));
  noEmptyTable(r.xml);
  assert.equal(tableRows(r.xml, '구 분').length, 5);
});
