-- 0223 일반조서 ⚙ 기준표는 최고관리자만 고친다(사용자 2026-12-05, 팀원 UI 점검 ⑥).
-- 표준양식·조서 규칙·표준 절차는 전 회사가 함께 쓰는 기준이라, 인당회계사(조현규·김준성·윤영미)가 실수로 지우거나 고치면
-- 모든 회사 이월·확정에 번진다. 보기(select)는 그대로 감사팀(is_audit_staff).
-- 예외: 표준 절차 「새 줄 넣기」는 감사팀 그대로 — 2120A 웹 조서의 [표준에 저장](표준에 없는 줄만 더함)을 팀원도 쓴다.
--       고치기·지우기는 최고관리자만.

-- 표준양식
drop policy if exists gwp_template_write on public.gwp_template;
create policy gwp_template_write on public.gwp_template for all
  using (public.is_superuser() and not public.is_readonly())
  with check (public.is_superuser() and not public.is_readonly());

-- 조서 규칙
drop policy if exists gwp_paper_rule_ins on public.gwp_paper_rule;
create policy gwp_paper_rule_ins on public.gwp_paper_rule for insert
  with check (public.is_superuser() and not public.is_readonly());
drop policy if exists gwp_paper_rule_upd on public.gwp_paper_rule;
create policy gwp_paper_rule_upd on public.gwp_paper_rule for update
  using (public.is_superuser() and not public.is_readonly())
  with check (public.is_superuser() and not public.is_readonly());
drop policy if exists gwp_paper_rule_del on public.gwp_paper_rule;
create policy gwp_paper_rule_del on public.gwp_paper_rule for delete
  using (public.is_superuser() and not public.is_readonly());

-- 표준 절차 — 넣기(gwp_proc_std_ins)는 0156 그대로 감사팀
drop policy if exists gwp_proc_std_upd on public.gwp_proc_std;
create policy gwp_proc_std_upd on public.gwp_proc_std for update
  using (public.is_superuser() and not public.is_readonly())
  with check (public.is_superuser() and not public.is_readonly());
drop policy if exists gwp_proc_std_del on public.gwp_proc_std;
create policy gwp_proc_std_del on public.gwp_proc_std for delete
  using (public.is_superuser() and not public.is_readonly());
