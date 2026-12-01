import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lobbySections, freezeRefs, simpleRef, refsAny } from './gwpLobby.ts';

test('섹션 — 번호로 나누고, 번호 없는 시트는 앞 조서를 따른다(앞머리는 1000)', () => {
  const s = lobbySections(['감사조서철 작성 및 보존', '조서표지(공통사항)', '조서목록', '1100(소규모)', '1200', '2100A', '2700A-3(소규모)',
    '참고_중요성 벤치마크 사례 2700', '3100(소규모)', '특수관계자검토25', '3800', '8100', '8400', '8900']);
  assert.equal(s.get('감사조서철 작성 및 보존'), '1000');
  assert.equal(s.get('조서목록'), '1000');
  assert.equal(s.get('참고_중요성 벤치마크 사례 2700'), '2000');
  assert.equal(s.get('특수관계자검토25'), '3000');
  assert.equal(s.get('3800'), '3000');
  assert.equal(s.get('8900'), '8000');
});

test('단순 참조 꼴 — 시트!칸 · \'따옴표 시트\'!칸 · IF(x="","",x)', () => {
  assert.deepEqual(simpleRef("'조서표지(공통사항)'!B14"), { sheet: '조서표지(공통사항)', ref: 'B14' });
  assert.deepEqual(simpleRef('IF(조서목록!D37="","",조서목록!D37)'), { sheet: '조서목록', ref: 'D37' });
  assert.deepEqual(simpleRef('IF(조서목록!D37=&quot;&quot;,&quot;&quot;,조서목록!D37)'), { sheet: '조서목록', ref: 'D37' });
  assert.equal(simpleRef('SUM(A1:A3)'), null);
  assert.equal(refsAny("IF(조서목록!D5=\"\",1)", ['조서목록']), true);
  assert.equal(refsAny('VLOOKUP(A1,조서목록2!A:B,2)', ['조서목록']), false);
});

test('굳히기 — 나간 시트를 보던 수식만 값으로, 공유 수식 자식까지, 안쪽 수식은 그대로', () => {
  const xml = '<sheetData><row r="4">'
    + '<c r="B4" s="1"><f>\'조서표지(공통사항)\'!B14</f></c>'
    + '<c r="C4" s="1" t="str"><f>IF(조서목록!D5="","",조서목록!D5)</f><v>정우철</v></c>'
    + '<c r="D4"><f t="shared" ref="D4:D5" si="0">조서목록!E5</f><v>46000</v></c>'
    + '<c r="D5"><f t="shared" si="0"/><v>46001</v></c>'
    + '<c r="E4"><f>D4+1</f><v>46001</v></c>'
    + '</row></sheetData>';
  const look = (sh: string, ref: string) => (sh === '조서표지(공통사항)' && ref === 'B14' ? { text: '주식회사 태양빛' } : null);
  const r = freezeRefs(xml, ['조서표지(공통사항)', '조서목록'], look);
  assert.equal(r.frozen, 4);
  assert.match(r.xml, /<c r="B4" s="1" t="inlineStr"><is><t xml:space="preserve">주식회사 태양빛<\/t><\/is><\/c>/);
  assert.match(r.xml, /<c r="C4" s="1" t="inlineStr"><is><t xml:space="preserve">정우철<\/t><\/is><\/c>/);
  assert.match(r.xml, /<c r="D4"><v>46000<\/v><\/c><c r="D5"><v>46001<\/v><\/c>/);
  assert.match(r.xml, /<c r="E4"><f>D4\+1<\/f>/);
});
