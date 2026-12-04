// 일반조서 — 서버에 두는 것: 표준양식 묶음(연도×기준)과 회사 조서 워크북(작업 건×판).
//
// 파일은 'gwp' 비공개 버킷(감사팀만, 마이그 0148). 회사 조서는 **판이 쌓일 뿐 지우지 않는다**(외감법 제19조).
// 목록(catalog)은 브라우저에서 읽어 함께 저장한다 — 화면에서 파일을 내려받지 않고도 상태를 본다.
import { supabase } from './supabase';
import type { Catalog } from './gwpCatalog';
import type { TemplateCatalog } from './gwpTemplate';
import type { AuditBasis } from './gwpSetup';
import { stampBook } from './gwpStamp';

const BUCKET = 'gwp';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** 사람이 읽는 크기 — 「2.2MB」·「345KB」. */
export function fmtKb(n: number): string {
  return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)}MB` : `${Math.max(1, Math.round(n / 1024))}KB`;
}

export interface GwpTemplate {
  id: string;
  fy: number;
  basis: AuditBasis;
  storagePath: string;
  fileName: string;
  fileSize: number;
  catalog: TemplateCatalog;
  note: string | null;
  uploadedEmail: string | null;
  updatedAt: string;
}
type TplRow = {
  id: string; fy: number; basis: AuditBasis; storage_path: string; file_name: string; file_size: number;
  catalog: TemplateCatalog; note: string | null; uploaded_email: string | null; updated_at: string;
};
const TPL_SEL = 'id, fy, basis, storage_path, file_name, file_size, catalog, note, uploaded_email, updated_at';
function toTpl(r: TplRow): GwpTemplate {
  return {
    id: r.id, fy: r.fy, basis: r.basis, storagePath: r.storage_path, fileName: r.file_name, fileSize: r.file_size,
    catalog: r.catalog ?? { files: [], sheets: [], skipped: [] }, note: r.note, uploadedEmail: r.uploaded_email, updatedAt: r.updated_at,
  };
}

export async function listTemplates(): Promise<GwpTemplate[]> {
  const { data, error } = await supabase.from('gwp_template').select(TPL_SEL)
    .order('fy', { ascending: false }).order('basis');
  if (error) throw error;
  return ((data ?? []) as unknown as TplRow[]).map(toTpl);
}

export async function getTemplate(fy: number, basis: AuditBasis): Promise<GwpTemplate | null> {
  const { data, error } = await supabase.from('gwp_template').select(TPL_SEL).eq('fy', fy).eq('basis', basis).maybeSingle();
  if (error) throw error;
  return data ? toTpl(data as unknown as TplRow) : null;
}

/** 묶음을 등록한다 — 같은 연도·기준이 있으면 바꾼다(양식은 조서가 아니라 바꿔도 된다). */
export async function saveTemplate(
  fy: number, basis: AuditBasis, file: { name: string; bytes: Uint8Array }, catalog: TemplateCatalog, note?: string,
): Promise<GwpTemplate> {
  const { data: u } = await supabase.auth.getUser();
  const old = await getTemplate(fy, basis);
  const path = `templates/${fy}-${crypto.randomUUID()}.zip`;
  const blob = new Blob([file.bytes as BlobPart], { type: 'application/zip' });
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, blob, { upsert: false });
  if (upErr) throw new Error(upErr.message);
  const { data, error } = await supabase.from('gwp_template').upsert({
    fy, basis, storage_path: path, file_name: file.name, file_size: file.bytes.length, catalog,
    note: note ?? old?.note ?? null, uploaded_by: u.user?.id ?? null, uploaded_email: u.user?.email ?? null,
  }, { onConflict: 'fy,basis' }).select(TPL_SEL).single();
  if (error) throw new Error(error.message);
  // 옛 묶음 파일은 남겨 둔다(지우기 정책 없음). 행이 새 경로를 가리키므로 쓰이지 않을 뿐이다.
  return toTpl(data as unknown as TplRow);
}

export async function deleteTemplate(t: GwpTemplate): Promise<void> {
  const { error } = await supabase.from('gwp_template').delete().eq('id', t.id);
  if (error) throw new Error(error.message);
}

export async function fileBytes(storagePath: string): Promise<Uint8Array> {
  const { data, error } = await supabase.storage.from(BUCKET).download(storagePath);
  if (error || !data) throw new Error(error?.message ?? '파일을 내려받지 못했습니다.');
  return new Uint8Array(await data.arrayBuffer());
}

export async function fileUrl(storagePath: string, downloadName: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(storagePath, 120, { download: downloadName });
  if (error || !data) throw new Error(error?.message ?? '내려받을 주소를 만들지 못했습니다.');
  return data.signedUrl;
}

// ── 회사 조서 워크북 ─────────────────────────────────────────────
export type BookKind = '이월본' | '작업중' | '최종본';

export interface GwpBook {
  id: string;
  engagementId: string;
  version: number;
  kind: BookKind;
  storagePath: string;
  fileName: string;
  fileSize: number;
  catalog: Catalog;
  memo: string | null;
  uploadedEmail: string | null;
  createdAt: string;
}
type BookRow = {
  id: string; engagement_id: string; version: number; kind: BookKind; storage_path: string; file_name: string;
  file_size: number; catalog: Catalog; memo: string | null; uploaded_email: string | null; created_at: string;
};
const BOOK_SEL = 'id, engagement_id, version, kind, storage_path, file_name, file_size, catalog, memo, uploaded_email, created_at';
const EMPTY_CAT: Catalog = { company: '', closing: '', period: '', reportDate: '', sheets: [], index: [] };
function toBook(r: BookRow): GwpBook {
  return {
    id: r.id, engagementId: r.engagement_id, version: r.version, kind: r.kind, storagePath: r.storage_path,
    fileName: r.file_name, fileSize: r.file_size, catalog: r.catalog ?? EMPTY_CAT, memo: r.memo,
    uploadedEmail: r.uploaded_email, createdAt: r.created_at,
  };
}

/** 판 목록 — 최신이 앞. */
export async function listBooks(engagementId: string): Promise<GwpBook[]> {
  const { data, error } = await supabase.from('gwp_book').select(BOOK_SEL)
    .eq('engagement_id', engagementId).order('version', { ascending: false });
  if (error) throw error;
  return ((data ?? []) as unknown as BookRow[]).map(toBook);
}

/** 이어받을 판 — 최종본이 있으면 그것, 없으면 최신 판. */
export function pickBase(books: GwpBook[]): GwpBook | null {
  return books.find((b) => b.kind === '최종본') ?? books[0] ?? null;
}

/** 새 판을 올린다. 판 번호는 그 건의 마지막 + 1. */
export async function addBook(
  engagementId: string, kind: BookKind, file: { name: string; bytes: Uint8Array }, catalog: Catalog, memo?: string,
): Promise<GwpBook & { bytes: Uint8Array }> {
  const { data: u } = await supabase.auth.getUser();
  const had = await listBooks(engagementId);
  const version = (had[0]?.version ?? 0) + 1;
  // 판 도장 — 내려받아 고친 파일을 다시 올릴 때 「몇 판에서 받았는지」 알아본다(gwpStamp, 2026-12-05).
  const bytes = stampBook(file.bytes, { engagementId, version });
  const path = `books/${engagementId}/v${version}-${crypto.randomUUID()}.xlsx`;
  const blob = new Blob([bytes as BlobPart], { type: XLSX });
  const { error: upErr } = await supabase.storage.from(BUCKET).upload(path, blob, { upsert: false });
  if (upErr) throw new Error(upErr.message);
  const { data, error } = await supabase.from('gwp_book').insert({
    engagement_id: engagementId, version, kind, storage_path: path, file_name: file.name,
    file_size: bytes.length, catalog, memo: memo ?? null,
    uploaded_by: u.user?.id ?? null, uploaded_email: u.user?.email ?? null,
  }).select(BOOK_SEL).single();
  if (error) throw new Error(error.message);
  return { ...toBook(data as unknown as BookRow), bytes };
}

/** 고칠 수 있는 것은 판의 종류(최종본 표시)와 메모뿐 — 나머지는 서버 트리거가 막는다. */
export async function setBookKind(id: string, kind: BookKind, memo?: string | null): Promise<void> {
  const row: Record<string, unknown> = { kind };
  if (memo !== undefined) row.memo = memo;
  const { error } = await supabase.from('gwp_book').update(row).eq('id', id);
  if (error) throw new Error(error.message);
}

/** 웹 조서가 빌려 쓰는 판(2120A) — applyWebPapers 의 borrowed 로 넘길 바이트. */
export async function borrowedBooks(items: { def: { borrowOf?(d: unknown): { engagementId: string; version: number } | null }; data: unknown }[]): Promise<Map<string, Uint8Array>> {
  const out = new Map<string, Uint8Array>();
  for (const { def, data } of items) {
    const b = def.borrowOf?.(data);
    if (!b || out.has(`${b.engagementId}#${b.version}`)) continue;
    const bk = (await listBooks(b.engagementId)).find((x) => x.version === b.version);
    if (!bk) throw new Error(`빌린 판(v${b.version})을 찾지 못했습니다 — 그 회사 판이 지워졌는지 보세요.`);
    out.set(`${b.engagementId}#${b.version}`, await fileBytes(bk.storagePath));
  }
  return out;
}

/** 체크·문구를 빌려 올 다른 회사 판(사용자 2026-12-01) — 판이 있는 다른 작업 건마다 하나(최종본, 없으면 최신). 같은 조서 기준 먼저, 가까운 해 먼저. */
export interface BookSource { engagementId: string; entity: string; fy: number; basis: string | null; sameBasis: boolean; book: GwpBook }
export async function bookSources(engagementId: string): Promise<BookSource[]> {
  const [{ data: bk, error }, { data: ys, error: e2 }, { data: es, error: e3 }] = await Promise.all([
    supabase.from('gwp_book').select('id, engagement_id, version, kind, storage_path, file_name, file_size, memo, uploaded_email, created_at').order('version', { ascending: false }),
    supabase.from('gwp_year').select('engagement_id, audit_basis'),
    supabase.from('dsd_engagement').select('id, fy, biz_entity(name)'),
  ]);
  if (error || e2 || e3) throw new Error((error ?? e2 ?? e3)!.message);
  const basis = new Map(((ys ?? []) as { engagement_id: string; audit_basis: string }[]).map((y) => [y.engagement_id, y.audit_basis]));
  const eng = new Map(((es ?? []) as unknown as { id: string; fy: number; biz_entity: { name: string } | null }[]).map((e) => [e.id, e]));
  const mine = basis.get(engagementId) ?? null;
  const best = new Map<string, BookRow>();
  for (const r of (bk ?? []) as unknown as BookRow[]) {
    if (r.engagement_id === engagementId) continue;
    const had = best.get(r.engagement_id);
    if (!had || (r.kind === '최종본' && had.kind !== '최종본')) best.set(r.engagement_id, { ...r, catalog: EMPTY_CAT });
  }
  return [...best.values()].map((r) => {
    const e = eng.get(r.engagement_id);
    const b = basis.get(r.engagement_id) ?? null;
    return { engagementId: r.engagement_id, entity: e?.biz_entity?.name ?? '(이름 없음)', fy: e?.fy ?? 0, basis: b, sameBasis: !!mine && b === mine, book: toBook(r) };
  }).sort((a, b) => Number(b.sameBasis) - Number(a.sameBasis) || b.fy - a.fy || a.entity.localeCompare(b.entity, 'ko'));
}

/** 조서 규칙(0217) — 감사팀만 읽는다. */
export async function listPaperRules(): Promise<import('./gwpRules').PaperRule[]> {
  const { data, error } = await supabase.from('gwp_paper_rule')
    .select('id, basis, code, title, section, stages, carry, applies, condition, note, phrases, since_fy, until_fy, sort, updated_at, updated_email').order('sort');
  if (error) throw new Error(error.message);
  type R = { id: string; updated_at: string; updated_email: string | null; basis: string | null; code: string; title: string | null; section: string | null; stages: string[] | null; carry: string | null; applies: string | null; condition: string | null; note: string | null; phrases: unknown; since_fy: number | null; until_fy: number | null; sort: number };
  return ((data ?? []) as R[]).map((r) => ({
    id: r.id, updatedAt: r.updated_at, updatedEmail: r.updated_email,
    basis: r.basis, code: r.code, title: r.title, section: r.section, stages: r.stages ?? [], carry: r.carry, applies: r.applies,
    condition: r.condition, note: r.note, phrases: Array.isArray(r.phrases) ? r.phrases as import('./gwpRules').Phrase[] : [],
    sinceFy: r.since_fy, untilFy: r.until_fy, sort: r.sort,
  }));
}

/** 조서 규칙 저장 — id 가 있으면 고치고 없으면 새로(0218 감사팀 쓰기). 같은 (기준·번호·시작 연도)는 하나뿐이다. */
export async function savePaperRule(r: import('./gwpRules').PaperRule): Promise<void> {
  const row = {
    basis: r.basis || null, code: r.code.trim(), title: r.title?.trim() || null, section: r.section || null,
    stages: r.stages, carry: r.carry || null, applies: r.applies || null, condition: r.condition?.trim() || null,
    note: r.note?.trim() || null, phrases: r.phrases, since_fy: r.sinceFy ?? null, until_fy: r.untilFy ?? null, sort: r.sort,
  };
  if (!row.code) throw new Error('조서 번호를 적으세요.');
  const q = r.id ? supabase.from('gwp_paper_rule').update(row).eq('id', r.id).select('id') : supabase.from('gwp_paper_rule').insert(row).select('id');
  const { data, error } = await q;
  if (error) throw new Error(/duplicate|unique/i.test(error.message) ? `같은 기준·번호·시작 연도의 규칙이 이미 있습니다(${row.basis ?? '모든 기준'} · ${row.code} · ${row.since_fy ?? '처음부터'}).` : error.message);
  if (!data?.length) throw new Error('저장하지 못했습니다 — 권한이 없거나 쓰기 잠금 계정입니다.');
}
export async function deletePaperRule(id: string): Promise<void> {
  const { data, error } = await supabase.from('gwp_paper_rule').delete().eq('id', id).select('id');
  if (error) throw new Error(error.message);
  if (!data?.length) throw new Error('지우지 못했습니다 — 권한이 없거나 쓰기 잠금 계정입니다.');
}

/**
 * 파일을 받아 제 이름으로 저장한다 — 서명 주소(fileUrl)를 새 창으로 열면 브라우저가 한글 이름을 「%EC%9D%BC…」로
 * 저장했다(사용자 2026-12-02 「다운로드시 엑셀파일이 첨부처럼 저장됩니다」).
 */
export async function downloadFile(storagePath: string, fileName: string): Promise<void> {
  const bytes = await fileBytes(storagePath);
  const type = /\.xlsx$/i.test(fileName) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    : /\.zip$/i.test(fileName) ? 'application/zip' : 'application/octet-stream';
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
