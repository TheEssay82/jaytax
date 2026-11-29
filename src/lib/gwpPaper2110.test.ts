import { test } from 'node:test';
import assert from 'node:assert/strict';
import { borrow2110, type Paper2110 } from './gwpPaper2110.ts';

const L1 = '1.업무수행이사 및 다른 핵심 업무팀원의 역할을 수행할 팀원을 식별하여 감사팀을 구성한다.';
const L3 = '3. 감사팀, 그리고 감사팀에 소속되지 않은 감사인 측 전문가가 … 적격성과 및 역량을 갖추고 있는지 여부를 고려한다.';

test('다른 회사 2110 참고 문장 — 비어 있는 칸만, 일정은 가져오지 않음(태양빛 초도)', () => {
  const cur: Paper2110 = {
    team: [{ label: L1, performer: '', text: '', ref: '' }, { label: L3, performer: '', text: '이미 적음', ref: '' }],
    contractPerformer: '', scope: '', schedule: [{ label: '감사계획', value: '' }], sites: [], reportDue: '', copiesKo: '', copiesEn: '',
  };
  const other: Paper2110 = {
    team: [{ label: L1, performer: '정우철', text: '적격성 및 독립성을 갖춘 업무팀원을 구성하였음.', ref: '' }, { label: L3, performer: '', text: '감사팀은 모두 공인회계사', ref: '' }],
    contractPerformer: '정우철', scope: '일반', schedule: [{ label: '감사계획', value: '2026.4.29' }], sites: [], reportDue: '', copiesKo: '10', copiesEn: '',
  };
  const r = borrow2110(cur, other);
  assert.equal(r.data.team[0].text, '적격성 및 독립성을 갖춘 업무팀원을 구성하였음.');
  assert.equal(r.data.team[1].text, '이미 적음');               // 이미 적은 것은 그대로
  assert.equal(r.data.contractPerformer, '정우철');
  assert.equal(r.data.scope, '일반');
  assert.equal(r.data.copiesKo, '10');
  assert.equal(r.data.schedule[0].value, '');                  // 일정은 회사마다 달라 가져오지 않는다
  assert.equal(r.filled, 3);
});
