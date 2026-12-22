// 감사전 재무제표(00860) — 재무제표가 TE 가 아니라 TD 표다(넵튠 FY2025 제출본 실측 2026-12-22).
// 구조만 본뜨고 숫자는 지어낸 것이다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rollStatements, rollSceTables, rollStatementAmounts } from './dsdRoll.ts';
import { parseNoteBlocks } from './dsdBlocks.ts';
import { pickAll, planNotes } from './notePick.ts';
import { writeNotes, sheetsFromPlans } from './dsdWrite.ts';
import { docFilePrefix } from './dsdParse.ts';

const tr = (...cells: string[]) => `<TR>${cells.join('')}</TR>`;
const td = (t: string) => `<TD>${t}</TD>`;
const th = (t: string) => `<TH>${t}</TH>`;
const tbl = (...rows: string[]) => `<TABLE><TBODY>${rows.join('\n')}</TBODY></TABLE>`;

const SCE = tbl(
  tr(th('과 목'), th('자본금'), th('이익잉여금'), th('자본 합계')),
  tr(td('2024.01.01(기초자본)'), td('100'), td('(50)'), td('50')),
  tr(td('당기순이익(손실)'), td('-'), td('10'), td('10')),
  tr(td('2024.12.31(기말자본)'), td('100'), td('(40)'), td('60')),
  tr(td('2025.01.01(기초자본)'), td('100'), td('(40)'), td('60')),
  tr(td('당기순이익(손실)'), td('-'), td('(7)'), td('(7)')),
  tr(td('2025.12.31(기말자본)'), td('100'), td('(47)'), td('53')),
);

const doc = (bsHead = th('제11(당)기말') + th('제10(전)기말')) => `<?xml version="1.0" encoding="utf-8"?><DOCUMENT>
<DOCUMENT-HEADER><DOCUMENT-NAME ACODE="00860">감사전 재무제표</DOCUMENT-NAME></DOCUMENT-HEADER>
<BODY><PART><TD AUNIT="PERIODFROM2" AUNITVALUE="20250101">2025년 01월 01일</TD><TD AUNIT="PERIODTO2" AUNITVALUE="20251231">2025년 12월 31일</TD>
<SECTION-1><TITLE>재 무 제 표</TITLE>
${tbl(tr(td('재 무 상 태 표')), tr(td('제 11 기 2025년 12월 31일 현재')), tr(td('제 10 기 2024년 12월 31일 현재')))}
${tbl(tr(th('과 목'), th('주석'), bsHead), tr(td('자산'), td(''), td(''), td('')), tr(td(' 유동자산'), td('5'), td('2,100'), td('3,500')), tr(td('자산총계'), td(''), td('9,000'), td('8,000')))}
${tbl(tr(td('별첨 주석은 본 재무제표의 일부입니다.')))}
${tbl(tr(td('자 본 변 동 표')), tr(td('제 11 기 2025년 1월 1일부터 2025년 12월 31일까지')))}
${SCE}
</SECTION-1>
<SECTION-2><TITLE>주석</TITLE><P>1. 일반사항</P><P>회사는 게임 사업을 합니다.</P>
<P>2. 기타금융자산</P>
${tbl(tr(th('구 분'), th('당기말'), th('전기말')), tr(td('보증금'), td('300'), td('200')), tr(td('대여금'), td('400'), td('100')), tr(td('합 계'), td('700'), td('300')))}
</SECTION-2>
</PART></BODY></DOCUMENT>`;

const rows = (xml: string, word: string) => {
  const t = [...xml.matchAll(/<TABLE\b[\s\S]*?<\/TABLE>/g)].map((m) => m[0]).find((x) => x.includes(word))!;
  return [...t.matchAll(/<TR\b[\s\S]*?<\/TR>/g)].map((m) => [...m[0].matchAll(/<T[DH]\b[^>]*>([\s\S]*?)<\/T[DH]>/g)].map((c) => c[1]));
};

test('00860 TD 재무제표 — 당기 금액을 전기로 내리고 당기는 비운다(머리 기수도 올림)', () => {
  const r = rollStatements(doc(), 1);
  const bs = rows(r.xml, '유동자산');
  assert.deepEqual(bs[0], ['과 목', '주석', '제12(당)기말', '제11(전)기말']);
  assert.deepEqual(bs[2], [' 유동자산', '5', '', '2,100'], '주석 번호 칸은 그대로, 당기 비우고 전기에 작년 당기');
  assert.deepEqual(bs[3], ['자산총계', '', '', '9,000']);
  assert.ok(r.amounts >= 4);
  assert.ok(!r.leftovers.some((l) => /금액을 전기로 하나도/.test(l.why)), '금액을 내렸으니 경고 없음');
  assert.match(r.xml, /제 12 기 2026년 12월 31일 현재/);
});

test('00860 자본변동표 — 날짜로 가른 묶음(「2025.01.01(기초자본)」)도 한 해 민다', () => {
  const r = rollStatements(doc(), 1);
  // rollStatements 는 자본변동표 날짜를 건드리지 않는다(두 번 밀리지 않게)
  assert.equal(rows(r.xml, '기초자본')[1][0], '2024.01.01(기초자본)');
  const s = rollSceTables(r.xml, false);
  const sce = rows(s.xml, '기초자본');
  assert.deepEqual(sce.map((x) => x[0]), [
    '과 목', '2025.01.01(기초자본)', '당기순이익(손실)', '2025.12.31(기말자본)',
    '2026.01.01(기초자본)', '당기순이익(손실)', '2026.12.31(기말자본)',
  ]);
  assert.deepEqual(sce[1].slice(1), ['100', '(40)', '60'], '전기 묶음 = 작년 당기 묶음');
  assert.deepEqual(sce[4].slice(1), ['100', '(47)', '53'], '당기초 = 전기말 금액');
  assert.deepEqual(sce[5].slice(1), ['', '', ''], '당기 변동은 비움');
  assert.deepEqual(sce[6].slice(1), ['', '', '']);
});

test('기수·날짜만 올리고 금액을 하나도 못 내리면 남은 곳으로 알린다', () => {
  // 머리에 당기·전기가 안 보이는 표(「2025년 / 2024년」) — 금액 열을 못 찾는다
  const r = rollStatements(doc(th('2025년') + th('2024년')), 1);
  assert.equal(r.amounts, 0);
  assert.ok(r.terms > 0);
  assert.ok(r.leftovers.some((l) => /금액을 전기로 하나도 내리지 못했습니다/.test(l.why)));
});

test('파일 이름 머리 — 문서 종류대로', () => {
  assert.equal(docFilePrefix(doc()), '감사전재무제표');
  assert.equal(docFilePrefix('<DOCUMENT-NAME ACODE="00760">감사보고서</DOCUMENT-NAME>'), '감사보고서');
  assert.equal(docFilePrefix('<DOCUMENT/>'), '감사보고서');
});

test('④ 순서 — 주석에 줄을 지어도(여분 줄) 재무제표 금액 이월과 겹쳐 XML 이 깨지지 않는다', () => {
  // 금액을 먼저 옮기면 글자 길이가 바뀌어, 원본 위치로 기억한 줄 넣기 자리가 어긋났다(넵튠 00860 실물 2026-12-22).
  const xml = doc();
  const plans = planNotes(pickAll(parseNoteBlocks(xml)), true, 1, 'wide');
  const sheets = sheetsFromPlans(plans);
  let spared = 0;
  for (const p of plans) {
    const sh = sheets.find((x) => x.name === p.name)!;
    for (const c of p.cells) if (c.kind === 'input' && c.formula == null) sh.cells.set(`${String.fromCharCode(64 + c.col)}${c.row}`, { num: 500 });
    for (const sp of p.spares ?? []) {
      sh.cells.set(sp.labelAt, { text: '미수금' });
      for (const c of sp.cells) if (c.at !== sp.labelAt) sh.cells.set(c.at, { num: 9 });
      spared += 1;
    }
  }
  assert.ok(spared > 0, '여분 줄이 있어야 시험이 된다');
  const skip = new Set<number>();
  for (const p of plans) for (const b of p.back ?? []) skip.add(b.slot);
  const rolled = rollStatements(xml, 1, skip, false, { amounts: false });
  assert.equal(rolled.amounts, 0, '금액은 아직 안 옮긴다');
  const r = writeNotes(rolled.xml, plans, sheets);
  assert.ok(r.added.length > 0, '줄을 지었다');
  const am = rollStatementAmounts(r.xml);
  assert.ok(am.amounts >= 4);
  const out = rollSceTables(am.xml).xml;
  // 태그가 짝이 맞는다 — 어긋나면 속성 한가운데에 숫자가 박혀 TR·TD 수가 틀어진다
  for (const t of ['TR', 'TD', 'TH', 'TABLE']) {
    assert.equal((out.match(new RegExp(`<${t}\\b`, 'g')) ?? []).length, (out.match(new RegExp(`</${t}>`, 'g')) ?? []).length, t);
  }
  assert.doesNotMatch(out, /<T[DR]\b[^>]*\d,\d{3}[^>]*>/, '여는 태그 안에 숫자가 박히지 않았다');
  const bs = rows(out, '유동자산');
  assert.deepEqual(bs[2], [' 유동자산', '5', '', '2,100']);
  const note = rows(out, '보증금');
  assert.ok(note.some((x) => x[0] === '미수금'), '지은 줄이 주석 표에 있다');
});
