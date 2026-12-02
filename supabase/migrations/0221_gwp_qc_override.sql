-- 0221 계획조서 진행 — 회사별 갈음(사용자 2026-12-02 「명진·주원의 2110-1 을 docx 로 갈음」).
-- overrides = { "2110-1": "docx" } — 그 조서는 워크북 시트 대신 별도 파일로 Audit Lobby 에 올린다(시트가 없어도 작성된 것으로 본다).
alter table public.gwp_qc_row add column if not exists overrides jsonb not null default '{}'::jsonb;
