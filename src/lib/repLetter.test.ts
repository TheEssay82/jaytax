import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdits, rollLetterXml, bankRows, repFileName, letterDateText } from './repLetter.ts';

const P = (...runs: string[]) => `<w:p><w:pPr/>${runs.map((t) => `<w:r><w:rPr><w:b/></w:rPr><w:t>${t}</w:t></w:r>`).join('')}</w:p>`;
const text = (xml: string) => [...xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)].map((p) => [...p[0].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(''));

test('run 에 걸친 글자 바꾸기 — 시작 run 에 넣고 나머지 run 에서 뺀다', () => {
  assert.deepEqual(applyEdits(['ab20', '2', '5년c'], [{ start: 2, end: 6, text: '2026' }]), ['ab2026', '', '년c']);
  assert.deepEqual(applyEdits(['x', 'y'], []), ['x', 'y']);
});

test('작년 더그림 확인서(실물 run 쪼개짐 그대로) → FY2026', () => {
  // 실물 문단 3·5·6 의 run 그대로(2026-12-06 dg.docx)
  const xml = '<w:body>'
    + P('제목: 재무제표감사 경영자확인서', '      20', '2', '6', '년', '  3', '월', '  ', '5', '일')
    + P('이 확인서한은 주식회사 ', '더그림엔터테인먼트', '의 ', '202', '5', '년 12월 31일 및 ', '202', '4', '년 ', '12', '월 ', '31', '일', ' 현재의')
    + P('우리는 20', '2', '6', '년', '2', '월 ', '10', '일의 감사계약서 조건에 기재된 바와 같이 ', '202', '5', '년 12월 31일 및 ', '202', '4', '년 ', '12', '월 ', '31', '일 현재의')
    + P('새로이 적용한 회계정책 “연차유급휴가에 대한 회계변경”이 …')
    + '<w:p><w:r><w:t>회사명</w:t></w:r></w:p></w:body>';
  const r = rollLetterXml(xml, { fy: 2026, letterDate: '2027-03-04', contractDate: '2027-02-09' });
  const t = text(r.xml);
  assert.equal(t[0], '제목: 재무제표감사 경영자확인서      2027년  3월  4일');
  assert.equal(t[1], '이 확인서한은 주식회사 더그림엔터테인먼트의 2026년 12월 31일 및 2025년 12월 31일 현재의');
  assert.equal(t[2], '우리는 2027년 2월 9일의 감사계약서 조건에 기재된 바와 같이 2026년 12월 31일 및 2025년 12월 31일 현재의');
  assert.equal(t[4], '회사명');
  assert.match(r.xml, /<w:rPr><w:b\/><\/w:rPr><w:t xml:space="preserve">우리는 2027년 2월 9일/);   // 서식(run) 은 그대로
  assert.deepEqual(r.changes.map((c) => c.what), ['확인서 일자', '감사계약서 날짜', '결산일(당기·전기)']);
  assert.equal(r.checks.length, 1);
  assert.match(r.checks[0], /회계변경/);
});

test('날짜를 모르면 — 확인서 일자는 빈칸, 계약일은 작년 그대로 두고 알린다 · 결산일 아닌 작년 날짜도 알린다', () => {
  const xml = P('제목: 재무제표감사 경영자확인서   2026년  2월  23일')
    + P('우리는 2025년   월   일의 감사계약서 조건에 기재된 바와 같이 2025년 12월 31일 과 2024년 12월 31일')
    + P('2025년 5월 1일 합병하였습니다');
  const r = rollLetterXml(xml, { fy: 2026, letterDate: null, contractDate: null });
  const t = text(r.xml);
  assert.equal(t[0], `제목: 재무제표감사 경영자확인서   ${letterDateText(null, 2027)}`);
  assert.equal(t[1], '우리는 2025년   월   일의 감사계약서 조건에 기재된 바와 같이 2026년 12월 31일 과 2025년 12월 31일');
  assert.equal(t[2], '2025년 5월 1일 합병하였습니다');
  assert.equal(r.checks.length, 2);
  assert.match(r.checks[0], /작년에도 비어/);
  assert.match(r.checks[1], /2025년 5월 1일/);
  const r2 = rollLetterXml(xml, { fy: 2026, letterDate: null, contractDate: '2027-02-09' });
  assert.equal(text(r2.xml)[1], '우리는 2027년 2월 9일의 감사계약서 조건에 기재된 바와 같이 2026년 12월 31일 과 2025년 12월 31일');
});

test('3월 결산 — 결산 월·일을 따른다 · & 는 다시 이스케이프', () => {
  const r = rollLetterXml(P('R&amp;D 2025년 3월 31일 및 2024년 3월 31일'), { fy: 2026, closing: { m: 3, d: 31 }, letterDate: null, contractDate: null });
  assert.equal(text(r.xml)[0], 'R&amp;D 2026년 3월 31일 및 2025년 3월 31일');
});

test('금융기관명세서 줄 · 파일 이름', () => {
  const rows = bankRows([
    { seq: 2, institution: '유안타증권', is_electronic: false, address: '경기 이천시 이섭대천로 1233', dept: '이천지점' },
    { seq: 1, institution: '삼성증권', is_electronic: true, address: null, dept: null },
  ]);
  assert.deepEqual(rows.map((r) => [r.no, r.name, r.branch, r.address]), [[1, '삼성증권', '', '전자조회'], [2, '유안타증권', '이천지점', '경기 이천시 이섭대천로 1233']]);
  assert.equal(repFileName('letter', '㈜더그림엔터테인먼트', 2026, '일반기업회계기준', 'docx'), '경영자확인서(국문)_일반기업회계기준_더그림엔터테인먼트_FY26.docx');
  assert.equal(repFileName('bank', '더그림엔터테인먼트', 2026, '', 'xlsx'), 'FS감사_경영자확인서 별첨파일_금융기관명세서_더그림엔터테인먼트_FY26.xlsx');
});
