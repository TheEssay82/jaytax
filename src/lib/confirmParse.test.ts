import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickItemsSheet, parseItemRows, controlSheetRow } from './confirmParse.ts';

// 인덕 금융거래조회서 xlsm 의 「Control sheet」 꼴(인코어 FY26, 2026-12-01) — 「용도」 열 · 두 줄 머리 · 머리 없는 조회방식 열(M).
const CONTROL: unknown[][] = [
  ['Bank confirmation control sheet', '', '', '', '', '', '', '', '', '', 'WP:'],
  ['㈜인코어', '', '', '', '', '', '', '', '', '', '담당 CPA:', '정 우 철'],
  ['No.', '용도', '금융기관명', '지점명 (본점조회시 c열 기재말것)', '', '우편번호', '주소', '담당자', '', '', '', '회수여부'],
  ['', '', '', '', '', '', '', '직책', '성명', '전화번호', '팩스번호'],
  [1, '증권회사', 'KB증권', '용인', '', '', '', '', '', '', '', '', '전자조회'],
  [12, '여신전문금융회사', '현대캐피탈', '', '', '07301', '서울특별시 영등포구 영등포로 188', '', '금융거래조회서 담당자', '02-2181-7170', '02-000-0000', '', 'FAX조회'],
  [13, '보험회사', '하나생명', '', '', '04538', '서울특별시 중구 을지로 66', '과장', '백수미', '02-3709-7323', '', '', '서면조회'],
];

test('xlsm — 첫 시트(기본정보입력)가 아니라 Control sheet 를 고른다', () => {
  const p = pickItemsSheet([{ name: '기본정보입력', rows: [['회사명', '㈜인코어']] }, { name: 'Control sheet', rows: CONTROL }]);
  assert.equal(p?.name, 'Control sheet');
});

test('Control sheet — 용도=구분, 두 줄 머리(직책·성명·전화·팩스), 머리 없는 조회방식 열', () => {
  const r = parseItemRows(CONTROL);
  assert.equal(r.items.length, 3);
  const [kb, hc, hn] = r.items;
  assert.deepEqual([kb.kind, kb.institution, kb.isElectronic, kb.dept, kb.contactName], ['증권', 'KB증권', true, '용인', '금융거래조회서 담당자']);
  assert.deepEqual([hc.kind, hc.method, hc.isElectronic, hc.postalCode, hc.phone, hc.contactName, hc.note],
    ['여신전문', 'FAX', false, '07301', '02-2181-7170', '금융거래조회서 담당자', 'FAX 02-000-0000']);
  assert.deepEqual([hn.kind, hn.method, hn.contactTitle, hn.contactName, hn.note], ['보험', '우편', '과장', '백수미', '']);
  assert.equal(kb.method, '전자');
});

test('JAYTAX 빈 양식(구분·금융기관명·조회방식 한 줄 머리)도 그대로 읽는다', () => {
  const r = parseItemRows([
    ['No.', '구분', '금융기관명', '조회방식', '주소', '우편번호', '전화번호', '부서', '담당자명', '직책', '비고'],
    [1, '은행', '국민은행', '전자조회', '', '', '', '', '', '', ''],
  ]);
  assert.deepEqual([r.items[0].kind, r.items[0].institution, r.items[0].isElectronic], ['은행', '국민은행', true]);
});

test('기본 회계연도 — 7~12월은 올해, 1~6월은 작년(2026년 12월이면 2026)', async () => {
  const { defaultFiscalYear } = await import('./confirmKinds.ts');
  assert.equal(defaultFiscalYear(new Date(2026, 11, 1)), 2026);
  assert.equal(defaultFiscalYear(new Date(2026, 6, 1)), 2026);
  assert.equal(defaultFiscalYear(new Date(2027, 2, 15)), 2026);
});

test('Control sheet 모양 내려받기 — 올린 줄을 다시 내리면 xlsm 자리(B 용도 … M 조회방식)로 돌아간다', () => {
  const { items } = parseItemRows(CONTROL);
  const rows = items.map((it, i) => controlSheetRow(it, i + 1));
  assert.deepEqual(rows[0], [1, '증권회사', 'KB증권', '용인', '', '', '', '', '', '', '', '', '전자조회']);
  assert.deepEqual(rows[1].slice(1), ['여신전문금융회사', '현대캐피탈', '', '', '07301', '서울특별시 영등포구 영등포로 188', '', '금융거래조회서 담당자', '02-2181-7170', '02-000-0000', '', 'FAX조회']);
  // 내려받은 모양을 다시 올려도 같은 명세(왕복)
  const again = parseItemRows([CONTROL[2], CONTROL[3], ...rows]).items;
  assert.deepEqual(again.map((x) => [x.kind, x.institution, x.method, x.dept, x.note]), items.map((x) => [x.kind, x.institution, x.method, x.dept, x.note]));
  // 우편 = 서면조회
  assert.equal(controlSheetRow({ ...items[1], method: '우편', isElectronic: false }, 3)[12], '서면조회');
});
