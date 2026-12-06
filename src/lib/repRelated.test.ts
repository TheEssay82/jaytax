import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRelated, listXml, tradeXml, tableXml, fillBox } from './repRelated';

// 더그림·알티스트 모양을 섞은 특수관계자 주석 — (1) 각주가 (2) 머리와 한 문단 덩이 · <당기>/<전기> 두 벌 · 「1) 전기」 표지판 · 표 안 단위 줄
const DSD = `<DOCUMENT>
<SECTION-2><TITLE>주석</TITLE>
<P>1. 회사의 개요</P><P>개요입니다.</P>
<P>2. 특수관계자 거래</P>
<P>(1) 보고기간말 현재 회사와 특수관계에 있는 주요 회사의 현황은 다음과 같습니다.</P>
<TABLE><TBODY>
<TR><TH>구  분</TH><TH>당기말</TH><TH>전기말</TH></TR>
<TR><TD>종속기업</TD><TD>The Grimm Japan</TD><TD>The Grimm Japan</TD></TR>
<TR><TD ROWSPAN="2">기타특수관계자</TD><TD>(주)제이스튜디오(*1)</TD><TD>(주)제이스튜디오(*1)</TD></TR>
<TR><TD>-</TD><TD>(주)옛회사</TD></TR>
</TBODY></TABLE>
<P>(*1) 상기 거래처는 특수관계자가 최대주주인 법인입니다.</P>
<P>(2) 보고기간 중 회사의 특수관계자와의 주요 거래는 다음과 같습니다.</P>
<TABLE><TBODY><TR><TD>&lt;당기&gt;</TD><TD>(단위: 천원)</TD></TR></TBODY></TABLE>
<TABLE><TBODY>
<TR><TH>구  분</TH><TH>특수관계자</TH><TH>매출</TH></TR>
<TR><TD>기타특수관계자</TD><TD>(주)제이스튜디오</TD><TD>231,851</TD></TR>
</TBODY></TABLE>
<TABLE><TBODY><TR><TD>&lt;전기&gt;</TD><TD>(단위: 천원)</TD></TR></TBODY></TABLE>
<TABLE><TBODY>
<TR><TH>구  분</TH><TH>특수관계자</TH><TH>매출</TH></TR>
<TR><TD>기타특수관계자</TD><TD>(주)제이스튜디오</TD><TD>833,649</TD></TR>
</TBODY></TABLE>
<P>(*) 전기 각주 — 빠져야 함</P>
<P>(3) 전기 중 자금거래 내역은 다음과 같습니다.</P>
<TABLE><TBODY><TR><TD>1) 전기</TD><TD>(단위: 천원)</TD></TR></TBODY></TABLE>
<TABLE><TBODY><TR><TH>명칭</TH><TH>대여</TH></TR><TR><TD>ALTIST USA</TD><TD>195,655</TD></TR></TBODY></TABLE>
<P>(4) 임직원 대여금은 다음과 같습니다.</P>
<TABLE><TBODY>
<TR><TD COLSPAN="3">(단위: 원)</TD></TR>
<TR><TH ROWSPAN="2">특수관계자</TH><TH COLSPAN="2">당기말</TH></TR>
<TR><TH>채권</TH><TH>채무</TH></TR>
<TR><TD>임직원</TD><TD>125,900</TD><TD>-</TD></TR>
</TBODY></TABLE>
<P>(5) 당기말 현재 회사가 특수관계자로부터 제공받은 지급보증은 없습니다.</P>
<P>3. 우발부채</P><P>없습니다.</P>
</SECTION-2>
</DOCUMENT>`;

test('특수관계자 주석 읽기 — 목록은 당기말 열, 거래 명세는 (2)부터 전기 두 벌만 빼고', () => {
  const r = readRelated(DSD)!;
  assert.equal(r.note, '2. 특수관계자 거래');
  assert.deepEqual(r.list.rows, [['종속기업', 'The Grimm Japan'], ['기타특수관계자', '(주)제이스튜디오(*1)']]);   // 당기말 「-」 줄은 뺌
  assert.deepEqual(r.list.paras, ['(*1) 상기 거래처는 특수관계자가 최대주주인 법인입니다.']);
  const sum = r.trade.map((t) => (t.kind === 'p' ? t.text.slice(0, 3) : `t:${t.unit}:${t.rows[t.rows.length - 1].map((c) => c.text).join('|')}`));
  assert.deepEqual(sum, [
    '(2)', 't:천원:기타특수관계자|(주)제이스튜디오|231,851',
    '(3)',                                              // 「1) 전기」 표는 빠진다
    '(4)', 't:원:임직원|125,900|-',                      // 표 안 단위 줄은 단위로
    '(5)',
  ]);
  assert.equal(readRelated('<DOCUMENT><SECTION-2><TITLE>주석</TITLE><P>1. 회사의 개요</P><P>x</P></SECTION-2></DOCUMENT>'), null);
});

const cells = (x: string) => [...x.matchAll(/<w:tr>([\s\S]*?)<\/w:tr>/g)].map((r) => [...r[1].matchAll(/<w:tc>([\s\S]*?)<\/w:tc>/g)].map((c) => (/<w:vMerge\/>/.test(c[1]) ? '^' : '') + [...c[1].matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((t) => t[1]).join('')));

test('Word 로 — 병합 칸은 gridSpan·vMerge, 상자 안에, 단위가 바뀔 때만 단위 줄', () => {
  const r = readRelated(DSD)!;
  const t = r.trade.find((x) => x.kind === 't' && x.unit === '원')!;
  assert.ok(t.kind === 't');
  const x = tableXml(t.rows, '<w:rPr/>');
  assert.deepEqual(cells(x), [['특수관계자', '당기말'], ['^', '채권', '채무'], ['임직원', '125,900', '-']]);
  assert.match(x, /<w:gridSpan w:val="2"\/>/);
  assert.match(x, /<w:vMerge w:val="restart"\/>/);
  const tr = tradeXml(r, '<w:rPr/>', '천원');
  assert.equal((tr.match(/\(단위: /g) ?? []).length, 1);       // 천원은 머리에 있으니 「원」 한 번만
  assert.match(listXml(r, '<w:rPr/>'), /구 분[\s\S]*The Grimm Japan[\s\S]*최대주주/);
  assert.equal(fillBox('<w:tbl><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>', '<w:p>A</w:p>'), '<w:tbl><w:tr><w:tc><w:p/><w:p>A</w:p><w:p/></w:tc></w:tr></w:tbl>');
});
