// DSD(zip) 왕복 — 한글 이름 그림이 든 DSD 를 다시 묶어도 **항목 이름 바이트·플래그가 원본 그대로**인지.
// 2026-12-22 넵튠 FY2025 별도: 이름이 CP949(UTF-8 플래그 없음)인 그림 3개가 Latin-1 로 읽혀
// UTF-8 로 다시 적히는 바람에 DART 편집기가 「문서를 열 수 없습니다 (0x0078)」.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strToU8, strFromU8, zipSync } from 'fflate';
import { buildDsd } from './dsdWrite.ts';
import { sanitizeDsd, repairTemplate } from './dsdTemplate.ts';

const hex = (s: string) => Uint8Array.from(s.match(/../g)!.map((h) => parseInt(h, 16)));
/** 운영실태보고서.jpg · 붙임 - 황령 등.jpg (CP949) */
const NAME_A = hex('bfeebfb5bdc7c5c2bab8b0edbcad2e6a7067');
const NAME_B = hex('bad9c0d3202d20c8b2b7c920b5ee2e6a7067');

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** 편집기가 저장한 모양을 흉내 낸 zip — 무압축, 이름은 주는 바이트 그대로, 플래그 0. */
function rawZip(entries: { name: Uint8Array; data: Uint8Array }[]): Uint8Array {
  const locals: Uint8Array[] = [];
  const cds: Uint8Array[] = [];
  let off = 0;
  for (const e of entries) {
    const crc = crc32(e.data);
    const lh = new Uint8Array(30 + e.name.length);
    const lv = new DataView(lh.buffer);
    lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0, true); lv.setUint16(8, 0, true);
    lv.setUint16(10, 0x6000, true); lv.setUint16(12, 0x5996, true);
    lv.setUint32(14, crc, true); lv.setUint32(18, e.data.length, true); lv.setUint32(22, e.data.length, true);
    lv.setUint16(26, e.name.length, true); lh.set(e.name, 30);
    const cd = new Uint8Array(46 + e.name.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0, true); cv.setUint16(10, 0, true);
    cv.setUint16(12, 0x6000, true); cv.setUint16(14, 0x5996, true);
    cv.setUint32(16, crc, true); cv.setUint32(20, e.data.length, true); cv.setUint32(24, e.data.length, true);
    cv.setUint16(28, e.name.length, true); cv.setUint32(38, 0x81b40020, true); cv.setUint32(42, off, true);
    cd.set(e.name, 46);
    locals.push(lh, e.data); cds.push(cd);
    off += lh.length + e.data.length;
  }
  const cdLen = cds.reduce((s, c) => s + c.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdLen, true); ev.setUint32(16, off, true);
  const out = new Uint8Array(off + cdLen + 22);
  let p = 0;
  for (const part of [...locals, ...cds, eocd]) { out.set(part, p); p += part.length; }
  return out;
}

/** 중앙 디렉터리의 항목 — 이름 바이트와 플래그, 속성. */
function entries(zip: Uint8Array): { name: string; flag: number; attrs: number }[] {
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = -1;
  for (let i = zip.length - 22; i >= 0; i -= 1) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  let p = dv.getUint32(eocd + 16, true);
  const n = dv.getUint16(eocd + 10, true);
  const out = [];
  for (let k = 0; k < n; k += 1) {
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    out.push({
      name: Buffer.from(zip.subarray(p + 46, p + 46 + nl)).toString('hex'),
      flag: dv.getUint16(p + 8, true),
      attrs: dv.getUint32(p + 38, true),
    });
    p += 46 + nl + el + cl;
  }
  return out;
}

const XML = '<DOCUMENT><DOCUMENT-NAME ACODE="00760">감사보고서</DOCUMENT-NAME><BODY><IMG filename="운영실태보고서.jpg"/></BODY></DOCUMENT>';
const META = '<METAINFO><DOCUMENT-HEADER regcik="00330275" regname="넵튠"/><FILE-INFO size="669983"/></METAINFO>';
const JPG_A = Uint8Array.from({ length: 300 }, (_, i) => (i * 7) & 0xff);
const JPG_B = Uint8Array.from({ length: 200 }, (_, i) => (i * 13) & 0xff);

function sample() {
  return rawZip([
    { name: strToU8('contents.xml'), data: strToU8(XML) },
    { name: strToU8('meta.xml'), data: strToU8(META) },
    { name: NAME_A, data: JPG_A },
    { name: NAME_B, data: JPG_B },
  ]);
}

test('④ buildDsd — 한글(CP949) 이름 그림의 이름 바이트·플래그가 원본 그대로', () => {
  const src = sample();
  const out = buildDsd(src, XML.replace('감사보고서', '감사보고서 '));
  assert.deepEqual(entries(out), entries(src));
  // 본문은 바뀌고, 그림은 바이트 그대로 남는다
  const f = unzipSync(out);
  assert.match(strFromU8(f['contents.xml']), /감사보고서 </);
  const pics = Object.entries(f).filter(([k]) => k !== 'contents.xml' && k !== 'meta.xml').map(([, v]) => v);
  assert.deepEqual(pics, [JPG_A, JPG_B]);
});

test('④ buildDsd — 본문이 같으면 바이트까지 원본과 같다', () => {
  const src = sample();
  assert.deepEqual(buildDsd(src, XML), src);
});

test('fflate 가 만든(UTF-8 플래그 켠) 이름도 그대로 남는다', () => {
  const src = zipSync({ 'contents.xml': strToU8(XML), '붙임.jpg': JPG_A });
  const out = buildDsd(src, XML + ' ');
  assert.deepEqual(entries(out).map((e) => [e.name, e.flag & 0x800]), entries(src).map((e) => [e.name, e.flag & 0x800]));
  assert.deepEqual(unzipSync(out)['붙임.jpg'], JPG_A);
});

test('표준 틀 만들기(sanitizeDsd)도 그림 이름을 깨지 않는다', () => {
  const src = sample();
  const r = sanitizeDsd(src, { names: ['넵튠'], parties: [] });
  const names = entries(r.bytes).map((e) => [e.name, e.flag]);
  assert.deepEqual(names, entries(src).map((e) => [e.name, e.flag]));
  assert.match(strFromU8(unzipSync(r.bytes)['meta.xml']), /regname=""/);
});

test('틀 되살리기(repairTemplate)도 그림 이름을 깨지 않는다', () => {
  const broken = XML.replace('<BODY>', '<FORMULA-VERSION ADATE="20221027">0.0</FORMULA-VERSION><BODY>');
  const src = rawZip([
    { name: strToU8('contents.xml'), data: strToU8(broken) },
    { name: strToU8('meta.xml'), data: strToU8(META) },
    { name: NAME_A, data: JPG_A },
  ]);
  const out = repairTemplate(src);
  assert.notDeepEqual(out, src);
  assert.deepEqual(entries(out).map((e) => [e.name, e.flag]), entries(src).map((e) => [e.name, e.flag]));
  assert.match(strFromU8(unzipSync(out)['contents.xml']), />6\.0</);
});
