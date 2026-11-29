-- 자료함 종류 「전기FS」 — 회사 제시 전기 재무제표 엑셀(초도 외감, 전기 감사보고서가 없을 때 전기 DSD 대신).
-- 태양빛 FY2026(2026-11-29): 2120A 분석적절차 · 2700A-2 계획단계 중요성의 전기 숫자를 회사 제시(미감사) 재무제표에서 받는다.
alter table public.engagement_file drop constraint if exists engagement_file_kind_check;
alter table public.engagement_file
  add constraint engagement_file_kind_check check (kind in ('전기DSD', '전기FS', '당기DSD', '수정전정산표', '정산표', '이월정산표'));
