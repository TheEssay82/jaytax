#!/bin/bash
# ── 인덕 ERP 월별 4종 세트 — 기장24팀 + 감사팀 한 번에 (맥용, month.cmd 와 같은 일) ──
#   사용법:  scripts/erp/month.sh 2026-08      (달을 안 주면 전월)
#   크롬이 뜨면 계정으로 로그인해 주세요. 팀마다 프로필이 달라 각각 한 번씩 필요합니다.
#            기장24팀 = 1024 부서 계정 · 감사팀(2본부5팀) = 정우철
#   세션은 프로필(~/Library/Application Support/jaytax-erp-*)에 남아 다음 달에는 로그인이 생략됩니다.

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
echo "끝났습니다. jaytax 기장등청구관리 > ERP 발행내역 대사에서 올리세요."
