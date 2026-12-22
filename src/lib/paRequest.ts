// 결산지원 방 — 요청자료 엑셀을 읽는 규칙(설계: docs/결산지원방/설계.md §3).
//
// 엑셀이 원본이다. 인덕이 쓰는 요청자료 엑셀을 올리면 목록이 생기고, 다시 올리면 **No 를 열쇠로**
// 문구 · 기한만 고친다. 상태 · 파일 · 대화는 시스템이 원본이라 엑셀의 「수령여부」는 읽지 않는다.
// 엑셀에서 빠진 No 는 지우지 않고 닫는다(파일이 붙어 있을 수 있다).
//
// 머리글로 열을 찾는다 — 열 위치에 기대지 않는다. 실물(넵튠 FY2026 4Q)은 첫 시트 4행이 머리:
//   NO | Category | Data Request List | 용도 | 요청 대상 | 기한(안) | 수령여부 | 비고
import type { SheetData, CellValue } from './xlsxRead';

export const PA_STATUSES = ['요청', '제출', '확인', '보완요청', '해당없음'] as const;
export type PaStatus = (typeof PA_STATUSES)[number];

export const PA_PERIODS = ['온기', '반기', '1분기', '3분기'] as const;
export type PaPeriod = (typeof PA_PERIODS)[number];
export const PA_SCOPES = ['별도', '연결'] as const;
export type PaScope = (typeof PA_SCOPES)[number];

/** 엑셀 한 줄 = 요청 한 건. */
export interface PaRequestRow {
  no: number;
  category: string;
  content: string;
  reason: string;
  target: string;
  dueText: string;
  /** 「기한(안)」이 날짜로 읽힐 때만(YYYY-MM-DD). 「12월 중」 같은 글이면 null. */
  dueDate: string | null;
  /** 엑셀 「비고」 — 인덕 내부 메모. 회사에는 보이지 않는다. */
  memo: string;
}

export interface PaParseResult {
  sheet: string;
  headerRow: number;
  rows: PaRequestRow[];
  warnings: string[];
}

type Field = 'no' | 'category' | 'content' | 'reason' | 'target' | 'due' | 'memo';

/** 머리글 → 칸. 위에서부터 처음 맞는 것. 「수령여부」는 일부러 없다. */
const HEADS: [Field, RegExp][] = [
  ['no', /^(no\.?|번호|순번)$/i],
  ['content', /data\s*request|request\s*list|요청\s*(내용|자료|사항)/i],
  ['category', /^(category|구분|분류)$/i],
  ['reason', /용도|목적|사유|이유|purpose/i],
  ['target', /요청\s*대상|^대상$|제출\s*자/i],
  ['due', /기한|due/i],
  ['memo', /비고|메모|remark|note/i],
];

const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

function cellText(v: CellValue | undefined): string {
  if (!v) return '';
  if (v.text != null) return norm(v.text);
  if (v.num != null) return String(v.num);
  return '';
}

function colNum(c: string): number { let n = 0; for (const ch of c) n = n * 26 + ch.charCodeAt(0) - 64; return n; }

/** 시트를 줄 → (열 → 값) 으로. */
function byRow(sheet: SheetData): Map<number, Map<number, CellValue>> {
  const out = new Map<number, Map<number, CellValue>>();
  for (const [addr, v] of sheet.cells) {
    const m = /^([A-Z]+)(\d+)$/.exec(addr);
    if (!m) continue;
    const r = Number(m[2]);
    if (!out.has(r)) out.set(r, new Map());
    out.get(r)!.set(colNum(m[1]), v);
  }
  return out;
}

/** 엑셀 일련번호(1900 체계) → YYYY-MM-DD. */
function serialToIso(n: number): string {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000);
  return d.toISOString().slice(0, 10);
}

/** 기한 칸 → 날짜. 분명한 날짜만 — 「12월 중」 「가능한 빨리」 「1번과 함께」는 null. */
export function paDueDate(v: CellValue | undefined): string | null {
  if (!v) return null;
  if (v.num != null && v.text == null) {
    return v.num > 30000 && v.num < 80000 ? serialToIso(v.num) : null;
  }
  const t = cellText(v);
  const m = /^(20\d{2})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?\.?$/.exec(t);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** 머리글 줄과 칸 자리를 찾는다 — NO 와 요청 내용 칸이 함께 있는 첫 줄. */
function findHeader(rows: Map<number, Map<number, CellValue>>): { row: number; cols: Map<Field, number> } | null {
  const nums = [...rows.keys()].sort((a, b) => a - b).slice(0, 40);
  for (const r of nums) {
    const cols = new Map<Field, number>();
    for (const [c, v] of [...rows.get(r)!.entries()].sort((a, b) => a[0] - b[0])) {
      const t = cellText(v);
      if (!t) continue;
      const hit = HEADS.find(([f, re]) => !cols.has(f) && re.test(t));
      if (hit) cols.set(hit[0], c);
    }
    if (cols.has('no') && cols.has('content')) return { row: r, cols };
  }
  return null;
}

/** 시트 하나를 읽는다. 머리글이 없으면 null. */
export function paRequestParseSheet(sheet: SheetData): PaParseResult | null {
  const rows = byRow(sheet);
  const head = findHeader(rows);
  if (!head) return null;
  const warnings: string[] = [];
  const out: PaRequestRow[] = [];
  const seen = new Set<number>();
  const get = (r: Map<number, CellValue>, f: Field) => {
    const c = head.cols.get(f);
    return c == null ? undefined : r.get(c);
  };
  for (const rn of [...rows.keys()].filter((r) => r > head.row).sort((a, b) => a - b)) {
    const r = rows.get(rn)!;
    const noCell = get(r, 'no');
    const content = cellText(get(r, 'content'));
    const noText = cellText(noCell);
    if (!noText && !content) continue;                     // 빈 줄
    const no = noCell?.num ?? (/^\d+$/.test(noText) ? Number(noText) : NaN);
    if (!Number.isInteger(no) || no <= 0) {
      if (content) warnings.push(`${rn}행: No 가 숫자가 아니라 건너뜀(「${noText || '빈칸'}」)`);
      continue;
    }
    if (!content) { warnings.push(`${rn}행: No.${no} 요청 내용이 비어 건너뜀`); continue; }
    if (seen.has(no)) { warnings.push(`${rn}행: No.${no} 가 두 번 — 앞의 것만 씀`); continue; }
    seen.add(no);
    const due = get(r, 'due');
    out.push({
      no,
      category: cellText(get(r, 'category')),
      content,
      reason: cellText(get(r, 'reason')),
      target: cellText(get(r, 'target')),
      dueText: due?.num != null && due.text == null && paDueDate(due) ? paDueDate(due)! : cellText(due),
      dueDate: paDueDate(due),
      memo: cellText(get(r, 'memo')),
    });
  }
  if (!head.cols.has('reason')) warnings.push('「용도」 칸을 찾지 못했습니다 — 필요한 이유가 비어 보입니다.');
  return { sheet: sheet.name, headerRow: head.row, rows: out, warnings };
}

/** 통합문서 — 보이는 시트 중 머리글이 있는 첫 시트(설계: 첫 시트). */
export function paRequestParse(sheets: SheetData[]): PaParseResult {
  const order = [...sheets.filter((s) => !s.hidden), ...sheets.filter((s) => s.hidden)];
  for (const s of order) {
    const r = paRequestParseSheet(s);
    if (r) return r;
  }
  throw new Error('요청자료 머리글(NO · Data Request List)을 찾지 못했습니다. 요청자료 양식의 엑셀인지 확인해 주세요.');
}

// ── 다시 올리기 ────────────────────────────────────────────────────────────

export interface PaExisting { id: string; no: number; closed: boolean }

export interface PaMergePlan {
  /** 새 No — 새 건으로 넣는다. */
  inserts: PaRequestRow[];
  /** 있는 No — 문구 · 기한만 고친다(상태 · 파일 · 대화는 그대로). 닫혀 있었으면 다시 연다. */
  updates: { id: string; row: PaRequestRow; reopen: boolean }[];
  /** 엑셀에서 빠진 No — 지우지 않고 닫는다. */
  closes: string[];
}

export function paRequestMerge(existing: PaExisting[], incoming: PaRequestRow[]): PaMergePlan {
  const byNo = new Map(existing.map((e) => [e.no, e]));
  const inNos = new Set(incoming.map((r) => r.no));
  const plan: PaMergePlan = { inserts: [], updates: [], closes: [] };
  for (const row of incoming) {
    const e = byNo.get(row.no);
    if (e) plan.updates.push({ id: e.id, row, reopen: e.closed });
    else plan.inserts.push(row);
  }
  for (const e of existing) if (!e.closed && !inNos.has(e.no)) plan.closes.push(e.id);
  return plan;
}

// ── 한 줄 요약 ─────────────────────────────────────────────────────────────

export interface PaSummaryInput { status: PaStatus; closed: boolean; dueDate: string | null }
export interface PaSummary { total: number; submitted: number; confirmed: number; supplement: number; na: number; overdue: number }

/** 전체 n건 · 제출 n · 확인 n · 보완요청 n · 기한 지남 n. 닫힌 건은 세지 않는다. */
export function paSummary(rows: PaSummaryInput[], today: string): PaSummary {
  const open = rows.filter((r) => !r.closed);
  return {
    total: open.length,
    submitted: open.filter((r) => r.status === '제출').length,
    confirmed: open.filter((r) => r.status === '확인').length,
    supplement: open.filter((r) => r.status === '보완요청').length,
    na: open.filter((r) => r.status === '해당없음').length,
    overdue: open.filter((r) => paOverdue(r, today)).length,
  };
}

/** 기한 지남 — 날짜로 읽힌 기한이 오늘 앞이고, 아직 받지 못한 건(요청 · 보완요청). */
export function paOverdue(r: PaSummaryInput, today: string): boolean {
  return !r.closed && !!r.dueDate && r.dueDate < today && (r.status === '요청' || r.status === '보완요청');
}

// ── 방 열쇠 · 주소 ─────────────────────────────────────────────────────────

export const PA_KEY_RE = /^[a-z0-9-]{2,60}$/;

/** /pa_<방키> → 방키. */
export function paKeyFromPath(path: string): string | null {
  const m = path.replace(/\/+$/, '').match(/^\/pa_([a-z0-9-]{2,60})$/i);
  return m ? m[1].toLowerCase() : null;
}

/** 방 열쇠 제안 — 「neptune-2026-온기-별도」 → 「neptune-2026-fy-sep」. */
export function paSuggestKey(slug: string, fy: number, period: PaPeriod, scope: PaScope): string {
  const p = { 온기: 'fy', 반기: 'h1', '1분기': 'q1', '3분기': 'q3' }[period];
  const s = scope === '별도' ? 'sep' : 'con';
  const base = slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  return `${base || 'room'}-${fy}-${p}-${s}`;
}

/** 저장 경로에 쓸 확장자 — 원래 이름은 표에 두고 경로에는 영문 · 숫자만. */
export function paFileExt(name: string): string {
  const m = /\.([A-Za-z0-9]{1,8})$/.exec(name);
  return m ? m[1].toLowerCase() : 'bin';
}

/** 「알림 받을 메일」 칸 글 → 주소 목록. 쉼표 · 세미콜론 · 줄바꿈 · 칸띄움으로 나누고, 겹침은 하나로. 틀린 주소는 bad 로. */
export function parseNotifyEmails(text: string): { emails: string[]; bad: string[] } {
  // 메일 프로그램에서 그대로 붙인 「이름<주소>, 이름<주소>」 꼴도 받는다 — 꺾쇠 안만 쓴다(2026-12-22).
  const parts = text.split(/[,;\n]+/).flatMap((seg) => {
    const inBr = [...seg.matchAll(/<([^<>]*)>/g)].map((m) => m[1].trim());
    return inBr.length ? inBr : seg.split(/\s+/);
  }).map((x) => x.trim()).filter(Boolean);
  const emails: string[] = []; const bad: string[] = [];
  for (const p of parts) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p)) { bad.push(p); continue; }
    if (!emails.some((e) => e.toLowerCase() === p.toLowerCase())) emails.push(p);
  }
  return { emails, bad };
}

// ── 결산지원 방 메일 결재(0248) ─────────────────────────────
export const PA_MAIL_KIND_LABEL: Record<string, string> = { pa_supplement: '보완 요청', pa_msg: '인덕회계법인 메모', pa_notice: '공지' };
const PA_MAIL_ORDER = ['pa_supplement', 'pa_msg', 'pa_notice'];
export interface PaMailPayload {
  recipientKey: string; emails?: string[]; cc?: string[];
  rooms?: { key: string; name: string }[];
  counts?: Record<string, number>;
  items?: { kind: string; detail: string | null; roomKey: string; at: string }[];
}

/** 승인하면 나갈 메일의 제목 · 본문(Edge 함수 pa-mail 과 같은 글 — 요청 항목 · 메모 글은 없다). */
export function paMailPreview(p: PaMailPayload, app = 'https://www.jaytax.co.kr'): { subject: string; text: string } {
  const items = p.items ?? [];
  const n = items.length;
  const countText = PA_MAIL_ORDER.map((k) => [k, items.filter((i) => i.kind === k).length] as const)
    .filter(([, c]) => c > 0).map(([k, c]) => `${PA_MAIL_KIND_LABEL[k]} ${c}건`).join(' · ');
  const rooms = p.rooms ?? [];
  const names = Array.from(new Set(rooms.map((r) => r.name.split(' FY')[0]))).join(', ');
  return {
    subject: `[인덕회계법인] 결산지원 방 — 새 알림 ${n}건 (${names})`,
    text: [
      `결산지원 방에 새 알림 ${n}건이 있습니다 (${countText}).`,
      '아래 주소에서 로그인(2단계 인증) 후 확인해 주세요.',
      ...rooms.map((r) => `· ${r.name}: ${app}/pa_${r.key}`),
    ].join('\n'),
  };
}
