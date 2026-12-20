import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SheetData, CellValue } from './xlsxRead.ts';
import {
  paRequestParse, paRequestMerge, paSummary, paDueDate, paKeyFromPath, paSuggestKey, paFileExt,
} from './paRequest.ts';

// 실물(넵튠 FY2026 4Q 우선요청)과 같은 모양의 가짜 시트 — 1·2행 제목, 4행 머리, 5행부터 요청.
// 저장소가 공개라 실물 문구는 넣지 않는다.
function sheet(name: string, rows: Record<number, (string | number | null)[]>, hidden = false): SheetData {
  const cells = new Map<string, CellValue>();
  for (const [r, vals] of Object.entries(rows)) {
    vals.forEach((v, i) => {
      if (v == null || v === '') return;
      cells.set(`${String.fromCharCode(65 + i)}${r}`, typeof v === 'number' ? { num: v } : { text: v });
    });
  }
  return { name, cells, hidden };
}

const HEAD = ['NO', 'Category', 'Data Request List', '용도', '요청 대상', '기한(안)', '수령여부', '비고'];
const real = () => sheet('우선요청_내부초안', {
  1: ['■ 별도PA 우선 요청자료 (내부 초안)'],
  2: ['가나 FY2026 기말 / 인덕 내부용'],
  4: HEAD,
  5: [1, 'DSD', '전기 감사보고서 최종 DSD', '당기 DSD 틀', '회사', '가능한 빨리', 'OPEN', '주석 21개 차이'],
  6: [2, 'DSD', '전기 연결 DSD', '연결PA 진행 시', '회사', '1번과 함께', 'OPEN', '연결 담당 확인 후'],
  7: [3, '시산표', 'G/L 잔액 시산표', '정산표 입력 형식', '회사', '12월 중', 'OPEN', '기말분은 따로'],
  8: [4, '계정', '신규 G/L 성격', '연결계정 지정', '회사', '12월 중', 'OPEN', '임시 지정'],
  9: [5, '명세서', '거래처별 잔액 명세서 샘플', '주석 백데이터', '회사', '12월 중', 'OPEN', ''],
});

test('실물 모양 요청자료 → 5건, 머리는 4행', () => {
  const r = paRequestParse([real()]);
  assert.equal(r.headerRow, 4);
  assert.equal(r.rows.length, 5);
  assert.deepEqual(r.rows.map((x) => x.no), [1, 2, 3, 4, 5]);
  assert.equal(r.rows[0].category, 'DSD');
  assert.equal(r.rows[0].content, '전기 감사보고서 최종 DSD');
  assert.equal(r.rows[0].reason, '당기 DSD 틀', '용도 = 필요한 이유');
  assert.equal(r.rows[0].target, '회사');
  assert.equal(r.rows[2].dueText, '12월 중');
  assert.equal(r.rows[2].dueDate, null, '「12월 중」은 날짜가 아니다');
  assert.deepEqual(r.warnings, []);
});

test('「비고」는 내부 메모로만 들어가고, 「수령여부」는 읽지 않는다', () => {
  const r = paRequestParse([real()]);
  assert.equal(r.rows[0].memo, '주석 21개 차이');
  assert.equal(r.rows[4].memo, '');
  for (const x of r.rows) {
    assert.ok(!Object.values(x).includes('OPEN'), '수령여부 값이 어느 칸에도 없다');
    assert.ok(!x.content.includes(x.memo) || !x.memo, '메모가 요청 내용에 섞이지 않는다');
    assert.ok(!x.reason.includes('주석 21개'), '메모가 이유에 섞이지 않는다');
  }
});

test('열 위치가 바뀌어도 머리글로 찾는다', () => {
  const s = sheet('s', {
    2: ['비고', '기한(안)', 'NO', '용도', 'Data Request List', 'Category'],
    3: ['메모', '2026-12-31', 7, '이유', '내용', '구분'],
  });
  const r = paRequestParse([s]);
  assert.equal(r.rows.length, 1);
  assert.deepEqual(
    { ...r.rows[0] },
    { no: 7, category: '구분', content: '내용', reason: '이유', target: '', dueText: '2026-12-31', dueDate: '2026-12-31', memo: '메모' },
  );
});

test('숨긴 시트보다 보이는 시트가 먼저, 머리 없는 시트는 건너뜀', () => {
  const blank = sheet('표지', { 1: ['제목'] });
  const hid = sheet('옛것', { 1: HEAD, 2: [9, 'X', '옛 요청'] }, true);
  const r = paRequestParse([hid, blank, real()]);
  assert.equal(r.sheet, '우선요청_내부초안');
  assert.throws(() => paRequestParse([blank]), /머리글/);
});

test('No 가 숫자가 아니거나 겹치면 건너뛰고 알린다', () => {
  const s = sheet('s', { 1: HEAD, 2: [1, 'A', '하나'], 3: ['추가', 'A', '번호 없음'], 4: [1, 'A', '겹침'], 5: [null, null, null], 6: ['2', 'B', '둘'] });
  const r = paRequestParse([s]);
  assert.deepEqual(r.rows.map((x) => [x.no, x.content]), [[1, '하나'], [2, '둘']]);
  assert.equal(r.warnings.length, 2);
});

test('기한 — 분명한 날짜만 날짜로', () => {
  assert.equal(paDueDate({ num: 46387 }), '2026-12-31', '엑셀 일련번호');
  assert.equal(paDueDate({ text: '2027.1.15' }), '2027-01-15');
  assert.equal(paDueDate({ text: '2027년 1월 5일' }), '2027-01-05');
  assert.equal(paDueDate({ text: '가능한 빨리' }), null);
  assert.equal(paDueDate({ text: '1번과 함께' }), null);
  assert.equal(paDueDate({ num: 3 }), null, '작은 숫자는 날짜 아님');
  assert.equal(paDueDate(undefined), null);
});

test('다시 올리기 — No 열쇠: 있는 건은 고치기만(상태·파일·대화 그대로), 빠진 건은 닫기, 돌아온 건은 다시 열기', () => {
  const r = paRequestParse([real()]).rows;
  const existing = [
    { id: 'a', no: 1, closed: false },
    { id: 'b', no: 2, closed: false },
    { id: 'z', no: 9, closed: false },     // 엑셀에서 빠짐 → 닫음
    { id: 'c', no: 3, closed: true },      // 다시 들어옴 → 다시 연다
  ];
  const p = paRequestMerge(existing, r);
  assert.deepEqual(p.inserts.map((x) => x.no), [4, 5]);
  assert.deepEqual(p.updates.map((u) => [u.id, u.reopen]), [['a', false], ['b', false], ['c', true]]);
  assert.deepEqual(p.closes, ['z']);
  for (const u of p.updates) assert.ok(!('status' in u.row), '고칠 것에 상태가 없다');
});

test('한 줄 요약 — 닫힌 건 빼고, 기한 지남은 날짜 기한 · 미수령만', () => {
  const s = paSummary([
    { status: '요청', closed: false, dueDate: '2026-12-01' },     // 지남
    { status: '보완요청', closed: false, dueDate: '2026-12-01' }, // 지남
    { status: '제출', closed: false, dueDate: '2026-12-01' },     // 받았으니 아님
    { status: '확인', closed: false, dueDate: null },
    { status: '해당없음', closed: false, dueDate: '2026-12-01' },
    { status: '요청', closed: false, dueDate: null },             // 글 기한 — 세지 않음
    { status: '요청', closed: true, dueDate: '2026-12-01' },      // 닫힘
  ], '2026-12-21');
  assert.deepEqual(s, { total: 6, submitted: 1, confirmed: 1, supplement: 1, na: 1, overdue: 2 });
});

test('주소 · 열쇠 · 확장자', () => {
  assert.equal(paKeyFromPath('/pa_neptune-2026-fy-sep'), 'neptune-2026-fy-sep');
  assert.equal(paKeyFromPath('/pa_neptune/'), 'neptune');
  assert.equal(paKeyFromPath('/kifrs1118_neptune'), null);
  assert.equal(paSuggestKey('Neptune', 2026, '온기', '별도'), 'neptune-2026-fy-sep');
  assert.equal(paSuggestKey('', 2026, '3분기', '연결'), 'room-2026-q3-con');
  assert.equal(paFileExt('시산표 11월.XLSX'), 'xlsx');
  assert.equal(paFileExt('이름없음'), 'bin');
});
