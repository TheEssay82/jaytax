// 넵튠 FY2026 별도 시험(2026-12-22) 추가 요청 9·10 — 숫자·글은 모두 지어낸 것.
//  9. 문단 칸을 비우면 그 문단을, 단위 칸과 몸통 첫 열을 모두 비우면 표째(단위 줄까지) 뺀다.
// 10. 표 아래 여분 문단 칸에 글을 적으면 그 표 바로 뒤에 문단을 넣는다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseNoteBlocks } from './dsdBlocks.ts';
import { pickAll, planNotes, fitSpare } from './notePick.ts';
import { writeNotes, sheetsFromPlans } from './dsdWrite.ts';
import { verifyAll } from './noteVerify.ts';
import { fixMeetingDates } from './dsdRoll.ts';
import { colName, type SheetPlan } from './noteSheet.ts';

const doc = (notes: string) => `<DOCUMENT><BODY><SECTION-2><TITLE>주석</TITLE>${notes}</SECTION-2></BODY></DOCUMENT>`;

function fill(p: SheetPlan) {
  const sheets = sheetsFromPlans([p]);
  const sh = sheets[0];
  for (const c of p.cells) if (c.kind === 'input' && c.formula == null) sh.cells.set(`${colName(c.col)}${c.row}`, { num: 5 });
  return { sheets, sh };
}
const noEmptyTable = (xml: string) => {
  assert.doesNotMatch(xml, /<TBODY>\s*<\/TBODY>/, '빈 TBODY');
  for (const t of xml.match(/<TABLE\b[\s\S]*?<\/TABLE>/g) ?? []) assert.match(t, /<TR\b/, '줄 없는 TABLE');
};

const POLICY = doc(`<P>2. 중요한 회계정책</P>
<P>&amp;cr;2.1 영업부문&amp;cr;&amp;cr;영업부문 정보는 내부 보고 방식에 따릅니다.&amp;cr;&amp;cr;2.2 계정재분류&amp;cr;&amp;cr;전기 계정 일부를 재분류하였습니다.</P>
<TABLE><TBODY><TR><TD>(단위:천원)</TD></TR></TBODY></TABLE>
<TABLE><THEAD><TR><TH>구분</TH><TH>수정 전</TH><TH>수정 후</TH></TR></THEAD>
<TBODY><TR><TD>가 비용</TD><TD>100</TD><TD>-</TD></TR>
<TR><TD>나 비용</TD><TD>-</TD><TD>100</TD></TR></TBODY></TABLE>
<P>뒤 문단은 남는다.</P>`);

test('9 — 문단 칸을 비우면 그 조각만 빠지고 앞뒤 문단은 남는다', () => {
  const [p] = planNotes(pickAll(parseNoteBlocks(POLICY)), true, 0);
  const { sheets, sh } = fill(p);
  const refs = p.back!.filter((b) => b.part != null && /2\.2 계정재분류|재분류하였습니다/.test(b.orig));
  assert.equal(refs.length, 2);
  for (const b of refs) sh.cells.set(b.at, { text: '' });
  const r = writeNotes(POLICY, [p], sheets);
  assert.doesNotMatch(r.xml, /계정재분류|재분류하였습니다/);
  assert.match(r.xml, /2\.1 영업부문&amp;cr;&amp;cr;영업부문 정보는 내부 보고 방식에 따릅니다\.<\/P>/, '앞 문단 그대로, 빈 줄도 안 남김');
  assert.ok(r.removed.filter((x) => / — 문단 「/.test(x)).length === 2);
  assert.ok(!r.blank.some((b) => refs.some((x) => b.at.endsWith(`!${x.at}`))), '뺀 칸은 「안 채운 칸」이 아니다');
});

test('9 — 한 문단짜리 <P> 를 비우면 <P> 째 빠진다', () => {
  const [p] = planNotes(pickAll(parseNoteBlocks(POLICY)), true, 0);
  const { sheets, sh } = fill(p);
  sh.cells.set(p.back!.find((b) => b.orig === '뒤 문단은 남는다.')!.at, { text: '' });
  const r = writeNotes(POLICY, [p], sheets);
  assert.doesNotMatch(r.xml, /뒤 문단은/);
  assert.doesNotMatch(r.xml, /<P>\s*<\/P>/, '빈 P 를 남기지 않는다');
  assert.match(r.xml, /<\/TABLE>\n?<\/SECTION-2>/);
});

test('9 — 단위 칸과 몸통 첫 열을 모두 비우면 표째(단위 줄까지) 빠진다', () => {
  const [p] = planNotes(pickAll(parseNoteBlocks(POLICY)), true, 0);
  assert.equal(p.wholes!.length, 1);
  const w = p.wholes![0];
  const { sheets, sh } = fill(p);
  for (const a of [...w.signal, ...w.labels]) sh.cells.set(a, { text: '' });
  const r = writeNotes(POLICY, [p], sheets);
  assert.doesNotMatch(r.xml, /단위:천원|가 비용|수정 전/);
  assert.equal((r.xml.match(/<TABLE\b/g) ?? []).length, 0);
  assert.match(r.xml, /뒤 문단은 남는다/);
  assert.ok(r.removed.some((x) => / — 표 「/.test(x)));
  assert.ok(!r.skipped.some((x) => /모두 지우게/.test(x.why)), '안전장치 대신 표째 뺀다');
  noEmptyTable(r.xml);
  // ③ 도 뺄 표의 노란 칸을 「안 채움」으로 세지 않는다
  const v = verifyAll([p], sheets);
  assert.ok(!v.findings.some((f) => f.level === '안 채움' && w.labels.some((a) => +a.slice(1) === +f.where.slice(1))));
});

test('9 — 단위 칸이 남아 있으면 표를 빼지 않고 예전 안전장치대로', () => {
  const [p] = planNotes(pickAll(parseNoteBlocks(POLICY)), true, 0);
  const { sheets, sh } = fill(p);
  for (const a of p.wholes![0].labels) sh.cells.set(a, { text: '' });
  const r = writeNotes(POLICY, [p], sheets);
  assert.match(r.xml, /가 비용/);
  assert.ok(r.skipped.some((x) => /모두 지우게/.test(x.why)));
  noEmptyTable(r.xml);
});

const COST = doc(`<P>31. 영업비용</P>
<TABLE><TBODY><TR><TD>(단위:천원)</TD></TR></TBODY></TABLE>
<TABLE><TBODY><TR><TH>구분</TH><TH>당기</TH><TH>전기</TH></TR>
<TR><TD>급여</TD><TD>300</TD><TD>200</TD></TR>
<TR><TD>합 계</TD><TD>300</TD><TD>200</TD></TR></TBODY></TABLE>
<P>32. 금융수익</P>`);

test('10 — 표 아래 여분 문단: 적으면 표 바로 뒤에, 비우면 아무것도', () => {
  const [p] = planNotes(pickAll(parseNoteBlocks(COST)), true, { rows: 1, paras: 2 });
  assert.equal(p.paraSpares!.length, 2, '단위 줄 표에는 깔지 않는다');
  for (const ps of p.paraSpares!) {
    const c = p.cells.find((x) => `${colName(x.col)}${x.row}` === ps.at)!;
    assert.equal(c.kind, 'paraInput');
  }
  const { sheets, sh } = fill(p);
  const empty = writeNotes(COST, [p], sheets);
  assert.equal((empty.xml.match(/<P>/g) ?? []).length, 2, '비우면 넣지 않는다');
  sh.cells.set(p.paraSpares![0].at, { text: '(*) 지어낸 각주입니다.' });
  sh.cells.set(p.paraSpares![1].at, { text: '(*2) 둘째 각주.' });
  const r = writeNotes(COST, [p], sheets);
  assert.match(r.xml, /<\/TABLE>\n<P>\(\*\) 지어낸 각주입니다\.<\/P>\n<P>\(\*2\) 둘째 각주\.<\/P>\n\n?<P>32\. 금융수익/);
  assert.equal(r.added.filter((x) => / — 문단 「/.test(x)).length, 2);
  // ③ — 여분 문단은 비어 있어도 「안 채움」이 아니다
  const v = verifyAll([p], sheetsFromPlans([p]));
  assert.ok(!v.findings.some((f) => p.paraSpares!.some((ps) => ps.at === f.where)));
});

test('10 — 여분 문단 수도 엑셀에서 알아낸다', () => {
  const pk = pickAll(parseNoteBlocks(COST));
  const mk = (s: { rows: number; paras: number }, rules: 1 | 2 | 3 | 4) => planNotes(pk, true, s, 'sheets', null, null, false, rules);
  for (const paras of [0, 1, 3]) {
    const sheets = sheetsFromPlans(mk({ rows: 2, paras }, 4));
    const fit = fitSpare(mk, sheets, { rows: 3, paras: 2 });
    assert.deepEqual([fit.spare, fit.paras, fit.rules, fit.rowsOk], [2, paras, 4, true], `여분 문단 ${paras}`);
  }
});

test('10 — 여분 문단 칸 없이 뜬 엑셀: 표 바로 아래 빈 줄 C열에 적어도 들어간다', () => {
  const [p] = planNotes(pickAll(parseNoteBlocks(COST)), true, 1);   // 여분 문단 0 — v3.167.0 전 엑셀
  assert.equal(p.paraSpares!.length, 0);
  assert.equal(p.tails!.length, 1);
  const t = p.tails![0];
  const { sheets, sh } = fill(p);
  assert.equal(writeNotes(COST, [p], sheets).xml.includes('<P>(*)'), false, '비우면 넣지 않는다');
  sh.cells.set(`C${t.from}`, { text: '(*) 지어낸 각주.' });
  sh.cells.set(`C${t.from + 2}`, { text: '떨어진 메모는 안 읽는다' });
  const r = writeNotes(COST, [p], sheets);
  assert.match(r.xml, /<\/TABLE>\n<P>\(\*\) 지어낸 각주\.<\/P>/);
  assert.doesNotMatch(r.xml, /떨어진 메모/);
});

test('10 — 문단 앞 띄운 줄만 빈 줄로 본다(다음 자리표 줄은 아니다)', () => {
  const [p] = planNotes(pickAll(parseNoteBlocks(POLICY)), true, 0);
  const t = p.tails!.find((x) => x.until < p.lastRow)!;
  assert.equal(t.until, t.from, '한 줄');
  assert.ok(!p.cells.some((c) => c.row === t.from), '빈 줄에는 아무 칸도 없다');
});

test('9 — A열 자리표까지 통째로 비운 줄은 「줄 자리 어긋남」이 아니다', () => {
  const pk = pickAll(parseNoteBlocks(POLICY));
  const mk = (s: { rows: number; paras: number }, rules: 1 | 2 | 3 | 4) => planNotes(pk, true, s, 'sheets', null, null, false, rules);
  const p = mk({ rows: 0, paras: 0 }, 3)[0];
  const { sheets, sh } = fill(p);
  const refs = p.back!.filter((b) => b.part != null && /재분류/.test(b.orig));
  for (const b of refs) { const row = +b.at.slice(1); for (const c of ['A', 'C']) sh.cells.delete(`${c}${row}`); }
  const fit = fitSpare(mk, sheets, 0);
  assert.equal(fit.rowsOk, true);
  assert.doesNotMatch(writeNotes(POLICY, fit.plans, sheets).xml, /재분류하였습니다/);
});

//  11. 머리글이 TD 로 적힌 표(THEAD·TH 없음) — 넵튠 18. 리스.
const LEASE = doc(`<P>18. 리스</P>
<TABLE><TBODY><TR><TD>(단위 : 천원)</TD></TR></TBODY></TABLE>
<TABLE><TBODY><TR><TD>구분</TD><TD>전기말</TD><TD>리스 재평가</TD><TD>지급</TD><TD>당기말</TD></TR>
<TR><TD>리스부채</TD><TD>1,000</TD><TD>50</TD><TD>(300)</TD><TD>750</TD></TR></TBODY></TABLE>
<P>뒤 문단</P>
<TABLE><TBODY><TR><TD>-</TD><TD>글머리 표 첫 줄</TD></TR><TR><TD>-</TD><TD>둘째 줄</TD></TR></TBODY></TABLE>`);

test('11 — 맨 윗줄이 글자뿐이면 TD 여도 머리글: 글자 그대로, 노란 칸·ROUND 없음', () => {
  const [p] = planNotes(pickAll(parseNoteBlocks(LEASE)), true, 0);
  const t = p.tables!.filter((x) => !x.isUnitMark)[0];
  assert.equal(t.headRows.length, 1);
  const head = t.headRows[0];
  const row = p.cells.filter((c) => c.row === head);
  assert.deepEqual(row.filter((c) => c.col >= 3 && c.col <= 7).map((c) => c.text), ['구분', '전기말', '리스 재평가', '지급', '당기말']);
  assert.ok(!row.some((c) => c.kind === 'input' || c.formula), '머리 줄에 노란 칸·수식 없음');
  // ④ — 머리글 그대로
  const { sheets } = fill(p);
  const r = writeNotes(LEASE, [p], sheets);
  assert.match(r.xml, /<TD>구분<\/TD><TD>전기말<\/TD><TD>리스 재평가<\/TD><TD>지급<\/TD><TD>당기말<\/TD>/);
  noEmptyTable(r.xml);
});

test('11 — 예전 판(3)으로 뜬 엑셀은 예전대로 읽고, 글머리 표·한 칸 구분 줄은 머리글이 아니다', () => {
  const pk = pickAll(parseNoteBlocks(LEASE));
  const mk = (s: { rows: number; paras: number }, rules: 1 | 2 | 3 | 4) => planNotes(pk, true, s, 'sheets', null, null, false, rules);
  const p4 = mk({ rows: 0, paras: 0 }, 4)[0];
  assert.equal(p4.tables!.filter((x) => !x.isUnitMark)[1].headRows.length, 0, '글머리 「-」 표');
  const fit = fitSpare(mk, sheetsFromPlans(mk({ rows: 3, paras: 0 }, 3)), { rows: 3, paras: 2 });
  assert.equal(fit.rules, 3);
  assert.equal(fit.rowsOk, true);
});

//  12. 처리계산서 머리글 — 적은 글자는 그대로, 비우면 원본(날짜만 새 해로), 첫 줄·괄호·<P> 유지.
const DEFICIT = `<TU AUNIT="PERIODFROM" AUNITVALUE="20260101">x</TU><TU AUNIT="PERIODTO" AUNITVALUE="20261231">x</TU>` + doc(`<P>28. 결손금</P>
<TABLE><TBODY><TR><TD>(단위: 천원)</TD></TR></TBODY></TABLE>
<TABLE><THEAD><TR><TH><P>과   목</P></TH><TH><P>당   기&amp;cr;(처리예정일: 2026년 3월 26일)</P></TH><TH><P>전   기&amp;cr;(처리확정일: 2025년 3월 26일)</P></TH></TR></THEAD>
<TBODY><TR><TD><P>I. 미처리결손금</P></TD><TD><P>100</P></TD><TD><P>90</P></TD></TR>
<TR><TD><P>II. 처리액</P></TD><TD><P>-</P></TD><TD><P>-</P></TD></TR></TBODY></TABLE>`);

function deficit(set?: (sh: Map<string, { text?: string; num?: number }>, heads: string[]) => void) {
  const [p] = planNotes(pickAll(parseNoteBlocks(DEFICIT)), true, 0);
  const heads = p.back!.filter((b) => b.head && /처리/.test(b.orig)).map((b) => b.at);
  const { sheets, sh } = fill(p);
  for (const h of heads) sh.cells.delete(h);           // 머리 칸은 사람이 적거나 비워 둔다
  set?.(sh.cells as never, heads);
  const r = writeNotes(DEFICIT, [p], sheets);
  return { ...r, out: fixMeetingDates(r.xml, false, r.keepHeads).xml, heads };
}

test('12 — 머리 칸을 비워 두면 원본 머리글을 쓰고 날짜만 새 해로(첫 줄·괄호·<P> 그대로)', () => {
  const { out, heads } = deficit();
  assert.equal(heads.length, 2);
  assert.match(out, /<TH><P>당   기&amp;cr;\(처리예정일: 2027년 3월 26일\)<\/P><\/TH><TH><P>전   기&amp;cr;\(처리확정일: 2026년 3월 26일\)<\/P><\/TH>/);
});

test('12 — 머리 칸에 적은 글자는 그대로(날짜 +1년 없이), 줄바꿈은 &cr;', () => {
  const { out, keepHeads } = deficit((sh, h) => {
    sh.set(h[0], { text: '당   기\n(처리예정일: )' });
    sh.set(h[1], { text: '전   기\n(처리확정일: 2026년 3월 26일)' });
  });
  assert.equal(keepHeads.length, 2);
  assert.match(out, /<TH><P>당   기&amp;cr;\(처리예정일: \)<\/P><\/TH><TH><P>전   기&amp;cr;\(처리확정일: 2026년 3월 26일\)<\/P><\/TH>/);
});

test('12 — 「&cr;」 글자로 적어도 줄바꿈, 안 적은 칸은 적은 칸의 날짜를 따라가지 않는다', () => {
  const { out } = deficit((sh, h) => { sh.set(h[0], { text: '당   기&cr;(처리예정일: 2027년 3월 25일)' }); });
  assert.match(out, /<TH><P>당   기&amp;cr;\(처리예정일: 2027년 3월 25일\)<\/P><\/TH><TH><P>전   기&amp;cr;\(처리확정일: 2026년 3월 26일\)<\/P><\/TH>/);
});

// ── 13. 재무제표 본문 당기 금액을 엑셀 재무제표 시트에서 · 옛 주주총회 날짜는 그대로 ──
import { fillStatementCurrent, fsBookFrom } from './dsdFsFill.ts';
import { rollStatementAmounts, rollSceTables } from './dsdRoll.ts';
import type { SheetData } from './xlsxRead.ts';

const FS = `<DOCUMENT><DOCUMENT-INFO><PERIOD AUNIT="PERIODFROM" AUNITVALUE="20250101"/><PERIOD AUNIT="PERIODTO" AUNITVALUE="20251231"/></DOCUMENT-INFO><BODY>
<SECTION-1><TITLE>재 무 제 표</TITLE>
<TABLE><TBODY><TR><TD>가나 주식회사</TD><TD>(단위: 원)</TD></TR></TBODY></TABLE>
<TABLE><THEAD><TR><TH>과   목</TH><TH>주석</TH><TH>제2(당)기말</TH><TH>제1(전)기말</TH></TR></THEAD><TBODY>
<TR><TD>현금및현금성자산</TD><TD>4</TD><TD>1,000</TD><TD>800</TD></TR>
<TR><TD>매출채권</TD><TD></TD><TD>500</TD><TD></TD></TR>
<TR><TD>자산총계</TD><TD></TD><TD>1,500</TD><TD>800</TD></TR>
<TR><TD>미지급금</TD><TD></TD><TD>300</TD><TD>200</TD></TR>
<TR><TD>부채총계</TD><TD></TD><TD>300</TD><TD>200</TD></TR>
</TBODY></TABLE>
<TABLE><THEAD><TR><TH>과   목</TH><TH>제2(당)기</TH><TH>제1(전)기</TH></TR></THEAD><TBODY>
<TR><TD>영업수익</TD><TD>2,000</TD><TD>1,000</TD></TR>
<TR><TD>법인세차감전순이익(손실)</TD><TD>(100)</TD><TD>50</TD></TR>
<TR><TD>당기순손실</TD><TD>(120)</TD><TD>40</TD></TR>
</TBODY></TABLE>
<TABLE><THEAD><TR><TH>과     목</TH><TH>자본금</TH><TH>결손금</TH><TH>합계</TH></TR></THEAD><TBODY>
<TR><TD>2024.01.01(전기초)</TD><TD>100</TD><TD>-</TD><TD>100</TD></TR>
<TR><TD>당기순이익</TD><TD>-</TD><TD>40</TD><TD>40</TD></TR>
<TR><TD>2024.12.31(전기말)</TD><TD>100</TD><TD>40</TD><TD>140</TD></TR>
<TR><TD>2025.01.01(당기초)</TD><TD>100</TD><TD>40</TD><TD>140</TD></TR>
<TR><TD>당기순손실</TD><TD>-</TD><TD>(120)</TD><TD>(120)</TD></TR>
<TR><TD>2025.12.31(당기말)</TD><TD>100</TD><TD>(80)</TD><TD>20</TD></TR>
</TBODY></TABLE>
</SECTION-1>
<SECTION-2><TITLE>주석</TITLE><P>당사는 2016년 10월 25일 주주총회를 거쳐 합병하였습니다. 재무제표는 2026년 3월 20일 정기주주총회에서 확정될 예정입니다.</P></SECTION-2>
</BODY></DOCUMENT>`;

const sheet = (name: string, rows: (string | number | null)[][]): SheetData => {
  const cells = new Map<string, { num?: number; text?: string }>();
  rows.forEach((r, i) => r.forEach((v, j) => {
    if (v == null) return;
    cells.set(`${colName(j + 1)}${i + 1}`, typeof v === 'number' ? { num: v } : { text: v });
  }));
  return { name, cells } as SheetData;
};
const BOOK = [
  sheet('BS', [[null, '(단위: 원)'], ['과      목', '제3(당)기말', '제2(전)기말'],
    ['   현금및현금성자산', 1700, 1000], ['   매출채권', 0, 500], ['자산총계', 1700, 1500], ['   미지급금', 400, 300], ['   리스부채', 90, 0], ['부채총계', 490, 300], ['검증: 차이', 0, 0]]),
  sheet('IS', [['과   목', '제3(당)기', '제2(전)기'], ['영업수익', 3000, 2000], ['법인세비용차감전순이익(손실)', -7, -100], ['당기순이익(손실)', -9, -120]]),
  sheet('IS_1118', [['과   목', '제3(당)기'], ['영업수익', 1]]),
  sheet('CE', [['전기'], ['과   목', '자본금', '자본잉여금', '결손금(이익잉여금)', '합계'], ['2025.01.01(당기초)', 100, 0, 40, 140],
    ['당기'], ['과   목', '자본금', '자본잉여금', '결손금(이익잉여금)', '합계'],
    ['2026.01.01(당기초)', 100, 0, -80, 20], ['당기순이익(손실)', null, null, -9, -9], ['자기주식 소각', null, 5, null, 5], ['(추가)', null, null, null, 0],
    ['2026.12.31(당기말)', 100, 5, -89, 16], ['검증: 당기말 − BS', 0, 0, 0, 0]]),
];
const rolled = () => rollSceTables(rollStatementAmounts(FS).xml, false).xml
  .replace('AUNITVALUE="20250101"', 'AUNITVALUE="20260101"').replace('AUNITVALUE="20251231"', 'AUNITVALUE="20261231"');

test('13 — 엑셀 BS·IS·CE 시트의 당기 금액을 이름이 같은(같은 뜻) 줄에 넣고, 전기 열은 그대로', () => {
  const book = fsBookFrom(BOOK)!;
  assert.deepEqual(book.sheets, ['BS', 'IS', 'CE']);   // IS_1118 같은 곁 시트는 안 읽는다
  const r = fillStatementCurrent(rolled(), book);
  const cells = (re: RegExp) => [...r.xml.matchAll(/<TR>([\s\S]*?)<\/TR>/g)].map((m) => [...m[1].matchAll(/<T[DH]>([\s\S]*?)<\/T[DH]>/g)].map((c) => c[1]))
    .filter((c) => re.test(c[0]));
  assert.deepEqual(cells(/^현금및/)[0], ['현금및현금성자산', '4', '1,700', '1,000']);
  assert.deepEqual(cells(/^매출채권/)[0], ['매출채권', '', '', '500'], '0 은 그 표 꼴(빈칸)');
  assert.deepEqual(cells(/^자산총계/)[0], ['자산총계', '', '1,700', '1,500']);
  assert.deepEqual(cells(/^법인세차감전/)[0], ['법인세차감전순이익(손실)', '(7)', '(100)'], '법인세비용차감전 ↔ 법인세차감전, 음수 괄호');
  assert.deepEqual(cells(/^당기순손실/)[0], ['당기순손실', '(9)', '(120)'], '당기순이익(손실) ↔ 당기순손실');
  // 자본변동표 당기 묶음 — 당기순손실 줄은 같은 뜻 이름, 0 은 「-」(그 표 꼴), 엑셀에만 있는 열(자본잉여금)은 버림
  assert.deepEqual(cells(/당기초/)[0], ['2026.01.01(당기초)', '100', '(80)', '20']);
  assert.deepEqual(cells(/당기말/)[0], ['2026.12.31(당기말)', '100', '(89)', '16']);
  const sce = cells(/^당기순손실/).filter((c) => c.length === 4);
  assert.equal(sce.length, 2);
  assert.deepEqual(sce[1].slice(1), ['-', '(9)', '(9)']);
  const why = r.leftovers.map((l) => `${l.why} :: ${l.text}`).join('\n');
  assert.match(why, /재무상태표 — 엑셀에만 있는 과목 1개[\s\S]*리스부채/);
  assert.doesNotMatch(why, /자기주식 소각|\(추가\)|검증/);
  // 엑셀에만 있는 줄은 엑셀 차례대로(바로 위 맞은 줄 「당기순손실」 다음) 짓고, 「(추가)」·0 뿐인 줄은 짓지 않는다
  assert.deepEqual(r.added, ['자기주식 소각']);
  const labels = cells(/./).filter((c) => c.length === 4).map((c) => c[0]);
  assert.deepEqual(labels.slice(-4), ['2026.01.01(당기초)', '당기순손실', '자기주식 소각', '2026.12.31(당기말)']);
  assert.deepEqual(cells(/^자기주식 소각/)[0], ['자기주식 소각', '-', '-', '5']);
});

test('13 — 자본변동표 당기에서 엑셀에 없는 줄은 기본 「-」, 고르면 당기 묶음에서만 뺀다', () => {
  // 작년 당기 묶음에 「배당금」 줄 — 한 해 밀면 전기 묶음과 새 당기 묶음에 다 있다. 엑셀 CE 당기에는 없다.
  const src = FS.replace('<TR><TD>당기순손실</TD><TD>-</TD><TD>(120)</TD><TD>(120)</TD></TR>',
    '<TR><TD>당기순손실</TD><TD>-</TD><TD>(120)</TD><TD>(120)</TD></TR>\n<TR><TD>배당금</TD><TD>-</TD><TD>(3)</TD><TD>(3)</TD></TR>');
  const xml = rollSceTables(rollStatementAmounts(src).xml, false).xml;
  const book = fsBookFrom(BOOK)!;
  const rows = (x: string) => [...x.matchAll(/<TR>([\s\S]*?)<\/TR>/g)].map((m) => [...m[1].matchAll(/<TD>([\s\S]*?)<\/TD>/g)].map((c) => c[1])).filter((c) => c[0] === '배당금');
  assert.equal(rows(xml).length, 2);
  const keep = fillStatementCurrent(xml, book);
  assert.deepEqual(rows(keep.xml), [['배당금', '-', '(3)', '(3)'], ['배당금', '-', '-', '-']], '전기 묶음 그대로 · 당기는 「-」');
  assert.match(keep.leftovers.map((l) => l.why + l.text).join('\n'), /「-」로 두었습니다[\s\S]*배당금/);
  const drop = fillStatementCurrent(xml, book, { dropSceRows: true });
  assert.deepEqual(drop.dropped, ['배당금']);
  assert.deepEqual(rows(drop.xml), [['배당금', '-', '(3)', '(3)']], '전기 묶음 줄은 남는다');
});

test('13 — 재무제표 시트가 없는 엑셀이면 아무것도 하지 않는다', () => {
  assert.equal(fsBookFrom([sheet('N01 일반사항', [['과   목', '제3(당)기'], ['영업수익', 1]])]), null);
});

test('13 — 「…총회에서 확정될 예정」은 새 해로, 「2016년 … 주주총회를 거쳐」 같은 옛 일은 그대로', () => {
  const x = fixMeetingDates(rolled()).xml;
  assert.match(x, /2016년 10월 25일 주주총회를 거쳐/);
  assert.match(x, /2027년 3월 20일 정기주주총회에서 확정될 예정/);
});
