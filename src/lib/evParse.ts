// [인당] 지출결의서 — IBCENTER 화면(HTML)을 읽어 JAYTAX 에 올릴 모양으로 바꾼다(설계 docs/지출결의서/설계.md).
//
// 두 층으로 나눴다.
//   · 순수 함수(표 → 값): 숫자·가림·줄 짝짓기·결재 이력. node 테스트(evParse.test.ts)로 검사한다.
//   · DOM 함수(Document → 표): 브라우저(수집 단추)에서만 쓴다. DOMParser 가 필요하다.
//
// 읽는 화면(2026-12-15 조사, 모두 로그인 세션의 GET):
//   목록   /apps/workflow/wfdoc4ownerlist.jsp?pageaction=done&FromDate=&TODate=
//   본문   /apps/fi/expenditure/print4wf/exreport4wf_dispatch.jsp?exjunpyoNo=&ObjectDocNo=&scope=wfprint&printmode=wfprint
//   결재   /api/workflow/popup_wfdocview_print_wci_bond.jsp?WFDocNo=
//   첨부   /apps/common/popup_view_all_junpyodocument.jsp?ObjectDocNo=&DocType=EXJUNPYO
//   원본   /base/common/download.jsp?FOR=JunpyoDocument&id=

export interface EvCell { text: string; rowSpan: number; colSpan: number }
export type EvRows = EvCell[][];

export interface EvHeader {
  title: string;
  planDate: string | null;      // 자금집행예정일자
  amount: number;               // 지출합계금액
  memo: string;                 // 비고
  tradeType: string;            // 거래유형(TC 과세신용카드 …)
  card: string;                 // 카드번호(가림)
  dept: string;                 // 신청부서
  writer: string;               // 신청자 이름
}
export interface EvLine {
  lineNo: number;
  spendDate: string | null;
  vendor: string;
  description: string;
  invSlip: string;
  supply: number;
  vat: number;
  adjust: number;
  total: number;
  debitAccount: string;
  creditAccount: string;
  project: string;
  accountInfo: string;          // 계좌정보(가림)
}
export interface EvApproval { seq: number; kind: string; name: string; dept: string; status: string; at: string | null }
export interface EvListItem { wfNo: string; objectDocNo: string; exjunpyoNo: string; docType: string; submittedOn: string | null; title: string; status: string }
export interface EvAttachRef { erpFileId: string; name: string }
export interface EvDocPayload {
  wfNo: string; exjunpyoNo: string; objectDocNo: string; submittedOn: string | null;
  header: EvHeader; lines: EvLine[]; approval: EvApproval[]; attachments: EvAttachRef[];
}

// ── 순수 함수 ────────────────────────────────────────────
const clean = (s: string) => s.replace(/ /g, ' ').replace(/\s+/g, ' ').trim();

/** "1,849,873" → 1849873. 비면 0. */
export function evNum(s: string): number {
  const t = clean(s).replace(/,/g, '');
  if (!t || t === '-') return 0;
  const n = Number(t);
  return Number.isFinite(n) ? n : 0;
}

/** "2026-10-02" 꼴만 날짜로. */
export function evDate(s: string): string | null {
  const m = clean(s).match(/(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** 카드번호(13~19자리, 띄어쓰기·하이픈 허용)를 뒤 4자리만 남기고 가린다. */
export function evMaskCard(s: string): string {
  return s.replace(/\d(?:[ -]?\d){12,18}/g, (m) => {
    const d = m.replace(/\D/g, '');
    return `****-${d.slice(-4)}`;
  });
}

/** 계좌번호 등 숫자 8자리 이상(하이픈 허용) 덩어리를 뒤 4자리만 남긴다. 날짜(YYYY-MM-DD)는 둔다. */
export function evMaskAccount(s: string): string {
  return s.replace(/\d(?:-?\d){7,}/g, (m) => {
    if (/^\d{4}-\d{2}-\d{2}$/.test(m)) return m;
    const d = m.replace(/\D/g, '');
    return `****${d.slice(-4)}`;
  });
}

/** 머리 표(ibc_list02 중 제목·자금집행·거래유형) → EvHeader. 라벨 다음 칸이 값. */
export function evHeaderFromRows(rows: EvRows, applicant: string): EvHeader {
  const kv = new Map<string, string>();
  for (const r of rows) for (let i = 0; i + 1 < r.length; i += 2) kv.set(clean(r[i].text), clean(r[i + 1].text));
  const ap = clean(applicant).match(/^(.*?)\s*\(\s*(.*?)\s*\)$/);
  return {
    title: kv.get('제목') ?? '',
    planDate: evDate(kv.get('자금집행예정일자') ?? ''),
    amount: evNum(kv.get('지출합계금액') ?? ''),
    memo: kv.get('비고') ?? '',
    tradeType: kv.get('거래유형') ?? '',
    card: evMaskCard(kv.get('카드번호') ?? ''),
    dept: ap ? ap[1] : '',
    writer: ap ? ap[2] : clean(applicant),
  };
}

/**
 * 줄 표(머리 2줄 + 항목마다 2줄)들 → EvLine[].
 * 항목 첫 줄: 번호(rowspan 2)·지출일자·거래처명·지출내역·거래전표번호·공급가액·부가세·조정액·합계금액
 * 둘째 줄:   계정과목(차변)·계정과목(대변)·프로젝트·계좌정보
 * 번호가 빈 줄(인쇄용 빈칸)은 버린다. 쪽마다 표가 나뉘어 와서 여러 표를 이어 받는다.
 */
export function evLinesFromTables(tables: EvRows[]): EvLine[] {
  const out: EvLine[] = [];
  for (const rows of tables) {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.length < 9) continue;
      const no = clean(r[0].text);
      if (!/^\d+$/.test(no)) continue;
      const next = rows[i + 1] ?? [];
      out.push({
        lineNo: Number(no),
        spendDate: evDate(r[1].text),
        vendor: clean(r[2].text),
        description: clean(r[3].text),
        invSlip: clean(r[4].text),
        supply: evNum(r[5].text),
        vat: evNum(r[6].text),
        adjust: evNum(r[7].text),
        total: evNum(r[8].text),
        debitAccount: clean(next[0]?.text ?? ''),
        creditAccount: clean(next[1]?.text ?? ''),
        project: clean(next[2]?.text ?? ''),
        accountInfo: evMaskAccount(evMaskCard(clean(next[3]?.text ?? ''))),
      });
      i++;
    }
  }
  return out;
}

/** 결재 표 줄 「1 | 결재 | 서은지 (행정실) | 결재 2026-11-16 16:10:40」 → EvApproval[]. */
export function evApprovalFromRows(rows: EvRows): EvApproval[] {
  const out: EvApproval[] = [];
  for (const r of rows) {
    if (r.length < 4) continue;
    const seq = clean(r[0].text);
    if (!/^\d+$/.test(seq)) continue;
    const who = clean(r[2].text).match(/^(.*?)\s*\((.*?)\)\s*$/);
    const st = clean(r[3].text);
    const at = st.match(/(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})/);
    out.push({
      seq: Number(seq),
      kind: clean(r[1].text),
      name: who ? who[1] : clean(r[2].text),
      dept: who ? who[2] : '',
      status: st.replace(/\d{4}-\d{2}-\d{2}.*$/, '').trim(),
      at: at ? `${at[1]}T${at[2]}+09:00` : null,
    });
  }
  return out;
}

/** 결재완료 일시 = 처리 일시가 있는 마지막 줄. */
export function evApprovedAt(ap: EvApproval[]): string | null {
  const done = ap.filter((a) => a.at);
  return done.length ? done[done.length - 1].at : null;
}

/** 첨부 목록 화면 HTML → [{erpFileId, name}]. 칸마다 굵은 제목 + id= 가 든 iframe/img. */
export function evAttachList(html: string): EvAttachRef[] {
  const out: EvAttachRef[] = [];
  const cells = html.split(/<td\s+class=['"]taL['"]\s*>/i).slice(1);
  for (const c of cells) {
    const name = c.match(/font-weight:\s*bold[^>]*>([^<]*)</i)?.[1]?.trim() ?? '';
    const id = c.match(/[?&]id=(\d+)/)?.[1];
    if (id && !out.some((o) => o.erpFileId === id)) out.push({ erpFileId: id, name: unescapeHtml(name) });
  }
  return out;
}

function unescapeHtml(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}

/** 내려받기 응답의 filename(EUC-KR 바이트를 latin1 로 읽은 것)을 한글로 되돌린다. */
export function evDecodeFileName(cd: string | null): string {
  const raw = cd?.match(/filename="?([^";]+)"?/i)?.[1];
  if (!raw) return '';
  try {
    const bytes = Uint8Array.from(raw, (ch) => ch.charCodeAt(0) & 0xff);
    return new TextDecoder('euc-kr').decode(bytes);
  } catch {
    return raw;
  }
}

// ── DOM 함수(브라우저 전용) ──────────────────────────────
export function evTableRows(t: HTMLTableElement): EvRows {
  return Array.from(t.rows)
    .filter((r) => r.closest('table') === t)
    .map((r) => Array.from(r.cells).map((c) => ({ text: c.textContent ?? '', rowSpan: c.rowSpan || 1, colSpan: c.colSpan || 1 })));
}

/** 결의서 본문(출력 화면) Document → 머리·줄. */
export function evParseReport(doc: Document): { header: EvHeader; lines: EvLine[] } {
  const tables = Array.from(doc.querySelectorAll<HTMLTableElement>('table.ibc_list02')).map(evTableRows);
  const isLineTable = (rows: EvRows) => clean(rows[0]?.[0]?.text ?? '') === '번호';
  const top = tables.find((rows) => rows.some((r) => clean(r[0]?.text ?? '') === '신청부서(신청자)')) ?? [];
  const applicant = top.find((r) => clean(r[0]?.text ?? '') === '신청부서(신청자)')?.[1]?.text ?? '';
  const head = tables.find((rows) => rows.some((r) => clean(r[0]?.text ?? '') === '제목')) ?? [];
  return { header: evHeaderFromRows(head, applicant), lines: evLinesFromTables(tables.filter(isLineTable)) };
}

/** 결재 이력 화면 Document → EvApproval[]. */
export function evParseApproval(doc: Document): EvApproval[] {
  return Array.from(doc.querySelectorAll<HTMLTableElement>('table')).flatMap((t) => evApprovalFromRows(evTableRows(t)));
}

/**
 * 결재완료 목록 Document → 지출결의서 항목.
 * 화면이 왼쪽(번호·유형·원본번호)과 오른쪽(제목·상신일자·상태) 표로 나뉘어 있어,
 * 줄마다 달린 링크의 질의문(WFDocNo·senddate·ObjectDocNo·ObjectDocType)을 기준으로 삼는다.
 */
export function evParseDoneList(doc: Document, html: string): EvListItem[] {
  const seen = new Map<string, EvListItem>();
  const re = /WFDocNo=([\d-]+)&(?:amp;)?senddate=([\d-]*)&(?:amp;)?processStatus=\d*&(?:amp;)?ObjectDocNo=([\d-]+)[^"'<]*?ObjectDocType=(\w+)/g;
  for (const m of html.matchAll(re)) {
    if (!seen.has(m[1])) seen.set(m[1], { wfNo: m[1], submittedOn: evDate(m[2]), objectDocNo: m[3], docType: m[4], exjunpyoNo: '', title: '', status: '' });
  }
  // 원본문서번호(지출결의서번호)는 왼쪽 표의 셋째 칸.
  for (const tr of Array.from(doc.querySelectorAll('tr'))) {
    const cells = Array.from(tr.cells).map((c) => clean(c.textContent ?? ''));
    const wf = cells.find((c) => seen.has(c));
    if (wf && cells.length >= 4) {
      const it = seen.get(wf)!;
      it.exjunpyoNo = cells[3] || it.exjunpyoNo;
    }
  }
  return Array.from(seen.values());
}

// ── 수집 범위(1-b) ─────────────────────────────────────────────
// 결재완료 목록은 한 쪽에 25건까지만 주고 쪽 넘기기가 주소로 안 된다 → 기간을 반으로 쪼개 25건 밑이 될 때까지 다시 묻는다.
export const EV_LIST_PAGE = 25;

/** YYYY-MM-DD 에 날수를 더한다(달력 날짜만, 시간대 무관). */
export function evAddDays(d: string, n: number): string {
  const [y, m, dd] = d.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, dd + n));
  return t.toISOString().slice(0, 10);
}

/** 두 날짜 사이 날수(to - from). */
export function evDaysBetween(from: string, to: string): number {
  const a = Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10));
  const b = Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10));
  return Math.round((b - a) / 86400000);
}

/** 수집 기간 — 오늘 기준 상신일자 최근 3개월(같은 날짜, 달 끝은 줄임) ~ 오늘(설계 4.5). */
export function evCollectRange(today: string, months = 3): { from: string; to: string } {
  const [y, m, d] = today.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 - months, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return { from: t.toISOString().slice(0, 10), to: today };
}

/**
 * 기간 안의 결재완료 목록을 빠짐없이 모은다. list 는 한 기간을 묻는 함수(최대 25건).
 * 25건이 꽉 차면 반으로 나눠 다시 묻는다. 하루에 25건 이상이면 더 못 나누므로 full 에 그 날을 적는다.
 */
export async function evListAll(
  from: string, to: string, list: (from: string, to: string) => Promise<EvListItem[]>,
): Promise<{ items: EvListItem[]; full: string[] }> {
  const seen = new Map<string, EvListItem>();
  const full: string[] = [];
  const walk = async (a: string, b: string): Promise<void> => {
    const got = await list(a, b);
    if (got.length >= EV_LIST_PAGE && evDaysBetween(a, b) > 0) {
      const mid = evAddDays(a, Math.floor(evDaysBetween(a, b) / 2));
      await walk(a, mid);
      await walk(evAddDays(mid, 1), b);
      return;
    }
    if (got.length >= EV_LIST_PAGE) full.push(a);
    for (const it of got) if (!seen.has(it.wfNo)) seen.set(it.wfNo, it);
  };
  await walk(from, to);
  return { items: Array.from(seen.values()), full };
}

/**
 * 책갈피 단추 내용(1-b). 열쇠와 JAYTAX 주소를 창에 넣고 /inbang/collect.js 를 불러온다.
 * 열쇠는 주소(질의문)에 싣지 않는다 — ERP·JAYTAX 서버 기록에 남지 않게.
 */
export function evBookmarklet(key: string, origin: string): string {
  if (!/^[0-9a-f]{32,128}$/.test(key)) throw new Error('열쇠 모양이 이상합니다');
  if (!/^https?:\/\/[A-Za-z0-9.:-]+$/.test(origin)) throw new Error('주소 모양이 이상합니다');
  return `javascript:(function(){window.__INBANG={k:'${key}',o:'${origin}'};var s=document.createElement('script');s.src='${origin}/inbang/collect.js?t='+Date.now();document.body.appendChild(s);})();void 0`;
}
