// 경영자확인서 묶음 — 읽고 쓰기(마이그 0226, 사용자 2026-12-06). 계산은 repLetter.ts.
// 파일은 'gwp' 비공개 버킷 rep/<fy>/<entity>/… — 올해 올린 확인서가 내년의 틀이 된다. 지우지 않고 쌓으며, 종류마다 최신 것을 쓴다.
import { supabase } from './supabase';
import { getTemplate, listTemplates, fileBytes } from './gwpApi';
import type { AuditBasis } from './gwpSetup';
import { bankRows, type RepKind } from './repLetter';
import { readWorkbook } from './xlsxRead';
import { pickMisstatements, type Misstate } from './repMisstate';
import type { CheckInput } from './repAttachCheck';
import { readPledges, readBills, type Pledges, type Bills, type Minute } from './repCollateral';
import { readRelated, type Related } from './repRelated';
import { listFiles, latestFile } from './gwpStageApi';
import type { AttachMode } from './repStatement';

const BUCKET = 'gwp';

export interface RepFile { id: string; fy: number; kind: RepKind; storagePath: string; fileName: string; fileSize: number; uploadedEmail: string | null; createdAt: string }
type Row = { id: string; fiscal_year: number; kind: RepKind; storage_path: string; file_name: string; file_size: number; uploaded_email: string | null; created_at: string };
const toFile = (r: Row): RepFile => ({ id: r.id, fy: r.fiscal_year, kind: r.kind, storagePath: r.storage_path, fileName: r.file_name, fileSize: r.file_size, uploadedEmail: r.uploaded_email, createdAt: r.created_at });

/** 그해·전년의 파일 — 최신이 앞 */
export async function listRepFiles(fy: number, entityId: string): Promise<RepFile[]> {
  const { data, error } = await supabase.from('audit_rep_file')
    .select('id, fiscal_year, kind, storage_path, file_name, file_size, uploaded_email, created_at')
    .eq('entity_id', entityId).in('fiscal_year', [fy - 1, fy]).order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data ?? []) as Row[]).map(toFile);
}

export async function uploadRepFile(fy: number, entityId: string, kind: RepKind, file: { name: string; bytes: Uint8Array; type?: string }): Promise<RepFile> {
  const { data: u } = await supabase.auth.getUser();
  const ext = (/\.([A-Za-z0-9]+)$/.exec(file.name)?.[1] ?? 'bin').toLowerCase();
  const path = `rep/${fy}/${entityId}/${kind}-${crypto.randomUUID()}.${ext}`;
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, new Blob([file.bytes as BlobPart], { type: file.type ?? 'application/octet-stream' }), { upsert: false });
  if (upErr) throw new Error(upErr.message);
  const { data, error } = await supabase.from('audit_rep_file').insert({
    fiscal_year: fy, entity_id: entityId, kind, storage_path: path, file_name: file.name, file_size: file.bytes.length,
    uploaded_email: u.user?.email ?? null,
  }).select('id, fiscal_year, kind, storage_path, file_name, file_size, uploaded_email, created_at').single();
  if (error) throw new Error(error.message);
  return toFile(data as Row);
}

export async function repBytes(f: RepFile): Promise<Uint8Array> {
  const { data, error } = await supabase.storage.from(BUCKET).download(f.storagePath);
  if (error || !data) throw new Error(error?.message ?? '파일을 내려받지 못했습니다.');
  return new Uint8Array(await data.arrayBuffer());
}

/** 조회서 메뉴의 그해 조회처 — 세트가 없으면 빈 배열 */
export async function bankItems(fy: number, entityId: string) {
  const { data, error } = await supabase.from('confirmations')
    .select('id, doc_clients!inner(entity_id), confirmation_items(seq, institution, is_electronic, address, dept)')
    .eq('fiscal_year', fy).eq('doc_clients.entity_id', entityId);
  if (error) throw new Error(error.message);
  const items = ((data ?? []) as unknown as { confirmation_items: { seq: number; institution: string; is_electronic: boolean; address: string | null; dept: string | null }[] }[])
    .flatMap((c) => c.confirmation_items ?? []);
  return bankRows(items);
}

/** 거래 금융기관 명세서 xlsx — 작년 실물 모양(제목 · 회사명 · NO/거래금융기관명/거래지점명/주소/비고 · 계) */
export async function buildBankXlsx(company: string, rows: ReturnType<typeof bankRows>): Promise<Uint8Array> {
  const mod = await import('exceljs');
  const ExcelJS = ((mod as unknown as { default?: unknown }).default ?? mod) as typeof import('exceljs');
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Sheet1', { pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  ws.columns = [{ width: 5 }, { width: 16 }, { width: 16 }, { width: 60 }, { width: 14 }];
  const font = { name: '맑은 고딕', size: 10 };
  const thin = { style: 'thin' as const };
  const box = { top: thin, left: thin, bottom: thin, right: thin };
  ws.mergeCells('A1:E1');
  Object.assign(ws.getCell('A1'), { value: '거래 금융기관 명세서', font: { ...font, size: 16, bold: true }, alignment: { horizontal: 'center' } });
  ws.getRow(1).height = 30;
  Object.assign(ws.getCell('E2'), { value: company, font, alignment: { horizontal: 'right' } });
  const head = ws.getRow(3);
  ['NO.', '거래금융기관명', '거래지점명', '주   소', '비고'].forEach((v, i) => {
    Object.assign(head.getCell(i + 1), { value: v, font: { ...font, bold: true }, alignment: { horizontal: 'center' }, border: box, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F2F2' } } });
  });
  rows.forEach((r, i) => {
    const row = ws.getRow(4 + i);
    [r.no, r.name, r.branch, r.address, r.note].forEach((v, j) => {
      Object.assign(row.getCell(j + 1), { value: v, font, border: box, alignment: { horizontal: j === 0 ? 'center' : 'left', vertical: 'middle' } });
    });
  });
  const tot = ws.getRow(4 + rows.length);
  for (let j = 1; j <= 5; j++) Object.assign(tot.getCell(j), { font: { ...font, bold: true }, border: box });
  tot.getCell(2).value = '계';
  tot.getCell(3).value = `${rows.length}곳`;
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

// ── 서면진술서(기본양식 8300A) ───────────────────────────────

const baseCache = new Map<string, { name: string; xml: string; docx: Uint8Array }>();
/** 서면진술서 양식 — A 일반(8300A) · B 통합감사(8300B, 내부회계관리제도 문구 추가) */
export type StForm = 'A' | 'B';

/**
 * 그해 표준양식 묶음에서 8300A(또는 8300B) 서면진술서 docx 를 꺼낸다(없으면 가장 가까운 앞 연도 묶음).
 * 묶음 zip 은 파일 이름이 cp949 라 fflate 가 latin1 로 읽지만 「8300A_」 는 ASCII 라 그대로 찾힌다.
 * 8300B 는 K-IFRS 묶음에만 있다(통합감사 = 상장·대형 → K-IFRS) — B 를 고르면 기준과 상관없이 K-IFRS 묶음에서 꺼낸다.
 */
export async function loadBaseStatement(fy: number, basisIn: AuditBasis, form: StForm = 'A'): Promise<{ name: string; xml: string; docx: Uint8Array; fy: number; basis: AuditBasis }> {
  const basis: AuditBasis = form === 'B' ? 'K-IFRS' : basisIn;
  let tpl = await getTemplate(fy, basis);
  if (!tpl) tpl = (await listTemplates()).filter((t) => t.basis === basis && t.fy <= fy).sort((a, b) => b.fy - a.fy)[0] ?? null;
  if (!tpl) throw new Error(`일반조서 표준양식(${basis}) 묶음이 없습니다 — ⚙ 기준표에서 묶음을 먼저 올려 주세요.`);
  const ck = `${tpl.storagePath}#${form}`;
  const hit = baseCache.get(ck);
  if (hit) return { ...hit, fy: tpl.fy, basis };
  const { unzipSync, strFromU8 } = await import('fflate');
  const files = unzipSync(await fileBytes(tpl.storagePath), { filter: (f) => (form === 'B' ? /(^|\/)8300B_[^/]*\.docx$/i : /(^|\/)8300A_[^/]*\.docx$/i).test(f.name) && !/\/~\$/.test(f.name) });
  const [name, docx] = Object.entries(files)[0] ?? [];
  if (!docx) throw new Error(`FY${tpl.fy} ${basis} 묶음에서 8300${form} 서면진술서(docx)를 찾지 못했습니다.`);
  const xml = strFromU8(unzipSync(docx, { filter: (f) => f.name === 'word/document.xml' })['word/document.xml']);
  const v = { name: name.split('/').pop() ?? name, xml, docx };
  baseCache.set(ck, v);
  return { ...v, fy: tpl.fy, basis };
}

/** 일반조서 판(xlsx)의 8100A 왜곡표시 집계표 → 미수정 왜곡표시. 시트가 없으면 null */
export async function bookMisstate(storagePath: string): Promise<Misstate | null> {
  return pickMisstatements(readWorkbook(await fileBytes(storagePath), (n) => /^\s*8100[A-C]/.test(n)));
}

/**
 * 별첨 1·2·4 — 일반조서 건에 올린 감사보고서 DSD 의 담보·견질·특수관계자 주석.
 * 당기 DSD(3차, 심리 뒤) 가 있으면 그것, 없으면 전기 DSD(1차) — 전기면 별첨4 목록만 쓴다(repStatement).
 */
export type DsdFrom = '당기DSD' | '전기DSD';
export interface DsdFacts {
  file: string; from: DsdFrom;
  /** 별첨4 */ related: Related | null;
  /** 별첨1 */ pledges: Pledges | null;
  /** 별첨2 */ bills: Bills;
}
/** 일반조서에 올린 감사보고서 DSD(당기 먼저, 없으면 전기) 한 번 읽어 별첨 1·2·4 거리를 */
export async function dsdFacts(engagementId: string, fy: number): Promise<DsdFacts | null> {
  const files = await listFiles(engagementId);
  const f = latestFile(files, '당기DSD', fy) ?? latestFile(files, '전기DSD', fy);
  if (!f) return null;
  const { unzipSync, strFromU8 } = await import('fflate');
  const body = unzipSync(await fileBytes(f.storagePath), { filter: (z) => z.name === 'contents.xml' })['contents.xml'];
  if (!body) throw new Error(`${f.fileName} 에 본문(contents.xml)이 없습니다.`);
  const xml = strFromU8(body);
  return { file: f.fileName, from: f.kind as DsdFrom, related: readRelated(xml), pledges: readPledges(xml), bills: readBills(xml) };
}

/** 작년 확인서(docx) 본문 xml — 참조용 */
export async function letterXml(f: RepFile): Promise<string> {
  if (!/\.docx$/i.test(f.fileName)) throw new Error(`작년 확인서가 docx 가 아닙니다(${f.fileName}).`);
  const { unzipSync, strFromU8 } = await import('fflate');
  const d = unzipSync(await repBytes(f), { filter: (x) => x.name === 'word/document.xml' })['word/document.xml'];
  if (!d) throw new Error('작년 확인서 docx 에 본문이 없습니다.');
  return strFromU8(d);
}

/** 고른 것을 docx 로 — 기본양식 docx 의 본문만 바꿔 끼운다 */
export async function statementDocx(baseDocx: Uint8Array, xml: string): Promise<Uint8Array> {
  const { unzipSync, zipSync, strToU8 } = await import('fflate');
  const files = unzipSync(baseDocx);
  files['word/document.xml'] = strToU8(xml);
  return zipSync(files);
}

export interface LetterState {
  picks: Record<string, boolean>;
  extras: string[];
  attach: Record<number, AttachMode>;
  fills: { company?: string; currency?: string; form?: StForm; /** 별첨5 의사록 목록 — 해마다 새로(내년으로 넘기지 않는다) */ minutes?: Minute[] };
  questionLine: boolean;
  finalAt: string | null;
}
export const EMPTY_LETTER: LetterState = { picks: {}, extras: [], attach: {}, fills: {}, questionLine: false, finalAt: null };

/** 그해·전년 고른 것 */
export async function getLetterStates(fy: number, entityId: string): Promise<{ cur: LetterState | null; prev: LetterState | null }> {
  const { data, error } = await supabase.from('audit_rep_letter').select('fiscal_year, picks, extras, attach, fills, question_line, final_at')
    .eq('entity_id', entityId).in('fiscal_year', [fy - 1, fy]);
  if (error) throw new Error(error.message);
  const to = (r: Record<string, unknown>): LetterState => ({
    picks: (r.picks as Record<string, boolean>) ?? {}, extras: (r.extras as string[]) ?? [],
    attach: (r.attach as Record<number, AttachMode>) ?? {}, fills: (r.fills as LetterState['fills']) ?? {},
    questionLine: r.question_line === true, finalAt: (r.final_at as string) ?? null,
  });
  const rows = (data ?? []) as Record<string, unknown>[];
  const c = rows.find((r) => r.fiscal_year === fy); const p = rows.find((r) => r.fiscal_year === fy - 1);
  return { cur: c ? to(c) : null, prev: p ? to(p) : null };
}

export async function saveLetterState(fy: number, entityId: string, s: LetterState): Promise<void> {
  const { error } = await supabase.from('audit_rep_letter').upsert({
    fiscal_year: fy, entity_id: entityId, picks: s.picks, extras: s.extras, attach: s.attach, fills: s.fills,
    question_line: s.questionLine, final_at: s.finalAt,
  }, { onConflict: 'fiscal_year,entity_id' });
  if (error) throw new Error(error.message);
}

// ── 별첨 1·2·5 전 거래처 점검표 ───────────────────────────
/** 그해 일반조서 회사들 → 점검표 입력. DSD 다운로드가 있어 4곳씩 나눠 읽는다. */
export async function attachCheckInputs(
  list: { id: string; fy: number; entityId: string; company: string; kind: string; periodTo: string | null }[],
  onStep?: (done: number, total: number) => void,
): Promise<CheckInput[]> {
  const out: CheckInput[] = new Array(list.length);
  let done = 0;
  const one = async (e: (typeof list)[number], k: number) => {
    const end = e.periodTo ?? `${e.fy}-12-31`;
    const d = new Date(`${end}T00:00:00`); d.setFullYear(d.getFullYear() - 1); d.setDate(d.getDate() + 1);
    const fyStart = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const [facts, ls] = await Promise.all([
      dsdFacts(e.id, e.fy).then((v) => ({ v })).catch((x: unknown) => ({ v: null, err: x instanceof Error ? x.message : 'DSD 를 읽지 못했습니다' })),
      getLetterStates(e.fy, e.entityId).catch(() => ({ cur: null, prev: null })),
    ]);
    const cur = ls.cur;
    out[k] = {
      company: e.company, kind: e.kind, fyStart,
      dsd: facts.v ? { file: facts.v.file, from: facts.v.from, pledges: facts.v.pledges, bills: facts.v.bills } : null,
      dsdErr: 'err' in facts ? facts.err : undefined,
      attach: cur?.attach ?? {}, minutes: cur?.fills.minutes ?? [], finalAt: cur?.finalAt ?? null,
    };
    onStep?.(++done, list.length);
  };
  for (let i = 0; i < list.length; i += 4) await Promise.all(list.slice(i, i + 4).map((e, j) => one(e, i + j)));
  return out;
}
