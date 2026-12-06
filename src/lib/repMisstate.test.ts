import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CellValue, SheetData } from './xlsxRead';
import { readMisstatements, pickMisstatements, fillMisTable, fmtAmt, misEmpty } from './repMisstate';

const sheet = (name: string, o: Record<string, string | number>): SheetData => ({
  name, cells: new Map<string, CellValue>(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? { num: v } : { text: v }])),
});
// 2026 한공회 8100A 머리글(E~N) + 예시 줄 + 실제 두 줄 + 주석 한 줄
const A2026 = sheet('8100A', {
  A12: '재무상태표/손익계산서 왜곡표시', N12: '(단위: 원)',
  A13: '번호', B13: '관련 조서', C13: '계정과목', D13: '왜곡표시 내용', E13: '왜곡표시 금액: 차변 / (대변)',
  E14: '자산', G14: '부채', I14: '자본', J14: '당기손익에 대한 영향',
  E15: '유동', F15: '비유동', G15: '유동', H15: '비유동', J15: '영업이익', K15: '영업손실', L15: '영업외이익', M15: '영업외손실', N15: '법인세비용',
  A16: 1, B16: '4000-XX', C16: '영업권 및 영업권손상차손', D16: '영업권의 손상차손 미인식', F16: -5000000, M16: 5000000,
  A17: 2, B17: '3100', C17: '매출채권', D17: '대손충당금 과소설정', E17: -3000000, K17: 3000000,
  A18: 3, B18: '5100', C18: '매출', D18: '기간귀속 오류', E18: 2000000, J18: -2000000,
  A19: 4, C19: '미지급비용', G19: -700000, K19: 700000,
  A37: '미수정 왜곡표시 합계', E37: -1000000, O37: 'OK',
  A52: '번호', B52: '관련 조서', C52: '주석 번호', D52: '왜곡표시 내용', E52: '관련 항목', G52: '과대/(과소) 금액', H52: '왜곡표시에 대한 설명',
  A53: 1, C53: '15', D53: '특수관계자 매출 누락', E53: '매출', G53: -1200000,
  A60: '수정된 왜곡표시', A61: 1, D61: '수정된 것 — 읽지 않음',
});

test('8100A 읽기 — 머리글로 칸 찾기 · 예시 줄 빼기 · 과대(과소)로 바꾸기', () => {
  const m = readMisstatements(A2026)!;
  assert.equal(m.unit, '원');
  assert.deepEqual(m.samples, ['영업권 및 영업권손상차손 — 영업권의 손상차손 미인식']);
  assert.deepEqual(m.bs.map((b) => [b.text, b.asset, b.liab, b.revenue, b.expense]), [
    ['매출채권 — 대손충당금 과소설정', 3000000, 0, 0, -3000000],   // 자산 과대 · 비용 과소
    ['매출 — 기간귀속 오류', -2000000, 0, -2000000, 0],             // 자산 과소 · 수익 과소
    ['미지급비용', 0, -700000, 0, -700000],                        // 부채 과소 · 비용 과소
  ]);
  assert.deepEqual(m.notes, [{ text: '매출 — 특수관계자 매출 누락', ref: '', noteNo: '15', amount: -1200000 }]);
});

test('예전 판(자산이 D 칸, 내용 칸 없음) · 예시만 남은 시트는 비어 있음 · 다른 표는 null', () => {
  const old = sheet('8100A', {
    A13: '번호', B13: '관련 조서', C13: '계정과목', D13: '왜곡표시 금액: 차변 / (대변)',
    D14: '자산', F14: '부채', H14: '자본', I14: '당기손익에 대한 영향',
    D15: '유동', E15: '비유동', F15: '유동', G15: '비유동', I15: '영업손익', J15: '영업외손익', K15: '법인세비용',
    A16: 1, C16: 'N/A', A37: '미수정 왜곡표시 합계', D37: 0, L37: 'OK',
    A52: '번호', B52: '관련 조서', C52: '주석 번호', D52: '관련 항목', F52: '과대/(과소)\r\n금액', G52: '왜곡표시에 대한 설명',
    A53: 1, D53: '특수관계자 A 매출', F53: 30000000,
  });
  const m = readMisstatements(old)!;
  assert.ok(misEmpty(m));
  assert.deepEqual(m.samples, ['특수관계자 A 매출']);
  assert.equal(readMisstatements(sheet('8100A(소규모)', { A12: '재무상태표', A13: '유동자산', D13: 0 })), null);
  assert.equal(pickMisstatements([sheet('8100A(소규모)', { A13: '유동자산' }), A2026])?.sheet, '8100A');
  assert.equal(fmtAmt(-1234567), '(1,234,567)');
  assert.equal(fmtAmt(0), '');
});

const TC = (t: string) => `<w:tc><w:tcPr/><w:p><w:pPr><w:jc w:val="left"/><w:rPr><w:sz w:val="20"/></w:rPr></w:pPr>${t ? `<w:r><w:t>${t}</w:t></w:r>` : ''}</w:p></w:tc>`;
const TR = (...c: string[]) => `<w:tr>${c.map(TC).join('')}</w:tr>`;
const BS_TBL = `<w:tbl>${TR('번호', '미수정 왜곡표시의 내용', '과대(과소) 계상', '', '', '', '')}${TR('번호', '미수정 왜곡표시의 내용', '자산', '부채', '자본', '수익', '비용')}${[1, 2].map((n) => TR(String(n), '', '', '', '', '', '')).join('')}</w:tbl>`;
const NOTE_TBL = `<w:tbl>${TR('번호', '미수정 왜곡표시의 내용', '주석 번호', '과대(과소) 계상')}${[1, 2, 3].map((n) => TR(String(n), '', '', '')).join('')}</w:tbl>`;
const cellsOf = (x: string) => [...x.matchAll(/<w:tr>([\s\S]*?)<\/w:tr>/g)].map((r) => [...r[1].matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map((c) => [...c[1].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((t) => t[1]).join('')));

test('별첨 표 채우기 — 모자란 줄은 늘리고, 남는 빈 줄은 지우고, 숫자는 오른쪽 · 빈 표는 「해당사항 없음」', () => {
  const m = readMisstatements(A2026)!;
  const bs = fillMisTable(BS_TBL, m);
  assert.equal(bs.hit, 'bs');
  assert.deepEqual(cellsOf(bs.xml).slice(2), [
    ['1', '매출채권 — 대손충당금 과소설정', '3,000,000', '', '', '', '(3,000,000)'],
    ['2', '매출 — 기간귀속 오류', '(2,000,000)', '', '', '(2,000,000)', ''],
    ['3', '미지급비용', '', '(700,000)', '', '', '(700,000)'],
  ]);
  assert.match(bs.xml, /<w:jc w:val="right"\/><w:rPr><w:sz w:val="20"\/><\/w:rPr><\/w:pPr><w:r><w:rPr><w:sz w:val="20"\/><\/w:rPr><w:t xml:space="preserve">3,000,000/);
  const nt = fillMisTable(NOTE_TBL, { ...m, notes: [] });
  assert.equal(nt.hit, 'note');
  assert.deepEqual(cellsOf(nt.xml).slice(1), [['1', '해당사항 없음', '', '']]);
  assert.equal(fillMisTable('<w:tbl>' + TR('담보권자') + '</w:tbl>', m).hit, null);
});
