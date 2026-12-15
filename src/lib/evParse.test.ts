// [인당] 지출결의서 — IBCENTER 화면 해석(순수 함수). 표 모양은 2026-12-15 실제 화면 구조 그대로(값은 만든 것).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  evNum, evDate, evMaskCard, evMaskAccount, evHeaderFromRows, evLinesFromTables,
  evApprovalFromRows, evApprovedAt, evAttachList, evDecodeFileName, evAddDays, evDaysBetween, evCollectRange, evListAll, evBookmarklet, type EvRows, type EvListItem,
} from './evParse';

const row = (...t: string[]): EvRows[number] => t.map((text) => ({ text, rowSpan: 1, colSpan: 1 }));

test('숫자·날짜', () => {
  assert.equal(evNum(' 1,849,873 '), 1849873);
  assert.equal(evNum(''), 0);
  assert.equal(evDate(' 2026-10-02 '), '2026-10-02');
  assert.equal(evDate('빈칸'), null);
});

test('카드·계좌 번호는 뒤 4자리만', () => {
  assert.equal(evMaskCard('홍길동 9410111122223333'), '홍길동 ****-3333');
  assert.equal(evMaskCard('9410-1111-2222-3333'), '****-3333');
  assert.equal(evMaskAccount('신한은행 110123456789 (예금주: 홍길동 )'), '신한은행 ****6789 (예금주: 홍길동 )');
  assert.equal(evMaskAccount('빈계좌번호'), '빈계좌번호');
  // 금액·날짜는 건드리지 않는다
  assert.equal(evMaskAccount('2026-10-02 17,400'), '2026-10-02 17,400');
});

test('머리 표 — 라벨 다음 칸이 값, 신청부서(신청자) 나누기', () => {
  const h = evHeaderFromRows([
    row('제목', '신용카드 사용내역'),
    row('자금집행예정일자', '2026-11-23', '지출합계금액', '1,849,873'),
    row('비고', ''),
    row('거래유형', 'TC 과세신용카드', '카드번호', '홍길동 9410111122223333'),
  ], '2본부5팀 ( 홍길동 )');
  assert.deepEqual(h, {
    title: '신용카드 사용내역', planDate: '2026-11-23', amount: 1849873, memo: '',
    tradeType: 'TC 과세신용카드', card: '홍길동 ****-3333', dept: '2본부5팀', writer: '홍길동',
  });
});

test('줄 표 — 항목마다 두 줄, 쪽마다 나뉜 표를 잇고 빈 줄은 버린다', () => {
  const head: EvRows = [
    row('번호', '지출일자', '거래처명', '지출내역', '거래전표번호', '공급가액', '부가세', '조정액', '합계금액'),
    row('계정과목(차변)', '계정과목(대변)', '프로젝트', '계좌정보'),
  ];
  const p1: EvRows = [...head,
    row('1', '2026-10-02', '카카오택시', '(주)넵튠 업무미팅 교통비', '', '17,400', '0', '0', '17,400'),
    row('여비교통비', '미지급금(신용카드)', '', '빈계좌번호'),
  ];
  const p2: EvRows = [...head,
    row('2', '2026-09-30', '선진회계법인', '용역수수료', '26-0930-0101', '15,000,000', '1,500,000', '0', '16,500,000'),
    row('지급수수료', '미지급금', '', '국민은행 123456789012 (예금주: 선진회계'),
    row('', '', '', '', '', '', '', '', ''),
    row('', '', '', ''),
  ];
  const l = evLinesFromTables([p1, p2]);
  assert.equal(l.length, 2);
  assert.deepEqual([l[0].lineNo, l[0].spendDate, l[0].supply, l[0].debitAccount, l[0].creditAccount], [1, '2026-10-02', 17400, '여비교통비', '미지급금(신용카드)']);
  assert.deepEqual([l[1].invSlip, l[1].vat, l[1].total, l[1].accountInfo], ['26-0930-0101', 1500000, 16500000, '국민은행 ****9012 (예금주: 선진회계']);
});

test('결재 이력 — 마지막 처리 일시가 결재완료', () => {
  const ap = evApprovalFromRows([
    row('순번', '구분', '이름 (부서)', '상태 / 처리일시'),
    row('1', '결재', '서은지 (행정실)', '결재 2026-11-16 16:10:40'),
    row('2', '결재', '2본부장 (2본부1팀)', '결재 2026-11-17 09:34:20'),
    row('3', '결재', '행정실장 (행정실)', '결재 2026-11-17 09:53:24'),
  ]);
  assert.equal(ap.length, 3);
  assert.deepEqual(ap[1], { seq: 2, kind: '결재', name: '2본부장', dept: '2본부1팀', status: '결재', at: '2026-11-17T09:34:20+09:00' });
  assert.equal(evApprovedAt(ap), '2026-11-17T09:53:24+09:00');
});

test('첨부 목록 — PDF(iframe)·그림(img) 모두 id 로', () => {
  const html = `<table><tbody><tr> <td class='taL'> <br><div style="font-weight:bold;font-size:16px;">세금계산서.pdf</div><br>
    <iframe src = '/apps/common/view_download_pdf.jsp?for=JunpyoDocument&id=271633'></iframe> </td> </tr>
    <tr> <td class='taL'> <br><div style="font-weight:bold;font-size:16px;">1. screen capture</div><br>
    <a href="javascript:open_blank_popup('/apps/bcc/junpyodocument/junpyodocumentview.jsp?id=271706',500,500)"> <IMG src='/apps/bcc/junpyodocument/junpyodocumentview.jsp?id=271706' ></a> </td> </tr></tbody></table>`;
  assert.deepEqual(evAttachList(html), [
    { erpFileId: '271633', name: '세금계산서.pdf' },
    { erpFileId: '271706', name: '1. screen capture' },
  ]);
});

test('내려받기 파일명 — EUC-KR 바이트를 한글로', () => {
  // 「법인」 EUC-KR = B9 FD C0 CE
  const latin1 = String.fromCharCode(0xb9, 0xfd, 0xc0, 0xce) + '.pdf';
  assert.equal(evDecodeFileName(`attachment;filename="${latin1}";`), '법인.pdf');
  assert.equal(evDecodeFileName(null), '');
});

test('수집 기간 — 최근 3개월, 달 끝은 줄인다', () => {
  assert.deepEqual(evCollectRange('2026-12-15'), { from: '2026-09-15', to: '2026-12-15' });
  assert.deepEqual(evCollectRange('2026-05-31'), { from: '2026-02-28', to: '2026-05-31' });
  assert.deepEqual(evCollectRange('2026-02-10'), { from: '2025-11-10', to: '2026-02-10' });
  assert.equal(evAddDays('2026-12-31', 1), '2027-01-01');
  assert.equal(evDaysBetween('2026-09-15', '2026-12-15'), 91);
});

test('25건이 꽉 차면 기간을 쪼개 빠짐없이 모은다', async () => {
  // 하루에 하나씩 60건(10/1~11/29), 한 번에 25건까지만 주는 가짜 목록
  const all: EvListItem[] = Array.from({ length: 60 }, (_, i) => ({
    wfNo: `26-0000-${String(i).padStart(4, '0')}`, objectDocNo: 'x', exjunpyoNo: 'y', docType: 'EXJUNPYO',
    submittedOn: evAddDays('2026-10-01', i), title: '', status: '',
  }));
  const calls: string[] = [];
  const list = async (a: string, b: string) => {
    calls.push(`${a}~${b}`);
    return all.filter((x) => x.submittedOn! >= a && x.submittedOn! <= b).slice(0, 25);
  };
  const r = await evListAll('2026-09-15', '2026-12-15', list);
  assert.equal(r.items.length, 60);
  assert.deepEqual(r.full, []);
  assert.ok(calls.length > 1);
});

test('하루에 25건 이상이면 그 날을 알린다', async () => {
  const day: EvListItem[] = Array.from({ length: 30 }, (_, i) => ({ wfNo: `w${i}`, objectDocNo: 'x', exjunpyoNo: 'y', docType: 'EXJUNPYO', submittedOn: '2026-10-05', title: '', status: '' }));
  const r = await evListAll('2026-10-05', '2026-10-05', async () => day.slice(0, 25));
  assert.equal(r.items.length, 25);
  assert.deepEqual(r.full, ['2026-10-05']);
});

test('책갈피 단추 — 열쇠는 창에만, 주소 질의문엔 시각만', () => {
  const b = evBookmarklet('ab'.repeat(24), 'https://www.jaytax.co.kr');
  assert.ok(b.startsWith('javascript:'));
  assert.ok(b.includes("k:'" + 'ab'.repeat(24) + "'"));
  assert.ok(b.includes("s.src='https://www.jaytax.co.kr/inbang/collect.js?t='+Date.now()"));
  assert.equal(b.includes('collect.js?k'), false);
  assert.throws(() => evBookmarklet("x';alert(1);'", 'https://www.jaytax.co.kr'));
  assert.throws(() => evBookmarklet('ab'.repeat(24), "https://a.kr'+x"));
});
