import { test } from 'node:test';
import assert from 'node:assert/strict';
import { borrowMarks, shapeKey } from './gwpBorrowMarks.ts';
import type { SheetData } from './xlsxRead.ts';

const sheet = (name: string, cells: Record<string, string>, hidden = false): SheetData =>
  ({ name, hidden, cells: new Map(Object.entries(cells).map(([k, t]) => [k, { text: t }])) } as unknown as SheetData);

test('같은 양식 문장 — 체크·괄호·덧붙인 글을 후보로', () => {
  const t = [sheet('1100(소규모)', {
    A12: '-결론 : 소규모기업에 해당함 [   ] / 소규모기업이 아님 [   ]',
    A16: '- 수임 검토시 1100A 작성 [    ]\n- 계속 검토시 1101A 작성 [    ]\n- 또는 별도 조서에서 검토함 [    ], 관련조서번호 (            )',
    A24: '2.제안된 감사 업무조건에서 범위에 제한을 가하고 있는가',
    A30: '국문( 10 부)',
  })];
  const s = [sheet('1100(소규모)', {
    A12: '-결론 : 소규모기업에 해당함 [ V ] / 소규모기업이 아님 [   ]',
    A16: '- 수임 검토시 1100A 작성 [    ]\n- 계속 검토시 1101A 작성 [ V ]\n- 또는 별도 조서에서 검토함 [ V ], 관련조서번호 ( ERP )',
    A24: '2.제안된 감사 업무조건에서 범위에 제한을 가하고 있는가\n-관련하여 파악한 특이사항 : 해당사항없음',
  })];
  const r = borrowMarks(t, s, { sourceEntity: '명진산업개발' });
  assert.deepEqual(r.map((c) => [c.ref, c.what.join('+'), c.warn ?? '']), [
    ['A12', '체크', ''], ['A16', '체크+괄호', '계속감사에 체크'], ['A24', '덧붙임', ''],
  ]);
});

test('이미 손댄 칸(체크·채운 괄호)은 건드리지 않고, 다른 회사 이름·금액은 표시한다', () => {
  const t = [sheet('2100(소규모)', {
    A11: '-상기 기재 : 조서번호 ( 2100A )', A13: '-또는 별도 조서 [ V ]',
    A15: '-상기파악한 내용의 기재 : 이 칸은 회사 개요를 적습니다',
  })];
  const s = [sheet('2100(소규모)', {
    A11: '-상기 기재 : 조서번호 ( 9999 )', A13: '-또는 별도 조서 [   ]',
    A15: '-상기파악한 내용의 기재 : 이 칸은 회사 개요를 적습니다 명진산업개발은 매출 12,345백만원',
  })];
  const r = borrowMarks(t, s, { sourceEntity: '명진산업개발(주)' });
  assert.equal(r.length, 1);
  assert.equal(r[0].ref, 'A15');
  assert.match(r[0].warn!, /명진산업개발\(주\) 이름/);
  assert.match(r[0].warn!, /금액/);
});

test('번호가 같아도 양식이 다르면(소규모↔일반) 짝짓지 않는다 · 숨긴 우리 시트는 건너뜀', () => {
  const t = [sheet('2511', { A9: '결론 [   ]' }), sheet('2520(소규모)', { A9: '결론 [   ]' }, true)];
  const s = [sheet('2511(소규모)', { A9: '결론 [ V ]' }), sheet('2520(소규모)', { A9: '결론 [ V ]' })];
  assert.equal(borrowMarks(t, s, { sourceEntity: 'X' }).length, 0);
  assert.equal(shapeKey('a [ V ] ( ERP )'), 'a[]()');
});
