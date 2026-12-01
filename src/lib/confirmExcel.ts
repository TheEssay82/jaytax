// 조회서 엑셀 — 양식 다운로드 / 조서 출력 / 총괄 출력 / 업로드 파싱
//
// 출력 서식은 2025 control sheet 를 따른다(맑은 고딕 10pt, thin 테두리, 2단 헤더,
// 입력칸 노란 채움, 가로 인쇄 + 헤더행 반복). 서식을 쓰려면 ExcelJS 가 필요한데
// 용량이 커서 내보내는 순간에만 동적 로드한다(평소 화면에는 실리지 않는다).
//
// 읽기(파싱)는 가벼운 SheetJS 로 충분해 그대로 쓴다.
// xlsx 는 **함수 안에서 동적으로** 불러온다. 위에서 정적으로 물면 900KB 남짓이
// 메인 번들에 실려 첫 화면이 그만큼 늦어진다 — 엑셀은 실제로 파일을 다룰 때만 필요하다.
import { ITEM_KINDS, DEFAULT_CONTACT, METHOD_LABEL, methodOf, type ItemInput } from './confirmApi';
import { pickItemsSheet, parseItemRows, controlSheetRow, CONTROL_FIRST_ROW, CONTROL_LAST_ROW, type ParseResult } from './confirmParse';
export type { ParseResult } from './confirmParse';
import type { Confirmation, ConfirmItem, Progress } from './confirmApi';
import { summarize, pct } from './confirmApi';
import {
  FONT, FONT_BOLD, FONT_TITLE, FILL_HEADER, FILL_INPUT, FILL_TOTAL,
  frame, setupPrint, setWidths, saveWorkbook,
} from './confirmExcelStyle';

const d = (s: string | null) => (s ? s.replace(/-/g, '.') : '');

/** ExcelJS 동적 로드 (CJS interop 대응) */
async function loadExcelJS() {
  const mod = await import('exceljs');
  const ns = (mod as unknown as { default?: unknown }).default ?? mod;
  return ns as typeof import('exceljs');
}

// ── 조회처 명세 양식(업로드/배포용) ─────────────────────────
const FORM_HEADERS = [
  'No.', '구분', '금융기관명', '조회방식', '주소', '우편번호', '전화번호',
  '부서', '담당자명', '직책', '비고',
] as const;
const FORM_WIDTHS = [5, 12, 24, 11, 42, 9, 15, 12, 16, 9, 30];

/** 명세 양식 공통 뼈대 — 제목 + 안내 + 2단 헤더 + 본문. 반환값은 본문 시작행. */
function buildFormSheet(
  ws: import('exceljs').Worksheet,
  title: string,
  subtitle: string,
  rows: (string | number)[][],
  blankRows = 0,
): number {
  const LAST = FORM_HEADERS.length; // 11열

  ws.mergeCells(1, 1, 1, LAST);
  ws.getCell(1, 1).value = title;
  ws.getCell(1, 1).font = FONT_TITLE;
  ws.getCell(1, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 26;

  ws.mergeCells(2, 1, 2, LAST);
  ws.getCell(2, 1).value = subtitle;
  ws.getCell(2, 1).font = { ...FONT, size: 9, color: { argb: 'FF666666' } };
  ws.getCell(2, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(2).height = 18;

  const H = 3; // 헤더행
  FORM_HEADERS.forEach((h, i) => { ws.getCell(H, i + 1).value = h; });
  frame(ws, H, 1, H, LAST, { fill: FILL_HEADER, bold: true, align: 'center' });
  ws.getRow(H).height = 22;

  rows.forEach((r, i) => {
    r.forEach((v, c) => { ws.getCell(H + 1 + i, c + 1).value = v; });
  });
  const dataEnd = H + rows.length + blankRows;
  if (dataEnd > H) {
    frame(ws, H + 1, 1, dataEnd, LAST, { wrap: true });
    // No.·구분·조회방식·우편번호·직책은 가운데
    for (const c of [1, 2, 4, 6, 10]) {
      for (let r = H + 1; r <= dataEnd; r++) ws.getCell(r, c).alignment = { vertical: 'middle', horizontal: 'center' };
    }
  }

  // 거래처가 채우는 칸이라 선택지를 드롭다운으로 준다(오타·표기흔들림 방지)
  for (let r = H + 1; r <= dataEnd; r++) {
    ws.getCell(r, 2).dataValidation = {
      type: 'list', allowBlank: true, formulae: [`"${ITEM_KINDS.join(',')}"`],
      showErrorMessage: true, errorTitle: '구분', error: `${ITEM_KINDS.join(' / ')} 중에서 선택하세요.`,
    };
    ws.getCell(r, 4).dataValidation = {
      type: 'list', allowBlank: true, formulae: ['"전자조회,우편"'],
      showErrorMessage: true, errorTitle: '조회방식', error: '전자조회 또는 우편을 선택하세요.',
    };
  }

  setWidths(ws, FORM_WIDTHS);
  setupPrint(ws, `${H}:${H}`, 'K', dataEnd);
  return dataEnd;
}

/** 빈 양식 — 거래처에 보내 조회처 목록을 받아오는 용도 */
export async function downloadBlankTemplate(companyName?: string): Promise<void> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('조회처목록', { views: [{ state: 'frozen', ySplit: 3 }] });

  buildFormSheet(
    ws,
    `금융기관조회서 조회처 목록${companyName ? ` — ${companyName}` : ''}`,
    `구분·조회방식은 셀을 클릭해 목록에서 고르세요. 전자조회면 주소·우편번호는 비워 두시면 됩니다. 담당자명 기본값은 ‘${DEFAULT_CONTACT}’ 입니다.`,
    [[1, '은행', '（예시）국민은행', '전자조회', '', '', '', '', DEFAULT_CONTACT, '', '']],
    29, // 빈 줄 29행 = 총 30행
  );
  // 예시 행은 옅게 — 지우고 쓰라는 뜻
  for (let c = 1; c <= FORM_HEADERS.length; c++) {
    ws.getCell(4, c).font = { ...FONT, italic: true, color: { argb: 'FF999999' } };
  }

  await saveWorkbook(wb, `금융기관조회서_조회처양식${companyName ? `_${companyName}` : ''}.xlsx`);
}

/** 현재 명세 다운로드 — 손봐서 다시 올리는 용도(업로드 파서가 그대로 읽는다) */
export async function downloadItems(companyName: string, fiscalYear: number, items: ItemInput[]): Promise<void> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('조회처목록', { views: [{ state: 'frozen', ySplit: 3 }] });

  const rows = items.map((it, i) => [
    it.seq || i + 1,
    it.kind,
    it.institution,
    METHOD_LABEL[methodOf(it)],
    it.isElectronic ? '' : it.address,
    it.isElectronic ? '' : it.postalCode,
    it.phone, it.dept, it.contactName, it.contactTitle, it.note,
  ]);
  buildFormSheet(
    ws,
    `금융기관조회서 조회처 목록 — ${companyName} (${fiscalYear} 회계연도)`,
    '이 파일을 수정한 뒤 그대로 다시 업로드하면 명세가 교체됩니다.',
    rows,
    3,
  );
  await saveWorkbook(wb, `금융기관조회서_${companyName}_${fiscalYear}.xlsx`);
}

/**
 * Control sheet 모양 — 인덕 금융거래조회서 xlsm 의 「Control sheet」와 같은 자리(7·8행 머리, 9행부터 A..M).
 * 조회처 목록은 JAYTAX 에서 고치고, 조회서·봉투 출력은 xlsm 매크로가 한다(사용자 2026-12-01).
 * 쓰는 법: 이 파일의 B9 부터 M 끝줄까지 복사 → xlsm Control sheet B9 에 「값 붙여넣기」(A열 No. 는 xlsm 수식).
 */
export async function downloadControlSheet(companyName: string, fiscalYear: number, items: ItemInput[]): Promise<void> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Control sheet', { views: [{ state: 'frozen', ySplit: 8 }] });
  const LAST = 13;

  ws.getCell(1, 1).value = `금융거래조회서 Control sheet — ${companyName} (${fiscalYear} 회계연도)`;
  ws.getCell(1, 1).font = FONT_TITLE;
  ws.getCell(2, 1).value = `JAYTAX 조회처 ${items.length}곳 · B9:M${CONTROL_FIRST_ROW + Math.max(items.length, 1) - 1} 을 복사해 xlsm Control sheet 의 B9 에 「값 붙여넣기」하세요(A열 No. 는 xlsm 수식이라 붙이지 않습니다).`;
  ws.getCell(2, 1).font = { ...FONT, size: 9, color: { argb: 'FF666666' } };
  ws.getCell(3, 1).value = '용도·조회방식 글자는 xlsm 입력 규칙과 같습니다 — 매크로가 이 글자로 양식 시트를 고릅니다. 전자조회는 주소·성명을 비웁니다.';
  ws.getCell(3, 1).font = { ...FONT, size: 9, color: { argb: 'FF666666' } };

  // 머리(7·8행) — xlsm 과 같은 병합
  const H1 = 7, H2 = 8;
  const top: [number, string][] = [[1, 'No.'], [2, '용도'], [3, '금융기관명'], [4, '지점명'], [6, '우편번호'], [7, '주소'], [8, '담당자'], [12, '회수여부'], [13, '조회방식']];
  for (const [c, v] of top) ws.getCell(H1, c).value = v;
  (['직책', '성명', '전화번호', '팩스번호'] as const).forEach((v, i) => { ws.getCell(H2, 8 + i).value = v; });
  for (const c of [1, 2, 3, 6, 7, 12, 13]) ws.mergeCells(H1, c, H2, c);
  ws.mergeCells(H1, 4, H2, 5);
  ws.mergeCells(H1, 8, H1, 11);
  frame(ws, H1, 1, H2, LAST, { fill: FILL_HEADER, bold: true, align: 'center' });

  const first = CONTROL_FIRST_ROW;
  items.forEach((it, i) => {
    controlSheetRow(it, i + 1).forEach((v, k) => { ws.getCell(first + i, k + 1).value = v === '' ? null : v; });
  });
  const end = first + Math.max(items.length, 1) - 1;
  frame(ws, first, 1, end, LAST);
  for (let r = first; r <= end; r++) {
    for (const c of [1, 2, 5, 6, 8, 12, 13]) ws.getCell(r, c).alignment = { horizontal: 'center', vertical: 'middle' };
    ws.getCell(r, 6).numFmt = '@'; // 우편번호 앞자리 0
  }
  // 입력 규칙도 xlsm 과 같게(B·E)
  for (let r = first; r <= CONTROL_LAST_ROW; r++) {
    ws.getCell(r, 2).dataValidation = { type: 'list', allowBlank: true, formulae: ['"증권회사,은행,비은행금융회사,여신전문금융회사,보험회사,보증기관"'] };
    ws.getCell(r, 5).dataValidation = { type: 'list', allowBlank: true, formulae: ['"지점,본점,부"'] };
  }
  setWidths(ws, [5, 16, 20, 16, 7, 9, 48, 10, 18, 14, 14, 9, 10]);
  await saveWorkbook(wb, `금융거래조회서_ControlSheet_${companyName}_FY${String(fiscalYear).slice(-2)}.xlsx`);
}

// ── 진행현황 조서 ───────────────────────────────────────────
/**
 * 거래처별 진행현황 조서 — 2025 control sheet 의 개별 시트 서식을 따른다.
 * 머리(회사명·기준일·담당회계사 + 발송 일자/담당/서명) / 2단 헤더 본문 / 꼬리(합계·회수율 확인란).
 */
export async function exportConfirmationSheet(conf: Confirmation, items: ConfirmItem[]): Promise<void> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('조회서');
  const p = summarize(items);
  const LAST = 16; // A..P — 회수일 열(사용자 2026-12-01)

  // 제목
  ws.mergeCells(1, 1, 1, LAST);
  ws.getCell(1, 1).value = '금융기관조회서(적극적 조회) Control Sheet';
  ws.getCell(1, 1).font = FONT_TITLE;
  ws.getCell(1, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 28;

  // 머리말 (3~5행) — 좌: 회사정보 / 우: 발송 일자·담당·서명
  const head: [string, string][] = [
    ['회사명', conf.companyName],
    ['조회발송기준일', d(conf.baseDate)],
    ['담당회계사', conf.accountantName || ''],
  ];
  head.forEach(([label, value], i) => {
    const r = 3 + i;
    ws.mergeCells(r, 1, r, 2);
    ws.getCell(r, 1).value = label;
    ws.mergeCells(r, 3, r, 6);
    ws.getCell(r, 3).value = value;
    ws.getRow(r).height = 20;
  });
  frame(ws, 3, 1, 5, 2, { fill: FILL_HEADER, bold: true, align: 'center' });
  frame(ws, 3, 3, 5, 6, { align: 'center' });

  // 우측 결재란
  ws.mergeCells(3, 8, 5, 8);
  ws.getCell(3, 8).value = '조회서발송';
  const sign: [string, string][] = [['일  자', d(p.firstSentDate)], ['담  당', ''], ['서  명', '']];
  sign.forEach(([label, value], i) => {
    const r = 3 + i;
    ws.getCell(r, 9).value = label;
    ws.mergeCells(r, 10, r, 12);
    ws.getCell(r, 10).value = value;
  });
  frame(ws, 3, 8, 5, 9, { fill: FILL_HEADER, bold: true, align: 'center' });
  frame(ws, 3, 10, 5, 12, { align: 'center' });
  ws.getCell(3, 10).fill = FILL_INPUT; // 발송일은 기입칸(원본과 동일하게 노랑)

  // 2단 헤더 (7~8행)
  const single = ['No.', '구분', '금융기관명', '조회방식', '주소', '우편번호', '전화번호'];
  single.forEach((h, i) => {
    ws.mergeCells(7, i + 1, 8, i + 1);
    ws.getCell(7, i + 1).value = h;
  });
  ws.mergeCells(7, 8, 7, 10);
  ws.getCell(7, 8).value = '거래처 담당자';
  ['부서', '담당자명', '직책'].forEach((h, i) => { ws.getCell(8, 8 + i).value = h; });
  ['등기번호', '발송일', '회수', '회수일', '반송사유', '발송대상'].forEach((h, i) => {
    ws.mergeCells(7, 11 + i, 8, 11 + i);
    ws.getCell(7, 11 + i).value = h;
  });
  frame(ws, 7, 1, 8, LAST, { fill: FILL_HEADER, bold: true, align: 'center', wrap: true });
  ws.getRow(7).height = 20;
  ws.getRow(8).height = 20;

  // 본문
  const START = 9;
  items.forEach((it, i) => {
    const r = START + i;
    const vals = [
      i + 1, it.kind, it.institution,
      METHOD_LABEL[methodOf(it)],
      it.isElectronic ? '전자조회' : it.address,
      it.isElectronic ? '' : it.postalCode,
      it.phone, it.dept, it.contactName, it.contactTitle,
      // 재발송(2차)이면 1·2차를 함께 적는다
      [it.isElectronic ? '' : it.trackingNo, it.resent && it.resentTrackingNo ? `2차 ${it.resentTrackingNo}` : ''].filter(Boolean).join(' / '),
      [d(it.sentDate), it.resent ? `2차 ${d(it.resentDate)}` : ''].filter(Boolean).join(' / '),
      it.collectStatus === '회수완료' ? 'O' : it.collectStatus === '반송' ? '반송' : '',
      d(it.collectDate),
      [it.returnReason, it.resent && it.firstReturnReason ? `1차 반송: ${it.firstReturnReason}` : ''].filter(Boolean).join(' / '),
      it.sent ? 1 : '',
    ];
    vals.forEach((v, c) => { ws.getCell(r, c + 1).value = v as string | number; });
  });
  const END = START + Math.max(items.length, 1) - 1;
  frame(ws, START, 1, END, LAST, { wrap: true });
  // 가운데 정렬 열: No.·구분·조회방식·우편번호·직책·발송일·회수·회수일·발송대상
  for (const c of [1, 2, 4, 6, 10, 12, 13, 14, 16]) {
    for (let r = START; r <= END; r++) ws.getCell(r, c).alignment = { vertical: 'middle', horizontal: 'center' };
  }
  // 회수 열은 기입칸이라 노랑, 반송은 붉게
  for (let r = START; r <= END; r++) {
    ws.getCell(r, 13).fill = FILL_INPUT;
    if (ws.getCell(r, 13).value === '반송') {
      ws.getCell(r, 13).font = { ...FONT_BOLD, color: { argb: 'FFB91C1C' } };
      ws.getCell(r, 15).font = { ...FONT, color: { argb: 'FFB91C1C' } };
    }
  }

  // 합계행
  const SUM = END + 1;
  ws.getCell(SUM, 1).value = '합계';
  ws.mergeCells(SUM, 1, SUM, 2);
  ws.getCell(SUM, 13).value = p.collected;
  ws.getCell(SUM, 16).value = p.sent;
  frame(ws, SUM, 1, SUM, LAST, { fill: FILL_TOTAL, bold: true, align: 'center' });

  // 요약 2줄 (발송/회수 · 전자/실물 · 비율)
  const S1 = SUM + 2;
  const summary: [string, string, string, string][] = [
    ['발송', `전자 ${p.elecSent}/${p.elecTotal}`, `실물 ${p.postSent}/${p.postTotal}`, `합계 ${p.sent}/${p.total}  (${pct(p.sent, p.total)}%)`],
    ['회수', `전자 ${p.elecCollected}/${p.elecSent}`, `실물 ${p.postCollected}/${p.postSent}`, `합계 ${p.collected}/${p.sent}  (${pct(p.collected, p.sent)}%)${p.returned ? `   반송 ${p.returned}건` : ''}`],
  ];
  summary.forEach((row, i) => {
    const r = S1 + i;
    ws.getCell(r, 1).value = row[0];
    ws.mergeCells(r, 1, r, 2);
    ws.getCell(r, 3).value = row[1];
    ws.mergeCells(r, 3, r, 4);
    ws.getCell(r, 5).value = row[2];
    ws.mergeCells(r, 5, r, 6);
    ws.getCell(r, 7).value = row[3];
    ws.mergeCells(r, 7, r, 12);
    ws.getRow(r).height = 20;
  });
  frame(ws, S1, 1, S1 + 1, 2, { fill: FILL_HEADER, bold: true, align: 'center' });
  frame(ws, S1, 3, S1 + 1, 12, { align: 'center' });

  // 1·2차 회수율 확인 및 조치 (원본 꼬리말)
  let r = S1 + 3;
  // 1차 = 재발송 없이 회수한 비율, 2차 = 재발송까지 더한 최종 회수율(0214, 사용자 2026-12-01). 비율은 머리 칸 아래에 적는다.
  const rates: Record<string, string> = {
    '1차 회수율': p.sent ? `${pct(p.firstCollected, p.sent)}% (${p.firstCollected}/${p.sent})` : '',
    '2차 회수율': p.resent ? `${pct(p.collected, p.sent)}% (재발송 ${p.resent}건 중 ${p.resentCollected}건 회수)` : '',
  };
  for (const label of ['1차 회수율', '2차 회수율']) {
    ws.mergeCells(r, 2, r + 1, 2);
    ws.getCell(r, 2).value = `${label}\n확인및조치`;
    if (rates[label]) {
      ws.getCell(r + 2, 2).value = rates[label];
      ws.getCell(r + 2, 2).alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    }
    ['일  자', '담  당', '서  명'].forEach((t, i) => { ws.getCell(r + i, 3).value = t; });
    ws.mergeCells(r, 4, r, 6);
    ws.mergeCells(r + 1, 4, r + 1, 6);
    ws.mergeCells(r + 2, 4, r + 2, 6);
    ws.getCell(r, 7).value = '조치내용';
    ws.mergeCells(r, 7, r + 2, 12);
    frame(ws, r, 2, r + 2, 3, { fill: FILL_HEADER, bold: true, align: 'center', wrap: true });
    frame(ws, r, 4, r + 2, 6, { align: 'center' });
    frame(ws, r, 7, r + 2, 12, { align: 'left', wrap: true });
    ws.getCell(r, 7).alignment = { vertical: 'top', horizontal: 'left', wrapText: true };
    r += 4;
  }

  setWidths(ws, [5, 11, 22, 10, 38, 8, 14, 10, 15, 8, 16, 11, 7, 11, 26, 9]);
  setupPrint(ws, '7:8', 'P', r);
  ws.views = [{ state: 'frozen', ySplit: 8 }];

  await saveWorkbook(wb, `금융기관조회서_${conf.companyName}_${conf.fiscalYear}_진행현황.xlsx`);
}

// ── 연도 총괄 ───────────────────────────────────────────────
/** 연도 총괄 — 2025 파일의 '조회서 총괄시트'에 대응 */
export async function exportYearSummary(
  year: number,
  rows: { conf: Confirmation; progress: Progress }[],
): Promise<void> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('총괄');

  const head = [
    '거래처명', '조회서 구분', '조회처', '전자', '실물',
    '발송', '발송률(%)', '회수', '회수율(%)', '반송',
    '전자 발송/회수', '실물 발송/회수', '최초발송일', '최종발송일', '담당회계사', '기준일',
  ];
  const LAST = head.length;

  ws.mergeCells(1, 1, 1, LAST);
  ws.getCell(1, 1).value = `${year} 회계연도 금융기관조회서 총괄`;
  ws.getCell(1, 1).font = FONT_TITLE;
  ws.getCell(1, 1).alignment = { horizontal: 'center', vertical: 'middle' };
  ws.getRow(1).height = 28;

  const H = 3;
  head.forEach((h, i) => { ws.getCell(H, i + 1).value = h; });
  frame(ws, H, 1, H, LAST, { fill: FILL_HEADER, bold: true, align: 'center', wrap: true });
  ws.getRow(H).height = 24;

  rows.forEach(({ conf: c, progress: p }, i) => {
    const r = H + 1 + i;
    const vals = [
      c.companyName, '금융기관조회서', p.total, p.elecTotal, p.postTotal,
      p.sent, pct(p.sent, p.total), p.collected, pct(p.collected, p.sent), p.returned,
      `${p.elecSent}/${p.elecCollected}`, `${p.postSent}/${p.postCollected}`,
      d(p.firstSentDate), d(p.lastSentDate), c.accountantName, d(c.baseDate),
    ];
    vals.forEach((v, cc) => { ws.getCell(r, cc + 1).value = v as string | number; });
  });
  const END = H + Math.max(rows.length, 1);
  frame(ws, H + 1, 1, END, LAST);
  for (let cc = 2; cc <= LAST; cc++) {
    for (let r = H + 1; r <= END; r++) ws.getCell(r, cc).alignment = { vertical: 'middle', horizontal: 'center' };
  }
  // 회수율 100% 미만은 눈에 띄게
  for (let r = H + 1; r <= END; r++) {
    const v = ws.getCell(r, 9).value;
    if (typeof v === 'number' && v < 100) ws.getCell(r, 9).font = { ...FONT_BOLD, color: { argb: 'FFB91C1C' } };
    const ret = ws.getCell(r, 10).value;
    if (typeof ret === 'number' && ret > 0) ws.getCell(r, 10).font = { ...FONT_BOLD, color: { argb: 'FFB91C1C' } };
  }

  // 합계
  const t = rows.reduce(
    (a, { progress: p }) => {
      a.total += p.total; a.elec += p.elecTotal; a.post += p.postTotal;
      a.sent += p.sent; a.collected += p.collected; a.returned += p.returned;
      a.elecSent += p.elecSent; a.elecCol += p.elecCollected;
      a.postSent += p.postSent; a.postCol += p.postCollected;
      return a;
    },
    { total: 0, elec: 0, post: 0, sent: 0, collected: 0, returned: 0, elecSent: 0, elecCol: 0, postSent: 0, postCol: 0 },
  );
  const SUM = END + 1;
  [
    '합계', '', t.total, t.elec, t.post, t.sent, pct(t.sent, t.total), t.collected, pct(t.collected, t.sent), t.returned,
    `${t.elecSent}/${t.elecCol}`, `${t.postSent}/${t.postCol}`,
  ].forEach((v, i) => { ws.getCell(SUM, i + 1).value = v as string | number; });
  frame(ws, SUM, 1, SUM, LAST, { fill: FILL_TOTAL, bold: true, align: 'center' });
  ws.getCell(SUM, 1).alignment = { vertical: 'middle', horizontal: 'left' };

  setWidths(ws, [26, 14, 8, 7, 7, 8, 10, 8, 10, 7, 14, 14, 12, 12, 12, 12]);
  setupPrint(ws, `${H}:${H}`, 'P', SUM);
  ws.views = [{ state: 'frozen', ySplit: H }];

  await saveWorkbook(wb, `금융기관조회서_총괄_${year}.xlsx`);
}

/** 업로드 파일 → 조회처 명세. 첫 시트만 읽는다. */
export async function parseItemsFile(file: File): Promise<ParseResult> {
  const XLSX = await import('xlsx');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  if (!wb.SheetNames.length) throw new Error('시트를 읽을 수 없습니다.');
  // 첫 시트가 아니어도 — xlsm 조회서는 「기본정보입력」 다음 「Control sheet」에 명세가 있다(인코어 FY26).
  const sheets = wb.SheetNames.map((name) => ({ name, rows: XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, blankrows: false }) }));
  const picked = pickItemsSheet(sheets);
  if (!picked) throw new Error("양식을 알아볼 수 없습니다. '구분'(또는 '용도')과 '금융기관명' 열이 있는 시트(Control sheet 등)가 있는 파일을 올려 주세요.");
  const r = parseItemRows(picked.rows);
  if (picked.name !== wb.SheetNames[0]) r.warnings.unshift(`「${picked.name}」 시트에서 읽었습니다.`);
  return r;
}

