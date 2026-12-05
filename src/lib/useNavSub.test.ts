import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hrefWithSub } from './useNavSub.ts';

test('hrefWithSub — 화면 안 위치만 갈아 끼우고 ?tab= 은 그대로', () => {
  assert.equal(hrefWithSub('https://x.kr/?tab=gwp', 'gwp', 'abc.s1'), '/?tab=gwp&gwp=abc.s1');
  assert.equal(hrefWithSub('https://x.kr/?tab=gwp&gwp=abc.s1', 'gwp', null), '/?tab=gwp');
  assert.equal(hrefWithSub('https://x.kr/?tab=gwp&gwp=a.s1#h', 'gwp', 'b.s2'), '/?tab=gwp&gwp=b.s2#h');
});
