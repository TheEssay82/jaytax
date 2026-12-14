// PEF·유한회사 표준 보고서 틀 — 이름·주소·금액 지우기(dsdTemplate)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { partyCandidates, sanitizeXml, sanitizeDsd, zeroAmounts, guessKind, repairTemplate, FIRM_AUDIT_CIK, PLACEHOLDER } from './dsdTemplate.ts';
import { borrowSource } from './dsdBorrow.ts';

const XML = `<?xml version="1.0" encoding="utf-8"?>
<DOCUMENT><DOCUMENT-HEADER><COMPANY-NAME AREGCIK="00330275">알파인기술투자주식회사</COMPANY-NAME></DOCUMENT-HEADER>
<SECTION-1><P>우리는 오큘러스제1호사모투자 합자회사(이하 “회사”)의 재무제표를 감사하였습니다.</P>
<TABLE><TR><TD>(도로명주소)</TD><TD>서울특별시 서초구 바우뫼로 215, 7층</TD></TR><TR><TD>(전   화)</TD><TD>02)2039-0029</TD></TR></TABLE></SECTION-1>
<SECTION-2><P>1. 일반사항</P><P>당사의 원본은 23,231,508,000원이며 ㈜에게 귀속되는 기준가격은 당기 1.94원입니다. 2022년 8월 24일 설립.</P>
<TABLE><TR><TD>사원명</TD><TD>출자약정금</TD><TD>약정금비율(%)</TD></TR>
<TR><TD>오큘러스에쿼티파트너스㈜</TD><TD>46,370,276</TD><TD>0.20</TD></TR>
<TR><TD>새마을금고중앙회</TD><TD>21,794,029,460</TD><TD>93.81</TD></TR>
<TR><TD>유가증권</TD><TD>(1,234)</TD><TD>2025</TD></TR>
<TR><TD>일수</TD><TD>365</TD><TD>제 4 기</TD></TR></TABLE></SECTION-2></DOCUMENT>`;

test('상대방 후보 — ㈜·금융기관 꼬리, 회계 용어·조사·회사 자신은 뺀다', () => {
  const c = partyCandidates(XML, ['오큘러스제1호사모투자', '알파인기술투자주식회사']);
  assert.deepEqual(c, ['오큘러스에쿼티파트너스㈜', '새마을금고중앙회']);
});

test('금액 0 — 자릿수 모양은 두고, 연도·작은 정수·기수는 둔다', () => {
  assert.equal(zeroAmounts('21,794,029,460'), '00,000,000,000');
  assert.equal(zeroAmounts('(1,234)'), '(0,000)');
  assert.equal(zeroAmounts('93.81'), '00.00');
  assert.equal(zeroAmounts('2025'), '2025');
  assert.equal(zeroAmounts('365'), '365');
  assert.equal(zeroAmounts('원본은 23,231,508,000원, 기준가격 1.94원, 비율 5.99%'), '원본은 00,000,000,000원, 기준가격 0.00원, 비율 0.00%');
});

test('지우기 — 회사 이름은 자리표로, 상대방은 A사·B사, 주소·전화는 ○○, 태그는 그대로', () => {
  const r = sanitizeXml(XML, { names: ['오큘러스제1호사모투자', '알파인기술투자주식회사'], parties: ['오큘러스에쿼티파트너스㈜', '새마을금고중앙회'] });
  assert.ok(!/오큘러스|알파인|새마을|바우뫼로|2039|23,231|46,370/.test(r.xml));
  assert.ok(r.xml.includes(`${PLACEHOLDER} 합자회사(이하`));
  assert.ok(r.xml.includes('<TD>A사</TD>') && r.xml.includes('<TD>B사</TD>'));
  assert.ok(r.xml.includes('2022년 8월 24일') && r.xml.includes('<TD>2025</TD>') && r.xml.includes('제 4 기'));
  assert.equal(r.xml.replace(/>[^<]*</g, '><'), XML.replace(/>[^<]*</g, '><'), '태그·속성은 한 글자도 안 바뀐다');
  assert.deepEqual(borrowSource(r.xml).names, [PLACEHOLDER], '쓸 때 「다른 회사 틀」이 자리표를 회사 이름으로 읽는다');
});

test('sanitizeDsd — meta.xml 의 회사 이름도 지운다 · 종류는 합자회사면 PEF', () => {
  const src = zipSync({ 'contents.xml': strToU8(XML), 'meta.xml': strToU8('<METAINFO><DOCUMENT-HEADER regcik="00330275" regname="알파인기술투자주식회사"/></METAINFO>') });
  const r = sanitizeDsd(src, { names: ['오큘러스제1호사모투자'], parties: [] });
  const f = unzipSync(r.bytes);
  assert.ok(strFromU8(f['meta.xml']).includes('regcik="" regname=""'), '비워 둔다 — 새 문서와 같은 모양');
  assert.ok(!strFromU8(f['contents.xml']).includes('오큘러스제1호'));
  assert.equal(guessKind('오큘러스제1호사모투자 합자회사'), 'PEF');
  assert.equal(guessKind('이니어스인프라하유한회사'), '유한회사');
});

// 편집기가 읽기 전용으로 연 일(NH이니어스현대 사전작성본, 2026-12-15) — 머리의 서식 버전·감사인 번호까지 0 이 됐다
const HEAD = '<?xml version="1.0" encoding="utf-8"?><DOCUMENT><DOCUMENT-HEADER><DOCUMENT-NAME ACODE="00760">감사보고서</DOCUMENT-NAME>'
  + '<FORMULA-VERSION ADATE="20221027">6.0</FORMULA-VERSION><COMPANY-NAME AREGCIK="00330275">알파인기술투자주식회사</COMPANY-NAME>'
  + `<SUMMARY><EXTRACTION ACODE="AUDIT_CIK" AFEATURE="BOTH">${FIRM_AUDIT_CIK}</EXTRACTION><EXTRACTION ACODE="CRP_RGS_NO" AFEATURE="BOTH">1101111815905</EXTRACTION></SUMMARY></DOCUMENT-HEADER>`
  + '<BODY><P>오큘러스제1호사모투자 합자회사(이하 "회사")의 자본은 23,231,508,000원</P></BODY></DOCUMENT>';

test('표준 틀 만들기 — 문서 머리의 숫자(서식 버전·감사인 번호)는 두고, 법인등록번호만 비운다', () => {
  const r = sanitizeXml(HEAD, { names: ['오큘러스제1호사모투자'], parties: [] });
  assert.match(r.xml, /<FORMULA-VERSION ADATE="20221027">6\.0</);
  assert.match(r.xml, new RegExp(`AUDIT_CIK" AFEATURE="BOTH">${FIRM_AUDIT_CIK}<`));
  assert.match(r.xml, /CRP_RGS_NO" AFEATURE="BOTH"><\/EXTRACTION>/);
  assert.match(r.xml, /○○○ 합자회사\(이하 "회사"\)의 자본은 00,000,000,000원/);
});

test('예전 틀 고치기 — 서식 버전 0.0·감사인 00000000·meta 자리표를 되살리고, ZIP 속성은 편집기 값으로', () => {
  const broken = HEAD.replace('>6.0<', '>0.0<').replace(`>${FIRM_AUDIT_CIK}<`, '>00000000<').replace('>1101111815905<', '>0000000000000<');
  const src = zipSync({ 'contents.xml': strToU8(broken), 'meta.xml': strToU8(`<METAINFO><DOCUMENT-HEADER regcik="00000000" regname="${PLACEHOLDER}"/></METAINFO>`) });
  const out = repairTemplate(src);
  const f = unzipSync(out);
  const x = strFromU8(f['contents.xml']);
  assert.match(x, /<FORMULA-VERSION ADATE="20221027">6\.0</);
  assert.match(x, new RegExp(`AUDIT_CIK" AFEATURE="BOTH">${FIRM_AUDIT_CIK}<`));
  assert.match(x, /CRP_RGS_NO" AFEATURE="BOTH"><\/EXTRACTION>/);
  assert.ok(strFromU8(f['meta.xml']).includes('regcik="" regname=""'));
  // 중앙 디렉터리의 외부 속성(오프셋 38) — 0x81B40020
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  let attrs = -1;
  for (let i = 0; i < out.length - 4; i += 1) if (dv.getUint32(i, true) === 0x02014b50) { attrs = dv.getUint32(i + 38, true); break; }
  assert.equal(attrs, 0x81B40020);
  // 고칠 것이 없으면 그대로
  const good = zipSync({ 'contents.xml': strToU8(HEAD), 'meta.xml': strToU8('<METAINFO/>') });
  assert.equal(repairTemplate(good), good);
});
