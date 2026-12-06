import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyEdits, bankRows, repFileName } from './repLetter.ts';

test('run 에 걸친 글자 바꾸기 — 시작 run 에 넣고 나머지 run 에서 뺀다', () => {
  assert.deepEqual(applyEdits(['ab20', '2', '5년c'], [{ start: 2, end: 6, text: '2026' }]), ['ab2026', '', '년c']);
  assert.deepEqual(applyEdits(['x', 'y'], []), ['x', 'y']);
});

test('금융기관명세서 줄 · 파일 이름', () => {
  const rows = bankRows([
    { seq: 2, institution: '유안타증권', is_electronic: false, address: '경기 이천시 이섭대천로 1233', dept: '이천지점' },
    { seq: 1, institution: '삼성증권', is_electronic: true, address: null, dept: null },
  ]);
  assert.deepEqual(rows.map((r) => [r.no, r.name, r.branch, r.address]), [[1, '삼성증권', '', '전자조회'], [2, '유안타증권', '이천지점', '경기 이천시 이섭대천로 1233']]);
  assert.equal(repFileName('letter', '㈜더그림엔터테인먼트', 2026, '일반기업회계기준', 'docx'), '경영자확인서(국문)_일반기업회계기준_더그림엔터테인먼트_FY26.docx');
  assert.equal(repFileName('bank', '더그림엔터테인먼트', 2026, '', 'xlsx'), 'FS감사_경영자확인서 별첨파일_금융기관명세서_더그림엔터테인먼트_FY26.xlsx');
  assert.equal(repFileName('pledge', '가', 2026, '', 'xlsx'), 'FS감사_경영자확인서 별첨파일_담보및지급보증명세서_가_FY26.xlsx');
  assert.equal(repFileName('adjNa', '가', 2026, '', 'xlsx', true), 'FS감사_경영자확인서 별첨파일_미반영수정사항집계표_NA_가_FY26.xlsx');
  assert.equal(repFileName('adjCo', '가', 2026, '', 'xlsx'), 'FS감사_경영자확인서 별첨파일_회사제시수정사항집계표_가_FY26.xlsx');
  assert.equal(repFileName('fs', '가', 2026, '', 'pdf'), 'FS감사_경영자확인서 별첨파일_재무제표&주석_가_FY26.pdf');
});
