import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SheetData } from './xlsxRead';
import { planRefresh, ratioInputs, reportDateFromDsd, type PlanContext } from './gwpPlanRefresh';

const sheet = (name: string, cells: Record<string, string | number>): SheetData => ({
  name, cells: new Map(Object.entries(cells).map(([k, v]) => [k, typeof v === 'number' ? { num: v } : { text: v }])),
});
const ctx: PlanContext = {
  fy: 2026, partner: '조현규', firstYear: false,
  schedule: { 감사계획: '2026-04-23', 중간감사: '2026년 11월', '재고 실사입회': '2027년 1월초', 기말감사: '2027년 3월 2일간(예정)' },
  priorReportDate: '2026-03-18',
};

test('2110-1 일반 양식 — 한 칸의 토의일·참여자·연도', () => {
  const s = sheet('2110-1', { A69: '토의일: 2025.4.25\n토의참여자: 업무수행이사, 김준성, 박아무개\n논의된 문제: 2025 감사계획\n도출결론: 그대로' });
  const [c] = planRefresh([s], ctx);
  assert.equal(c.to, '토의일: 2026.4.23\n토의참여자: 업무수행이사, 정우철, 김준성\n논의된 문제: 2026 감사계획\n도출결론: 그대로');
});

test('2110-1 소규모 양식 — 라벨 칸 오른쪽', () => {
  const s = sheet('2110-1(소규모)', { B85: '토의일:', C85: '2025.4.1', B86: '토의참여자:', C86: '업무수행이사', B87: '논의된 문제:', C87: '2025 감사계획' });
  const m = new Map(planRefresh([s], { ...ctx, partner: '정우철' }).map((c) => [c.ref, c.to]));
  assert.equal(m.get('C85'), '2026.4.23');
  assert.equal(m.get('C86'), '업무수행이사, 조현규, 김준성');
  assert.equal(m.get('C87'), '2026 감사계획');
});

test('kick-off — 일시·계획·중간(당해)·재고·기말(다음해)·현금 n/a', () => {
  const s = sheet('kick-off meeting 회의록', {
    A3: '일 시', B3: 45000, B29: '- 감사계획 수립:', C29: '2025년 4월 25일까지', B30: '- 중간감사:', C30: '2025년 11월(2일 동안)',
    B31: '- 재고실사 입회:', C31: '2026년 1월 (1일 동안)', B32: '- 현금실사:', C32: '', B33: '- 기말감사:', C33: '2026년 3월 (2일 동안)',
  });
  const m = new Map(planRefresh([s], ctx).map((c) => [c.ref, c]));
  assert.equal(m.get('B3')!.num, 46135);
  assert.equal(m.get('B3')!.date, true);
  assert.equal(m.get('C29')!.to, '2026년 4월 23일까지');
  assert.equal(m.get('C30')!.to, '2026년 11월(2일 동안)');
  assert.equal(m.get('C31')!.to, '2027년 1월초(1일 동안)');
  assert.equal(m.get('C32')!.to, 'n/a');
  assert.equal(m.get('C33')!.to, '2027년 3월 2일간(예정)');
});

test('kick-off — 2110 일정이 작년 글보다 먼저(알엑스씨: 작년 12/24 → 올해 12/23)', () => {
  const s = sheet('kick-off meeting 회의록', { B30: '- 중간감사:', C30: '2025년 12월 24(1일 동안)', B33: '- 기말감사:', C33: '2026년 1월 22~23(2일 동안)' });
  const sch = { 감사계획: '2026년 12월 23일', 중간감사: '2026년 12월 23일', 기말감사: '2027년 1월 25일부터 26일 2일간(예정)' };
  const m = new Map(planRefresh([s], { ...ctx, schedule: sch }).map((c) => [c.ref, c.to]));
  assert.equal(m.get('C30'), '2026년 12월 23일(1일 동안)');
  assert.equal(m.get('C33'), '2027년 1월 25일부터 26일 2일간(예정)');
  // 일정이 없으면 예전처럼 연도만
  const m2 = new Map(planRefresh([s], { ...ctx, schedule: {} }).map((c) => [c.ref, c.to]));
  assert.equal(m2.get('C30'), '2026년 12월 24(1일 동안)');
  assert.equal(m2.get('C33'), '2027년 1월 22~23(2일 동안)');
});

test('2110-2 — 감사유형·전기 보고서일·뉴스 확인 시점', () => {
  const s = sheet('2110-2', { C14: '당기 감사유형', D14: '계속감사', C20: '감사보고서일자', D20: 45372, C56: '감사계획전(4월 24 일)', C57: '중간감사전( 10월10 일)', C58: '입증감사전( 3 월13 일)' });
  const m = new Map(planRefresh([s], { ...ctx, firstYear: true }).map((c) => [c.ref, c]));
  assert.equal(m.get('D14')!.to, '초도감사');
  assert.equal(m.get('D20')!.to, '2026-03-18');
  assert.equal(m.get('C56')!.to, '감사계획전(4월 23일)');
  assert.equal(m.get('C57')!.to, '중간감사전( 11월  일)');
  assert.equal(m.get('C58')!.to, '입증감사전( 3월  일)');
});

test('2120B — 2120A 줄을 묶어 당기·전기 칸으로', () => {
  const rows = [
    { label: '현금', group: 'Ⅰ. 유 동 자 산', sec: '자산', cur: 100, prev: 50 },
    { label: '재고자산', group: 'Ⅰ. 유 동 자 산', sec: '자산', cur: 30, prev: 20 },
    { label: '비품', group: '(1) 유 형 자 산', sec: '자산', cur: 70, prev: 30 },
    { label: '매입채무', group: 'Ⅰ. 유 동 부 채', sec: '부채', cur: 40, prev: 10 },
    { label: '자본금', group: 'Ⅰ. 자 본 금', sec: '자본', cur: 160, prev: 90 },
    { label: '매출액', group: 'Ⅰ. 매 출 액', sec: '손익', pl: true, cur: 500, prev: 400 },
    { label: '매출원가', group: 'Ⅱ. 매 출 원 가', sec: '손익', pl: true, cur: 300, prev: 250 },
    { label: '급여', group: 'Ⅳ. 판매비와관리비', sec: '손익', pl: true, cur: 100, prev: 100 },
    { label: '이자비용', group: 'Ⅵ-4. 금융 비용', sec: '손익', pl: true, cur: 10, prev: 5 },
    { label: 'IX. 법 인 세 비 용', group: 'Ⅶ', sec: '손익', pl: true, cur: 20, prev: 0 },
  ];
  const r = ratioInputs(rows, 'cur');
  assert.equal(r.유동자산, 130); assert.equal(r.당좌자산, 100); assert.equal(r.총자산, 200);
  assert.equal(r.유동부채, 40); assert.equal(r.매출총이익, 200); assert.equal(r.영업손익, 100);
  assert.equal(r.법인세차감전순이익, 90); assert.equal(r.당기순이익, 70); assert.equal(r.금융비용, 10);
  const s2 = sheet('2120B(재무비율분석)', { I25: '금융비용', J25: 1 });
  const note = planRefresh([s2], { ...ctx, fsRows: rows }).find((c) => c.ref === 'M25')!;
  assert.equal(note.to, '금융비용 구성 — 당기: 이자비용 10 / 전기: 이자비용 5');
  const s = sheet('2120B(재무비율분석)', { I5: '유동자산', J5: 1, K5: '유동자산', L5: 2, I10: '장기매출채권', J10: 9 });
  const m = new Map(planRefresh([s], { ...ctx, fsRows: rows }).map((c) => [c.ref, c.num]));
  assert.equal(m.get('J5'), 130); assert.equal(m.get('L5'), 70);
  assert.equal(m.get('J10'), 0);                                     // 없는 계정 — 작년 숫자를 0 으로
});

test('2120B — 2단계 표시(영업수익·영업비용) 영업손익', () => {
  const rows = [
    { label: '웹툰매출', group: 'Ⅰ. 영 업 수 익', sec: '손익', pl: true, cur: 900, prev: 1000 },
    { label: '웹툰매출원가', group: 'Ⅱ. 영 업 비 용', sec: '손익', pl: true, cur: 0, prev: 0 },
    { label: '급여', group: 'Ⅱ. 영 업 비 용', sec: '손익', pl: true, cur: 600, prev: 1200 },
    { label: '이자비용', group: 'Ⅴ. 영업외비용', sec: '손익', pl: true, cur: 300, prev: 400 },
  ];
  const r = ratioInputs(rows, 'cur');
  assert.equal(r.매출액, 900); assert.equal(r.영업손익, 300); assert.equal(r.법인세차감전순이익, 0);
  assert.equal(ratioInputs(rows, 'prev').영업손익, -200);
});

test('전기 DSD 감사보고서일 — 다음 해 상반기 첫 날짜', () => {
  const xml = '<P>2025년 12월 31일 현재</P><P>2026년 3월 18일</P><P>2026년 4월 1일</P>';
  assert.equal(reportDateFromDsd(xml, 2025), '2026-03-18');
});
