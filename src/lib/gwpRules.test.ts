import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruleFor, applyPhrase, phraseCandidates, isFirstYear, ruleLine, type PaperRule } from './gwpRules.ts';
import type { SheetData } from './xlsxRead.ts';

const R = (p: Partial<PaperRule> & { code: string }): PaperRule => ({ basis: null, title: null, section: null, stages: [], carry: null, applies: '항상', condition: null, note: null, phrases: [], sinceFy: null, untilFy: null, sort: 0, ...p });
const sheet = (name: string, cells: Record<string, string>, hidden = false): SheetData =>
  ({ name, hidden, cells: new Map(Object.entries(cells).map(([k, t]) => [k, { text: t }])) } as unknown as SheetData);

test('규칙 고르기 — 기준이 맞는 규칙 먼저, 양식 연도 범위, 소규모 꼬리는 떼고', () => {
  const rules = [
    R({ code: '8100A', title: '왜곡표시 집계표' }),
    R({ code: '8100A', basis: '소규모감사기준', sinceFy: 2026, title: '전반적인 결론을 위한 분석적절차' }),
    R({ code: '3100', untilFy: 2025 }),
    R({ code: '2700A-1(적용지침)', carry: '참고' }), R({ code: '2700A-1', carry: '새로 작성' }),
  ];
  assert.equal(ruleFor(rules, '8100A(소규모)', '소규모감사기준', 2026)?.title, '전반적인 결론을 위한 분석적절차');
  assert.equal(ruleFor(rules, '8100A', '소규모감사기준', 2025)?.title, '왜곡표시 집계표');
  assert.equal(ruleFor(rules, '8100A', '일반기업회계기준', 2026)?.title, '왜곡표시 집계표');
  assert.equal(ruleFor(rules, '3100', null, 2026), null);
  assert.equal(ruleFor(rules, '2700A-1(적용지침)', null, 2026)?.carry, '참고');
});

test('고정 문구 — 상자 체크·괄호, 조서번호, 빈 기재 칸', () => {
  const t = '- 1100A 작성 [    ]\n- 1101A 작성 [    ]\n- 또는 별도 조서에서 검토함 [    ], 관련조서번호 (            )';
  assert.equal(applyPhrase(t, { kind: 'tick', after: '또는 별도 조서에서 검토함', paren: 'ERP', label: '' }),
    '- 1100A 작성 [    ]\n- 1101A 작성 [    ]\n- 또는 별도 조서에서 검토함 [ V ], 관련조서번호 ( ERP )');
  assert.equal(applyPhrase('검토함 [ V ], ( ERP )', { kind: 'tick', after: '검토함', label: '' }), null);   // 이미 체크
  assert.equal(applyPhrase('기재 :\n-또는 조서번호 (   )', { kind: 'paren', after: '조서번호', value: '2100A', label: '' }), '기재 :\n-또는 조서번호 ( 2100A )');
  assert.equal(applyPhrase('내용의 기재 : \n-또는', { kind: 'append', after: '내용의 기재 :', value: '해당사항 없음', label: '' }), '내용의 기재 : 해당사항 없음\n-또는');
  assert.equal(applyPhrase('내용의 기재 : 감정평가사 활용\n-또는', { kind: 'append', after: '내용의 기재 :', value: '해당사항 없음', label: '' }), null);
});

test('초도·계속 체크는 표지의 수임구분으로 가른다', () => {
  const rules = [R({ code: '1100', phrases: [
    { kind: 'tick', after: '1100A 작성', when: 'firstYear', label: '수임' },
    { kind: 'tick', after: '1101A 작성', when: 'continuing', label: '계속' },
  ] })];
  const body = { A16: '- 1100A 작성 [    ]\n- 1101A 작성 [    ]' };
  const first = [sheet('조서표지(공통사항)', { B11: '초도감사' }), sheet('1100(소규모)', body)];
  const cont = [sheet('조서표지(공통사항)', { B11: '계속감사' }), sheet('1100(소규모)', body)];
  assert.equal(isFirstYear(first), true);
  assert.deepEqual(phraseCandidates(first, rules, { basis: null, fy: 2026, firstYear: true })[0].what, ['수임']);
  assert.match(phraseCandidates(cont, rules, { basis: null, fy: 2026, firstYear: isFirstYear(cont) })[0].to, /1101A 작성 \[ V \]/);
  assert.equal(phraseCandidates([sheet('1100', body, true)], rules, { basis: null, fy: 2026, firstYear: true }).length, 0); // 숨긴 시트
  assert.equal(ruleLine(R({ code: 'x', stages: ['계획'], carry: '그대로', applies: '조건부', condition: '초도감사일 때 · 메모' })), '계획 · 그대로 · 조건부(초도감사일 때)');
});

test('왜곡표시 집계표 「해당사항 없음」 — 예시 줄 지우고 설명 칸에, 번호가 아니라 제목으로', () => {
  const cells = (o: Record<string, string | number>) => new Map(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? { num: v } : { text: v }]));
  const s = (name: string, extra: Record<string, string | number> = {}) => ({ name, hidden: false, cells: cells({
    A1: '8100B 왜곡표시 집계표',
    A13: '번호', B13: '관련 조서', C13: '계정과목', D13: '왜곡표시 내용',
    A16: 1, B16: '4000-XX', C16: '영업권 및 영업권손상차손', D16: '영업권의 손상차손 미인식', F16: -5000000, M16: 5000000,
    A37: '미수정 왜곡표시 합계',
    A93: '예시) 중요성 금액을 초과하는 왜곡표시는 …', ...extra,
  }) } as unknown as SheetData);
  const rules = [R({ code: '8100B', basis: '소규모감사기준', sinceFy: 2026, phrases: [{ kind: 'none', after: '', label: '왜곡표시 없음' }] })];
  const r = phraseCandidates([s('8100B(소규모)')], rules, { basis: '소규모감사기준', fy: 2026, firstYear: true });
  assert.deepEqual(r.map((c) => [c.ref, c.to]), [['B16', ''], ['C16', ''], ['D16', '해당사항 없음'], ['F16', ''], ['M16', ''], ['A93', '해당사항 없음(감사 중 식별된 왜곡표시 없음)']]);
  assert.equal(r.some((c) => c.warn), false);
  // 이어받은 판의 「8100A」도 제목이 집계표면 같게(명진 FY2026)
  assert.equal(phraseCandidates([s('8100A')], rules, { basis: '소규모감사기준', fy: 2026, firstYear: false }).length, 6);
  // 다른 줄에 값이 있으면 ⚠
  assert.ok(phraseCandidates([s('8100B(소규모)', { A17: 2, C17: '매출', F17: 1000 })], rules, { basis: '소규모감사기준', fy: 2026, firstYear: true }).every((c) => c.ref.startsWith('A9') || c.warn));
});
