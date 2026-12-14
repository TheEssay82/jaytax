// PEF·SPC 주석 노란 칸 계산식(notePef) · 정산표 보고서 읽기(fund) · 표 안 단위 줄(dsdBlocks)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pefFormulas, isFundPlans } from './notePef.ts';
import { wtbSources, linkToWtb } from './noteWtbLink.ts';
import type { SheetPlan, SheetCell } from './noteSheet.ts';
import type { SheetData, CellValue } from './xlsxRead.ts';

const plan = (note: string, cells: SheetCell[]): SheetPlan => ({ name: `N01 ${note}`, note, cells, lastRow: 30 });
const t = (row: number, text: string): SheetCell => ({ row, col: 3, text, kind: 'text' });
const h = (row: number, col: number, text: string): SheetCell => ({ row, col, text, kind: 'head' });
const i = (row: number, col: number): SheetCell => ({ row, col, text: '', kind: 'input' });
const n = (row: number, col: number, num: number): SheetCell => ({ row, col, text: '', num, kind: 'num' });
const f = (p: SheetPlan, row: number, col: number) => p.cells.find((c) => c.row === row && c.col === col)!;

test('기준가격 = 순자산 ÷ 총출자좌수 — 작년 자릿수(2)로 반올림, 정산표에 이은 파란 칸은 그대로', () => {
  const p = plan('기준가격', [t(7, '순자산'), { ...i(7, 4), kind: 'linked', formula: "'보고서BS'!C23" }, n(7, 5, 1),
    t(8, '총출자좌수'), i(8, 4), t(9, '기준가격'), i(9, 4), n(9, 5, 1.94)]);
  const r = pefFormulas([p]).plans[0];
  assert.equal(f(r, 9, 4).formula, 'IFERROR(ROUND(D7/(SUBSTITUTE(SUBSTITUTE(D8,"좌",""),",","")*1),2),"")');
  assert.equal(f(r, 9, 4).kind, 'num');
  assert.equal(f(r, 7, 4).formula, "'보고서BS'!C23");
  assert.equal(f(r, 8, 4).kind, 'input', '총출자좌수는 손으로(또는 정산표 연결)');
});

test('좌당순이익 — 구간표 일수·묶음 가중평균, 「…좌」 글자 칸, 좌당순이익', () => {
  const p = plan('좌당순이익', [
    t(7, '당기순이익'), i(7, 4), t(8, '가중평균유통출자좌수'), i(8, 4), { row: 8, col: 5, text: '50,100,000,000좌', kind: 'text' },
    t(9, '좌당순이익'), i(9, 4), n(9, 5, 0.0956),
    h(13, 3, '구 분'), h(13, 4, '출자좌수'), h(13, 5, '일수'), h(13, 6, '가중평균출자좌수'),
    t(14, '2024.01.01~2024.12.31'), i(14, 4), i(14, 5), i(14, 6),
    t(15, '2025.01.01~2025.11.20'), i(15, 4), i(15, 5), i(15, 6),
    t(16, '2025.11.21~2025.12.04'), i(16, 4), i(16, 5),
    t(17, '2025.12.05~2025.12.31'), i(17, 4), i(17, 5),
  ]);
  const r = pefFormulas([p]).plans[0];
  assert.match(f(r, 15, 5).formula!, /DATEVALUE\(SUBSTITUTE\(TRIM\(MID\(C15,FIND\("~",C15\)\+1,20\)\)/);
  assert.equal(f(r, 14, 6).formula, 'IFERROR(ROUND(SUMPRODUCT(D14:D14,E14:E14)/SUM(E14:E14),0),"")');
  assert.equal(f(r, 15, 6).formula, 'IFERROR(ROUND(SUMPRODUCT(D15:D17,E15:E17)/SUM(E15:E17),0),"")', '병합된 아래 두 줄까지 한 묶음');
  assert.equal(f(r, 8, 4).formula, 'IF(F15="","",TEXT(F15,"#,##0")&"좌")', '올해 묶음 · 작년처럼 글자로');
  assert.equal(f(r, 9, 4).formula, 'IFERROR(ROUND(D7/(SUBSTITUTE(SUBSTITUTE(D8,"좌",""),",","")*1),4),"")');
});

test('이익잉여금처분계산서 — Ⅰ = 세부 합 · Ⅲ = Ⅰ − Ⅱ · 전기이월 = 작년 차기이월', () => {
  const p = plan('이익잉여금처분계산서', [
    t(11, 'Ⅰ. 미처분이익잉여금'), i(11, 4), i(11, 5), n(11, 7, 21873681836),
    t(12, '1. 전기이월미처분이익잉여금'), i(12, 4), i(12, 5), n(12, 6, 9435269451),
    t(13, '2. 중간배당금'), i(13, 4), i(13, 5),
    t(14, '3. 당기순이익'), { ...i(14, 4), kind: 'linked', formula: "'보고서PL'!C16" }, i(14, 5),
    t(15, 'Ⅱ. 이익잉여금처분액'), i(15, 4), i(15, 5), n(15, 7, 0),
    t(16, 'Ⅲ. 차기이월이익잉여금처분액(I-II)'), i(16, 4), i(16, 5), n(16, 7, 21873681836),
  ]);
  const r = pefFormulas([p]).plans[0];
  assert.equal(f(r, 11, 5).formula, 'SUM(D12:D14)');
  assert.equal(f(r, 16, 5).formula, 'E11-E15');
  assert.equal(f(r, 12, 4).formula, 'G16');
  assert.equal(f(r, 15, 5).kind, 'input', '처분액은 손으로');
});

test('SPC 미처분이익잉여금 — Ⅱ 가 차기이월이면 Ⅰ 그대로, 첫해라 전기 칸이 없으면 전기이월은 둔다', () => {
  const p = plan('미처분이익잉여금', [
    t(8, 'Ⅰ. 미처분이익잉여금'), i(8, 7), i(8, 8), t(9, '전기이월미처분이익잉여금'), i(9, 7), i(9, 8),
    t(10, '당기순이익(손실)'), i(10, 7), i(10, 8), t(11, 'Ⅱ. 차기이월미처분이익잉여금'), i(11, 7), i(11, 8),
  ]);
  const r = pefFormulas([p]).plans[0];
  assert.equal(f(r, 8, 8).formula, 'SUM(G9:G10)');
  assert.equal(f(r, 11, 8).formula, 'H8');
  assert.equal(f(r, 9, 7).kind, 'input');
});

test('약정금비율 = 출자약정금 ÷ 합계 × 100 · 합계가 정산표 연결이면 그대로', () => {
  const p = plan('원본', [
    h(8, 3, '사원명'), h(8, 4, '출자약정금'), h(8, 5, '약정금비율(%)'),
    t(9, '가'), i(9, 4), i(9, 5), n(9, 6, 0.2), t(10, '나'), i(10, 4), i(10, 5),
    t(11, '합   계'), { ...i(11, 4), kind: 'linked', formula: "'보고서BS'!C18" }, i(11, 5),
  ]);
  const r = pefFormulas([p]).plans[0];
  assert.equal(f(r, 9, 5).formula, 'IF(N(D$11)=0,"",ROUND(D9/D$11*100,2))');
  assert.equal(f(r, 11, 5).formula, 'SUM(E9:E10)');
  assert.equal(f(r, 11, 4).formula, "'보고서BS'!C18");
});

test('isFundPlans — 일반사항 글에 사모집합투자기구·투자목적회사', () => {
  assert.equal(isFundPlans([plan('일반사항', [{ row: 3, col: 3, text: '당사는 기관전용 사모집합투자기구로서', kind: 'para' }])]), true);
  assert.equal(isFundPlans([plan('일반사항', [{ row: 3, col: 3, text: '당사는 1990년 설립되어', kind: 'para' }])]), false);
});

const sheet = (name: string, cells: Record<string, CellValue>): SheetData => ({ name, cells: new Map(Object.entries(cells)) });

test('보고서BS(PEF) — 「제 4(당) 기」 머리 · 두 칸 금액 · 본문 아래 손계산은 빼기 · fund 아닐 때는 예전대로', () => {
  const bs = sheet('보고서BS', {
    B2: { text: '제 4(당) 기' }, D2: { text: '제 3(전) 기' },
    A3: { text: 'I.원본' }, C3: { num: 23231508000 }, E3: { num: 50100000000 },
    A4: { text: '원본' }, B4: { num: 23231508000 }, D4: { num: 50100000000 },
    A5: { text: '자본총계' }, C5: { num: 45105189836 }, E5: { num: 59535269451 },
    D8: { num: 50100000000 }, E9: { text: 'TRUE' },
  });
  const src = wtbSources([bs], 2024, { fund: true });
  assert.deepEqual(src.map((s) => s.f).sort(), ["'보고서BS'!B4", "'보고서BS'!C3", "'보고서BS'!C5"]);
  assert.equal(wtbSources([bs], 2024).length, 0, '일반회사 규칙은 「(당)」 머리를 읽지 않는다');
  // 같은 금액 Ⅰ·과목 두 줄 → 묶음(Ⅰ) 쪽
  const rolled = [plan('기준가격', [t(8, '총출자좌수'), i(8, 4)])];
  const plain = [plan('기준가격', [t(8, '총출자좌수'), n(8, 4, 50100000000)])];
  assert.equal(linkToWtb(rolled, plain, src, { fund: true }).plans[0].cells.find((c) => c.row === 8 && c.col === 4)!.formula, "'보고서BS'!C3");
  assert.equal(linkToWtb(rolled, plain, src).ambiguous, 1, 'fund 아니면 예전처럼 비워 둔다');
});
