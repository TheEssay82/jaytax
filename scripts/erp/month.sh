#!/bin/bash
# ── 인덕 ERP 월별 4종 세트 — 기장24팀 + 감사팀 받고 JAYTAX 에 올리기까지 (맥용) ──
#   사용법:  scripts/erp/month.sh 2026-08      (달을 안 주면 전월)
#   크롬이 뜨면 계정으로 로그인해 주세요. 팀마다 프로필이 달라 각각 한 번씩 필요합니다.
#            기장24팀 = 1024 부서 계정 · 감사팀(2본부5팀) = 정우철
#   로그인은 매번 필요합니다(ERP 로그인은 세션 쿠키라 크롬을 닫으면 사라짐).
#   감사팀 로그인 한 번에 확정계약 4종(회계감사·임의감사·세무조정·용역)도 같이 받고,
#   끝에 확정계약 대사표(ERP·JAYTAX·청구관리·소득예측)를 만들어 JAYTAX 알림으로 남깁니다.
#   프로필 위치: ~/Library/Application Support/jaytax-erp-*

cd "$(dirname "$0")/../.." || exit 1

MONTHARG=()
if [ -n "$1" ]; then MONTHARG=(--month "$1"); fi

echo
echo "===== 기장24팀 ====="
node scripts/erp/fetch.mjs "${MONTHARG[@]}"

echo
echo "===== 감사팀 (2본부5팀) ====="
node scripts/erp/fetch.mjs --profile audit --bu 0205 --dept 감사팀 "${MONTHARG[@]}"

echo
echo "===== JAYTAX 에 올리기 ====="
# 받은 파일을 앱과 같은 규칙으로 DB 에 넣는다(원장·미수금대장·거래전표). 올리지 않으려면 NO_UPLOAD=1
if [ -n "$NO_UPLOAD" ]; then
  echo "NO_UPLOAD 이라 건너뜁니다. 나중에: npx tsx scripts/erp/upload.ts ${MONTHARG[*]}"
else
  npx tsx scripts/erp/upload.ts "${MONTHARG[@]}"
fi

echo
echo "===== 확정계약 대사 (ERP · JAYTAX · 청구관리 · 소득예측) ====="
# 아무것도 고치지 않는다 — 대사표(2본부5팀/확정계약/YYYYMM_계약대사.xlsx)와 「확인할 것」만. 알림을 끄려면 NO_UPLOAD=1
if [ -n "$NO_UPLOAD" ]; then
  node scripts/erp/contracts_recon.mjs "${MONTHARG[@]}"
else
  node scripts/erp/contracts_recon.mjs "${MONTHARG[@]}" --submit --report
fi
