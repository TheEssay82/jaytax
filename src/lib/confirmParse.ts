// 조회서 명세 업로드 파싱 — 순수(서버 없이 Node 에서 테스트한다). 읽기(SheetJS)는 confirmExcel.parseItemsFile 이 한다.
import { ITEM_KINDS, DEFAULT_CONTACT, methodFromText, type ItemKind } from './confirmKinds';
import type { ItemInput } from './confirmApi';

// ── 업로드 파싱 (읽기는 SheetJS 로 충분) ────────────────────
export interface ParseResult {
  items: ItemInput[];
  /** 무시했거나 고쳐 읽은 행 안내 — 사용자에게 그대로 보여준다 */
  warnings: string[];
}

/** 헤더 행을 찾는다. '금융기관명' 열(옛 양식은 '거래처명' 칸에 금융기관을 적었으므로 이것도 허용)이 있으면 읽는다. */
function findHeaderRow(rows: unknown[][]): number {
  for (let i = 0; i < Math.min(rows.length, 15); i++) {
    const cells = (rows[i] || []).map((c) => String(c ?? '').replace(/\s/g, ''));
    // 「구분」 — 인덕 금융거래조회서 xlsm 의 Control sheet 는 같은 열을 「용도」라고 적는다(인코어 FY26, 2026-12-01).
    if (cells.some((c) => c === '금융기관명' || c === '거래처명') && cells.some((c) => c === '구분' || c === '용도')) return i;
  }
  return -1;
}

/**
 * 머리 줄 — 두 줄 머리면 아래 줄을 앞세운다. Control sheet 는 「담당자」(H7:K7) 아래에 직책·성명·전화번호·팩스번호(8행)가 있다.
 * 아래 줄이 머리인지는 금융기관명 칸이 비었는지로 본다(자료 줄이면 금융기관명이 있다).
 */
export function headerNames(rows: unknown[][], h: number): { names: string[]; skip: number } {
  const top = (rows[h] || []).map((c) => String(c ?? '').replace(/\s/g, ''));
  const iName = top.findIndex((c) => c === '금융기관명' || c === '거래처명');
  const next = (rows[h + 1] || []).map((c) => String(c ?? '').replace(/\s/g, ''));
  const sub = next.some(Boolean) && !next[iName] && next.some((c) => /^(직책|성명|담당자명?|전화번호|팩스번호|부서)$/.test(c));
  if (!sub) return { names: top, skip: 0 };
  const n = Math.max(top.length, next.length);
  return { names: Array.from({ length: n }, (_, k) => next[k] || top[k] || ''), skip: 1 };
}

/** 조회방식 값 — 「전자조회」·「FAX조회」·「서면조회」. 머리가 없는 열(Control sheet M열)에서 찾는다. */
const WAY_RE = /^(전자|FAX|팩스|서면|우편|방문)\s*조회$/i;

/** 시트 고르기 — 이름이 Control sheet 인 것 먼저, 아니면 명세 머리가 있는 첫 시트(xlsm 은 첫 시트가 「기본정보입력」이다). */
export function pickItemsSheet(sheets: { name: string; rows: unknown[][] }[]): { name: string; rows: unknown[][] } | null {
  const ok = (s: { rows: unknown[][] }) => findHeaderRow(s.rows) >= 0;
  return sheets.find((s) => /control\s*sheet/i.test(s.name) && ok(s)) ?? sheets.find(ok) ?? null;
}

const norm = (v: unknown) => String(v ?? '').trim();

/** 조서 꼬리말(1차/2차 회수율 확인란) — 여기서부터는 조회처 명세가 아니다. */
const FOOTER = ['1차회수율', '2차회수율', '확인및조치', '합계', '일자', '담당', '서명', '발송', '회수'];
function isFooterRow(first: string, kindRaw: string, institution: string): boolean {
  const strip = (v: string) => v.replace(/\s/g, '');
  // 합계·발송·회수 같은 꼬리말 라벨은 보통 첫 열에 있다.
  return [first, kindRaw, institution].map(strip).some((v) => FOOTER.includes(v));
}

/** 구분 값 보정 — 2025 파일의 '증권회사·보험회사·여신전문금융회사·비은행금융회사' 표기를 흡수 */
function normalizeKind(raw: string): ItemKind | null {
  const s = raw.replace(/\s/g, '');
  if (!s) return null;
  if ((ITEM_KINDS as readonly string[]).includes(s)) return s as ItemKind;
  if (s.startsWith('은행')) return '은행';
  if (s.startsWith('증권')) return '증권';
  if (s.startsWith('보증')) return '보증기관';
  if (s.startsWith('여신')) return '여신전문';
  if (s.startsWith('비은행')) return '비은행금융';
  if (s.startsWith('보험')) return '보험';
  return null;
}

/** 시트 한 장의 줄들 → 조회처 명세(순수 — 테스트한다). */
export function parseItemRows(rows: unknown[][]): ParseResult {
  const h = findHeaderRow(rows);
  if (h < 0) {
    throw new Error("양식을 알아볼 수 없습니다. '구분'과 '금융기관명' 열이 있는 양식을 올려 주세요.");
  }
  const { names: head, skip } = headerNames(rows, h);
  const col = (...names: string[]) => head.findIndex((c) => names.includes(c));
  const colStarts = (w: string) => head.findIndex((c) => c.startsWith(w));

  const cKind = col('구분') >= 0 ? col('구분') : col('용도');
  // '금융기관명'을 최우선으로 찾는다. '거래처'는 이 시스템에서 '감사대상 회사'를 뜻하므로
  // 금융기관 열로 오인하면 안 된다. 옛 control sheet 가 금융기관을 '거래처명' 칸에 적어둔 경우에만
  // (금융기관명 열이 아예 없을 때) 그 열을 대신 읽는다.
  const cInstitution = col('금융기관명');
  const cLegacyName = col('거래처명');
  const cName = cInstitution >= 0 ? cInstitution : cLegacyName;
  const usedLegacyName = cInstitution < 0 && cLegacyName >= 0;
  let cWay = col('조회방식');
  // 머리 없는 조회방식 열 — 값이 「전자조회·FAX조회·서면조회」인 열(Control sheet M열).
  if (cWay < 0) {
    const width = Math.max(...rows.slice(h + 1 + skip).map((r) => (r || []).length), 0);
    for (let k = 0; k < width && cWay < 0; k++) if (rows.slice(h + 1 + skip).some((r) => WAY_RE.test(norm((r || [])[k])))) cWay = k;
  }
  const cBranch = colStarts('지점명');
  const cFax = col('팩스번호', '팩스');
  const cAddr = col('주소');
  const cPost = col('우편번호');
  const cPhone = col('전화번호');
  const cDept = col('부서');
  const cPerson = col('담당자명', '담당자', '성명');
  const cTitle = col('직책');
  const cNote = col('비고', '특이사항');

  const items: ItemInput[] = [];
  const warnings: string[] = [];
  // 표기 정리는 행마다 알리면 시끄러우므로 매핑별로 묶어서 한 줄로 알린다.
  const fixed = new Map<string, number>();

  for (let i = h + 1 + skip; i < rows.length; i++) {
    const r = rows[i] || [];
    const institution = norm(r[cName]);
    if (!institution) continue; // 빈 행(양식의 여유 행)은 조용히 건너뛴다
    if (institution.startsWith('（예시）') || institution.startsWith('(예시)')) continue; // 빈 양식의 예시행
    const kindRaw = norm(r[cKind]);
    if (isFooterRow(norm(r[0]), kindRaw, institution)) break; // 조서 꼬리말(회수율 확인란)부터는 명세가 아니다
    const kind = normalizeKind(kindRaw);
    if (!kind) {
      warnings.push(`${i + 1}행 '${institution}' — 구분('${kindRaw}')을 알 수 없어 건너뜀`);
      continue;
    }
    if (kindRaw.replace(/\s/g, '') !== kind) {
      const key = `'${kindRaw}' → '${kind}'`;
      fixed.set(key, (fixed.get(key) ?? 0) + 1);
    }

    const addr = cAddr >= 0 ? norm(r[cAddr]) : '';
    const way = cWay >= 0 ? norm(r[cWay]) : '';
    // 조회방식 열이 없던 2025 양식은 주소칸에 '전자조회'라고 적어 구분했다. 둘 다 인식한다.
    // 조회방식 — 「전자조회·우편·FAX조회·서면조회」(서면 = 우편). 열이 없던 2025 양식은 주소칸에 '전자조회'를 적었다.
    const method = methodFromText(way) ?? (addr.replace(/\s/g, '') === '전자조회' ? '전자' : '우편');
    const isElectronic = method === '전자';
    // Control sheet 의 지점명·팩스·조회방식(FAX·서면)은 들 칸이 없어 부서·비고에 남긴다.
    const branch = cBranch >= 0 ? norm(r[cBranch]) : '';
    const fax = cFax >= 0 ? norm(r[cFax]) : '';
    // 조회방식은 이제 제 칸(method)이 있다 — 비고에는 팩스번호만(「우편」이 내려받고 올릴 때마다 붙던 것, 2026-12-01).
    const extra = fax ? `FAX ${fax}` : '';

    items.push({
      seq: items.length + 1,
      kind,
      institution,
      isElectronic,
      method,
      address: isElectronic ? '' : addr,
      postalCode: isElectronic || cPost < 0 ? '' : norm(r[cPost]),
      phone: cPhone >= 0 ? norm(r[cPhone]) : '',
      dept: (cDept >= 0 ? norm(r[cDept]) : '') || branch,
      contactName: (cPerson >= 0 ? norm(r[cPerson]) : '') || DEFAULT_CONTACT,
      contactTitle: cTitle >= 0 ? norm(r[cTitle]) : '',
      note: [cNote >= 0 ? norm(r[cNote]) : '', extra].filter(Boolean).join(' · '),
    });
  }

  if (!items.length) throw new Error('읽어들일 조회처가 없습니다. 금융기관명이 채워진 행이 있는지 확인해 주세요.');
  // 표기 정리는 묶음 안내를 앞에 둔다(개별 문제 행보다 덜 급한 정보라서).
  const summaryMsg = [...fixed.entries()].map(([k, n]) => `구분 표기 정리 ${k} ${n}건`);
  const legacy = usedLegacyName
    ? ['옛 양식의 ‘거래처명’ 칸을 금융기관명으로 읽었습니다(이 시스템에서 거래처는 감사대상 회사를 뜻합니다).']
    : [];
  return { items, warnings: [...legacy, ...summaryMsg, ...warnings] };
}

// ── 인덕 금융거래조회서 xlsm 의 「Control sheet」 모양으로 내보내기(사용자 2026-12-01) ─────────────
// 조회처 목록은 JAYTAX 한 곳에서 고치고, 조회서 본문·봉투 출력은 xlsm(매크로)이 맡는다. 내려받은 파일의 B9:M 을
// xlsm Control sheet 의 B9 에 「값 붙여넣기」하면 된다 — 그래서 열·행 자리를 xlsm 과 똑같이 둔다.
//   A No.(수식 — 붙이지 않음) B 용도 C 금융기관명 D 지점명 E 지점/본점/부 F 우편번호 G 주소 H 직책 I 성명 J 전화번호 K 팩스번호 L 회수여부 M 조회방식
// 용도는 xlsm 입력 규칙의 글자 그대로(매크로가 이 글자로 은행·증권… 양식 시트를 고른다).
export const CONTROL_FIRST_ROW = 9;
export const CONTROL_LAST_ROW = 98;
const PURPOSE: Record<ItemKind, string> = {
  은행: '은행', 증권: '증권회사', 보험: '보험회사', 여신전문: '여신전문금융회사', 보증기관: '보증기관', 비은행금융: '비은행금융회사',
};
const WAY_TEXT: Record<string, string> = { 전자: '전자조회', FAX: 'FAX조회', 우편: '서면조회' };

/** 조회처 → Control sheet 한 줄(A..M, 13칸). 팩스번호는 비고의 「FAX 02-…」에서 꺼낸다(업로드 때 거기 넣었다). */
export function controlSheetRow(it: ItemInput, no: number): (string | number)[] {
  const m = it.method ?? (it.isElectronic ? '전자' : '우편');
  const fax = /FAX\s*([\d-]{7,})/i.exec(it.note ?? '')?.[1] ?? '';
  const paper = m !== '전자';
  return [
    no, PURPOSE[it.kind] ?? it.kind, it.institution, it.dept ?? '', '',
    paper ? it.postalCode : '', paper ? it.address : '',
    it.contactTitle ?? '', paper ? it.contactName : '',
    it.phone ?? '', fax, '', WAY_TEXT[m] ?? '',
  ];
}
