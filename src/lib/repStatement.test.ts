import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseStatement, buildStatement, matchPrior, leadGuides, topLevel, textOf, type StFills } from './repStatement.ts';

// 8300A 모양을 줄인 양식 — 색은 실물 그대로(검정 = 색 없음, 파랑 0000FF, 하늘 00B0F0), 숫자가 run 으로 쪼개진 것도 실물처럼
const R = (t: string, c?: string) => `<w:r><w:rPr>${c ? `<w:color w:val="${c}"/>` : ''}</w:rPr><w:t xml:space="preserve">${t}</w:t></w:r>`;
const P = (...runs: string[]) => `<w:p><w:pPr><w:ind w:left="200"/></w:pPr>${runs.join('')}</w:p>`;
const B = '0000FF'; const SKY = '00B0F0';
const BODY = [
  P(R('서 면 진 술 서')),
  P(R('(이 양식은 정형화된 것이 아니며 파란색부분은 회사의 상황에 맞게 반드시 수정 필요,', B)),
  P(R('201X년XX월XX일', B)),
  P(R('YY '), R('(회계법인ㆍ감사반) 귀중', B)),
  P(R('이 진술서는 '), R('주식회사 ABC (이하 “당사”)의 ', B), R('20'), R('X'), R('X년 XX월 XX일 및 20XX년 XX월 XX일로 종료된 보고기간의 재무제표가')),
  P(R('우리는 다음과 같은 사항을 확인합니다. '), R('[관련사항이 있으면 다음 문구도 추가한다: 또한 우리는 질문을 수행하였습니다.]', B)),
  P(R('')),
  P(R('재무제표')),
  P(R('1. 우리는 '), R('201X년 XX월 XX일자', B), R('(감사계약일)', B), R(' 감사업무의 조건에서 정해진 바와 같이 재무제표를 작성할 책임을 이행하였습니다.')),
  P(R('2. 우리는 감사인에게 다음 사항을 제공하였습니다.')),
  P(R('● 모든 정보에 대한 접근 (의사록 목록 - 별첨5) (*1)')),
  P(R('')),
  P(R('기타 감사인이 적절하다고 고려하는 사항들', B)),
  P(R('3. 우리는 영업활동이 이루어지는 주된 경제 환경을 고려하여 기능통화를 [한국원화]로 결정하였습니다.', B)),
  P(R('4', B), R('. 우리는 제품생산라인을 중단할 계획이나 재고자산이 과잉 또는 진부화될 수 있는 계획이 없습니다.', B)),
  P(R('5', B), R('. ', B), R('(유형자산에 대해 재평가모형 적용할 경우 기재)', B), R(' ', B), R('우리는 재무제표 주석X에서 설명하고 있는 재평가모형 적용시 ○○○에서 평가한 자료를 기초로 하였습니다.', B)),
  P(R('또한, 우리는 동 평가방법에 사용된 주요한 유의적 가정은 합리적입니다.', B)),
  P(R('(비상장주식 등 특정항목에 대하여 공정가치를 적용하지 않은 경우 기재) 다만, 원가로 평가하였습니다.', B)),
  P(R('6', B), R('. (지분법 회계처리시 감사 또는 검토받지 않은 재무제표를 활용하는 경우 기재) 우리가 지분법 회계처리시 적용한 (피투자회사명 기재)의 재무제표는 관련 회계처리기준에 따라 적정하게 작성된 재무제표며 향후 외부감사인의 감사를 받은 재무제표와 중요한 차이가 없을 것을 확인합니다.', B)),
  P(R('7', SKY), R('. (회사가 주권상장법인인 경우 기재) 당사가 법규에 따라 사업보고서를 발행합니다.', SKY)),
  P(R('• 감사의 감사보고서', SKY)),
  P(R('')),
  P(R('상기 사항은 우리가 적정하게 작성하고 진술함을 확인합니다.')),
  P(R('별 첨 : 1. 타인을 위하여 제공한 담보제공 및 채무보증내용명세서')),
  P(R('2. 미수정 왜곡표시 내역서')),
  P(R('회 사 명')),
  P(R('(*1) 다음 항목을 포함할 수 있다.', B)),
  P(R('▷ 결산 또는 가결산 자료', B)),
  P(R('<w:br w:type="page"/>')),
  P(R('(별첨1)')),
  P(R('년 월 일 현재(재무제표일)')),
  P(R('회사명：')),
  '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>담보권자</w:t></w:r></w:p></w:tc></w:tr></w:tbl>',
  P(R('(주) 1. 타인을 위한 담보 및 보증 제공')),
  P(R('(별첨2)')),
  P(R('미수정 왜곡표시 내역서')),
  P(R('회사명：')),
  '<w:sectPr><w:pgSz w:w="11906"/></w:sectPr>',
].join('');
const XML = `<?xml version="1.0"?><w:document><w:body>${BODY}</w:body></w:document>`;
const texts = (xml: string) => topLevel(xml.slice(xml.indexOf('<w:body>') + 8, xml.lastIndexOf('</w:body>'))).map((e) => textOf(e.xml)).filter((t) => t.trim());
const FILLS: StFills = { company: '주식회사 더그림엔터테인먼트', firm: '인덕회계법인', fyEnd: '2026-12-31', priorEnd: '2025-12-31', letterDate: '2027-03-04', contractDate: '2027-02-09', currency: '한국원화' };

test('양식 읽기 — 검정은 늘, 파랑은 고를 수 있게, 「(…기재)」 는 조건부, 딸린 안내 문단은 따로', () => {
  const b = parseStatement(XML);
  assert.deepEqual(b.items.map((i) => [i.no, i.fixed, !!i.guide, i.sky]), [
    [1, true, false, false], [2, true, false, false], [3, false, false, false], [4, false, false, false],
    [5, false, true, false], [6, false, true, false], [7, false, true, true],
  ]);
  assert.equal(b.items[1].els.length, 2);                 // ● 줄은 2번에 딸림
  assert.equal(b.items[4].els.length, 3);                 // 「또한,」 · 「(비상장…기재) 다만」
  assert.equal(b.items[4].subs.length, 1);
  assert.deepEqual(b.attach.map((a) => a.n), [1, 2]);
  assert.equal(leadGuides('(a 기재) (b 기재)본문')?.len, 13);
  // 본문 첫머리가 같은 두 항목(실물 39·40번)도 key 가 겹치지 않는다
  const twin = XML.replace('<w:p><w:pPr><w:ind w:left="200"/></w:pPr><w:r><w:rPr></w:rPr><w:t xml:space="preserve">상기 사항은',
    `${P(R('8. (과반수를 소유하나 포함하지 않은 경우 기재) 우리는 (피투자회사명 기재)에 대해 과반수의 의결권을 소유하고 있으나', B))}${P(R('9. (과반수를 소유하나 포함하지 않은 경우 기재) 우리는 (피투자회사명 기재)에 대해 과반수의 의결권을 소유하고 있으나', B))}<w:p><w:pPr><w:ind w:left="200"/></w:pPr><w:r><w:rPr></w:rPr><w:t xml:space="preserve">상기 사항은`);
  const keys = parseStatement(twin).items.map((i) => i.key);
  assert.equal(keys.length, 9);
  assert.equal(new Set(keys).size, 9);
  assert.equal(leadGuides('(주석에 기록된) 본문'), null);
});

test('만들기 — 값 채우기 · 고른 것만 · 번호 다시 · 안내 지우기 · 별첨 해당없음 · 완성본은 검정', () => {
  const b = parseStatement(XML);
  const k = (no: number) => b.items.find((i) => i.no === no)!.key;
  const r = buildStatement(b, {
    fills: FILLS, picks: { [k(4)]: false, [k(6)]: true }, attach: { 1: false },
    extras: ['우리는 제양설비(수정우)유한회사에 대하여 중요한 영향력을 행사할 수 없습니다.'], final: true,
  });
  const t = texts(r.xml);
  assert.ok(!t.some((x) => /이 양식은|\(\*1\)|▷|담보권자|\(별첨1\)/.test(x)), '안내·각주·해당없음 별첨은 빠진다');
  assert.equal(t[1], '2027년 3월 4일');
  assert.equal(t[2], '인덕회계법인 귀중');
  assert.equal(t[3], '이 진술서는 주식회사 더그림엔터테인먼트 (이하 “당사”)의 2026년 12월 31일 및 2025년 12월 31일로 종료된 보고기간의 재무제표가');
  assert.equal(t[4], '우리는 다음과 같은 사항을 확인합니다.');
  assert.match(t[6], /^1\. 우리는 2027년 2월 9일자 감사업무의/);
  assert.equal(t[8], '● 모든 정보에 대한 접근 (의사록 목록 - 별첨5)');
  assert.equal(t[10], '3. 우리는 영업활동이 이루어지는 주된 경제 환경을 고려하여 기능통화를 한국원화로 결정하였습니다.');
  assert.match(t[11], /^4\. 우리가 지분법 회계처리시 적용한/);           // 4번(재고) 뺌 · 5번(조건부) 기본 뺌 → 6번이 4번으로, 안내 괄호 지움
  assert.match(t[12], /^5\. 우리는 제양설비/);                           // 덧붙인 문장이 이어서
  assert.equal(t[13], '상기 사항은 우리가 적정하게 작성하고 진술함을 확인합니다.');
  assert.equal(t[14], '별 첨 : 1. 타인을 위하여 제공한 담보제공 및 채무보증내용명세서 : 해당사항 없음');
  assert.ok(t.includes('2026년 12월 31일 현재') === false && t.includes('회사명：주식회사 더그림엔터테인먼트'));
  assert.equal(r.count, 5);
  assert.ok(!/w:val="0000FF"|w:val="00B0F0"/.test(r.xml), '완성본은 색 글씨 없음');
  assert.match(r.checks.join('\n'), /4번 채울 곳 \(피투자회사명 기재\)/);
  assert.ok(r.xml.includes('<w:sectPr>'), '쪽 설정은 남는다');
});

test('본문이 가리키는 별첨 — 해당사항 없음이면 그 문장·괄호를 빼고, 따로 파일이면 둔다', () => {
  const cite = XML.replace('로 결정하였습니다.', '로 결정하였습니다. 미수정된 왜곡표시의 목록은 별첨2에 첨부되었습니다.');
  const b = parseStatement(cite);
  const t3 = (attach: Record<number, boolean | 'file'>) => {
    const r = buildStatement(b, { fills: FILLS, picks: {}, attach, extras: [], final: true });
    const t = texts(r.xml);
    return { item: t.find((x) => /기능통화/.test(x))!, access: t.find((x) => /모든 정보에 대한 접근/.test(x))!, checks: r.checks.join('\n') };
  };
  const none = t3({ 2: false, 5: false });
  assert.equal(none.item, '3. 우리는 영업활동이 이루어지는 주된 경제 환경을 고려하여 기능통화를 한국원화로 결정하였습니다.');
  assert.equal(none.access, '● 모든 정보에 대한 접근');
  assert.match(none.checks, /가리키던 말 2곳을 고쳤습니다/);
  // 미수정 없음 — 5번 문장도 「없습니다」
  const mis = XML.replace('로 결정하였습니다.', '로 결정하였습니다. 미수정왜곡표시는 개별적으로나 집합적으로 재무제표에 그 영향이 중요하지 않습니다. 미수정된 왜곡표시의 목록은 별첨2에 첨부되었습니다.');
  const tm = (attach: Record<number, boolean | 'file'>) => texts(buildStatement(parseStatement(mis), { fills: FILLS, picks: {}, attach, extras: [], final: true }).xml).find((x) => /기능통화/.test(x))!;
  assert.ok(tm({ 2: false }).endsWith('결정하였습니다. 미수정왜곡표시는 없습니다.'));
  assert.ok(tm({}).endsWith('그 영향이 중요하지 않습니다. 미수정된 왜곡표시의 목록은 별첨2에 첨부되었습니다.'));
  // 「별첨1과 2」 — 하나만 남으면 그것만, 둘 다 없으면 괄호째 · 「…의 항목을 제외하고는」 은 그 말만
  const two = XML.replace('로 결정하였습니다.', '로 결정하였습니다. 재무제표에 대해 별첨1과 2의 항목을 제외하고는 담보로 제공된 자산이 없습니다.').replace('● 모든 정보에 대한 접근 (의사록 목록 - 별첨5) (*1)', '● 지급보증(별첨1과 2로 첨부)');
  const b2 = parseStatement(two);
  const tx = (attach: Record<number, boolean | 'file'>) => texts(buildStatement(b2, { fills: FILLS, picks: {}, attach, extras: [], final: true }).xml);
  const one = tx({ 2: false });
  assert.ok(one.includes('● 지급보증(별첨1로 첨부)'));
  assert.ok(one.some((x) => x.endsWith('재무제표에 대해 별첨1의 항목을 제외하고는 담보로 제공된 자산이 없습니다.')));
  const zero = tx({ 1: false, 2: false });
  assert.ok(zero.includes('● 지급보증'));
  assert.ok(zero.some((x) => x.endsWith('결정하였습니다. 재무제표에 대해 담보로 제공된 자산이 없습니다.')));
  const file = t3({ 2: 'file', 5: 'file' });
  assert.match(file.item, /목록은 별첨2에 첨부되었습니다\.$/);
  assert.equal(file.access, '● 모든 정보에 대한 접근 (의사록 목록 - 별첨5)');
});

test('별첨 따로 파일 — 쪽은 빼고 목록 줄에 「별도 파일 첨부」', () => {
  const b = parseStatement(XML);
  const t = texts(buildStatement(b, { fills: FILLS, picks: {}, attach: { 1: 'file' }, extras: [], final: true }).xml);
  assert.ok(!t.some((x) => /\(별첨1\)|담보권자/.test(x)), '별첨1 쪽은 빠진다');
  assert.ok(t.includes('별 첨 : 1. 타인을 위하여 제공한 담보제공 및 채무보증내용명세서 : 별도 파일 첨부'));
});

test('초안 — 날짜를 모르면 빈칸·알림, 색은 그대로, 조건부 딸린 문단 넣기', () => {
  const b = parseStatement(XML);
  const it5 = b.items.find((i) => i.no === 5)!;
  const r = buildStatement(b, { fills: { ...FILLS, letterDate: null, contractDate: null }, picks: { [it5.key]: true, [it5.subs[0].key]: true }, attach: {}, extras: [], final: false, questionLine: true });
  const t = texts(r.xml);
  assert.match(t[1], /^\s+년\s+월\s+일$/);
  assert.equal(t[4], '우리는 다음과 같은 사항을 확인합니다. 또한 우리는 질문을 수행하였습니다.');
  assert.ok(t.some((x) => /^5\. 우리는 재무제표 주석X에서/.test(x)));
  assert.ok(t.includes('다만, 원가로 평가하였습니다.'));
  assert.ok(/w:val="0000FF"/.test(r.xml));
  assert.equal(r.checks.filter((c) => /비어 있습니다/.test(c)).length, 2);
});

test('작년 맞대기 — 지분법 문장은 조건부 항목과 닮고, 휴면 피투자회사 문장은 작년에만', () => {
  const b = parseStatement(XML);
  const m = matchPrior(b.items, [
    '우리가 연결 또는 지분법 회계처리시 적용한 ALTIST USA INC의 재무제표는 관련 회계처리기준에 따라 적정하게 작성된 재무제표며, 동 재무제표는 향후 외부감사인의 감사 또는 검토를 받은 재무제표와 중요한 차이가 발생하지 않을 것을 확인합니다.',
    '우리는 제양설비(수정우)유한회사에 대하여 중요한 영향력을 행사할 수 없으며, 피투자회사는 영업을 하지 않는 사실상의 휴면회사임을 확인합니다.',
  ]);
  assert.ok(m.byItem[b.items[5].key].score > 0.6);
  assert.equal(m.onlyPrior.length, 1);
  assert.equal(m.onlyPrior[0].own, true);
});

test('8300B 통합감사 — 보라색 자동 번호 문단은 늘 넣는 항목, 글자 번호로 바꾸고 [ ] 안내·보라색은 지운다', () => {
  const PU = '7030A0';
  const NP = (t: string) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr><w:rPr><w:color w:val="${PU}"/></w:rPr></w:pPr>${R(t, PU)}</w:p>`;
  const xml = XML
    .replace('<w:t xml:space="preserve">YY </w:t>', '<w:t xml:space="preserve">OO회계법인 귀중</w:t>').replace(R('(회계법인ㆍ감사반) 귀중', B), '')
    .replace(`${P(R(''))}${P(R('재무제표'))}`, `${P(R('(통합감사 시 추가되는 문구는 보라색으로 표시)', B))}${P(R(''))}${P(R('재무제표'))}`)
    .replace(P(R('기타 감사인이 적절하다고 고려하는 사항들', B)), `${P(R('내부회계관리제도', PU))}${NP("우리는 '설계·운영 개념체계'[또는 다른 준거기준]에 따라 효과적인 내부회계관리제도를 수립하고 유지할 책임이 있습니다.")}${NP('우리의 평가 결과 효과적으로 운영되고 있다고 판단됩니다. [효과적이지 않다고 결론 내린 경우 해당사항을 기술]')}${P(R('기타 감사인이 적절하다고 고려하는 사항들', B))}`);
  const b = parseStatement(xml);
  const au = b.items.filter((i) => i.auto);
  assert.equal(au.length, 2);
  assert.ok(au.every((i) => i.fixed));
  const r = buildStatement(b, { fills: FILLS, picks: {}, attach: {}, extras: [], final: true });
  const t = texts(r.xml);
  assert.equal(t[2], '인덕회계법인 귀중');
  assert.ok(!t.some((x) => /보라색으로 표시/.test(x)));
  assert.ok(t.includes("3. 우리는 '설계·운영 개념체계'에 따라 효과적인 내부회계관리제도를 수립하고 유지할 책임이 있습니다."));
  assert.ok(t.includes('4. 우리의 평가 결과 효과적으로 운영되고 있다고 판단됩니다.'));
  assert.ok(t.some((x) => /^5\. 우리는 영업활동이/.test(x)), '다음 글자 번호 항목이 이어서');
  assert.ok(!/<w:numPr>|7030A0/.test(r.xml));
  assert.match(r.checks.join('\n'), /\[ \] 안내 2곳을 지웠습니다/);
});
