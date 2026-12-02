-- 0220 계획조서 진행 대시보드(사용자 2026-12-02 「감사계획까지(~2000번대) 일반관리조서 업로드가 끝났음을 알려주는 업무진행 dashboard」).
-- ① gwp_lobby — Audit Lobby 올리기 기록. 「📤 Audit Lobby 올리기」로 섹션 파일을 내려받으면 판·시각이 자동으로,
--    실제로 올린 뒤 대시보드에서 「올림 완료」를 사람이 체크한다(JAYTAX 는 Audit Lobby 를 직접 볼 수 없다).
-- ② gwp_qc_file / gwp_qc_row — 품질관리실 「감사필수절차수행및조서화확인_담당이사명.xlsx」를 올려 담당이사의 회사 목록으로 쓰고,
--    같은 양식에 결과(O·해당없음)를 채워 내려받는다. 원본 파일은 gwp 버킷 qc/ 에 둔다.
create table if not exists public.gwp_lobby (
  engagement_id uuid not null references public.dsd_engagement(id) on delete cascade,
  stage int not null check (stage in (1, 2, 3)),
  downloaded_version int,
  downloaded_at timestamptz,
  downloaded_email text,
  uploaded_on date,
  uploaded_email text,
  note text,
  updated_at timestamptz not null default now(),
  primary key (engagement_id, stage)
);
create table if not exists public.gwp_qc_file (
  id uuid primary key default gen_random_uuid(),
  fy int not null,
  partner text not null,
  storage_path text not null,
  file_name text not null,
  uploaded_email text,
  created_at timestamptz not null default now()
);
create table if not exists public.gwp_qc_row (
  id uuid primary key default gen_random_uuid(),
  file_id uuid not null references public.gwp_qc_file(id) on delete cascade,
  row_no int not null,                 -- 원본 시트의 줄(내보낼 때 그 줄에 쓴다)
  contract_no text,
  client_name text not null,
  detail text,
  period_from text,
  period_to text,
  partner text,
  cpa text,
  engagement_id uuid references public.dsd_engagement(id) on delete set null,
  note text,
  unique (file_id, row_no)
);
alter table public.gwp_lobby enable row level security;
alter table public.gwp_qc_file enable row level security;
alter table public.gwp_qc_row enable row level security;
do $$ declare t text; begin
  foreach t in array array['gwp_lobby','gwp_qc_file','gwp_qc_row'] loop
    execute format('drop policy if exists %1$s_sel on public.%1$s', t);
    execute format('create policy %1$s_sel on public.%1$s for select using (public.is_audit_staff())', t);
    execute format('drop policy if exists %1$s_ins on public.%1$s', t);
    execute format('create policy %1$s_ins on public.%1$s for insert with check (public.is_audit_staff() and not public.is_readonly())', t);
    execute format('drop policy if exists %1$s_upd on public.%1$s', t);
    execute format('create policy %1$s_upd on public.%1$s for update using (public.is_audit_staff() and not public.is_readonly()) with check (public.is_audit_staff() and not public.is_readonly())', t);
    execute format('drop policy if exists %1$s_del on public.%1$s', t);
    execute format('create policy %1$s_del on public.%1$s for delete using (public.is_audit_staff() and not public.is_readonly())', t);
  end loop;
end $$;
