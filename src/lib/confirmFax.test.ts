import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { defaultFaxCover, fillFaxXml, faxReady, faxNumberOf, FAX_STEPS } from './confirmFax.ts';

const conf = { companyName: '인코어', fiscalYear: 2026, accountantName: '정우철' };
const item = { institution: '현대캐피탈', phone: '02-2181-7170', note: 'FAX 02-570-6887' };

test('FAX 표지 기본값 — 팩스번호는 비고에서, 회신주소·첨부서류는 인덕 양식 그대로', () => {
  const f = defaultFaxCover(conf, item, '2026-12-01');
  assert.equal(f.받는팩스, '02-570-6887');
  assert.equal(f.받는전화, '02-2181-7170');
  assert.equal(f.연도, '2026');
  assert.match(f.회신주소, /대하빌딩 6층 609호/);
  assert.equal(faxNumberOf('서면 · FAX 02-1234-5678'), '02-1234-5678');
});

test('FAX 표지 양식 — 자리표시가 다 채워지고 표본 회사·사람 이름이 남지 않는다', () => {
  const files = unzipSync(new Uint8Array(readFileSync('public/templates/confirm-fax-cover.docx')));
  const xml = strFromU8(files['word/document.xml']);
  const out = fillFaxXml(xml, { ...defaultFaxCover(conf, item, '2026-12-01'), 보내는사람: 'A&B <회계사>' });
  assert.doesNotMatch(out, /\{\{/);
  assert.match(out, /인코어에 대한 2026년 외부회계감사용/);
  assert.match(out, /A&amp;B &lt;회계사&gt;/);
  assert.doesNotMatch(out, /에스 씨 티|김준성/);
});

test('FAX 준비 — 7단계 다 체크해야 준비 끝', () => {
  assert.deepEqual(faxReady({}), { done: 0, total: 7, ready: false });
  const all = Object.fromEntries(FAX_STEPS.map((s) => [s.key, '2026-12-01']));
  assert.equal(faxReady(all).ready, true);
});
