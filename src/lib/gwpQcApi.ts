// 계획조서 진행 대시보드 — 품질관리실 확인 파일·Audit Lobby 기록(0220, 사용자 2026-12-02).
import { strFromU8, strToU8 } from 'fflate';
import { supabase } from './supabase';
import type { Catalog } from './gwpCatalog';
import type { StageNo } from './gwpStage';
import { parseQc, clientKey, colLetter } from './gwpQc';
import { unzip, zip, sheetEntries } from './xlsxTransplant';
import { setCells } from './xlsxCells';
import { pickKind, type AuditKind } from './auditKind';

const BUCKET = 'gwp';

export interface QcFile { id: string; fy: number; partner: string; storagePath: string; fileName: string; createdAt: string }
export interface QcRowRec { id: string; fileId: string; rowNo: number; contractNo: string; clientName: string; detail: string; periodFrom: string; periodTo: string; partner: string; cpa: string; engagementId: string | null; note: string | null; overrides: Record<string, string> }
export interface LobbyRec { engagementId: string; stage: StageNo; downloadedVersion: number | null; downloadedAt: string | null; downloadedEmail: string | null; uploadedOn: string | null; uploadedEmail: string | null }
export interface EngLite { id: string; entityName: string; fy: number; scope: string }

async function myEmail(): Promise<string | null> {
  return (await supabase.auth.getUser()).data.user?.email ?? null;
}

/** 이 해의 작업 건(별도 먼저) — 회사 이름으로 짝짓는다. */
export async function listEngLite(fy: number): Promise<EngLite[]> {
  const { data, error } = await supabase.from('dsd_engagement').select('id, fy, scope, biz_entity(name)').eq('fy', fy);
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown as { id: string; fy: number; scope: string; biz_entity: { name: string } | null }[])
    .map((r) => ({ id: r.id, fy: r.fy, scope: r.scope, entityName: r.biz_entity?.name ?? '' }));
}

/** 품질관리실 파일을 올린다 — 원본은 gwp 버킷 qc/, 그 담당이사의 줄만 회사 목록으로. */
export async function uploadQcFile(fy: number, partner: string, file: File): Promise<QcFile> {
  const XLSX = await import('xlsx');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const wb = XLSX.read(bytes, { type: 'array' });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' }) as unknown[][];
  const q = parseQc(rows);
  const mine = q.rows.filter((r) => r.partner === partner);
  if (!mine.length) throw new Error(`이 파일에 담당이사 「${partner}」 줄이 없습니다 — 있는 담당이사: ${q.partners.slice(0, 10).join(', ')}…`);
  const path = `qc/${fy}/${crypto.randomUUID()}.xlsx`;
  const up = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  if (up.error) throw new Error(up.error.message);
  const { data: f, error } = await supabase.from('gwp_qc_file')
    .insert({ fy, partner, storage_path: path, file_name: file.name, uploaded_email: await myEmail() }).select('*').single();
  if (error) throw new Error(error.message);
  const engs = (await listEngLite(fy)).filter((e) => e.scope === '별도');
  const byKey = new Map(engs.map((e) => [clientKey(e.entityName), e.id]));
  const recs = mine.map((r) => ({
    file_id: f.id, row_no: r.rowNo, contract_no: r.contractNo, client_name: r.clientName, detail: r.detail,
    period_from: r.periodFrom, period_to: r.periodTo, partner: r.partner, cpa: r.cpa,
    engagement_id: byKey.get(clientKey(r.clientName)) ?? null,
  }));
  const { error: e2 } = await supabase.from('gwp_qc_row').insert(recs);
  if (e2) throw new Error(e2.message);
  return toFile(f);
}

type FileRow = { id: string; fy: number; partner: string; storage_path: string; file_name: string; created_at: string };
const toFile = (f: FileRow): QcFile => ({ id: f.id, fy: f.fy, partner: f.partner, storagePath: f.storage_path, fileName: f.file_name, createdAt: f.created_at });

/** 이 해의 담당이사별 마지막 파일 */
export async function listQcFiles(fy: number): Promise<QcFile[]> {
  const { data, error } = await supabase.from('gwp_qc_file').select('*').eq('fy', fy).order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  const seen = new Set<string>();
  return ((data ?? []) as FileRow[]).filter((f) => (seen.has(f.partner) ? false : (seen.add(f.partner), true))).map(toFile);
}

export async function listQcRows(fileId: string): Promise<QcRowRec[]> {
  const { data, error } = await supabase.from('gwp_qc_row').select('*').eq('file_id', fileId).order('row_no');
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    id: r.id as string, fileId: r.file_id as string, rowNo: r.row_no as number, contractNo: (r.contract_no as string) ?? '',
    clientName: r.client_name as string, detail: (r.detail as string) ?? '', periodFrom: (r.period_from as string) ?? '', periodTo: (r.period_to as string) ?? '',
    partner: (r.partner as string) ?? '', cpa: (r.cpa as string) ?? '', engagementId: (r.engagement_id as string) ?? null, note: (r.note as string) ?? null,
    overrides: (r.overrides as Record<string, string>) ?? {},
  }));
}

/** 회사별 갈음 — code 를 별도 파일(docx)로 올림(value='docx'), null 이면 해제. */
export async function setQcRowOverride(row: QcRowRec, code: string, value: string | null): Promise<void> {
  const next = { ...row.overrides };
  if (value) next[code] = value; else delete next[code];
  const { error } = await supabase.from('gwp_qc_row').update({ overrides: next }).eq('id', row.id);
  if (error) throw new Error(error.message);
}

export async function setQcRowEngagement(rowId: string, engagementId: string | null): Promise<void> {
  const { error } = await supabase.from('gwp_qc_row').update({ engagement_id: engagementId }).eq('id', rowId);
  if (error) throw new Error(error.message);
}

/** 작업 건마다 최신 판 카탈로그·판 번호 */
export async function latestCatalogs(ids: string[]): Promise<Map<string, { version: number; catalog: Catalog; fileName: string }>> {
  const out = new Map<string, { version: number; catalog: Catalog; fileName: string }>();
  if (!ids.length) return out;
  const { data, error } = await supabase.from('gwp_book').select('engagement_id, version, catalog, file_name').in('engagement_id', ids).order('version', { ascending: false });
  if (error) throw new Error(error.message);
  for (const r of (data ?? []) as { engagement_id: string; version: number; catalog: Catalog; file_name: string }[]) {
    if (!out.has(r.engagement_id)) out.set(r.engagement_id, { version: r.version, catalog: r.catalog, fileName: r.file_name });
  }
  return out;
}

export async function listBasis(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const { data, error } = await supabase.from('gwp_year').select('engagement_id, audit_basis').in('engagement_id', ids);
  if (error) throw new Error(error.message);
  return new Map(((data ?? []) as { engagement_id: string; audit_basis: string }[]).map((r) => [r.engagement_id, r.audit_basis]));
}

// ── Audit Lobby 기록 ────────────────────────────────────
export async function listLobby(ids: string[]): Promise<LobbyRec[]> {
  if (!ids.length) return [];
  const { data, error } = await supabase.from('gwp_lobby').select('*').in('engagement_id', ids);
  if (error) throw new Error(error.message);
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    engagementId: r.engagement_id as string, stage: r.stage as StageNo, downloadedVersion: (r.downloaded_version as number) ?? null,
    downloadedAt: (r.downloaded_at as string) ?? null, downloadedEmail: (r.downloaded_email as string) ?? null,
    uploadedOn: (r.uploaded_on as string) ?? null, uploadedEmail: (r.uploaded_email as string) ?? null,
  }));
}

/** 「📤 Audit Lobby 올리기」로 내려받을 때 — 판·시각만(올림 완료는 그대로 둔다). */
export async function recordLobbyDownload(engagementId: string, stage: StageNo, version: number): Promise<void> {
  const { error } = await supabase.from('gwp_lobby').upsert({
    engagement_id: engagementId, stage, downloaded_version: version, downloaded_at: new Date().toISOString(),
    downloaded_email: await myEmail(), updated_at: new Date().toISOString(),
  }, { onConflict: 'engagement_id,stage' });
  if (error) throw new Error(error.message);
}

/** 대시보드의 「올림 완료」 — 날짜(없으면 지움). */
export async function setLobbyUploaded(engagementId: string, stage: StageNo, on: string | null): Promise<void> {
  const { error } = await supabase.from('gwp_lobby').upsert({
    engagement_id: engagementId, stage, uploaded_on: on, uploaded_email: on ? await myEmail() : null, updated_at: new Date().toISOString(),
  }, { onConflict: 'engagement_id,stage' });
  if (error) throw new Error(error.message);
}

/** 원본 품질관리실 파일의 그 줄들에 글을 써서 돌려준다(첫 시트). cells: rowNo → [{col(0부터), text}] */
export async function fillQcFile(file: QcFile, cells: Map<number, { col: number; text: string }[]>): Promise<Uint8Array> {
  const { data, error } = await supabase.storage.from(BUCKET).download(file.storagePath);
  if (error || !data) throw new Error(error?.message ?? '원본 파일을 받지 못했습니다.');
  const files = unzip(new Uint8Array(await data.arrayBuffer()));
  const first = sheetEntries(files)[0];
  // 「O」·「해당없음」만 쓴다 — 빈 칸으로 덮어 사람이 적어 둔 것을 지우지 않는다.
  const edits = [...cells].flatMap(([row, list]) => list.filter((c) => c.text).map((c) => ({ ref: `${colLetter(c.col)}${row}`, text: c.text })));
  files[first.part] = strToU8(setCells(strFromU8(files[first.part]), edits));
  return zip(files);
}

// ── 감사 구분(상장·외감·임의·PEF·SPC) ─────────────────────
/**
 * 회사별 감사 구분 — 📅 기말감사일정 줄이 먼저, 없으면 감사계약 비고(사용자 2026-12-06). 키 = `${fy}:${entityId}`.
 * 임의·PEF·SPC 는 Audit Lobby 대신 기말 뒤 IBCENTER 심리요청에 첨부한다(auditKind.ts).
 */
export async function listAuditKinds(fys: number[]): Promise<Map<string, AuditKind>> {
  const out = new Map<string, AuditKind>();
  if (!fys.length) return out;
  const [sch, con] = await Promise.all([
    supabase.from('audit_schedule_item').select('fiscal_year, entity_id, kind').in('fiscal_year', fys),
    supabase.from('biz_sales_contract').select('fiscal_year, entity_id, note').eq('category_code', 'AUD.AUDIT').in('fiscal_year', fys),
  ]);
  // 일정 표를 못 읽는 계정(체험 등)도 있다 — 그러면 계약만으로.
  const sRows = sch.error ? [] : ((sch.data ?? []) as { fiscal_year: number; entity_id: string | null; kind: string }[]);
  if (con.error) throw new Error(con.error.message);
  const cRows = (con.data ?? []) as { fiscal_year: number; entity_id: string; note: string | null }[];
  const keys = new Set([...sRows.filter((r) => r.entity_id).map((r) => `${r.fiscal_year}:${r.entity_id}`), ...cRows.map((r) => `${r.fiscal_year}:${r.entity_id}`)]);
  for (const k of keys) {
    const of = (r: { fiscal_year: number; entity_id: string | null }) => `${r.fiscal_year}:${r.entity_id}` === k;
    out.set(k, pickKind(sRows.filter(of).map((r) => r.kind), cRows.filter(of).map((r) => r.note)));
  }
  return out;
}
