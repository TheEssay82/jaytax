import { test } from 'node:test';
import assert from 'node:assert/strict';
import { strFromU8, strToU8, zipSync, unzipSync } from 'fflate';
import { readStamp, stampBook, versionedName, staleWarning, STAMP_NAME } from './gwpStamp.ts';

const CT = '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>';
const RELS = '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="x/officeDocument" Target="xl/workbook.xml"/></Relationships>';
const book = (extra: Record<string, string> = {}) => zipSync({
  '[Content_Types].xml': strToU8(CT), '_rels/.rels': strToU8(RELS), 'xl/workbook.xml': strToU8('<workbook/>'),
  ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, strToU8(v)])),
});

test('도장이 없으면 null, 찍으면 읽힌다(custom.xml·Content_Types·rels 함께)', () => {
    const b = book();
    assert.equal(readStamp(b), null);
    const s = stampBook(b, { engagementId: 'e-1', version: 4 });
    assert.deepEqual(readStamp(s), { engagementId: 'e-1', version: 4 });
    const f = unzipSync(s);
    assert.ok(String(strFromU8(f['[Content_Types].xml'])).includes('/docProps/custom.xml'));
    assert.ok(String(strFromU8(f['_rels/.rels'])).includes('Id="rId2"'));
  });

test('다시 찍으면 바꾸고 겹치지 않는다', () => {
    const s = stampBook(stampBook(book(), { engagementId: 'e-1', version: 4 }), { engagementId: 'e-1', version: 5 });
    assert.equal(readStamp(s)?.version, 5);
    const f = unzipSync(s);
    assert.equal(strFromU8(f['docProps/custom.xml']).split(STAMP_NAME).length, 2);
    assert.equal(strFromU8(f['[Content_Types].xml']).split('/docProps/custom.xml').length, 2);
  });

test('회사가 둔 사용자 지정 속성은 남기고 pid 를 이어 쓴다', () => {
    const own = '<?xml version="1.0"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="부서"><vt:lpwstr>감사</vt:lpwstr></property></Properties>';
    const s = stampBook(book({ 'docProps/custom.xml': own }), { engagementId: 'e-1', version: 2 });
    const x = strFromU8(unzipSync(s)['docProps/custom.xml']);
    assert.ok(String(x).includes('name="부서"'));
    assert.ok(String(x).includes('pid="3" name="JAYTAX_GWP"'));
  });

test('파일 이름에 판 번호', () => {
    assert.equal(versionedName('일반조서_명진_FY2026_1차확정.xlsx', 5), '일반조서_명진_FY2026_1차확정_v5.xlsx');
    assert.equal(versionedName('a_v3.xlsx', 4), 'a_v4.xlsx');
  });

test('옛 판에서 받은 파일이면 경고, 지금 판이거나 도장 없으면 조용히', () => {
    const books = [{ version: 6, memo: '계획단계 맞추기', kind: '작업중' }, { version: 5, memo: null, kind: '작업중' }, { version: 4, memo: null, kind: '작업중' }];
    const w = staleWarning({ engagementId: 'e', version: 4 }, 'e', { version: 6 }, books);
    assert.ok(String(w).includes('v4에서 내려받은'));
    assert.ok(String(w).includes('v6 작업중 — 계획단계 맞추기'));
    assert.equal(staleWarning({ engagementId: 'e', version: 6 }, 'e', { version: 6 }, books), null);
    assert.equal(staleWarning(null, 'e', { version: 6 }, books), null);
    assert.ok(String(staleWarning({ engagementId: 'x', version: 9 }, 'e', { version: 6 }, books)).includes('다른 작업 건'));
  });
