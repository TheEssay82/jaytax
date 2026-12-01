import { test } from 'node:test';
import assert from 'node:assert/strict';
import { webPapersFor, savedFits } from './gwpWebPapers.ts';

const titles = (l: ReturnType<typeof webPapersFor>) => l.filter((w) => ['2301', '2520', '2530'].includes(w.code)).map((w) => `${w.code}:${w.bases?.includes('소규모감사기준') ? '소규모' : '일반'}`);

test('판이 없으면 조서 기준으로 고른다', () => {
  assert.deepEqual(titles(webPapersFor('소규모감사기준')), ['2301:소규모', '2520:소규모', '2530:소규모']);
  assert.deepEqual(titles(webPapersFor('일반기업회계기준')), ['2301:일반']);
});

test('소규모 회사가 일반 양식 시트를 쓰면 일반 조서로(태양빛·명진) — 숨긴 소규모 시트에 쓰지 않는다', () => {
  const sheets = [
    { name: '2301(소규모)', code: '2301', hidden: true }, { name: '2301', code: '2301', hidden: false, cells: 75 },
    { name: '2520(소규모)', code: '2520', hidden: true }, { name: '2520', code: '2520', hidden: false },
    { name: '2530(소규모)', code: '2530', hidden: false },
  ];
  assert.deepEqual(titles(webPapersFor('소규모감사기준', sheets)), ['2301:일반', '2530:소규모']);
});

test('일반 회사라도 소규모 시트가 보이면 소규모 조서', () => {
  assert.deepEqual(titles(webPapersFor('일반기업회계기준', [{ name: '2301(소규모)', code: '2301', hidden: false }])), ['2301:소규모']);
});

test('다른 양식 조서가 저장한 2301 값은 쓰지 않는다', () => {
  const [small] = webPapersFor('소규모감사기준').filter((w) => w.code === '2301');
  const [plain] = webPapersFor('일반기업회계기준').filter((w) => w.code === '2301');
  const smallData = { entity: [], accounts: [] }, plainData = { risks: [] };
  assert.equal(savedFits(small, smallData), true);
  assert.equal(savedFits(small, plainData), false);
  assert.equal(savedFits(plain, smallData), false);
  assert.equal(savedFits(plain, null), true);
});

test('2301 은 이름이 「2301」이어도 소규모 양식으로 갈아끼운 시트면 소규모 조서(명진·주원·휴식)', () => {
  assert.deepEqual(titles(webPapersFor('소규모감사기준', [{ name: '2301', code: '2301', hidden: false, cells: 991 }])), ['2301:소규모', '2520:소규모', '2530:소규모']);
  assert.deepEqual(titles(webPapersFor('소규모감사기준', [{ name: '2301', code: '2301', hidden: false, cells: 75 }])), ['2301:일반', '2520:소규모', '2530:소규모']);
});
