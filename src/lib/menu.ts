// 앱 메뉴 구조와 '누가 어느 메뉴를 보는가'.
//
// AppShell 에서 떼어 냈다 — 사용자/계정관리의 **권한 현황** 화면이 같은 정의를 읽어야
// 화면과 설명이 어긋나지 않기 때문이다. 메뉴를 고치면 그 화면도 저절로 따라온다.
import type { Capability } from './roles';
import { can, PER_HEAD_ALLOWED_GROUPS, PER_HEAD_ALLOWED_ICONS, PER_HEAD_HIDDEN_TABS, EXTERNAL_ALLOWED_TABS, type Role } from './roles';

// ── 메뉴 구조 (대분류 → 하부메뉴) ───────────────────────────────
// children: 중분류가 하위 소분류를 가지면 클릭·호버 시 플라이아웃 서브메뉴로 펼친다(컨테이너 자체는 페이지 없음).
export type MenuItem = {
  id: string; label: string; cap?: Capability; children?: MenuItem[];
  /** 우측 아이콘 중 ⚙ 관리 단추 하나에 묶어 펼치는 것(2026-11-15 — 아이콘 줄이 길었다). */
  admin?: boolean;
  /** 드롭다운 안의 소제목. 바로 앞 항목과 다르면 그 위에 소제목 줄을 긋는다. */
  section?: string;
  /** 이 사람들에게는 내놓지 않는다(권한이 아니라 '볼 일이 없다'는 뜻의 가림). */
  hideFor?: readonly string[];
  /** 이 사람에게만 내놓는다. */
  onlyFor?: readonly string[];
};
export type MenuGroup = { id: string; label: string; items: MenuItem[] };

// 대분류 이름은 짧게(사용자 2026-11-15 「메뉴판이 너무 복잡하다」) — 옛 이름: 거래처관리 · 기장등청구관리 ·
// 세무조정수수료관리 · 회계및세무상담관리 · 감사업무관리 · 일반업무관리. 그룹 id 는 그대로다.
export const MENU_GROUPS: MenuGroup[] = [
  {
    id: 'clients-hub',
    label: '거래처',
    items: [
      { id: 'biz-register', label: '🏢 거래처등록' },
      { id: 'biz-contract', label: '📄 매출계약등록' },
      { id: 'biz-contacts', label: '👤 거래처담당자등록' },
    ],
  },
  {
    id: 'billing-req',
    label: '청구·수금',
    items: [
      { id: 'invoice-request', label: '🧾 발행요청 · 기장팀' },
      { id: 'audit-invoice', label: '🧾 발행요청 · 감사팀' },
      { id: 'erp-reconcile', label: '📥 ERP 발행내역 대사' },
      { id: 'receivable', label: '💰 수금·미수금' },
    ],
  },
  {
    id: 'billing',
    label: '세무조정수수료',
    items: [
      { id: 'targets', label: '🎯 세무조정 대상선정', cap: 'viewClients' },
      { id: 'wizard', label: '📝 청구서 작성' },
      { id: 'history', label: '📋 청구기록' },
      // 매출통계와 같은 성격이다 — 회계사·관리자가 보는 자리라 실무 담당자에게는 내놓지 않는다.
      { id: 'stats', label: '📊 통계', hideFor: ['김민섭', '김동주'] },
      { id: 'settings', label: '⚙️ 설정', cap: 'changeSettings' },
    ],
  },
  {
    id: 'advisory',
    label: '상담·검색',
    items: [
      { id: 'std-kifrs', label: '📚 회계기준 검색' },
      { id: 'std-tax', label: '⚖️ 세법 검색' },
      { id: 'consult', label: '🧑‍💼 상담진행' },
      { id: 'consult-log', label: '🗂️ 상담기록' },
      // 📁 자료실은 메뉴에서 뺐다(2026-09-05) — 올린 자료가 0건이었고,
      // 일반업무관리의 「자료실」(옛 증빙 자료실)과 이름이 겹쳐 어디로 가야 할지 헷갈렸다.
      // 화면과 표(library_documents)는 그대로 두었으므로 되살리려면 이 줄만 되돌리면 된다.
    ],
  },
  {
    // 감사 시즌에 쓰는 보조 시스템을 한데 모았다(사용자 2026-10-05 「일반업무관리에 감사업무 보조시스템이 많이 들어와 있다」).
    // 메뉴 id 는 그대로라 책갈피(?tab=)가 바뀌지 않는다.
    // 권한(사용자 같은 날): **감사팀(최고관리자·회계사·인당회계사)은 모두**, 기장팀은 **조회서 발송관리만**
    // — 조회서는 기장팀 담당자가 발송·회수 업무를 처리해 준다. 나머지는 viewAuditPapers 로 감사팀만.
    id: 'audit',
    label: '감사업무',
    items: [
      // 소제목으로 나눠 보인다(사용자 2026-11-15 「메뉴판이 너무 복잡하다」) — 일정·관리 / 조서 / 조회서 / 고객사.
      // section 은 같은 소제목 묶음의 첫 항목에만 적지 않고 **항목마다** 적는다(권한으로 앞 항목이 빠져도 소제목이 남게).
      // 기말감사일정 — 감사 대상 연도의 다음 해 1~3월 달력에 회사 × 일을 배정(사용자 2026-11-15, 엑셀 기말일정검토26). 감사팀만.
      { section: '일정·관리', id: 'schedule', label: '📅 기말감사일정', cap: 'viewAuditPapers' },
      // 감사 진행 현황 — 감사 회사 전체의 필드 · 조서 · 조회서 · 심리 · 발행을 한 표와 담당별 그래프로(사용자 2026-12-06, 작년 엑셀 「회계감사」). 감사팀만.
      { section: '일정·관리', id: 'auditprog', label: '📊 감사 진행 현황', cap: 'viewAuditPapers' },
      // 감사 건마다 이슈를 아이템으로 쌓고 경과를 남기는 자리(2026-10-14, 옛 엑셀 ISSUELOG). 우리 내부용 — 감사팀만.
      { section: '일정·관리', id: 'issue', label: '📝 감사이슈 LOG', cap: 'viewAuditPapers' },
      // 정산표 — 중간 이월·기말 갱신. 일반조서와 주석·DSD 가 함께 쓰는 줄기라 따로 둔다(사용자 2026-10-05).
      { section: '조서', id: 'wtb', label: '📒 정산표 관리', cap: 'viewAuditPapers' },
      // 한공회 표준 일반조서(1000~9000)를 회사·사업연도마다 짓고 이어 가는 자리(2026-09-15). 정산표 이월은 📒 정산표 관리로 옮겼다.
      // 위험평가·독립성 같은 내부 정보라 감사팀만 본다.
      { section: '조서', id: 'gwp', label: '📘 일반조서 관리', cap: 'viewAuditPapers' },
      // 분개장 전수 검토(JE Test) — 1차(사용자 2026-10-21): 분개장 · 잔액표 올리기 → 필수 검증 · 시나리오 → 보완할 점 → 조서 엑셀. 감사팀만.
      { section: '조서', id: 'je', label: '🔍 Journal Entry 시스템', cap: 'viewAuditPapers' },
      // 감사 주석을 엑셀에서 검증하고 DSD 파일로 옮기는 자리(v3.0). 감사팀만(외부인 시연은 EXTERNAL_ALLOWED_TABS 로 따로).
      { section: '조서', id: 'dsd', label: '📗 주석·DSD 관리', cap: 'viewAuditPapers' },
      {
        id: 'inquiry-send',
        section: '조회서',
        label: '📮 조회서 발송관리',
        children: [
          { id: 'conf-register', label: '📝 조회서등록' },
          { id: 'conf-dispatch', label: '📮 조회서 발송및진행' },
          { id: 'conf-collect', label: '📬 조회서 회수관리' },
          { id: 'conf-status', label: '📊 조회현황' },
        ],
      },
      // K-IFRS 1118 월결산 — 회사가 SAP 분개장 하나로 1118 손익계산서를 만든다(사용자 2026-11-09). 분개장은 브라우저 안에서만.
      // 회사 담당자(외부인)는 EXTERNAL_ALLOWED_TABS 로 이 화면만 열고, 데이터는 ifrs18_access 로 연결된 회사만 보인다(0189).
      { section: '고객사', id: 'ifrs18', label: '📐 K-IFRS 1118 월결산', cap: 'viewAuditPapers' },
      // 결산지원 방(2026-12-20, docs/결산지원방/설계.md) — PA 회사와 요청자료를 주고받는다. 회사 담당자는 /pa_<방키> 로만 들어온다.
      { section: '고객사', id: 'pa', label: '📦 결산지원 방', cap: 'viewAuditPapers' },
    ],
  },
  {
    id: 'general',
    label: '업무지원',
    items: [
      {
        id: 'doc-send',
        label: '📄 문서발송관리',
        children: [
          // 요청과 처리는 **같은 건이 지나가는 두 단계**라 한 화면에서 탭으로 오간다.
          // 메뉴를 둘로 두면 「내가 올린 게 처리됐나」를 보려고 메뉴를 왔다 갔다 해야 했다.
          // 처리 탭은 등급으로 갈리므로(viewDispatch) 화면 안에서 감춘다 — 메뉴에는 cap 을
          // 걸지 않는다. 걸면 요청만 쓰는 인당회계사에게 메뉴 자체가 사라진다.
          { id: 'doc-send-work', label: '✉️ 발송요청 및 처리' },
          { id: 'doc-status', label: '📊 발송업무 현황' },
        ],
      },
      { id: 'evidence', label: '📁 자료실' },
      // 🌴 휴가관리 · 🧮 견적산출 시스템은 **완성될 때까지 메뉴에서 뺐다**(사용자 2026-11-15 「메뉴판이 너무 복잡하다」).
      // 자리표시 화면(AppShell 의 case 'vacation'·'estimate')은 남겨 두었다 — 만들기 시작하면 아래 줄을 되살린다.
      // 견적산출이 생기면 세무조정수수료 산정도 그 안으로 들어간다(사용자 같은 날).
      // { id: 'vacation', label: '🌴 휴가관리' },
      // { id: 'estimate', label: '🧮 견적산출 시스템' },
    ],
  },
  {
    // 📊 경영 — 보는 사람용 화면을 한데 모았다(사용자 2026-11-15 「메뉴판이 너무 복잡하다」).
    // 대분류마다 실무 화면과 통계 화면이 섞여 있던 것을 떼어 냈다. 누가 보는지는 항목마다의 규칙을
    // 그대로 가져왔다(권한은 바뀌지 않는다). 메뉴 id 도 그대로라 책갈피(?tab=)가 바뀌지 않는다.
    // 세무조정 통계는 세무조정수수료관리에 그대로 둔다(사용자 같은 날).
    id: 'mgmt',
    label: '경영',
    items: [
      // 전사 매출·계약 금액을 통째로 보는 자리다. 매출통계와 같은 성격이라
      // 실무 담당자에게는 내놓지 않는다(사용자 확정 2026-09-03).
      // 매출통계보다 한 사람 더 막는다 — 이쪽은 예산까지 함께 보이기 때문이다.
      { id: 'biz-status', label: '📈 현황및예산조회', hideFor: ['김민섭', '김동주', '정남지'] },
      // 매출통계는 회계사·관리자가 보는 자리다. 💵 예산은 이 안의 서브탭이다.
      // 급여 자료라 김민섭·김동주·정남지에게는 **서브탭 자체가 보이지 않는다**.
      { id: 'staff-revenue', label: '📊 매출통계', hideFor: ['김민섭', '김동주'] },
      // 팀결산시스템 › 경비귀속처리 — ERP 지출결의서를 줄마다 업무/개인으로(2026-10-19). 개인 지출이라 네 사람만(서버 expense_member_name 과 같은 선).
      {
        id: 'team-settle',
        label: '📊 팀결산시스템',
        onlyFor: ['정우철', '조현규', '김준성', '송현주', '정남지', '김동주'],
        children: [
          { id: 'expense', label: '💳 경비귀속처리', onlyFor: ['정우철', '조현규', '김준성', '송현주'] },
          // 기장배분 — 기장팀 비용을 세 회계사에게(2026-10-19). 같은 네 사람.
          { id: 'bk-settle', label: '🧾 기장배분', onlyFor: ['정우철', '조현규', '김준성', '송현주'] },
          // [인당] 지출결의서 — IBCENTER 결재완료 최종본 보관함(2026-12-15). 정남지 과장이 내부기장에 쓴다. 범위를 정하기 전까지는 정우철·정남지·김동주만(사용자 2026-12-15). 누가 누구 것을 보는지는 서버 ev_can_see_member.
          { id: 'ev-archive', label: '🗂️ [인당] 지출결의서', onlyFor: ['정우철', '정남지', '김동주'] },
        ],
      },
      { id: 'ai-usage', label: '📊 AI 사용량', cap: 'viewAiUsage' },
    ],
  },
];

// 우측 아이콘 메뉴 (대분류 밖)
// admin: true 는 아이콘으로 하나씩 늘어놓지 않고 **⚙ 관리 단추 하나**에 묶어 펼친다(사용자 2026-11-15
// 「메뉴판이 너무 복잡하다」). 한 해에 몇 번 여는 관리·설정 화면이라 매일 쓰는 아이콘과 나눴다.
// 메뉴 id 는 그대로라 책갈피(?tab=)가 바뀌지 않는다.
export const ICON_ITEMS: (MenuItem & { icon: string })[] = [
  { id: 'requests', label: '업데이트요청', icon: '💬' },
  { id: 'users', label: '사용자 관리', icon: '👤', cap: 'manageUsers', admin: true },
  // 접속기록은 개인정보 보호책임자가 월 1회 이상 점검하는 자리다(고시 제8조제2항).
  // 남의 접속기록도 그 자체가 개인정보라 최고관리자에게만 내놓는다.
  { id: 'access-log', label: '접속기록 점검', icon: '🔎', cap: 'manageUsers', admin: true },
  // 쏭비서(대표님 비서 AI)가 올린 매출계약·문서발송 결재. 승인은 최고관리자만(0200, 2026-11-20).
  { id: 'ssong-inbox', label: '쏭비서 결재함', icon: '🤖', cap: 'manageUsers', admin: true },
  // 보존기한이 지난 개인정보는 지체 없이 파기해야 한다(법 제21조). 파기는 되돌릴 수 없어
  // 개인정보 보호책임자만 볼 수 있게 둔다.
  { id: 'retention', label: '보존기한 · 파기', icon: '🗑️', cap: 'manageUsers', admin: true },
  // 직원 급여계좌 — 보는 것도 넣는 것도 최고관리자만(사용자 2026-12-10). 서버 RPC 도 is_superuser() 로 막는다.
  { id: 'payroll-account', label: '직원 급여계좌', icon: '🏦', cap: 'manageUsers', admin: true },
  // 개발노트(끝난 일)의 짝 — 남은 일. 착수금 금액·내부 우선순위가 담겨 최고관리자에게만 내놓는다.
  { id: 'backlog', label: '개발 백로그', icon: '📌', cap: 'manageUsers', admin: true },
  // 외부 서비스 요금제 한도. 넘기면 어느 날 갑자기 막히므로 미리 본다.
  { id: 'service-limits', label: '서비스 한도', icon: '🚦', cap: 'manageUsers', admin: true },
  // 기초미수금은 2026-07-01 시점에 한 번 넣은 값이다. 다음 사업연도 이월 때만 다시 쓴다(기장등청구관리에서 옮김).
  { id: 'receivable-opening', label: '기초 미수금 입력', icon: '💰', onlyFor: ['정우철'], admin: true },
];

/**
 * 이 사람에게 이 메뉴를 내놓는가 — AppShell 의 필터와 **같은 규칙**이다.
 * 규칙이 두 곳에 흩어지면 권한 현황 화면이 거짓말을 하게 되므로 여기 한 곳에 둔다.
 */
export function menuAllowed(role: Role, profileName: string, it: MenuItem): boolean {
  if (role === 'external') return EXTERNAL_ALLOWED_TABS.has(it.id);
  if (role === 'client_user') return it.id === 'ifrs18';   // 넵튠이용자 — 1118 월결산만
  if (role === 'per_head_accountant' && PER_HEAD_HIDDEN_TABS.has(it.id)) return false;
  if (it.hideFor?.includes(profileName)) return false;
  if (it.onlyFor && !it.onlyFor.includes(profileName) && role !== 'superuser') return false;
  return !it.cap || can(role, it.cap);
}

/** 이 사람이 메뉴의 이 탭을 여는가 — 홈 바로가기가 메뉴와 같은 사람에게만 보이도록(AppShell 필터와 같은 규칙). */
export function tabAllowed(role: Role, profileName: string, id: string): boolean {
  for (const g of MENU_GROUPS) {
    if (!groupAllowed(role, g)) continue;
    for (const it of g.items) {
      const hit = it.id === id ? it : it.children?.find((c) => c.id === id);
      if (hit) return menuAllowed(role, profileName, hit);
    }
  }
  return false;
}

/** 그 등급이 이 대분류를 보는가(인당회계사는 허용 그룹만). */
export function groupAllowed(role: Role, g: MenuGroup): boolean {
  return role !== 'per_head_accountant' || PER_HEAD_ALLOWED_GROUPS.has(g.id);
}

/** 한 화면 — 홈 ⭐ 즐겨찾기에서 고를 거리. emoji 는 메뉴 글자 앞의 그림을 떼어 낸 것이다. */
export type Screen = { id: string; label: string; emoji: string; groupId: string; group: string };

function splitEmoji(label: string): { emoji: string; label: string } {
  const m = label.match(/^(\S+)\s+(.+)$/);
  // 첫 덩어리에 글자(한글·영문·숫자)가 없으면 그림이다.
  if (m && !/[\p{L}\p{N}]/u.test(m[1]!)) return { emoji: m[1]!, label: m[2]! };
  return { emoji: '📄', label };
}

/**
 * 이 사람이 메뉴에서 여는 화면 전부(대분류 차례대로, 오른쪽 아이콘·⚙ 관리까지).
 * AppShell 의 메뉴 필터와 **같은 규칙**(groupAllowed · menuAllowed · 인당회계사 아이콘)을 쓴다 —
 * 즐겨찾기에 못 여는 화면이 끼면 눌러도 안 열리는 타일이 된다.
 */
export function screensFor(role: Role, profileName: string): Screen[] {
  const out: Screen[] = [];
  for (const g of MENU_GROUPS) {
    if (!groupAllowed(role, g)) continue;
    for (const it of g.items) {
      for (const c of it.children ?? [it]) {
        if (!menuAllowed(role, profileName, c)) continue;
        out.push({ id: c.id, ...splitEmoji(c.label), groupId: g.id, group: g.label });
      }
    }
  }
  if (role !== 'external' && role !== 'client_user') {
    for (const it of ICON_ITEMS) {
      if (!menuAllowed(role, profileName, it)) continue;
      if (role === 'per_head_accountant' && !PER_HEAD_ALLOWED_ICONS.has(it.id)) continue;
      out.push({ id: it.id, emoji: it.icon, label: it.label, groupId: 'icons', group: '관리' });
    }
  }
  return out;
}
