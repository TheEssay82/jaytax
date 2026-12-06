-- 경영자확인서 별첨 정비(2026-12-07) — 실무에서 받는 「경영자확인서 별첨파일_…」 에 맞춘 파일 종류
--   pledge = 담보및지급보증명세서 · adjNa = 미반영수정사항집계표 · adjCo = 회사제시수정사항집계표
--   adj(수정사항집계표 한 파일) 는 작년(FY25) 올린 것을 그대로 두려고 남긴다
alter table public.audit_rep_file drop constraint if exists audit_rep_file_kind_check;
alter table public.audit_rep_file add constraint audit_rep_file_kind_check
  check (kind in ('letter', 'bank', 'rp', 'adj', 'fs', 'signed', 'pledge', 'adjNa', 'adjCo'));
