-- 0236 표준 보고서 틀 — 종류 이름 「SPC」→「유한회사」, 계속감사·초도감사 구분(사용자 2026-12-15)
--   PEF·유한회사 × 계속·초도 — 초도감사 틀은 전기 칸·감사보고서 문단이 계속감사와 다르다.
alter table public.dsd_template drop constraint if exists dsd_template_kind_check;
update public.dsd_template set kind = '유한회사' where kind = 'SPC';
alter table public.dsd_template add constraint dsd_template_kind_check check (kind in ('PEF', '유한회사'));
alter table public.dsd_template add column if not exists audit_type text not null default '계속'
  check (audit_type in ('계속', '초도'));
comment on column public.dsd_template.audit_type is '계속감사(전기 감사보고서가 있는 회사) · 초도감사(첫 감사 — 전기 비감사·신설) 틀이 다르다';
