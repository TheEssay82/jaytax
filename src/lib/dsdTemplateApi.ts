// PEF·유한회사 표준 보고서 틀(dsd_template · 'dsd-templates' 버킷, 0235) — 이름·금액을 지운 DSD 만 둔다.
// 지우는 일은 브라우저에서(dsdTemplate.sanitizeDsd). 여기로 오는 바이트는 이미 지운 것이다.
import { supabase } from './supabase';
import type { TemplateKind, AuditType } from './dsdTemplate';

const BUCKET = 'dsd-templates';

export interface DsdTemplate {
  id: string;
  kind: TemplateKind;
  auditType: AuditType;
  title: string;
  placeholder: string;
  baseNote: string;
  storagePath: string;
  fileName: string;
  fileSize: number;
  noteCount: number;
  uploadedEmail: string | null;
  createdAt: string;
}

type Row = {
  id: string; kind: string; audit_type: string; title: string; placeholder: string; base_note: string; storage_path: string;
  file_name: string; file_size: number; note_count: number; uploaded_email: string | null; created_at: string;
};
const SEL = 'id, kind, audit_type, title, placeholder, base_note, storage_path, file_name, file_size, note_count, uploaded_email, created_at';
const toTpl = (r: Row): DsdTemplate => ({
  id: r.id, kind: r.kind === '유한회사' ? '유한회사' : 'PEF', auditType: r.audit_type === '초도' ? '초도' : '계속', title: r.title, placeholder: r.placeholder, baseNote: r.base_note,
  storagePath: r.storage_path, fileName: r.file_name, fileSize: r.file_size, noteCount: r.note_count,
  uploadedEmail: r.uploaded_email, createdAt: r.created_at,
});

export async function listTemplates(): Promise<DsdTemplate[]> {
  const { data, error } = await supabase.from('dsd_template').select(SEL).order('kind').order('audit_type').order('created_at', { ascending: false });
  if (error) throw new Error(error.message);
  return (data as unknown as Row[]).map(toTpl);
}

export async function saveTemplate(t: {
  kind: TemplateKind; auditType: AuditType; title: string; placeholder: string; baseNote: string; noteCount: number; bytes: Uint8Array;
}): Promise<DsdTemplate> {
  const { data: u } = await supabase.auth.getUser();
  const path = `${t.kind === 'PEF' ? 'pef' : 'llc'}/${crypto.randomUUID()}.dsd`;   // 저장키는 영문
  const { error: upErr } = await supabase.storage.from(BUCKET)
    .upload(path, new Blob([t.bytes as BlobPart], { type: 'application/octet-stream' }), { upsert: false });
  if (upErr) throw new Error(upErr.message);
  const { data, error } = await supabase.from('dsd_template').insert({
    kind: t.kind, audit_type: t.auditType, title: t.title, placeholder: t.placeholder, base_note: t.baseNote, storage_path: path,
    file_name: `${t.title}.dsd`, file_size: t.bytes.length, note_count: t.noteCount,
    uploaded_by: u.user?.id ?? null, uploaded_email: u.user?.email ?? null,
  }).select(SEL).single();
  if (error) {
    await supabase.storage.from(BUCKET).remove([path]);   // 고아 파일을 남기지 않는다
    throw new Error(error.message);
  }
  return toTpl(data as unknown as Row);
}

export async function deleteTemplate(t: Pick<DsdTemplate, 'id' | 'storagePath'>): Promise<void> {
  const { error } = await supabase.from('dsd_template').delete().eq('id', t.id);
  if (error) throw new Error(error.message);
  await supabase.storage.from(BUCKET).remove([t.storagePath]);
}

export async function templateBytes(t: Pick<DsdTemplate, 'storagePath'>): Promise<Uint8Array> {
  const { data, error } = await supabase.storage.from(BUCKET).download(t.storagePath);
  if (error || !data) throw new Error(error?.message ?? '틀을 내려받지 못했습니다.');
  return new Uint8Array(await data.arrayBuffer());
}
