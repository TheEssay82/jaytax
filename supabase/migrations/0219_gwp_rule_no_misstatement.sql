-- 0219 왜곡표시 집계표 「해당사항 없음」 고정 문구(사용자 2026-12-02 「8100B 결론 해당사항없음도」).
-- 2026 양식: 소규모 = 8100B, 일반·K-IFRS = 8100A(한공회 묶음 확인). 문구 종류 none — 표마다 예시 줄을 지우고 「해당사항 없음」.
-- 제목이 「왜곡표시 집계표」인 시트에서만 움직이므로(gwpRules.misstatementNone) 번호가 다른 해에도 엉뚱한 시트를 건드리지 않는다.
update public.gwp_paper_rule
   set phrases = '[{"kind": "none", "after": "", "label": "왜곡표시 없음"}]'::jsonb
 where (basis = '소규모감사기준' and code = '8100B') or (basis is null and code = '8100A');
