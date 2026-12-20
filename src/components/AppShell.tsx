import { useEffect, useRef, useState, useLayoutEffect, type MouseEvent as RMouseEvent } from 'react';
import { useAuth } from '../context/AuthContext';
import { WizardProvider, useWizard } from '../context/WizardContext';
import { ConfigProvider } from '../context/ConfigContext';
import { can, ROLE_LABELS, PER_HEAD_ALLOWED_ICONS } from '../lib/roles';
import PasswordModal from './PasswordModal';
import MfaModal from './MfaModal';
import NotificationBell from './NotificationBell';
import BizRegistryTab from './clients/BizRegistryTab';
import SalesContractTab from './clients/SalesContractTab';
import BizContactsTab from './clients/BizContactsTab';
import BizStatusTab from './clients/BizStatusTab';
import WizardTab from './wizard/WizardTab';
import HistoryTab from './history/HistoryTab';
import RequestsTab from './requests/RequestsTab';
import TargetSelectionTab from './targets/TargetSelectionTab';
import InvoiceRequestTab from './billing/InvoiceRequestTab';
import ErpReconcileTab from './billing/ErpReconcileTab';
import AuditInvoiceTab from './billing/AuditInvoiceTab';
import ReceivableTab from './billing/ReceivableTab';
import StaffRevenueTab from './billing/StaffRevenueTab';
import CommandPalette, { type PaletteTarget } from './common/CommandPalette';
import { DangerConfirmHost } from './common/DangerConfirm';
import { useFitTableHeights } from '../lib/fillHeight';
import { logAccess } from '../lib/accessLogApi';
import { unsavedLabels, useBeforeUnloadGuard } from '../lib/unsaved';
import { TabActiveContext, TabIdContext } from '../lib/tabActive';
import { noteHref, hrefOf, forgetHref, clearTabHrefs } from '../lib/tabHrefs';
import { setMineOnly, useMineOnly } from '../lib/mineOnly';
import ReceivableOpeningTab from './billing/ReceivableOpeningTab';
import SettingsTab from './settings/SettingsTab';
import StatsTab from './stats/StatsTab';
import UsersTab from './users/UsersTab';
import AccessLogTab from './users/AccessLogTab';
import PayrollAccountTab from './users/PayrollAccountTab';
import SsongInboxTab from './users/SsongInboxTab';
import RetentionTab from './users/RetentionTab';
import BacklogTab from './common/BacklogTab';
import ServiceLimitsTab from './common/ServiceLimitsTab';
import StandardsTab from './advisory/StandardsTab';
import TaxLawTab from './advisory/TaxLawTab';
import ConsultTab from './advisory/ConsultTab';
import LibraryTab from './advisory/LibraryTab';
import ConsultLogTab from './advisory/ConsultLogTab';
import AiUsageTab from './advisory/AiUsageTab';
import DocSendTab from './docsend/DocSendTab';
import DocSendStatusTab from './docsend/DocSendStatusTab';
import EvidenceTab from './evidence/EvidenceTab';
import ConfirmRegisterTab from './confirm/ConfirmRegisterTab';
import ConfirmDispatchTab from './confirm/ConfirmDispatchTab';
import ConfirmCollectTab from './confirm/ConfirmCollectTab';
import ConfirmStatusTab from './confirm/ConfirmStatusTab';
import DsdEngagementTab from './dsd/DsdEngagementTab';
import GwpTab from './gwp/GwpTab';
import InternalHome from './home/InternalHome';
import ExpenseTab from './expense/ExpenseTab';
import EvArchiveTab from './expense/EvArchiveTab';
import BkSettleTab from './expense/BkSettleTab';
import AuditIssueTab from './issue/AuditIssueTab';
import JeTab from './je/JeTab';
import Ifrs18Tab from './ifrs18/Ifrs18Tab';
import PaTab from './pa/PaTab';
import AuditScheduleTab from './schedule/AuditScheduleTab';
import AuditProgressTab from './schedule/AuditProgressTab';
import WtbTab from './gwp/WtbTab';
import PlaceholderTab from './common/PlaceholderTab';
import DevNotesModal from './common/DevNotesModal';
import UpdateBanner from './common/UpdateBanner';
import { MENU_GROUPS, ICON_ITEMS, menuAllowed, groupAllowed, type MenuItem } from '../lib/menu';

/** 옛 탭 주소 → 지금 화면. 합치거나 이름을 바꿀 때 여기 한 줄을 더한다. */
const TAB_ALIAS: Record<string, string> = {
  'doc-request': 'doc-send-work',
  'doc-process': 'doc-send-work',
};

export default function AppShell() {
  return (
    <ConfigProvider>
      <WizardProvider>
        <Shell />
      </WizardProvider>
    </ConfigProvider>
  );
}

/**
 * 주소에 적힌 화면 — `?tab=dsd` 꼴.
 *
 * 밖에서 보낸 링크가 **그 화면으로 바로 떨어져야** 한다(시연 안내를 링크로 돌릴 때).
 * 해시가 아니라 **쿼리**를 쓰는 까닭: 로그인 콜백이 토큰을 해시에 실어 오므로 부딪힌다.
 *
 * 못 보는 화면을 적어 보내도 괜찮다 — 아래 `cur` 이 첫 화면으로 되돌린다. 메뉴를 가리는
 * 것은 권한이 아니라 「볼 일이 없다」는 뜻이고, 자료 자체는 서버에서 RLS 가 막는다.
 */
function tabFromUrl(): string {
  return new URLSearchParams(window.location.search).get('tab') || 'home';
}

/**
 * 그 화면의 주소. 홈은 이름을 빼서 주소를 짧게 둔다.
 * 화면 안 위치(useNavSub 의 `&gwp=…` 등)는 떼어 낸다 — 메뉴로 옮기면 그 화면의 처음부터.
 */
function tabHref(id: string): string {
  const u = new URL(window.location.origin + window.location.pathname + window.location.hash);
  if (id === 'home') u.searchParams.delete('tab');
  else u.searchParams.set('tab', id);
  return u.pathname + u.search + u.hash;
}

/**
 * 앱 안 탭 줄(사용자 2026-12-06 「메뉴를 탭으로 병렬로」) — 메뉴를 누르면 새 탭으로 열리고, 옮겨 다녀도
 * 열어 둔 화면은 숨겨 둘 뿐 그대로 남는다(고르던 회사·입력하던 칸). 너무 많이 쌓이면 가장 오래 안 본 것부터 닫는다.
 */
const MAX_TABS = 8;
const TABS_KEY = 'jaytax.tabs';
/**
 * 탭 줄의 주인(로그인한 사람 id). 같은 브라우저 창에서 로그아웃하고 **다른 사람**이 들어오면 앞사람의
 * 탭·보던 자리를 넘겨받지 않고 빈 탭 줄로 시작한다(2026-12-06 팀원 계정으로 확인하다 발견).
 */
const TABS_OWNER_KEY = 'jaytax.tabsOwner';
function readTabs(uid?: string): string[] {
  try {
    if (uid && sessionStorage.getItem(TABS_OWNER_KEY) !== uid) {
      sessionStorage.setItem(TABS_OWNER_KEY, uid);
      sessionStorage.removeItem(TABS_KEY);
      clearTabHrefs();
      return [];
    }
    const v = JSON.parse(sessionStorage.getItem(TABS_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX_TABS) : [];
  } catch { return []; }
}

function Shell() {
  const { user, signOut, role, readonly, sandbox, profileName, profileReady } = useAuth();
  const { resetNew } = useWizard();
  const [curTab, setCurTab] = useState(tabFromUrl);
  const [reloadKey, setReloadKey] = useState(0);
  // 탭 줄 — 열린 탭(차례대로)·그려 둔 탭(한 번이라도 본 것 — 새로고침 뒤엔 누를 때 그린다)·탭별 다시 열기 번호.
  const [openTabs, setOpenTabs] = useState<string[]>(() => readTabs(user?.id));
  const [alive, setAlive] = useState<string[]>([]);
  const [tabKeys, setTabKeys] = useState<Record<string, number>>({});
  const lastUsed = useRef<Record<string, number>>({});
  const [showPw, setShowPw] = useState(false);
  const [showMfa, setShowMfa] = useState(false);
  const [showDevNotes, setShowDevNotes] = useState(false);
  /**
   * 개발노트를 볼 수 있는가 — **기장팀장·기장팀원은 볼 수 없다**(2026-09-08).
   * 개발내역에 거래처 이름·금액·직원 이름이 그대로 적혀 있기 때문이다.
   */
  const canDevNotes = can(role, 'viewDevNotes');
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [openSub, setOpenSub] = useState<string | null>(null); // 열린 중분류 플라이아웃 서브메뉴
  const [openPalette, setOpenPalette] = useState(0);   // 값이 바뀌면 팔레트가 열린다(단추용)
  const adminRef = useRef<HTMLDivElement>(null);
  const accountRef = useRef<HTMLDivElement>(null);
  const hdrRef = useRef<HTMLElement>(null);
  const navRef = useRef<HTMLElement>(null);
  const fromPop = useRef(false); // popstate로 인한 탭 변경이면 pushState 생략
  const navMounted = useRef(false);
  const curTabRef = useRef<string>('');   // popstate 안에서 '지금 탭'을 보기 위한 거울

  // 표가 화면 아래 끝까지 차게 한다 — 화면이 바뀌면 다시 잰다.
  useFitTableHeights(`${curTab}-${reloadKey}`);
  useBeforeUnloadGuard();
  const mineOnly = useMineOnly();

  // 권한 필터링된 메뉴 그룹/아이콘.
  //  · 외부인: 정해진 조회 메뉴만(EXTERNAL_ALLOWED_TABS), 아이콘 메뉴 없음.
  //  · 인당회계사: 허용된 대분류(PER_HEAD_ALLOWED_GROUPS)만 + 숨김 탭 제외(PER_HEAD_HIDDEN_TABS) + 허용 아이콘만.
  const isExternal = role === 'external';
  const isPerHead = role === 'per_head_accountant';
  const allowed = (it: MenuItem) => menuAllowed(role, profileName, it);
  const visibleGroups = MENU_GROUPS
    .filter((g) => groupAllowed(role, g))
    // 체험 계정(심리실 등)은 감사업무관리만(사용자 2026-10-05 「감사업무관리 전부」).
    .filter((g) => !sandbox || g.id === 'audit')
    .map((g) => ({
      ...g,
      items: g.items
        .map((it) => (it.children ? { ...it, children: it.children.filter(allowed) } : it))
        .filter((it) => (it.children ? it.children.length > 0 : allowed(it))),
    }))
    .filter((g) => g.items.length > 0);
  const visibleIcons = isExternal || sandbox
    ? []
    : ICON_ITEMS.filter((it) => menuAllowed(role, profileName, it) && (!isPerHead || PER_HEAD_ALLOWED_ICONS.has(it.id)));
  // ⚙ 관리 단추 하나에 묶는 것과 아이콘으로 하나씩 두는 것
  const adminIcons = visibleIcons.filter((it) => it.admin);
  const plainIcons = visibleIcons.filter((it) => !it.admin);

  // 실제 이동 가능한 항목(컨테이너는 제외, 하위 소분류로 대체)
  const navItems = visibleGroups.flatMap((g) => g.items.flatMap((it) => it.children ?? [it]));
  // 접근 가능한 전체 탭 id 집합 (방어용). 내부홈은 외부인 제외 전원에게 허용(로고 클릭 랜딩).
  const allowedIds = new Set<string>([...navItems.map((it) => it.id), ...visibleIcons.map((it) => it.id)]);
  // 옛 주소를 새 화면으로 잇는다 — 홈 타일·즐겨찾기가 「발송요청 및 처리」로 합쳐지기 전
  // 주소를 가리키고 있어, 이어 두지 않으면 엉뚱한 첫 화면으로 튕긴다.
  for (const [old, now] of Object.entries(TAB_ALIAS)) if (allowedIds.has(now)) allowedIds.add(old);
  if (!isExternal) allowedIds.add('home');
  // 기본 탭: 접근 가능하면 현재 탭, 아니면 첫 접근가능 탭
  const firstItem = visibleGroups[0]?.items[0];
  const firstAllowed = (firstItem?.children ? firstItem.children[0]?.id : firstItem?.id) ?? 'wizard';
  const cur = allowedIds.has(curTab) ? curTab : firstAllowed;

  useEffect(() => {
    try { sessionStorage.setItem(TABS_KEY, JSON.stringify(openTabs)); } catch { /* 저장 못 해도 그만 */ }
  }, [openTabs]);

  // 현재 탭이 속한 대분류 (버튼 강조용). 옛 주소로 들어왔으면 이어진 화면으로 찾는다.
  const curCanon = TAB_ALIAS[cur] ?? cur;
  const activeGroupId = visibleGroups.find((g) => g.items.some((it) => it.id === curCanon || it.children?.some((c) => c.id === curCanon)))?.id ?? null;

  // 바깥 클릭 / ESC 로 드롭다운 닫기
  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (navRef.current?.contains(t) || adminRef.current?.contains(t) || accountRef.current?.contains(t)) return;
      setOpenMenu(null); setOpenSub(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpenMenu(null); setOpenSub(null); }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  // 브라우저 뒤로/앞으로가 사이트를 벗어나지 않고 앱 내 탭 사이를 이동하게 한다.
  // 탭 변경마다 history 항목을 쌓고, popstate 시 해당 탭으로 복원한다.
  //
  // ⚠️ 여기서 한 번 틀렸었다 — 되돌아간 곳이 **지금 탭과 같으면** setCurTab 이 아무 일도 안 해
  // 아래 [curTab] 효과가 돌지 않고, `fromPop` 이 true 로 남았다. 그러면 **다음 이동의 push 가 통째로
  // 건너뛰어져** 그 다음 뒤로가기가 한 칸을 넘어 뛰고, 결국 홈까지 밀려났다.
  // 그래서 '실제로 탭이 바뀔 때만' 표시를 세운다.
  useEffect(() => {
    // 첫 렌더에서는 **주소를 건드리지 않는다.** 아직 역할이 안 와서 `cur` 이 첫 화면으로
    // 잡혀 있을 수 있는데, 그때 주소를 고치면 링크로 받은 `?tab=` 이 지워진다.
    history.replaceState({ jaytab: curTab }, '');
    noteHref();
    const onPop = (e: PopStateEvent) => {
      noteHref();
      const t = (e.state as { jaytab?: string } | null)?.jaytab;
      if (!t || t === curTabRef.current) return;
      fromPop.current = true;
      setCurTab(t);   // 열어 둔 탭이면 그대로 보여 주고, 닫은 탭이면 새로 연다
      setReloadKey((k) => k + 1);
      setOpenMenu(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // **주소에 지금 화면을 적는다.** 그래야 그 주소를 복사해 남에게 보낼 수 있다.
  // 기록하는 것은 `curTab` 이 아니라 **실제로 보이는 화면**(`cur`)이다 — 못 보는 화면을
  // 적어 보냈을 때 주소와 화면이 어긋나지 않는다.
  useEffect(() => {
    curTabRef.current = cur;
    // 탭 줄 — 지금 화면을 열린 탭에 넣고(없으면 끝에), 그려 둔다. 넘치면 가장 오래 안 본 탭(저장 안 한 것 없는)을 닫는다.
    //   역할을 아직 읽는 중에 잠깐 뜬 첫 화면(cur ≠ curTab)은 탭으로 넣지 않는다 — 새로고침마다 헛탭이 생겼다.
    const temp = cur !== curTab && !profileReady;
    if (!temp) lastUsed.current[cur] = Date.now();
    if (!temp) setAlive((a) => (a.includes(cur) ? a : [...a, cur]));
    if (!temp) setOpenTabs((o) => {
      if (o.includes(cur)) return o;
      let next = [...o, cur];
      while (next.length > MAX_TABS) {
        const drop = next.filter((t) => t !== cur && unsavedLabels(t).length === 0)
          .sort((a, b) => (lastUsed.current[a] ?? 0) - (lastUsed.current[b] ?? 0))[0];
        if (!drop) break;
        next = next.filter((t) => t !== drop);
        forgetHref(drop);
        setAlive((a) => a.filter((t) => t !== drop));
      }
      return next;
    });
    // 탭을 옮겨 돌아오면 그 탭이 마지막에 적은 주소로(화면 안 위치 `&gwp=…` 포함) — 화면이 그 자리에 그대로 있다.
    const href = hrefOf(cur) ?? tabHref(cur);
    if (!navMounted.current) { navMounted.current = true; return; } // 초기 렌더는 replaceState가 처리
    if (fromPop.current) {   // 뒤로가기로 인한 변경은 push 안 함
      fromPop.current = false;
      // 다만 되돌아간 곳이 못 보는 화면(권한 없음 — 앞사람이 열어 둔 탭 등)이면 주소를 보이는 화면으로 덮어쓴다.
      // 안 그러면 주소는 `?tab=gwp&gwp=…` 인데 화면은 거래처등록으로 어긋난다(2026-12-06).
      if (cur !== curTab && profileReady && tabFromUrl() !== cur) { history.replaceState({ jaytab: cur }, '', href); noteHref(); }
      return;
    }
    // 고른 화면(curTab)을 못 보여 줘 다른 화면(cur)이 떠 있을 때:
    //  · 역할을 아직 읽는 중이면 주소를 건드리지 않는다 — 고치면 링크에 실린 화면 안 위치(`&gwp=…`)가 지워지고
    //    기록이 헛칸으로 쌓인다(2026-12-06).
    //  · 역할을 다 읽었는데도 못 보는 화면이면(권한 없음) 주소를 보이는 화면으로 덮어쓴다 — 안 그러면 주소가 엉뚱한
    //    화면을 가리킨 채 남아 그 화면의 뒤로가기 기록이 멈춘다.
    if (cur !== curTab) {
      if (profileReady && tabFromUrl() !== cur) { history.replaceState({ jaytab: cur }, '', href); noteHref(); }
      return;
    }
    // 주소가 이미 그 화면을 가리키면 **쌓지 않고 덮어쓴다.** 링크로 들어온 첫 걸음에서
    // 역할이 늦게 와 `cur` 이 한 번 바뀌는데, 그때 한 칸을 쌓으면 뒤로가기가 헛돈다.
    // 화면은 `?tab=` 만 본다 — 덧붙은 화면 안 위치(`&gwp=…`)는 그대로 둔다(링크로 받은 거래처·단계).
    const same = tabFromUrl() === cur;
    if (same) history.replaceState({ ...(history.state ?? {}), jaytab: cur }, '');
    else history.pushState({ jaytab: cur }, '', href);
    noteHref();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur, curTab, profileReady]);

  // 탭 이동: 화면 remount(key 변경)로 데이터 새로고침. 청구서 작성은 항상 새 청구서부터.
  //
  // 옮기면 지금 화면은 통째로 사라진다. 고치던 것이 있으면 **말없이 잃지 않게** 먼저 묻는다.
  // 손을 댄 폼만 세므로(unsaved.ts), 열어만 보고 나가는 데는 걸리지 않는다.
  //
  // **지금 있는 화면을 다시 누르면 그 화면을 새로 연다.** 그전에는 아무 일도 하지 않았다.
  // 그래서 상담기록에서 글 하나를 열어 둔 채 메뉴를 다시 눌러도 목록으로 돌아가지 못했다
  // (2026-09-10). 화면 안쪽 상태(열어 둔 글·펼친 것)는 화면이 들고 있으므로, 메뉴에서
  // 되돌리는 길은 다시 그리는 것뿐이다.
  function goTab(id: string) {
    setOpenMenu(null); setOpenSub(null);
    if (id === cur) { reopenTab(id); return; }
    // 다른 탭으로 — 지금 화면은 숨겨 둘 뿐 그대로 남는다(앱 안 탭 줄). 그래서 묻지 않는다.
    // 청구서 작성은 처음 열 때만 새 청구서부터(열어 둔 탭이면 쓰던 것 그대로).
    if (id === 'wizard' && !alive.includes('wizard')) resetNew();
    if (tabFromUrl() === cur) noteHref();
    pushTabHref(id);
    setCurTab(id);
    setReloadKey((k) => k + 1);
  }

  /**
   * 옮겨 갈 탭의 주소를 **화면보다 먼저** 적는다(v3.112.1). 새로 그려지는 화면은 처음 그릴 때 주소에서
   * 화면 안 위치(`&gwp=…`)를 읽는데, 주소를 아래 [cur] 효과에서야 바꾸면 아직 떠나온 탭의 주소라 위치를 못 읽는다.
   * 새로고침 뒤 뒤에 있던 탭을 처음 누를 때 이 차이로 주소는 더그림인데 화면은 목록이었다(2026-12-06).
   * 효과는 주소가 이미 그 탭을 가리키므로 쌓지 않고 덮어쓴다.
   */
  function pushTabHref(id: string) {
    if (tabFromUrl() === id) return;
    history.pushState({ jaytab: id }, '', hrefOf(id) ?? tabHref(id));
    noteHref();
  }

  /** 지금 화면을 메뉴로 다시 누름 — 그 탭만 처음부터 새로 연다(화면 안 위치를 뗀 주소를 한 칸 쌓는다). */
  function reopenTab(id: string) {
    const pending = unsavedLabels(id);
    if (pending.length > 0
      && !confirm(`저장하지 않은 것이 있습니다 — ${pending.join(' · ')}.
화면을 처음부터 다시 열면 사라집니다. 그래도 열까요?`)) return;
    if (id === 'wizard') resetNew();
    forgetHref(id);
    if (window.location.pathname + window.location.search + window.location.hash !== tabHref(id)) {
      history.pushState({ jaytab: id }, '', tabHref(id));
      noteHref();
    }
    setTabKeys((k) => ({ ...k, [id]: (k[id] ?? 0) + 1 }));
    setReloadKey((k) => k + 1);
  }

  /** 탭 닫기 — 저장 안 한 것이 있으면 묻는다. 보던 탭이면 옆 탭으로 옮긴다. */
  function closeTab(id: string) {
    const pending = unsavedLabels(id);
    if (pending.length > 0
      && !confirm(`저장하지 않은 것이 있습니다 — ${pending.join(' · ')}.
탭을 닫으면 사라집니다. 그래도 닫을까요?`)) return;
    const shown = openTabs.filter((t) => t === cur || allowedIds.has(t));
    const i = shown.indexOf(id);
    const rest = openTabs.filter((t) => t !== id);
    setOpenTabs(rest);
    setAlive((a) => a.filter((t) => t !== id));
    forgetHref(id);
    delete lastUsed.current[id];
    if (id === cur) {
      const next = shown.filter((t) => t !== id)[Math.min(i, shown.length - 2)] ?? 'home';
      pushTabHref(next);
      setCurTab(next);
      setReloadKey((k) => k + 1);
    }
  }

  /** 화면 안에서 다른 화면으로 넘김(청구서 목록 → 작성) — 넘긴 쪽이 이미 상태를 채워 두므로 새로 비우지 않는다. */
  function switchTo(id: string) {
    if (tabFromUrl() === cur) noteHref();
    pushTabHref(id);
    setCurTab(id);
    setReloadKey((k) => k + 1);
  }

  /**
   * 메뉴 누르기 — Ctrl·Shift·⌘+클릭이나 가운데 버튼이면 브라우저 새 탭으로 연다(사용자 2026-12-06 「메뉴를 병렬로」).
   * 로그인은 탭끼리 함께 쓰므로 새 탭도 바로 열린다.
   */
  function openInNewTab(id: string) {
    window.open(new URL(tabHref(id), window.location.origin).href, '_blank', 'noopener');
    setOpenMenu(null); setOpenSub(null);
  }
  const tabClick = (id: string) => ({
    onClick: (e: RMouseEvent) => { if (e.ctrlKey || e.metaKey || e.shiftKey) { e.preventDefault(); openInNewTab(id); } else goTab(id); },
    onMouseDown: (e: RMouseEvent) => { if (e.button === 1) e.preventDefault(); },   // 가운데 버튼 자동 스크롤 막기
    onAuxClick: (e: RMouseEvent) => { if (e.button === 1) { e.preventDefault(); openInNewTab(id); } },
  });

  // Ctrl+K 가 보여 줄 화면 목록 — 권한 판단은 위에서 이미 끝났다. 여기서 다시 하지 않는다.
  const paletteTargets: PaletteTarget[] = [
    ...visibleGroups.flatMap((g) => g.items.flatMap((it) => (it.children ?? [it]).map((c) => ({
      id: c.id, label: c.label, group: g.label,
    })))),
    ...visibleIcons.map((it) => ({ id: it.id, label: `${it.icon} ${it.label}`, group: '관리' })),
    ...(isExternal ? [] : [{ id: 'home', label: '🏠 내부홈', group: '' }]),
  ];

  // 헤더 한 줄/두 줄 — **실제로 넘칠 때만 접는다**(2026-11-15). 전에는 2,000px 미만이면 무조건 두 줄이었다
  // (메뉴가 길던 때 정한 선). 한 줄로 그려 본 폭(needW)을 재 두고, 창이 그보다 좁으면 접는다.
  // 메뉴 구성이 바뀌면(등급·이름) 다시 한 줄로 그려 재어 본다.
  const [hdrWrap, setHdrWrap] = useState(false);
  const needW = useRef(0);
  const menuSig = visibleGroups.map((g) => g.label).join('|') + '#' + visibleIcons.length + role;
  useLayoutEffect(() => { setHdrWrap(false); }, [menuSig]);
  useLayoutEffect(() => {
    const h = hdrRef.current;
    if (!h || hdrWrap) return;
    needW.current = oneLineWidth(h);
    if (needW.current > h.clientWidth + 1) setHdrWrap(true);
  });
  useEffect(() => {
    const onResize = () => {
      const h = hdrRef.current;
      if (!h) return;
      if (hdrWrap) { if (needW.current && h.clientWidth >= needW.current + 4) setHdrWrap(false); }
      else if (oneLineWidth(h) > h.clientWidth + 1) setHdrWrap(true);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [hdrWrap]);

  const labelOf = (id: string) => {
    const c = TAB_ALIAS[id] ?? id;
    if (c === 'home') return '🏠 홈';
    return navItems.find((it) => it.id === c)?.label ?? visibleIcons.find((it) => it.id === c)?.label ?? '';
  };
  const curLabel = curCanon === 'home' ? '' : labelOf(cur);

  // 화면 열람 기록(사용자 2026-11-23 「테스트-팀장이 뭘 봤는지」) — 화면을 열 때마다 접속기록에 한 줄.
  //   같은 화면을 메뉴로 다시 눌러 새로 열어도(reloadKey) 남긴다. IP 는 서버가 적는다.
  const curLabelRef = useRef(curLabel);
  curLabelRef.current = curLabel;
  useEffect(() => {
    const t = setTimeout(() => {
      const label = curCanon === 'home' ? '홈' : curLabelRef.current;
      void logAccess('view', { target: label ? `${label} (${curCanon})` : curCanon });
    }, 400);
    return () => clearTimeout(t);
  }, [curCanon, reloadKey]);

  return (
    <>
      <UpdateBanner />
      <header id="hdr" ref={hdrRef} className={hdrWrap ? 'wrap' : undefined}>
        <button
          type="button"
          onClick={() => goTab('home')}
          title="홈으로"
          aria-label="홈으로"
          style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'flex', flexShrink: 0 }}
        >
          <img className="h-logoimg" src="/logo2.png" alt="JAY · 세무회계 지원" />
        </button>
        {canDevNotes ? (
          <button
            type="button"
            className="h-ver"
            title="개발노트 보기"
            onClick={() => setShowDevNotes(true)}
            style={{
              fontSize: 'var(--fs-1)', color: 'var(--ink-3)', fontWeight: 600, marginLeft: 6,
              background: 'none', border: 'none', cursor: 'pointer', padding: 0,
            }}
          >
            v{__APP_VERSION__} 📓
          </button>
        ) : (
          // 볼 수 없는 사람에게는 **누를 수 없는 글자**로 둔다 — 버전은 문의할 때 필요하고,
          // 버튼만 없애면 「눌러도 안 되는 자리」가 되어 되레 궁금해진다.
          <span className="h-ver"
            style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)', fontWeight: 600, marginLeft: 6 }}>
            v{__APP_VERSION__}
          </span>
        )}

        {/* 대분류 드롭다운 메뉴 */}
        <nav className="h-menus" ref={navRef}>
          {visibleGroups.map((g) => (
            <div className="h-menu" key={g.id}>
              <button
                className={`h-menu-btn${activeGroupId === g.id ? ' on' : ''}`}
                onClick={() => setOpenMenu((m) => (m === g.id ? null : g.id))}
                aria-expanded={openMenu === g.id}
              >
                {g.label}
                <span className="caret">{openMenu === g.id ? '▲' : '▼'}</span>
              </button>
              {openMenu === g.id && (
                <div className="h-dropdown" role="menu">
                  {g.items.map((it, i) => [
                    // 소제목 — 바로 앞 항목과 다를 때만. 보이는 소제목이 하나뿐이면(기장팀은 조회서만) 긋지 않는다.
                    it.section && it.section !== g.items[i - 1]?.section && new Set(g.items.map((x) => x.section)).size > 1 && (
                      <div key={`sec-${it.section}`} className="h-dropdown-sec" role="presentation"
                        style={{ padding: i === 0 ? '4px 13px 2px' : '10px 13px 2px', fontSize: 'var(--fs-0)', fontWeight: 700, letterSpacing: '.04em', color: 'rgba(255,255,255,.45)', borderTop: i === 0 ? 'none' : '1px solid rgba(255,255,255,.10)', marginTop: i === 0 ? 0 : 4 }}>
                        {it.section}
                      </div>
                    ),
                    it.children ? (
                      // 중분류(컨테이너): 클릭/호버 시 하위 소분류를 바로 아래로 펼침(아코디언).
                      <div key={it.id}>
                        <button
                          className={`h-dropdown-item${it.children.some((c) => c.id === cur) ? ' on' : ''}`}
                          role="menuitem"
                          aria-haspopup="true"
                          aria-expanded={openSub === it.id}
                          onClick={() => setOpenSub((s) => (s === it.id ? null : it.id))}
                          onMouseEnter={() => setOpenSub(it.id)}
                          style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, width: '100%' }}
                        >
                          <span>{it.label}</span>
                          <span style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)' }}>{openSub === it.id ? '▾' : '▸'}</span>
                        </button>
                        {openSub === it.id &&
                          it.children.map((c) => (
                            <button
                              key={c.id}
                              className={`h-dropdown-item${cur === c.id ? ' on' : ''}`}
                              role="menuitem"
                              {...tabClick(c.id)} title="Ctrl+클릭 · 가운데 버튼 — 새 탭으로"
                              style={{ paddingLeft: 28, fontSize: 'var(--fs-2)' }}
                            >
                              {c.label}
                            </button>
                          ))}
                      </div>
                    ) : (
                      <button
                        key={it.id}
                        className={`h-dropdown-item${cur === it.id ? ' on' : ''}`}
                        role="menuitem"
                        {...tabClick(it.id)}
                        title="Ctrl+클릭 · 가운데 버튼 — 새 탭으로"
                      >
                        {it.label}
                      </button>
                    ),
                  ])}
                </div>
              )}
            </div>
          ))}
        </nav>

        {/* 어디서든 찾기 — 눌러도 열리고 Ctrl+K 로도 열린다.
            단축키만 두면 아무도 모른다. */}
        <button className="cmdk-open" onClick={() => setOpenPalette((v) => v + 1)}
          title="화면·거래처를 이름으로 바로 찾습니다 (Ctrl+K)">
          🔍 찾기 <kbd>Ctrl</kbd><kbd>K</kbd>
        </button>

        {!isExternal && (
          <button className={`mine-sw${mineOnly ? ' on' : ''}`}
            onClick={() => setMineOnly(!mineOnly)}
            aria-pressed={mineOnly}
            title={mineOnly
              ? '지금 내 담당만 보고 있습니다. 누르면 전체가 보입니다.'
              : '매출계약·수금미수금·현황조회·발행요청이 내 담당만 보이게 됩니다.'}>
            <span className="mine-dot" />
            내 것만
          </button>
        )}

        {/* 우측: 아이콘 메뉴 + 사용자 정보 + 액션 */}
        <div className="h-right">
          {plainIcons.map((it) => (
            <button
              key={it.id}
              className={`h-iconbtn${cur === it.id ? ' on' : ''}`}
              title={it.label}
              aria-label={it.label}
              {...tabClick(it.id)}
            >
              {it.icon}
            </button>
          ))}
          {/* ⚙ 관리 — 관리·설정 화면을 단추 하나에 묶었다(2026-11-15). */}
          {adminIcons.length > 0 && (
            <div ref={adminRef} style={{ position: 'relative' }}>
              <button
                className={`h-iconbtn${adminIcons.some((it) => it.id === curCanon) ? ' on' : ''}`}
                title="관리" aria-label="관리" aria-expanded={openMenu === '__admin'}
                onClick={() => setOpenMenu((m) => (m === '__admin' ? null : '__admin'))}
              >
                ⚙️
              </button>
              {openMenu === '__admin' && (
                <div className="h-dropdown" role="menu" style={{ left: 'auto', right: 0 }}>
                  {adminIcons.map((it) => (
                    <button key={it.id} className={`h-dropdown-item${cur === it.id ? ' on' : ''}`} role="menuitem" {...tabClick(it.id)}>
                      {it.icon} {it.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {role !== 'external' && <NotificationBell onNavigate={goTab} />}
          {/* 계정 — 이메일·비밀번호 변경·2차 인증·로그아웃을 단추 하나에(2026-11-15 헤더를 한 줄로). */}
          <div ref={accountRef} style={{ position: 'relative' }}>
            <button className="h-acct" aria-expanded={openMenu === '__account'} title={user?.email ?? ''}
              onClick={() => setOpenMenu((m) => (m === '__account' ? null : '__account'))}>
              <span className="h-acct-av">{(profileName || user?.email || '?')[0]!.toUpperCase()}</span>
              <span className="bdg b-on" style={{ fontSize: 'var(--fs-0)' }}>{ROLE_LABELS[role]}</span>
              <span className="caret" style={{ fontSize: 8, opacity: .65 }}>{openMenu === '__account' ? '▲' : '▼'}</span>
            </button>
            {openMenu === '__account' && (
              <div className="h-dropdown" role="menu" style={{ left: 'auto', right: 0 }}>
                <div style={{ padding: '6px 13px 8px', fontSize: 'var(--fs-1)', color: 'rgba(255,255,255,.6)', borderBottom: '1px solid rgba(255,255,255,.10)', marginBottom: 2 }}>
                  {profileName && <b style={{ color: '#fff', marginRight: 6 }}>{profileName}</b>}{user?.email}
                </div>
                <button className="h-dropdown-item" role="menuitem" onClick={() => { setOpenMenu(null); setShowPw(true); }}>🔑 비밀번호 변경</button>
                <button className="h-dropdown-item" role="menuitem" title="로그인할 때 인증 앱의 숫자 6자리를 함께 묻습니다"
                  onClick={() => { setOpenMenu(null); setShowMfa(true); }}>📱 2차 인증</button>
                <button className="h-dropdown-item" role="menuitem" onClick={() => { setOpenMenu(null); void signOut(); }}>🚪 로그아웃</button>
              </div>
            )}
          </div>
        </div>
      </header>

      {showPw && <PasswordModal onClose={() => setShowPw(false)} />}
      {showMfa && <MfaModal onClose={() => setShowMfa(false)} />}
      {showDevNotes && canDevNotes && <DevNotesModal onClose={() => setShowDevNotes(false)} />}

      {sandbox && (
        <div role="status" style={{
          background: '#E6F0FC', borderBottom: '1px solid #9CC0EE', color: '#1F4E8C',
          padding: '8px 16px', fontSize: 'var(--fs-2)', fontWeight: 600, textAlign: 'center',
        }}>
          🧪 체험 계정입니다 — 모든 회사의 감사업무를 볼 수 있고, 저장은 <b>(시연) 데모산업</b>에서만 됩니다. 실제 회사에서는 내려받기·미리보기까지만 됩니다.
        </div>
      )}

      {readonly && (
        <div
          role="status"
          style={{
            background: '#fff4e5', borderBottom: '1px solid #f0c98a', color: '#8a5a00',
            padding: '8px 16px', fontSize: 'var(--fs-2)', fontWeight: 600, textAlign: 'center',
          }}
        >
          🔒 읽기 전용 테스트 계정입니다 — 모든 기능을 열람·사용할 수 있으나 저장·변경·삭제는 서버에서 차단됩니다.
        </div>
      )}

      {/* 앱 안 탭 줄 — 두 개 이상 열렸을 때만 보인다. 가운데 버튼으로도 닫는다. */}
      {(() => {
        const shown = openTabs.filter((t) => t === cur || allowedIds.has(t));
        if (shown.length < 2) return null;
        return (
          <div className="app-tabs" role="tablist" aria-label="열어 둔 화면">
            {shown.map((t) => (
              <div key={t} role="tab" aria-selected={t === cur} className={`app-tab${t === cur ? ' on' : ''}`}
                title={t === cur ? '지금 보는 화면 — 메뉴로 다시 누르면 처음부터' : '누르면 그 화면으로 — 보던 자리 그대로'}
                onClick={() => { if (t !== cur) goTab(t); }}
                onMouseDown={(e) => { if (e.button === 1) e.preventDefault(); }}
                onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); closeTab(t); } }}>
                <span className="app-tab-t">{labelOf(t) || t}</span>
                <button type="button" className="app-tab-x" aria-label={`${labelOf(t) || t} 닫기`} title="탭 닫기"
                  onClick={(e) => { e.stopPropagation(); closeTab(t); }}>×</button>
              </div>
            ))}
          </div>
        );
      })()}

      <main id="main">
        {/* 지금 화면은 처음 그릴 때부터 같은 자리(같은 key)에 — 그려 둔 목록에 들기 전 한 번 따로 그리면 두 번 열린다. */}
        {(alive.includes(cur) ? alive : [...alive, cur]).filter((t) => t === cur || allowedIds.has(t)).map((t) => (
          <div key={`${t}-${tabKeys[t] ?? 0}`} style={t === cur ? undefined : { display: 'none' }}>
            <TabIdContext.Provider value={t}>
              <TabActiveContext.Provider value={t === cur}>
                <TabContent cur={t} setCurTab={switchTo} curLabel={labelOf(t)} onNavigate={goTab}
                  onOpenDevNotes={canDevNotes ? () => setShowDevNotes(true) : null} />
              </TabActiveContext.Provider>
            </TabIdContext.Provider>
          </div>
        ))}
      </main>

      {/* 어디서든 찾기 — Ctrl+K. 화면 어디에 있든 뜨도록 맨 바깥에 둔다. */}
      <CommandPalette targets={paletteTargets} onGo={goTab} openSignal={openPalette} />

      {/* 되돌릴 수 없는 확인창. 창 위에 뜨는 창이라 여기, 맨 바깥에 하나만 둔다. */}
      <DangerConfirmHost />
    </>
  );
}

function TabContent({
  cur,
  setCurTab,
  curLabel,
  onNavigate,
  onOpenDevNotes,
}: {
  cur: string;
  setCurTab: (id: string) => void;
  curLabel: string;
  onNavigate: (id: string) => void;
  /** 개발노트를 열 수 있으면 그 함수, 볼 수 없는 등급이면 null. */
  onOpenDevNotes: (() => void) | null;
}) {
  switch (cur) {
    case 'home':
      return <InternalHome onNavigate={onNavigate} onOpenDevNotes={onOpenDevNotes} />;
    case 'wizard':
      return <WizardTab />;
    case 'history':
      return <HistoryTab onSwitchTab={setCurTab} />;
    case 'targets':
      return <TargetSelectionTab />;
    case 'stats':
      return <StatsTab />;
    case 'settings':
      return <SettingsTab />;
    case 'requests':
      return <RequestsTab />;
    case 'users':
      return <UsersTab />;
    case 'access-log':
      return <AccessLogTab />;
    case 'ssong-inbox':
      return <SsongInboxTab />;
    case 'retention':
      return <RetentionTab />;
    case 'payroll-account':
      return <PayrollAccountTab />;
    case 'backlog':
      return <BacklogTab />;
    case 'service-limits':
      return <ServiceLimitsTab />;
    case 'std-kifrs':
      return <StandardsTab />;
    case 'std-tax':
      return <TaxLawTab />;
    case 'consult':
      return <ConsultTab />;
    case 'consult-log':
      return <ConsultLogTab />;
    case 'library':
      return <LibraryTab />;
    case 'ai-usage':
      return <AiUsageTab />;

    // ── 거래처관리 대분류 (2.0.0) ──────────────────────
    case 'clients-hub-home': // 구 진입점 — 거래처등록으로 대체
    case 'biz-register':
      return <BizRegistryTab />;
    case 'biz-contract':
      return <SalesContractTab />;
    case 'biz-contacts':
      return <BizContactsTab />;
    case 'biz-status':
      return <BizStatusTab />;
    case 'invoice-request':
      return <InvoiceRequestTab />;
    case 'audit-invoice':
      return <AuditInvoiceTab />;
    case 'staff-revenue':
      return <StaffRevenueTab />;
    case 'receivable':
      return <ReceivableTab />;
    case 'erp-reconcile':
      return <ErpReconcileTab />;
    case 'receivable-opening':
      return <ReceivableOpeningTab />;
    // 일반업무관리 › 문서발송관리
    case 'doc-send-work':
    case 'doc-request':
      return <DocSendTab />;
    // 홈의 「처리 대기 발송요청」 타일은 처리 자리로 바로 연다.
    case 'doc-process':
      return <DocSendTab initial="process" />;
    case 'doc-status':
      return <DocSendStatusTab />;
    // 일반업무관리 › 자료실
    case 'evidence':
      return <EvidenceTab />;
    // 감사업무관리 › 조회서 발송관리
    case 'inquiry-send':
    case 'conf-register':
      return <ConfirmRegisterTab />;
    case 'conf-dispatch':
      return <ConfirmDispatchTab />;
    case 'conf-collect':
      return <ConfirmCollectTab />;
    case 'conf-status':
      return <ConfirmStatusTab />;
    // 감사업무관리 › 주석·DSD 관리 (v3.0)
    case 'dsd':
      return <DsdEngagementTab onNavigate={onNavigate} />;
    // 감사업무관리 › 정산표 관리 — 중간 이월 · 기말 갱신(2026-10-05)
    case 'wtb':
      return <WtbTab onNavigate={onNavigate} />;
    // 감사업무관리 › 일반조서 관리 (v3.19)
    case 'gwp':
      return <GwpTab onNavigate={onNavigate} />;
    // 감사업무관리 › Journal Entry 시스템(JET) — 1차(2026-10-21)
    // 감사업무관리 › 감사이슈 LOG (2026-10-14)
    case 'issue':
      return <AuditIssueTab />;
    // 감사업무관리 › 기말감사일정(2026-11-15)
    case 'schedule':
      return <AuditScheduleTab />;
    // 감사업무관리 › 감사 진행 현황(2026-12-06)
    case 'auditprog':
      return <AuditProgressTab onNavigate={onNavigate} />;
    case 'je':
      return <JeTab />;
    // 감사업무관리 › K-IFRS 1118 월결산(2026-11-09) — 회사 담당자(외부인)도 쓰는 화면
    case 'ifrs18':
      return <Ifrs18Tab />;
    // 감사업무관리 › 결산지원 방(2026-12-20) — 회사 담당자는 /pa_<방키> 로 들어온다
    case 'pa':
      return <PaTab />;
    // 일반업무관리 › 팀결산 경비 귀속(2026-10-19)
    case 'expense':
      return <ExpenseTab />;
    case 'bk-settle':
      return <BkSettleTab />;
    case 'ev-archive':
      return <EvArchiveTab />;
    case 'vacation':
      return <PlaceholderTab title="🌴 휴가관리 (개발중)" desc="설계 예정" />;
    case 'estimate':
      return <PlaceholderTab title="🧮 견적산출 시스템 (개발중)" desc="설계 예정" />;

    default:
      return (
        <div className="card">
          <div className="chdr">{curLabel || '알 수 없는 메뉴'}</div>
          <div className="alert-i">알 수 없는 메뉴입니다.</div>
        </div>
      );
  }
}

/** 헤더를 한 줄로 그렸을 때 필요한 폭 — 넘치면 scrollWidth, 남으면 오른쪽 덩어리 앞의 빈 자리(margin auto)를 뺀 것. */
function oneLineWidth(h: HTMLElement): number {
  const right = h.querySelector<HTMLElement>('.h-right');
  const prev = right?.previousElementSibling as HTMLElement | null;
  if (!right || !prev) return h.scrollWidth;
  const free = right.offsetLeft - (prev.offsetLeft + prev.offsetWidth) - 10;   // 10 = #hdr gap
  return h.scrollWidth - Math.max(0, free);
}
