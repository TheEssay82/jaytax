-- 0218 조서 규칙 화면 편집(사용자 2026-12-02 「규칙 편집 화면도 만들어주세요」).
-- ③ 표준 절차(0156)와 같은 권한 — 감사팀이 고치고(쓰기 잠금 계정 제외), 고친 사람·때를 남긴다.
alter table public.gwp_paper_rule add column if not exists updated_by uuid;
alter table public.gwp_paper_rule add column if not exists updated_email text;

create or replace function public.gwp_paper_rule_stamp()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  new.updated_email := (select email from auth.users where id = auth.uid());
  return new;
end; $$;
revoke all on function public.gwp_paper_rule_stamp() from public, anon, authenticated;

drop trigger if exists gwp_paper_rule_stamp on public.gwp_paper_rule;
create trigger gwp_paper_rule_stamp before insert or update on public.gwp_paper_rule
  for each row execute function public.gwp_paper_rule_stamp();

drop policy if exists gwp_paper_rule_ins on public.gwp_paper_rule;
create policy gwp_paper_rule_ins on public.gwp_paper_rule for insert
  with check (public.is_audit_staff() and not public.is_readonly());
drop policy if exists gwp_paper_rule_upd on public.gwp_paper_rule;
create policy gwp_paper_rule_upd on public.gwp_paper_rule for update
  using (public.is_audit_staff() and not public.is_readonly())
  with check (public.is_audit_staff() and not public.is_readonly());
drop policy if exists gwp_paper_rule_del on public.gwp_paper_rule;
create policy gwp_paper_rule_del on public.gwp_paper_rule for delete
  using (public.is_audit_staff() and not public.is_readonly());
