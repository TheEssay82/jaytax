-- 0216 조회서 — FAX 조회 준비 체크리스트 (사용자 2026-12-01, 현대캐피탈).
-- FAX 조회처는 보내기 전에 단계가 많다: 서면 조회서 양식 수령 → 스캔 → 첨부 5종(FAX 표지·조회서 표지·금융정보제공요구서·
-- 사업자등록증·인감증명서) → 하나팩스 송부. 단계별로 체크한 날짜를 { 단계키: 'YYYY-MM-DD' } 로 남긴다.
-- 하나팩스 송부 자체는 기존 「발송」 처리(sent·sent_date)가 맡는다.
alter table public.confirmation_items add column if not exists fax_checks jsonb not null default '{}'::jsonb;
comment on column public.confirmation_items.fax_checks is 'FAX 조회 준비 단계별 체크 날짜 {form,scan,cover,confCover,consent,bizReg,seal}';
