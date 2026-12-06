// 경영자확인서 묶음 — 읽고 쓰기(마이그 0226, 사용자 2026-12-06). 계산은 repLetter.ts.
// 파일은 'gwp' 비공개 버킷 rep/<fy>/<entity>/… — 올해 올린 확인서가 내년의 틀이 된다. 지우지 않고 쌓으며, 종류마다 최신 것을 쓴다.
import { supabase } from './supabase';
import { rollLetterXml, bankRows, type RepKind, type RollOpts, type RollResult } from './repLetter';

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

/** 작년 확인서(docx) → 올해 본문. 틀이 docx 가 아니면(.doc 등) 거절한다. */
export async function buildLetter(template: RepFile, o: RollOpts): Promise<RollResult & { bytes: Uint8Array }> {
  if (!/\.docx$/i.test(template.fileName)) throw new Error(`틀이 docx 가 아닙니다(${template.fileName}) — Word 에서 docx 로 저장해 다시 올리세요.`);
  const { unzipSync, zipSync, strFromU8, strToU8 } = await import('fflate');
  const files = unzipSync(await repBytes(template));
  const doc = files['word/document.xml'];
  if (!doc) throw new Error('docx 안에 본문(word/document.xml)이 없습니다.');
  const r = rollLetterXml(strFromU8(doc), o);
  files['word/document.xml'] = strToU8(r.xml);
  return { ...r, bytes: zipSync(files) };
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
