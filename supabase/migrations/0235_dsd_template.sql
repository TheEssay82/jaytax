-- 0235 주석·DSD — PEF·SPC **표준 보고서 틀**(dsd_template)
--
-- 왜: 초도감사 펀드·SPC 는 작년 보고서가 없다. 비슷한 회사 보고서를 「다른 회사 보고서를 틀로」 쓰는데,
-- 그 파일을 찾는 일과 남의 회사 숫자가 든 파일을 돌려 쓰는 일이 남는다.
--
-- ⚠️ 「파일은 서버에 두지 않는다」 원칙의 **두 번째 예외**(첫째 = 0147 표준주석엑셀).
--    사용자 결정 2026-12-15: 「비운 틀만 서버 보관」 — 회사·상대방 이름, 주소·전화, 금액을 브라우저에서
--    지운 뒤(dsdTemplate.sanitizeDsd) 그 결과만 올린다. 원본 DSD 는 올리지 않는다.
--
-- 접근: 외부인·심리실 체험 계정은 못 본다(0169 의 저장소 제한이 이 버킷을 막는다). 조회전용은 읽기만.

insert into storage.buckets (id, name, public, file_size_limit)
values ('dsd-templates', 'dsd-templates', false, 20971520)
on conflict (id) do nothing;

drop policy if exists "dsd_templates_read" on storage.objects;
create policy "dsd_templates_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'dsd-templates' and not public.is_external());

drop policy if exists "dsd_templates_insert" on storage.objects;
create policy "dsd_templates_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'dsd-templates' and not public.is_external() and not public.is_readonly() and not public.is_sandbox());

drop policy if exists "dsd_templates_delete" on storage.objects;
create policy "dsd_templates_delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'dsd-templates' and not public.is_external() and not public.is_readonly() and not public.is_sandbox());

create table if not exists public.dsd_template (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null check (kind in ('PEF', 'SPC')),
  title          text not null,
  placeholder    text not null default '○○○',          -- 틀의 회사 이름 자리 — ① 「바꿀 회사 이름」
  base_note      text not null default '',             -- 무엇을 바탕으로 만들었나(「오큘러스제1호 FY2025」)
  storage_path   text not null,                        -- 'dsd-templates' 버킷 안 경로 (kind/uuid.dsd)
  file_name      text not null default '',
  file_size      bigint not null default 0,
  note_count     integer not null default 0,
  uploaded_by    uuid references auth.users(id) on delete set null,
  uploaded_email text,
  created_at     timestamptz not null default now()
);
comment on table public.dsd_template is
  'PEF·SPC 표준 보고서 틀 — 이름·금액을 지운 DSD. 초도감사 건이 ① 에서 「다른 회사 보고서를 틀로」 쓴다.';

alter table public.dsd_template enable row level security;
drop policy if exists dsd_template_sel on public.dsd_template;
create policy dsd_template_sel on public.dsd_template for select
  using (not public.is_external());
drop policy if exists dsd_template_write on public.dsd_template;
create policy dsd_template_write on public.dsd_template for all
  using (not public.is_external() and not public.is_readonly() and not public.is_sandbox())
  with check (not public.is_external() and not public.is_readonly() and not public.is_sandbox());
