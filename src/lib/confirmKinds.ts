// 조회처 구분·기본 담당자 — 서버 없이 쓰는 값만(조회서 파싱을 Node 에서 테스트하려고 confirmApi 에서 뗐다).

/** 조회처 구분 — 2025년 실데이터 기준 6종 */
export const ITEM_KINDS = ['은행', '보험', '보증기관', '증권', '여신전문', '비은행금융'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];

/** 거래처담당자 기본값 — 대부분의 조회서가 수신자를 특정하지 않는다 */
export const DEFAULT_CONTACT = '금융기관조회서담당자';
