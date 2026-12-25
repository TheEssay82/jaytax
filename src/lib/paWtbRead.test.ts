import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { SheetData, CellValue } from './xlsxRead.ts';
import { paWtbRead, paCheckScore, paCheckSplit, paNoteScore, paTitleKey } from './paWtbRead.ts';

// 넵튠 정산표 엔진(v3~v9)과 같은 모양의 가짜 통합문서. 저장소가 공개라 실물 숫자 · 이름은 넣지 않는다.
type V = string | number | CellValue | null;
function sheet(name: string, rows: Record<number, V[]>): SheetData {
  const cells = new Map<string, CellValue>();
  for (const [r, vals] of Object.entries(rows)) {
    vals.forEach((v, i) => {
      if (v == null || v === '') return;
      const cv: CellValue = typeof v === 'number' ? { num: v } : typeof v === 'string' ? { text: v } : v;
      cells.set(`${String.fromCharCode(65 + i)}${r}`, cv);
    });
  }
  return { name, cells };
}
const F = (formula: string, num?: number, text?: string): CellValue => ({ formula, num, text });

const cover = sheet('Cover', {
  1: ['■', '기본정보'], 4: [null, '회사명', '주식회사 가나'], 5: [null, '당기말', 46387],
  7: [null, '당기 기수', F('YEAR(C5)-2014', 12)], 8: [null, '단위', '원'], 9: [null, '기간구분', '온기'],
});
const checks = (cached: boolean) => sheet('검증', {
  1: ['■', '검증 총괄'],
  4: [null, 'No', '항목', '값', '결과', '비고'],
  5: [null, 1, 'Local FS 기말 합계 = 0', F('x', cached ? 0 : undefined), F('IF', undefined, cached ? 'OK' : undefined)],
  6: [null, 2, 'BS 당기: 부채와자본 − 자산', F('x', cached ? 1200 : undefined), F('IF', undefined, cached ? '확인' : undefined), '차이 확인'],
  8: [null, null, '확인 필요 건수', F('COUNTIF', cached ? 1 : undefined)],
  10: [null, null, '결산 작업 후 0이 되어야 하는 항목 (입력 전에는 차이가 납니다)'],
  11: [null, 1, 'CE 당기말 − BS 당기', F('x', cached ? 0.2 : undefined)],     // 결과 칸 없음 → 값으로 판정
});
const notes = sheet('공시목록', {
  5: [null, 'No', '주석 제목', '표시 시트(JAYTAX)', '백데이터 시트', '유형', '작성구분', '인덕 담당', '회사 담당', '상태', '온기', '반기', '분기', '이번 기간', '비고'],
  6: [null, 1, '일반 사항', 'N01', null, '서술', '공동', '갑', '을', '완료', 'O', 'O', 'O', F('INDEX')],
  7: [null, 2, '재무위험관리', 'N02', '#2.1', '계산', 'PA', '갑', null, '작성중', 'O', '작성제외', '작성제외', F('INDEX')],
  8: [null, 3, '파생상품', 'N03', null, '이력·증빙', 'PA', '갑', null, '미착수', '작성제외', '작성제외', '작성제외', F('INDEX')],
  9: [null, null, null, null, null, null, null, null, null, null, null, null, null, F('INDEX')],
});
const bs = (cached: boolean) => sheet('BS', {
  4: [null, '표시라인 키', null, '과               목', '주석', F('"제"&Cover!C7&"(당)기말"'), F('"제"&(Cover!C7-1)&"(전)기말"')],
  6: [null, null, null, 'Ⅰ. 유동자산', null, F('SUM', cached ? 50 : undefined), F('SUM', 40)],
  29: [null, null, null, '자   산   총   계 ', null, F('SUM', cached ? 100 : undefined), F('SUM', 90)],
  54: [null, null, null, '부   채   총   계 ', null, F('SUM', cached ? 60 : undefined), F('SUM', 55)],
  61: [null, null, null, '자   본   총   계', null, F('SUM', cached ? 40 : undefined), F('SUM', 35)],
  62: [null, null, null, '부채와 자본총계', null, F('SUM', cached ? 100 : undefined), F('SUM', 90)],
});
const is = (cached: boolean) => sheet('IS', {
  4: [null, '표시라인 키', null, '과      목', '주석', F('"제"&Cover!C7&"(당)기"'), F('"제"&(Cover!C7-1)&"(전)기"')],
  8: [null, null, null, '영업이익(손실)', null, F('x', cached ? -7 : undefined), F('x', 3)],
  15: [null, null, null, '당기순이익(손실)', null, F('x', cached ? -9 : undefined), F('x', 2)],
  25: [null, null, null, 'FY2025 감사보고서 당기순손실', null, null, -1],
});
const book = (cached: boolean) => [sheet('안내', { 1: ['x'] }), cover, checks(cached), notes, bs(cached), is(cached), sheet('#2.1', { 1: ['x'] })];

test('엑셀에서 저장한 판 — Cover · 검증 · 공시목록 · BS · IS 를 다 읽는다', () => {
  const r = paWtbRead(book(true));
  assert.deepEqual(r.cover, { company: '주식회사 가나', periodEnd: '2026-12-31', periodKind: '온기', unit: '원' });
  assert.equal(r.uncached, false);
  assert.deepEqual(r.unread, []);
  assert.deepEqual(r.checks!.map((g) => [g.title, g.rows.length]), [['항상 0 이어야 하는 것', 2], ['결산 작업 후 0이 되어야 하는 항목', 1]]);
  assert.equal(r.checks![0].rows[1].ok, false, '결과 「확인」');
  assert.equal(r.checks![1].rows[0].ok, true, '결과 칸 없으면 |값|<0.5');
  assert.deepEqual(paCheckScore(r.checks), { ok: 2, total: 3, unknown: 0, issues: [r.checks![0].rows[1]] });
  const sp = paCheckSplit(r.checks);
  assert.deepEqual([sp.strict.ok, sp.strict.total, sp.strict.issues.length], [1, 2, 1], '기본 검증 = 「항상 0」 구역만');
  assert.deepEqual([sp.wip.ok, sp.wip.total], [1, 1], '나머지 구역은 작업 중 검증');
  assert.deepEqual(r.fs, { totalAssets: 100, totalLiabilities: 60, totalEquity: 40, operatingIncome: -7, netIncome: -9 }, '당기 열, 「부채와 자본총계」·감사보고서 줄과 헷갈리지 않음');
});

test('공시목록 — 「이번 기간」이 계산 전이면 Cover 기간구분(온기) 칸으로', () => {
  const r = paWtbRead(book(false));
  assert.equal(r.notes!.length, 3, '번호 없는 꼬리 줄은 건너뜀');
  assert.deepEqual(r.notes!.map((n) => n.thisPeriod), ['O', 'O', '작성제외']);
  assert.deepEqual({ ...r.notes![0] }, { no: 1, title: '일반 사항', kind: '서술', part: '공동', induk: '갑', client: '을', status: '완료', thisPeriod: 'O', remark: '' });
  const s = paNoteScore(r.notes);
  assert.equal(s.done, 1);
  assert.equal(s.total, 2, '작성제외 빼고');
  assert.deepEqual(s.byInduk, [['갑', 2]]);
  assert.deepEqual(s.byClient, [['을', 1]]);
});

test('스크립트로 만들고 엑셀에서 저장 안 한 판 — 숫자는 0 이 아니라 null, uncached 로 알림', () => {
  const r = paWtbRead(book(false));
  assert.equal(r.uncached, true);
  assert.equal(r.fs!.totalAssets, null);
  assert.equal(r.checks![0].rows[0].value, null);
  assert.equal(r.checks![0].rows[0].ok, null);
  assert.deepEqual(paCheckScore(r.checks), { ok: 0, total: 3, unknown: 3, issues: [] });
  assert.equal(r.cover!.company, '주식회사 가나', '글자 칸은 그대로 읽힌다');
});

test('시트가 없거나 머리가 바뀌면 그 묶음만 「읽지 못함」', () => {
  const r = paWtbRead([cover, sheet('검증', { 1: ['다른 모양'] }), notes]);
  assert.equal(r.checks, null);
  assert.equal(r.fs, null);
  assert.ok(r.notes);
  assert.deepEqual(r.unread, ['검증 — 「항목 · 값」 머리를 찾지 못함', 'BS 시트가 없음', 'IS 시트가 없음']);
});

test('주석 제목 열쇠 — 띄어쓰기 · 「및」 · 「사항」 차이를 넘는다', () => {
  assert.equal(paTitleKey('일반 사항'), paTitleKey('일반사항'));
  assert.equal(paTitleKey('우발상황 및 약정사항'), paTitleKey('우발상황및약정'));
  assert.equal(paTitleKey('법인세비용 및 이연법인세'), '법인세비용이연법인세');
  assert.notEqual(paTitleKey('유형자산'), paTitleKey('무형자산'));
});

test('공시목록 ↔ DSD 제목 잇기 — 같은 열쇠 먼저, 품는 후보가 하나일 때만', async () => {
  const { paMatchTitles } = await import('./paWtbRead.ts');
  const dsd = [{ title: '일반사항' }, { title: '재무제표 작성기준 및 중요한 회계정책' }, { title: '금융상품의 공정가치' }, { title: '당기손익-공정가치측정금융자산' }, { title: '법인세' }];
  const m = paMatchTitles(['일반 사항', '중요한 회계정책', '공정가치', '당기손익-공정가치측정금융자산', '법인세비용 및 이연법인세', '사업결합'], dsd);
  assert.equal(m.get('일반 사항'), dsd[0]);
  assert.equal(m.get('중요한 회계정책'), dsd[1]);
  assert.equal(m.get('당기손익-공정가치측정금융자산'), dsd[3], '정확히 같은 것이 먼저');
  assert.equal(m.get('공정가치'), dsd[2], '정확히 짝지은 것은 빼고 남은 후보 하나');
  assert.equal(m.get('법인세비용 및 이연법인세'), dsd[4]);
  assert.equal(m.has('사업결합'), false);
});

test('연결 정산표 — Cover · 검증 · 공시목록 없이 BS 머리 · 합계 칸 · 누적 칸 · 지배/비지배 귀속', () => {
  const cbs = sheet('BS', {
    2: [null, null, null, null, '연결 재무상태표'],
    3: [null, null, null, null, '주식회사 가나와 그 종속기업', null, null, null, null, '(단위: 원)'],
    4: [null, 'Element ID', null, null, '과               목', '주석', '제12(당)기 반기말', null, '제11(전)기말', null, null, null, '당기', 46203],
    6: [null, null, null, null, 'Ⅰ. 유동자산', null, null, 70, null, 60],
    7: [null, null, null, null, '   현금', '4', 70, null, 60],
    30: [null, null, null, null, '자   산   총   계', null, null, 100, null, 90],
    50: [null, null, null, null, '부   채   총   계', null, null, 30, null, 25],
    64: [null, null, null, null, '자   본   총   계', null, null, 70, null, 65],
    65: [null, null, null, null, '부채와 자본총계', null, null, 100, null, 90],
  });
  const cis = sheet('IS', {
    4: [null, 'Element ID', null, null, '과      목', '주석', '제12(당)기 반기', null, '제11(전)기 반기'],
    5: [null, null, null, null, null, null, '3개월', '누적', '3개월', '누적'],
    8: [null, null, null, null, '영업이익(손실)', null, -3, 5, 1, 2],
    17: [null, null, null, null, '반기순이익(손실)', null, -4, -6, 1, 2],
    27: [null, null, null, null, '반기순이익(손실)의 귀속'],
    28: [null, null, null, null, '　지배기업소유주지분 ', null, -1, 2, 1, 1],
    29: [null, null, null, null, '　비지배주주지분 ', null, -3, -8, 0, 1],
    30: [null, null, null, null, '총포괄손익의 귀속'],
    31: [null, null, null, null, '　지배기업소유주지분 ', null, 99, 99],
  });
  const r = paWtbRead([cbs, cis, sheet('NCI', { 1: ['x'] })]);
  assert.equal(r.consolidated, true);
  assert.deepEqual(r.unread, [], '연결은 검증 · 공시목록이 없어도 「읽지 못함」이 아니다');
  assert.deepEqual(r.cover, { company: '주식회사 가나와 그 종속기업', periodEnd: '2026-06-30', periodKind: '반기', unit: '원' });
  assert.deepEqual(r.fs, { totalAssets: 100, totalLiabilities: 30, totalEquity: 70, operatingIncome: 5, netIncome: -6, ownersNetIncome: 2, nciNetIncome: -8 });
});

test('자료 기준 — Cover 의 「자료 기준」 칸이 있으면 읽고, 없으면 비움', () => {
  assert.equal(paWtbRead(book(true)).dataAsOf, undefined, '칸이 없으면 키도 없음');
  const cover2 = sheet('Cover', {
    4: [null, '회사명', '주식회사 가나'], 5: [null, '당기말', 46387], 6: [null, '자료 기준', '11월 말 시산표 반영'], 9: [null, '기간구분', '온기'],
  });
  const r = paWtbRead([cover2, checks(true), notes, bs(true), is(true)]);
  assert.equal(r.dataAsOf, '11월 말 시산표 반영');
});
