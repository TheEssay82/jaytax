import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, strToU8 } from 'fflate';
import { dateFormatCells } from './xlsxMark.ts';
import { indexRowResolver, headRefs } from './gwpRoll.ts';
import type { Catalog } from './gwpCatalog.ts';
import type { SheetData } from './xlsxRead.ts';

const styles = '<?xml version="1.0"?><styleSheet><numFmts count="1"><numFmt numFmtId="177" formatCode="yyyy&quot;년&quot;\ m&quot;월&quot;\ d&quot;일&quot;;@"/></numFmts>'
  + '<fonts count="1"><font/></fonts><fills count="1"><fill/></fills><borders count="1"><border/></borders>'
  + '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="177" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="center"/></xf></cellXfs></styleSheet>';
const sheet = '<worksheet><sheetData><row r="4"><c r="H4"><f>X</f><v>46356</v></c><c r="I4" s="1"><f>Y</f><v>46356</v></c></row></sheetData></worksheet>';

test('날짜 서식 — 일반 서식 칸은 yyyy-mm-dd, 이미 날짜 서식인 칸은 서식을 두고 셀에 맞춤만(「########」 방지)', () => {
  const files: Record<string, Uint8Array> = { 'xl/styles.xml': strToU8(styles), 's.xml': strToU8(sheet) };
  assert.equal(dateFormatCells(files, 's.xml', ['H4', 'I4']), 2);
  const st = strFromU8(files['xl/styles.xml']), sh = strFromU8(files['s.xml']);
  assert.match(st, /<numFmt numFmtId="178" formatCode="yyyy\-mm\-dd"\/>/);
  const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(st)![1].match(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g)!;
  const sOf = (ref: string) => Number(/\bs="(\d+)"/.exec(new RegExp(`<c [^>]*r="${ref}"[^>]*>`).exec(sh)![0])![1]);
  assert.match(xfs[sOf('H4')], /numFmtId="178"[\s\S]*shrinkToFit="1"/);
  assert.match(xfs[sOf('I4')], /numFmtId="177"[\s\S]*horizontal="center" shrinkToFit="1"/);
  assert.equal(dateFormatCells(files, 's.xml', ['H4', 'I4']), 0);     // 두 번째는 그대로
});

test('조서목록 줄 — 번호 그대로 먼저(2700A-2(감사계획단계)), 없으면 윗 조서', () => {
  const cat = { index: [{ code: '2700', row: 28 }, { code: '2700A-2(감사계획단계)', row: 31 }, { code: '2301', row: 21 }] } as unknown as Catalog;
  const rowFor = indexRowResolver(cat);
  assert.equal(rowFor('2700A-2(감사계획단계)'), 31);
  assert.equal(rowFor('2302'), 21);
});

test('머리 — 「재무제표일:」은 결산일 칸, 「작성일자」·「검토일자」는 일자 칸', () => {
  const s = { name: 'x', cells: new Map([['D5', { text: '재무제표일:' }], ['I4', { text: '작성일자' }], ['I5', { text: '검토일자' }]]) } as unknown as SheetData;
  const h = headRefs(s);
  assert.equal(h.closing, 'E5');
  assert.deepEqual(h.dates, ['J4', 'J5']);
});
