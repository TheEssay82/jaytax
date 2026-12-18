// 감사업무관리 › 📘 일반조서 관리 — 한공회 표준 일반조서(1000~9000)를 회사·사업연도마다 짓고 이어 간다.
//
// 사무소가 손으로 하던 일(사용자 2026-09-15): 전기 일반조서 + 당기 양식이 바뀌었는지 확인 + 당기 내용 기재.
//   ① 작업 건(주석·DSD 와 같은 거래처×사업연도)을 고른다.
//   ② 표준양식(연도×기준)이 등록돼 있어야 한다.
//   ③ 전기 파일이 있으면 「이월본 만들기」, 없으면(초도) 「양식으로 새로 만들기」 — 둘 다 브라우저에서 짓고
//      서버에 1판으로 올린 뒤 내려받는다.
//   ④ 채운 파일을 다시 올리면 판이 쌓인다. 마지막에 최종본으로 표시한다 — 내년의 「전기 파일」이 된다.
// 조서 파일은 판이 쌓일 뿐 지우지 않는다(외감법 제19조). 열람은 감사팀(최고관리자·회계사)만.
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Empty from '../common/Empty';
import { useAuth } from '../../context/AuthContext';
import { listBizEntities, type BizEntityFull } from '../../lib/bizRegistryApi';
import {
  listEngagements, listAuditEntityIds, findEngagement,
  type Engagement,
} from '../../lib/dsdApi';
import { defaultAuditFy } from '../../lib/dsdNotes';
import { AUDIT_BASIS_LABEL, basisMismatch, rollBlockedBy } from '../../lib/gwpSetup';
import { listYears, auditContractCpa, auditContractCpas, cpaOf, type GwpYear, type CpaBook } from '../../lib/gwpYearApi';
import GwpSetupCard from './GwpSetupCard';
import {
  listTemplates, listBooks, listPaperRules, addBook, setBookKind, pickBase, fileBytes, downloadFile, fmtKb,
  type GwpTemplate, type GwpBook, type BookKind,
} from '../../lib/gwpApi';
import { readBundle, templateCodes, findTemplateSheet } from '../../lib/gwpTemplate';
import { planSmall, applySmall, planLarge, applyLarge, planTidy, planToSmall, applyToSmall } from '../../lib/gwpSmall';
import { isCodeOrdered, sortSheetsByCode } from '../../lib/gwpOrder';
import { missingPapers, addPapers } from '../../lib/gwpAddPapers';
import { unzip, zip } from '../../lib/xlsxTransplant';
import { readWorkbook } from '../../lib/xlsxRead';
import { buildCatalog, sectionOf, type Catalog, type CatalogSheet } from '../../lib/gwpCatalog';
import { rollWorkbook, type RollReport } from '../../lib/gwpRoll';
import { assembleWorkbook, type AssembleReport } from '../../lib/gwpAssemble';
import { tabStateOf } from '../../lib/xlsxMark';
import { readStamp, staleWarning, versionedName } from '../../lib/gwpStamp';
import NewEngagementModal from '../dsd/NewEngagementModal';
import { safeName, download } from '../dsd/dsdUi';
import GwpTemplatesCard from './GwpTemplatesCard';
import GwpProcStdCard from './GwpProcStdCard';
import GwpRulesCard from './GwpRulesCard';
import GwpQcBoard from './GwpQcBoard';
import GwpLobbyCard from './GwpLobbyCard';
import GwpRepLetterCard from './GwpRepLetterCard';
import { attachCheckInputs } from '../../lib/repLetterApi';
import { assess, buildAttachCheckXlsx, localDay } from '../../lib/repAttachCheck';
import GwpMarksCard from './GwpMarksCard';
import { listLobby, listAuditKinds } from '../../lib/gwpQcApi';
import { usesLobby, kindLabel, kindGroupOf, cpaGroupOf, type AuditKind, type KindGroup } from '../../lib/auditKind';
import KindCpaChips from '../common/KindCpaChips';
import { listDsdFacets, type DsdFacetOf } from '../../lib/dsdApi';
import { ruleFor, ruleLine, type PaperRule } from '../../lib/gwpRules';
import GwpStageBoard from './GwpStageBoard';
import { Term, TermTable } from './GwpTerm';
import { ROLL_ACTION_LABEL } from '../../lib/gwpTerms';
import GwpFolderCard from './GwpFolderCard';
import { pickEngagementFor, takePickedEngagement } from './WtbTab';
import { useNavSub, readNavSub } from '../../lib/useNavSub';
import { CoachBubble, CoachSpot, useCoach } from '../common/CoachBubble';
import { listProgress, listFiles, latestFile, uploadFile, addStageEvent, type EngFile } from '../../lib/gwpStageApi';
import { checkForKind, fitsEngagement } from '../../lib/gwpFiles';
import { progressOf, PROGRESS, handEditedOf, STAGES, type StageNo } from '../../lib/gwpStage';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
type View = 'prep' | 's1' | 's2' | 's3' | 'final' | 'status';
const STAGE_VIEW: Record<StageNo, View> = { 1: 's1', 2: 's2', 3: 's3' };
const VIEWS: View[] = ['prep', 's1', 's2', 's3', 'final', 'status'];
/** 말풍선 단계 — 번호(n/13)와 그 단계를 하는 화면. 단계(s1~s3)마다 세 걸음(웹 조서 확인 · 확정 · Lobby 올림). */
const COACH_N: Record<string, number> = { pick: 1, setup: 2, roll: 3, s1: 4, s2: 7, s3: 10, final: 13 };
const COACH_OF = 13;
const COACH_VIEW: Record<string, View> = { roll: 'prep', s1: 's1', s2: 's2', s3: 's3', final: 'final' };
/** 주소·뒤로가기 기록의 화면 안 위치 — `작업건id.단계`(useNavSub). */
type NavPos = { id: string; view: View };
const navText = (p: NavPos | null) => (p ? `${p.id}.${p.view}` : null);
function navParse(v: string | null): NavPos | null {
  if (!v) return null;
  const [id, view] = v.split('.');
  return id ? { id, view: VIEWS.includes(view as View) ? (view as View) : 'prep' } : null;
}
/** 주소로 들어왔을 때의 처음 위치 — 일반조서 주소(?tab=gwp)일 때만 */
const navInitial = (): NavPos | null => (new URLSearchParams(window.location.search).get('tab') === 'gwp' ? navParse(readNavSub('gwp')) : null);

// 상태는 **시트 탭 색**으로 읽는다 — 사무소 관행(사용자 2026-09-27): 빨강 = 올해 아직 손 안 댐 · 노랑 = 수정함 ·
// 초록 = 확인했고 새로 넣을 것 없음. 탭 색이 없는 옛 파일만 머리의 작성자·일자로 짐작한다.
type Status = '손 안 댐' | '수정함' | '변경 없음' | '작성중' | '작성완료' | '숨김';
const STATUS_ORDER: Status[] = ['손 안 댐', '수정함', '변경 없음', '작성중', '작성완료', '숨김'];
const STATUS_TONE: Record<Status, { bg: string; ink: string; dot?: string }> = {
  '손 안 댐': { bg: 'var(--bad-bg)', ink: 'var(--bad)', dot: '#FF0000' },
  수정함: { bg: 'var(--warn-bg)', ink: 'var(--warn)', dot: '#FFFF00' },
  '변경 없음': { bg: 'var(--good-bg)', ink: 'var(--good)', dot: '#00B050' },
  작성중: { bg: 'var(--warn-bg)', ink: 'var(--warn)' },
  작성완료: { bg: 'var(--good-bg)', ink: 'var(--good)' },
  숨김: { bg: 'transparent', ink: 'var(--ink-4)' },
};
/** 머리 값 가운데 깨진 것(0·#REF!)은 없는 것으로 — 전기 파일의 끊긴 링크다. */
const clean = (v: string | undefined) => (!v || v === '0' || v.startsWith('#') ? '' : v);
function statusOf(s: CatalogSheet, fromRoll = false): Status {
  if (s.hidden) return '숨김';
  const t = tabStateOf(s.tab);
  if (t === 'red') return '손 안 댐';
  if (t === 'yellow') return '수정함';
  if (t === 'green') return '변경 없음';
  // 이월본은 아직 아무도 쓰지 않은 판이다 — 작년 날짜가 박힌 시트를 「작성완료」로 읽지 않는다(2026-09-27).
  if (fromRoll) return '손 안 댐';
  if (s.head.date) return '작성완료';
  if (s.head.author) return '작성중';
  return '손 안 댐';
}
const KIND_TONE: Record<BookKind, { bg: string; ink: string }> = {
  이월본: { bg: 'var(--surface-2)', ink: 'var(--ink-2)' },
  작업중: { bg: 'var(--warn-bg)', ink: 'var(--warn)' },
  최종본: { bg: 'var(--good-bg)', ink: 'var(--good)' },
};
/** 표지 회사명과 작업 건 거래처명이 같은 회사인가 — 「주식회사·㈜·(주)·공백」은 떼고 한쪽이 다른 쪽을 품으면 같다고 본다. */
function sameCompany(a: string, b: string): boolean {
  const n = (s: string) => s.replace(/\s|주식회사|㈜|\(주\)/g, '');
  return n(a).includes(n(b)) || n(b).includes(n(a));
}
function kdate(iso: string | null): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[1]}년 ${Number(m[2])}월 ${Number(m[3])}일` : iso;
}

export default function GwpTab({ onNavigate }: { onNavigate?: (tab: string) => void } = {}) {
  const { role, readonly, profileName, sandbox } = useAuth();
  // 감사팀 = 최고관리자·회계사·인당회계사(사용자 2026-10-02 — 조현규·김준성). 서버 is_audit_staff() 와 같은 선.
  const canWriteBase = !readonly && (role === 'superuser' || role === 'accountant' || role === 'per_head_accountant');
  const [engs, setEngs] = useState<Engagement[]>([]);
  const [ents, setEnts] = useState<BizEntityFull[]>([]);
  const [auditIds, setAuditIds] = useState<Set<string>>(new Set());
  const [templates, setTemplates] = useState<GwpTemplate[]>([]);
  /** 주소·뒤로가기로 되살릴 위치 — 판을 읽은 뒤 단계 화면을 그것으로(아래 단계 고르기 효과). */
  const restoreRef = useRef<NavPos | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(() => { const p = navInitial(); restoreRef.current = p; return p?.id ?? null; });
  /** 지금 고른 건 — 처음 불러오기(load)가 늦게 끝나도 그사이 뒤로/앞으로 가기로 고른 회사를 덮지 않게 */
  const pickedIdRef = useRef(pickedId);
  pickedIdRef.current = pickedId;
  const [books, setBooks] = useState<GwpBook[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  /** 「취소 → 정리 → 다시 확정」 뒤 확정 창을 바로 열 단계(팀원 UI 점검 ⑨) */
  const [autoConfirm, setAutoConfirm] = useState<StageNo | null>(null);
  const [busy, setBusy] = useState('');
  /** 「양식으로 새로 만들기」를 계속감사로 — 작년 감사는 했는데 작년 파일이 옛 번호 체계(라이언로켓, 사용자 2026-12-18) */
  const [newCont, setNewCont] = useState(false);
  const [adding, setAdding] = useState(false);
  const [sub, setSub] = useState<'work' | 'tpl' | 'proc' | 'rule' | 'qc'>('work');
  const [report, setReport] = useState<RollReport | null>(null);
  const [assembled, setAssembled] = useState<AssembleReport | null>(null);
  const [showLeft, setShowLeft] = useState(false);
  const [asFinal, setAsFinal] = useState(false);
  const [fyAt, setFyAt] = useState<number | null>(null);
  // 당기 세팅(조서 양식 기준·검토자·작성자) — 작업 건 id → 세팅. 0152.
  const [yearsBy, setYearsBy] = useState<Map<string, GwpYear>>(new Map());
  const [setupOpen, setSetupOpen] = useState(false);
  const [prior, setPrior] = useState<{ fy: number; year: GwpYear } | null>(null);
  const [contractCpa, setContractCpa] = useState<string | null>(null);
  // 준비물 체크리스트(팀원 UI 점검 ④, 2026-12-05) — 시스템에 있는 전기 판, 이 건 자료함 파일.
  const [priorBook, setPriorBook] = useState<{ fy: number; book: GwpBook } | null>(null);
  const [engFiles, setEngFiles] = useState<EngFile[]>([]);
  // 「내 회사만」(팀원 UI 점검 ⑤) — 감사 매출계약 담당회계사 또는 당기 세팅 작성자가 나. null = 아직 안 고름(내 회사가 있으면 켬).
  const [cpas, setCpas] = useState<CpaBook>(new Map());
  const [mineOnly, setMineOnly] = useState<boolean | null>(null);
  // 전기 조서가 시스템에 없을 때(첫 해) — 이월 버튼이 파일을 직접 받는다. 전기 작업 건을 따로 만들 필요가 없다.
  const [askPrior, setAskPrior] = useState(false);
  // 마지막 이월에 쓴 전기 파일 — 「고른 것 반영해 다시 만들기」가 같은 전기에서 다시 짓는다.
  const [lastPrior, setLastPrior] = useState<{ bytes: Uint8Array; label: string } | null>(null);
  const [pickReplace, setPickReplace] = useState<Set<string>>(new Set());
  const [pickAdd, setPickAdd] = useState<Set<string>>(new Set());
  /** 이월 결과에서 「다른 문구」를 펼친 시트 */
  const [openDiff, setOpenDiff] = useState<string | null>(null);
  // 화면 순서 — 감사 진행 순서대로: 준비 → 1차 계획 → 2차 기말 착수 → 3차 기말 완료 → 최종본(사용자 2026-12-04 「메뉴를 직관적으로」).
  // 판 기록(final)·조서 현황(status)은 단계가 아니라 언제든 보는 자료 — 오른쪽 위 버튼.
  const [view, setView] = useState<View>('prep');
  const [gearOpen, setGearOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [rollDetail, setRollDetail] = useState(false);
  const [statusFilter, setStatusFilter] = useState<Status | 'all'>('all');
  // 거래처 목록 — 진행 정도(세팅·판·확정 단계)와 접기(사용자 2026-10-01 「선택하면 나머지는 사라지고 접히게」).
  const [progressBy, setProgressBy] = useState<Map<string, { confirmed: StageNo[]; books: number }>>(new Map());
  const [listOpen, setListOpen] = useState(() => !restoreRef.current);   // 주소·뒤로가기로 회사가 정해져 들어오면 목록은 접는다
  // 뒤로가기가 이 화면 안 직전 위치(거래처·단계)로 가게 — 사람이 누른 이동만 기록에 쌓는다(사용자 2026-12-06).
  const nav = useNavSub('gwp', 'gwp', navText(pickedId ? { id: pickedId, view } : null), (v) => {
    const p = navParse(v);
    if (!p) { restoreRef.current = null; setPickedId(null); setListOpen(true); return; }
    restoreRef.current = p;
    setListOpen(false);
    if (p.id !== pickedId) void pick(p.id);
    else { restoreRef.current = null; setView(p.view); }
  });
  /** 사람이 고른 단계 화면 — 뒤로가기 기록에 한 칸 */
  const goView = (v: View) => { nav.mark(); restoreRef.current = null; setView(v); };
  /** 진행 정도로 거르기 — 범례 칩을 눌러(사용자 2026-10-01) */
  const [progFilter, setProgFilter] = useState<keyof typeof PROGRESS | null>(null);
  // 구분·담당 거르기 — 주석·DSD 관리와 같은 묶음·같은 값(listDsdFacets, 사용자 2026-12-15)
  const [kindFilter, setKindFilter] = useState<KindGroup | null>(null);
  const [cpaFilter, setCpaFilter] = useState<string | null>(null);
  const [facetOf, setFacetOf] = useState<DsdFacetOf | null>(null);
  const refreshProgress = () => listProgress().then(setProgressBy).catch(() => undefined);
  // 조서 규칙(0217) — ③ 엑셀 조서 현황에 단계·갱신유형·적용조건을 함께 보인다.
  const [rules, setRules] = useState<PaperRule[]>([]);
  useEffect(() => { void listPaperRules().then(setRules).catch(() => undefined); }, []);

  async function load(keep?: string) {
    try {
      setErr(null);
      const [list, es, aud, tpls, ys, pg, cb] = await Promise.all([listEngagements(), listBizEntities(), listAuditEntityIds(), listTemplates(), listYears(), listProgress().catch(() => new Map()), auditContractCpas().catch(() => new Map() as CpaBook)]);
      setProgressBy(pg); setCpas(cb);
      // 시연용 건은 체험 계정에게만 보인다(그 계정이 저장할 수 있는 유일한 자리).
      const live = list.filter((e) => !e.isDemo || sandbox);
      setEngs(live);
      setEnts(es); setAuditIds(aud); setTemplates(tpls); setYearsBy(ys);
      // 감사 구분(상장·외감·임의·PEF·SPC) — 임의·PAPER 는 Audit Lobby 대신 IBCENTER 심리요청 첨부(사용자 2026-12-06).
      const kd = await listAuditKinds([...new Set(live.map((e) => e.fy))]).catch(() => new Map<string, AuditKind>());
      kindsRef.current = kd; setKinds(kd);
      void listDsdFacets([...new Set(live.map((e) => e.fy))]).then((f) => setFacetOf(() => f)).catch(() => setFacetOf(null));
      // 📒 정산표 관리에서 「일반조서 관리로」를 누르고 오면 그 회사를 골라 둔다.
      const want = takePickedEngagement();
      const id = keep ?? (want && list.some((e) => e.id === want) ? want : null) ?? pickedIdRef.current ?? null;
      if (want && id === want) setListOpen(false);
      setPickedId(id);
      setBooks(id ? await listBooks(id) : []);
      const pe = id ? live.find((e) => e.id === id) : null;
      if (pe) await loadSetupContext(pe, ys);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const picked = useMemo(() => engs.find((e) => e.id === pickedId) ?? null, [engs, pickedId]);
  // 체험 계정은 시연용 건에서만 저장(서버 0168 과 같은 선). 표준양식·절차·새 건은 못 고친다.
  const canWrite = canWriteBase && (!sandbox || !!picked?.isDemo);
  const canWriteShared = canWriteBase && !sandbox;
  // ⚙ 기준표(표준양식·표준 절차·조서 규칙)는 전 회사가 함께 쓰는 기준 — 고치기는 최고관리자만(팀원 UI 점검 ⑥, 2026-12-05, 마이그 0223).
  const canEditStd = canWriteShared && role === 'superuser';
  const years = useMemo(() => [...new Set(engs.map((e) => e.fy))].sort((a, b) => b - a), [engs]);
  const fy = fyAt ?? years[0] ?? defaultAuditFy();
  // 가나다 순(사용자 2026-10-01).
  const inYear = useMemo(() => engs.filter((e) => e.fy === fy).sort((a, b) => a.entityName.localeCompare(b.entityName, 'ko')), [engs, fy]);
  const isMine = (e: Engagement) => !!profileName && (cpaOf(cpas, e.entityId, e.fy) === profileName || yearsBy.get(e.id)?.authorDefault === profileName);
  const mineIn = useMemo(() => inYear.filter(isMine), // eslint-disable-next-line react-hooks/exhaustive-deps
    [inYear, cpas, yearsBy, profileName]);
  const mineOn = (mineOnly ?? mineIn.length > 0) && mineIn.length > 0;
  const listBase = mineOn ? mineIn : inYear;
  const progOf = (id: string) => { const p = progressBy.get(id); return progressOf(yearsBy.has(id), p?.books ?? 0, p?.confirmed ?? []); };
  const year = picked ? yearsBy.get(picked.id) ?? null : null;
  const confirmedHere: StageNo[] = picked ? progressBy.get(picked.id)?.confirmed ?? [] : [];
  /** 지금 판에 엑셀에서 고친 내용이 들어 있나 — 정리 판이 위에 쌓여도(handEditedOf) */
  const handEditedChain = handEditedOf(books);
  /** 이 회사에서 Audit Lobby 「올림 완료」한 단계 */
  const [lobbyUp, setLobbyUp] = useState<StageNo[]>([]);
  /** 감사 구분 — `${fy}:${entityId}` → 구분. 없으면 외감으로 본다 */
  const [kinds, setKinds] = useState<Map<string, AuditKind>>(new Map());
  const kindsRef = useRef(kinds);
  const kindOf = (e: { fy: number; entityId: string }, m: Map<string, AuditKind> = kinds): AuditKind => m.get(`${e.fy}:${e.entityId}`) ?? '외감';
  const kind: AuditKind = picked ? kindOf(picked) : '외감';
  const lobby = usesLobby(kind);
  // 구분·담당·진행 색 세 거르기를 함께 건다. 칩 숫자는 나머지 둘을 건 상태로 센다.
  const fc = (e: Engagement) => { const f = facetOf?.(e.fy, e.entityId) ?? { kind: null, cpa: null }; return { kg: kindGroupOf(f.kind ?? kindOf(e)), cg: cpaGroupOf(f.cpa) }; };
  const passKind = (e: Engagement) => !kindFilter || fc(e).kg === kindFilter;
  const passCpa = (e: Engagement) => !cpaFilter || fc(e).cg === cpaFilter;
  const passProg = (e: Engagement) => !progFilter || progOf(e.id).key === progFilter;
  const progCounts = new Map<string, number>();
  const kindCounts = new Map<KindGroup, number>();
  const cpaCounts = new Map<string, number>();
  for (const e of listBase) {
    const f = fc(e);
    if (passKind(e) && passCpa(e)) { const k = progOf(e.id).key; progCounts.set(k, (progCounts.get(k) ?? 0) + 1); }
    if (passCpa(e) && passProg(e)) kindCounts.set(f.kg, (kindCounts.get(f.kg) ?? 0) + 1);
    if (passKind(e) && passProg(e)) cpaCounts.set(f.cg, (cpaCounts.get(f.cg) ?? 0) + 1);
  }
  const baseN = listBase.filter((e) => passKind(e) && passCpa(e)).length;
  /** 지금 걸러진 목록 — 회사 목록과 「확인서 별첨 점검」이 같이 쓴다 */
  const filtered = listBase.filter((e) => passKind(e) && passCpa(e) && passProg(e));
  /** 이 단계의 마감(확정 뒤) — 외감·상장은 Lobby 올림, 임의·PAPER 는 1·2차는 확정으로 끝, 3차는 IBCENTER 첨부 */
  const closedAt = (n: StageNo, up: StageNo[] = lobbyUp, lob: boolean = lobby) => (lob || n === 3 ? up.includes(n) : true);
  // 표준양식은 **조서 양식 기준**으로 고른다(재무제표 회계기준이 아니다).
  const tpl = useMemo(() => (picked && year ? templates.find((t) => t.fy === picked.fy && t.basis === year.auditBasis) ?? null : null), [templates, picked, year]);
  const latest = books[0] ?? null;
  const final = books.find((b) => b.kind === '최종본') ?? null;
  // 소규모 짝(「2511(소규모)」 숨김 + 「2511」 보임) — 소규모 감사일 때만.
  const smallPlan = useMemo(() => {
    if (!latest || year?.auditBasis !== '소규모감사기준') return null;
    const tc = tpl ? new Set(templateCodes(tpl.catalog).map((c) => c.replace(/\(.*$/, ''))) : undefined;
    const p = planSmall(latest.catalog.sheets.map((s) => ({ name: s.name, hidden: s.hidden })), tc);
    return p.pairs.length || p.hide.length ? p : null;
  }, [latest, year?.auditBasis, tpl]);
  // 소규모 감사인데 작년 조서가 일반 양식이었다(알엑스씨 — 소규모 계약, 조서는 일반으로 진행, 2026-10-02) → 「번호(소규모)」로.
  const toSmallPlan = useMemo(() => {
    if (!latest || !tpl || year?.auditBasis !== '소규모감사기준') return null;
    const p = planToSmall(latest.catalog.sheets.map((s) => ({ name: s.name, hidden: s.hidden })), tpl.catalog.sheets);
    return p.steps.length ? p : null;
  }, [latest, year?.auditBasis, tpl]);
  // 반대 — 일반·K-IFRS 감사인데 「번호(소규모)」 시트를 쓰고 있다(평안정공: 작년 소규모 → 올해 일반, 2026-09-28).
  const largePlan = useMemo(() => {
    if (!latest || !tpl || !year || year.auditBasis === '소규모감사기준') return null;
    const list = latest.catalog.sheets.map((s) => ({ name: s.name, hidden: s.hidden }));
    const p = planLarge(list, (c) => findTemplateSheet(tpl.catalog, c), tpl.catalog.sheets);
    const t = planTidy(list);
    const unsorted = !isCodeOrdered(list.map((x) => x.name));
    return p.steps.length || t.show.length ? { ...p, tidy: t, unsorted } : null;
  }, [latest, year, tpl]);
  // 시트 차례 — 조서 번호 순서가 아니면(사용자 2026-09-28 「조서시트의 번호별로 순서가 이어져야」). 다른 정리 카드가 없을 때만 따로 띄운다.
  const needSort = useMemo(() => !!latest && !isCodeOrdered(latest.catalog.sheets.map((s) => s.name)), [latest]);
  // 올해 양식에 있는데 파일에 없는 조서(아비즈 3000번대, 사용자 2026-09-30) — 3000번대만 미리 체크.
  const missing = useMemo(() => (latest && tpl ? missingPapers(latest.catalog, tpl.catalog) : []), [latest, tpl]);
  const [pickMissing, setPickMissing] = useState<Set<string>>(new Set());
  const [showAllMissing, setShowAllMissing] = useState(false);
  useEffect(() => { setPickMissing(new Set(missing.filter((m) => m.suggested).map((m) => m.code))); setShowAllMissing(false); }, [missing]);
  // 회사를 바꾸면 — 올해 파일이 있으면 ② 단계 진행부터, 없으면 ① 올해 파일부터.
  const hasBook = !!latest;
  // 방금 이월·새로 만들었으면(report·assembled) ① 에 머물러 요약을 보인다.
  const justMade = !!report || !!assembled;
  useEffect(() => {
    setLobbyUp([]); setAutoConfirm(null);
    if (justMade) { setView('prep'); return; }
    setRollDetail(false); setStatusFilter('all');
    if (!hasBook || !pickedId) { setView('prep'); return; }
    // 뒤로가기·주소로 돌아온 위치면 그 단계로(자동 고르기 대신).
    const want = restoreRef.current;
    const restoring = want?.id === pickedId;
    if (want && restoring) { setView(want.view); restoreRef.current = null; }
    // 판이 있으면 아직 끝나지 않은 첫 단계부터 — 확정하지 않았거나, 확정했어도 Audit Lobby 올림 완료 전이면 그 단계
    // (사용자 2026-12-05 휴식: 1차 확정만 하고 Lobby 전인데 2차 화면이 먼저 열려 헷갈림). 셋 다 끝났으면 최종본.
    const done = progressBy.get(pickedId)?.confirmed ?? [];
    const pick = (up: StageNo[]) => {
      const pe = engs.find((e) => e.id === pickedId);
      const lob = pe ? usesLobby(kindOf(pe, kindsRef.current)) : true;
      const next = ([1, 2, 3] as StageNo[]).find((n) => !done.includes(n) || !closedAt(n, up, lob));
      setView(next ? STAGE_VIEW[next] : 'final');
    };
    if (!restoring) pick([]);                                   // Lobby 기록을 읽기 전 — 확정했어도 올림 전으로 보고 고른다(곧 아래에서 다시)
    let off = false;
    void listLobby([pickedId]).then((rs) => {
      if (off) return;
      const up = rs.filter((r) => r.uploadedOn).map((r) => r.stage);
      setLobbyUp(up); if (!restoring) pick(up);
    }).catch(() => undefined);
    return () => { off = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pickedId, hasBook, justMade]);

  /** 세팅 대화에 쓸 것 — 전기 건의 세팅과 감사계약의 담당회계사. */
  async function loadSetupContext(e: Engagement, ys: Map<string, GwpYear> = yearsBy) {
    const [prev, cpa] = await Promise.all([findEngagement(e.entityId, e.fy - 1, e.scope), auditContractCpa(e.entityId, e.fy)]);
    const py = prev ? ys.get(prev.id) ?? null : null;
    setPrior(prev && py ? { fy: prev.fy, year: py } : null);
    setContractCpa(cpa);
    const [pb, fs] = await Promise.all([prev ? listBooks(prev.id).then(pickBase).catch(() => null) : Promise.resolve(null), listFiles(e.id).catch(() => [] as EngFile[])]);
    setPriorBook(prev && pb ? { fy: prev.fy, book: pb } : null);
    setEngFiles(fs);
  }

  async function pick(id: string) {
    setPickedId(id); setPriorBook(null); setEngFiles([]); setReport(null); setAssembled(null); setMsg(null); setSetupOpen(false); setAskPrior(false); setLastPrior(null); setPickReplace(new Set()); setPickAdd(new Set());
    try {
      setBooks(await listBooks(id));
      const e = engs.find((x) => x.id === id);
      if (e) await loadSetupContext(e);
    } catch (e) { setErr(e instanceof Error ? e.message : '불러오지 못했습니다.'); }
  }

  /** 이월본 — 전기 건의 최종본(없으면 최신 판) + 당기 양식. */
  async function makeRoll() {
    if (!picked || !tpl || !year) return;
    const blocked = rollBlockedBy(prior?.year.auditBasis, year.auditBasis);
    if (blocked) { setErr(blocked); return; }
    setBusy('roll'); setErr(null); setMsg(null); setReport(null); setAssembled(null);
    try {
      const prev = await findEngagement(picked.entityId, picked.fy - 1, picked.scope);
      const base = prev ? pickBase(await listBooks(prev.id)) : null;
      if (!prev || !base) { setAskPrior(true); return; }   // 첫 해 — 전기 파일을 직접 고르게 한다
      await rollFrom(await fileBytes(base.storagePath), `FY${prev.fy} ${base.kind} v${base.version}(${base.fileName})`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '만들지 못했습니다.');
    } finally {
      setBusy('');
    }
  }

  /** 드롭박스 등에서 고른 전기 파일로 이월 — 첫 해에만 쓴다. 회사명이 맞는지 먼저 본다. */
  async function rollFromFile(f: File | undefined) {
    if (!f) return;
    await rollFromBytes(new Uint8Array(await f.arrayBuffer()), `전기 파일 직접 선택 — ${f.name}(FY${(picked?.fy ?? 0) - 1}, 시스템 밖)`);
  }

  /** 전기 파일 바이트로 이월 — 직접 고른 파일·업무 폴더에서 찾은 파일. 회사명이 맞는지 먼저 본다. */
  async function rollFromBytes(bytes: Uint8Array, label: string) {
    if (!picked) return;
    setBusy('roll'); setErr(null); setMsg(null);
    try {
      const cat = buildCatalog(readWorkbook(bytes));
      if (!cat.sheets.some((s) => s.kind === 'paper')) throw new Error('이 파일에서 조서 시트(1100·2110 … 꼴)를 찾지 못했습니다.');
      if (cat.company && !sameCompany(cat.company, picked.entityName)) {
        throw new Error(`고른 파일의 표지 회사명이 「${cat.company}」입니다 — ${picked.entityName} 의 전기 조서가 맞는지 확인하세요.`);
      }
      setAskPrior(false);
      await rollFrom(bytes, label);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '만들지 못했습니다.');
    } finally {
      setBusy('');
    }
  }

  /** 전기 워크북 바이트 + 당기 양식 → 이월본을 짓고 올리고 내려받는다. */
  async function rollFrom(priorBytes: Uint8Array, source: string, pick: { replace?: string[]; addCodes?: string[] } = {}) {
    if (!picked || !tpl || !year) return;
    setBusy('roll'); setErr(null);
    setLastPrior({ bytes: priorBytes, label: source });
    try {
      const { catalog, files } = readBundle(await fileBytes(tpl.storagePath));
      const r = rollWorkbook(priorBytes, catalog, files, { fy: picked.fy, closing: picked.periodTo ?? undefined, reviewer: year.partner, replace: pick.replace, addCodes: pick.addCodes });
      // 소규모 감사면 「번호(소규모)」 시트를 쓰고 일반 짝은 숨긴다(사용자 2026-09-28 — 번호 중복).
      let outBytes = r.bytes;
      let outCat = r.catalog;
      let smallNote = '';
      if (year.auditBasis === '소규모감사기준') {
        const tc = new Set(templateCodes(catalog).map((c) => c.replace(/\(.*$/, '')));
        const plan = planSmall(readWorkbook(r.bytes).map((s) => ({ name: s.name, hidden: s.hidden })), tc);
        if (plan.pairs.length || plan.hide.length) {
          const uf = unzip(r.bytes);
          const sr = applySmall(uf, plan, year.partner);
          outBytes = zip(uf);
          outCat = buildCatalog(readWorkbook(outBytes));
          smallNote = ` · 소규모 시트 정리 ${sr.done.map((d) => d.small).join(',')}${sr.hidden.length ? ` · 숨김 ${sr.hidden.join(',')}` : ''}`;
        }
        // 작년 조서가 일반 양식이었다 — 올해 소규모 양식의 「번호(소규모)」로(알엑스씨).
        const tp = planToSmall(readWorkbook(outBytes).map((s) => ({ name: s.name, hidden: s.hidden })), catalog.sheets);
        if (tp.steps.length) {
          const uf = unzip(outBytes);
          const tr = applyToSmall(uf, tp, { catalog, files }, year.partner, unzip);
          outBytes = zip(uf);
          outCat = buildCatalog(readWorkbook(outBytes));
          smallNote += ` · 일반 → 소규모 ${tr.done.map((d) => d.to).join(',')}${tr.hidden.length ? ` · 숨김 ${tr.hidden.join(',')}` : ''}`;
        }
      } else {
        // 일반·K-IFRS 감사인데 작년 조서가 「번호(소규모)」 시트였다 — 올해 기준 양식 시트로(평안정공).
        const plan = planLarge(readWorkbook(r.bytes).map((s) => ({ name: s.name, hidden: s.hidden })), (c) => findTemplateSheet(catalog, c), catalog.sheets);
        if (plan.steps.length) {
          const uf = unzip(r.bytes);
          const lr = applyLarge(uf, plan, { catalog, files }, year.partner, unzip);
          outBytes = zip(uf);
          outCat = buildCatalog(readWorkbook(outBytes));
          smallNote = ` · 소규모 → ${year.auditBasis} 정리 ${lr.done.map((d) => d.to).join(',')}`;
        }
      }
      // 조서 번호 순서로(양식에서 넣은 시트는 맨 뒤에 붙는다) — 사용자 2026-09-28.
      {
        const uf = unzip(outBytes);
        if (sortSheetsByCode(uf)) { outBytes = zip(uf); outCat = buildCatalog(readWorkbook(outBytes)); }
      }
      const name = `일반조서_${safeName(picked.entityName)}_FY${picked.fy}_이월본.xlsx`;
      const book = await addBook(picked.id, '이월본', { name, bytes: outBytes }, outCat,
        `${source} + ${tpl.fy} ${tpl.basis} 양식${pick.replace?.length ? ` · 양식 교체 ${pick.replace.join(',')}` : ''}${pick.addCodes?.length ? ` · 넣음 ${pick.addCodes.join(',')}` : ''}${smallNote}`);
      download(book.bytes, versionedName(book.fileName, book.version), XLSX);
      setBooks(await listBooks(picked.id));
      setReport(r.report);
      setPickReplace(new Set()); setPickAdd(new Set());
      const by = (a: string) => r.report.sheets.filter((s) => s.action === a).length;
      setMsg(`이월본 v${book.version}을 만들어 올리고 내려받았습니다 — 작년 그대로 ${by('그대로') + by('양식 없음')} · 숨김 ${by('숨김 그대로')}${by('갈아끼움') ? ` · 양식 교체 ${by('갈아끼움')}` : ''}${by('새 조서') ? ` · 새 조서 ${by('새 조서')}` : ''}. 아래 「이월 결과」에서 확인하세요.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '만들지 못했습니다.');
    } finally {
      setBusy('');
    }
  }

  /**
   * 올해 양식 참고 파일 — 작년과 문구가 다른 조서만 올해 양식으로 모아, 다른 문구에 노란 바탕을 칠해 내려받는다.
   * 사용자 2026-09-27: 「올해 수정된 표준조서양식이 있다면 참고는 할 수 있어야 합니다」. 판으로 올리지 않는다(참고용).
   */
  /** 경영자확인서 별첨 1·2·5 — 지금 걸러진 목록의 회사들을 한 엑셀로(사용자 2026-12-07 · 거르기 반영 2026-12-15) */
  async function attachCheck() {
    if (!filtered.length) return;
    setBusy('attach'); setErr(null); setMsg(`경영자확인서 별첨 점검 — ${filtered.length}곳 DSD 읽는 중…`);
    try {
      const inputs = await attachCheckInputs(
        filtered.map((e) => ({ id: e.id, fy: e.fy, entityId: e.entityId, company: e.entityName, kind: kindLabel(kindOf(e)), periodTo: e.periodTo ?? null })),
        (d, t) => setMsg(`경영자확인서 별첨 점검 — DSD 읽는 중 ${d}/${t}`),
      );
      const rows = inputs.map(assess);
      download(await buildAttachCheckXlsx(fy, rows, inputs), `경영자확인서_별첨점검_FY${String(fy % 100).padStart(2, '0')}_${localDay()}.xlsx`, XLSX);
      const n = (k: 'a1' | 'a2' | 'a5', f: string) => rows.filter((r) => r[k].fill === f).length;
      setMsg(`별첨 점검표를 내려받았습니다 — ${rows.length}곳 · 별첨1 채움 ${n('a1', '채움')}·비움 ${n('a1', '비움')}·빔 ${n('a1', '빔')} · 별첨2 해당없음 ${n('a2', '해당없음')} · 별첨5 적음 ${n('a5', '채움')}/${rows.length}.`);
    } catch (e) { setErr(e instanceof Error ? e.message : '점검표를 만들지 못했습니다.'); setMsg(null); } finally { setBusy(''); }
  }

  async function downloadReference(differ: RollReport['sheets']) {
    if (!picked || !tpl || !year) return;
    setBusy('ref'); setErr(null);
    try {
      const { catalog, files } = readBundle(await fileBytes(tpl.storagePath));
      const highlight: Record<string, string[]> = {};
      for (const d of differ) highlight[d.tplCode ?? d.code] = d.differRefs ?? [];
      const period = `제${picked.termNo ?? ''}기 ${kdate(picked.periodFrom)} ～ ${kdate(picked.periodTo)}`;
      const r = assembleWorkbook(catalog, files, {
        company: picked.entityName, closing: picked.periodTo ?? '', period, basis: year.auditBasis, firstYear: false,
        only: differ.map((d) => d.tplCode ?? d.code), highlight,
      });
      download(r.bytes, `참고_${tpl.fy}양식_${safeName(picked.entityName)}_다른조서${r.report.added.length}개.xlsx`, XLSX);
      setMsg(`올해(${tpl.fy}) 양식 참고 파일을 내려받았습니다 — 조서 ${r.report.added.length}개, 작년과 다른 문구는 노란 바탕입니다. 이 파일은 참고용이라 판으로 올리지 않았습니다.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '만들지 못했습니다.');
    } finally {
      setBusy('');
    }
  }

  /** 소규모 짝 정리 — 이미 만든 판에서 「번호(소규모)」를 쓰고 일반 짝은 숨긴 새 판을 만든다(사용자 2026-09-28). */
  async function fixSmall() {
    if (!picked || !year || !latest || !smallPlan) return;
    setBusy('small'); setErr(null);
    try {
      const uf = unzip(await fileBytes(latest.storagePath));
      const sr = applySmall(uf, smallPlan, year.partner);
      const bytes = zip(uf);
      const book = await addBook(picked.id, '작업중', { name: latest.fileName, bytes }, buildCatalog(readWorkbook(bytes)),
        `소규모 시트 정리 — ${sr.done.map((d) => `${d.small} 보임·${d.plain} 숨김(작년 값 ${d.moved}칸 옮김)`).join(' · ')}${sr.hidden.length ? ` · 숨김 ${sr.hidden.join(',')}` : ''}`);
      download(book.bytes, versionedName(book.fileName, book.version), XLSX);
      setBooks(await listBooks(picked.id));
      setMsg(`소규모 시트를 정리해 v${book.version}을 만들고 내려받았습니다 — ${sr.done.map((d) => d.small).join(', ')} 을 쓰고 일반 양식 ${[...sr.done.map((d) => d.plain), ...sr.hidden].join(', ')} 은 숨겼습니다(지우지 않음).`);
    } catch (e) { setErr(e instanceof Error ? e.message : '정리하지 못했습니다.'); } finally { setBusy(''); }
  }

  /** 일반 → 소규모 정리 — 이미 만든 판에서 일반 시트를 올해 소규모 양식 「번호(소규모)」로 바꾼 새 판(사용자 2026-10-02 알엑스씨). */
  async function fixToSmall() {
    if (!picked || !year || !latest || !tpl || !toSmallPlan) return;
    setBusy('tosmall'); setErr(null);
    try {
      const t = readBundle(await fileBytes(tpl.storagePath));
      const uf = unzip(await fileBytes(latest.storagePath));
      const tr = applyToSmall(uf, toSmallPlan, t, year.partner, unzip);
      const bytes = zip(uf);
      const book = await addBook(picked.id, '작업중', { name: latest.fileName, bytes }, buildCatalog(readWorkbook(bytes)),
        `일반 → 소규모 정리 — ${tr.done.map((d) => `${d.to}(←${d.plain}, 작년 값 ${d.moved}칸)`).join(' · ')}${tr.hidden.length ? ` · 숨김 ${tr.hidden.join(',')}` : ''}`);
      download(book.bytes, versionedName(book.fileName, book.version), XLSX);
      setBooks(await listBooks(picked.id));
      setMsg(`v${book.version}을 만들고 내려받았습니다 — 일반 시트 ${tr.done.length}장을 소규모 양식 시트로 바꾸고 일반 시트는 숨겼습니다(지우지 않음). 1차 확정을 하면 웹 조서 값이 소규모 시트에 들어갑니다.`);
    } catch (e) { setErr(e instanceof Error ? e.message : '정리하지 못했습니다.'); } finally { setBusy(''); }
  }

  /** 소규모 → 일반 정리 — 이미 만든 판에서 「번호(소규모)」를 올해 기준 양식 시트로 바꾼 새 판(사용자 2026-09-28 평안정공). */
  async function fixLarge() {
    if (!picked || !year || !latest || !tpl || !largePlan) return;
    setBusy('large'); setErr(null);
    try {
      const t = readBundle(await fileBytes(tpl.storagePath));
      const uf = unzip(await fileBytes(latest.storagePath));
      const lr = applyLarge(uf, largePlan, t, year.partner, unzip);
      const bytes = zip(uf);
      const book = await addBook(picked.id, '작업중', { name: latest.fileName, bytes }, buildCatalog(readWorkbook(bytes)),
        `소규모 → ${year.auditBasis} 정리 — ${lr.done.map((d) => `${d.to}${d.small ? `(←${d.small}, 작년 값 ${d.moved}칸)` : '(새로)'}`).join(' · ')}`);
      download(book.bytes, versionedName(book.fileName, book.version), XLSX);
      setBooks(await listBooks(picked.id));
      setMsg(`v${book.version}을 만들고 내려받았습니다 — 소규모 시트 ${lr.done.filter((d) => d.small).length}장을 ${year.auditBasis} 양식 시트로 바꾸고 소규모 시트는 숨겼습니다(지우지 않음). 1차 확정을 다시 하면 웹 조서 값이 새 시트에 들어갑니다.`);
    } catch (e) { setErr(e instanceof Error ? e.message : '정리하지 못했습니다.'); } finally { setBusy(''); }
  }

  /** 올해 양식에 있는데 파일에 없는 조서를 골라 넣은 새 판(사용자 2026-09-30). */
  async function addMissing() {
    if (!picked || !latest || !tpl || !year) return;
    const pick = missing.filter((m) => pickMissing.has(m.code));
    if (!pick.length) return;
    setBusy('add'); setErr(null);
    try {
      const t = readBundle(await fileBytes(tpl.storagePath));
      const r = addPapers(await fileBytes(latest.storagePath), pick, t.files, year.partner);
      const book = await addBook(picked.id, '작업중', { name: latest.fileName, bytes: r.bytes }, buildCatalog(readWorkbook(r.bytes)),
        `올해 양식에서 조서 넣음 — ${r.added.join(', ')}`);
      download(book.bytes, versionedName(book.fileName, book.version), XLSX);
      setBooks(await listBooks(picked.id));
      setMsg(`v${book.version}을 만들고 내려받았습니다 — ${r.added.length}개 조서(${r.added.join(', ')})를 올해 양식에서 넣었습니다(빨간 탭, 조서 번호 순서 자리).`);
    } catch (e) { setErr(e instanceof Error ? e.message : '넣지 못했습니다.'); } finally { setBusy(''); }
  }

  /** 시트 차례만 조서 번호 순서로 — 새 판(사용자 2026-09-28). */
  async function fixOrder() {
    if (!picked || !latest) return;
    setBusy('order'); setErr(null);
    try {
      const uf = unzip(await fileBytes(latest.storagePath));
      if (!sortSheetsByCode(uf)) { setMsg('이미 조서 번호 순서입니다.'); return; }
      const bytes = zip(uf);
      const book = await addBook(picked.id, '작업중', { name: latest.fileName, bytes }, buildCatalog(readWorkbook(bytes)), '시트 차례를 조서 번호 순서로');
      download(book.bytes, versionedName(book.fileName, book.version), XLSX);
      setBooks(await listBooks(picked.id));
      setMsg(`v${book.version}을 만들고 내려받았습니다 — 시트를 조서 번호 순서로 늘어놓았습니다(내용은 그대로).`);
    } catch (e) { setErr(e instanceof Error ? e.message : '정리하지 못했습니다.'); } finally { setBusy(''); }
  }

  /**
   * 정리 카드 한 버튼 — 「확정 취소 → 정리 → 다시 확정」(팀원 UI 점검 ⑨, 2026-12-05).
   * 확정된 단계가 없으면 정리만. 있으면 정리(새 판)부터 하고 — 실패하면 확정은 그대로 — 확정한 단계를 모두 취소(사유 자동 기록)한 뒤
   * 가장 앞 단계 화면으로 가서 확정 창을 연다. 확정은 사람이 창에서 누른다(웹 조서 값이 정리한 새 시트에 다시 들어간다).
   */
  async function withReopen(what: string, run: () => Promise<void>) {
    if (!picked) return;
    const stages = [...confirmedHere].sort((a, b) => b - a);
    if (!stages.length) { await run(); return; }
    const low = Math.min(...stages) as StageNo;
    const label = `${[...stages].reverse().map((n) => `${n}차`).join('·')} 확정`;
    if (!window.confirm(
      `${label}이 되어 있습니다. 이 버튼은 아래를 한 번에 합니다.\n\n`
      + `① ${what} — 새 판을 만들고 내려받습니다\n`
      + `② ${label}을 취소합니다(사유 「${what}」 — 기록에 남음)\n`
      + `③ ${low}차 확정 창을 엽니다 — 확인하고 [확정]을 누르면 웹 조서 값이 새 판에 다시 들어갑니다\n\n`
      + '확정했던 판은 지우지 않고 그대로 남습니다. 진행할까요?',
    )) return;
    const before = latest?.version ?? 0;
    await run();
    const after = (await listBooks(picked.id))[0]?.version ?? 0;
    if (after <= before) return;                               // 정리가 안 됐다 — 확정은 건드리지 않는다
    try {
      for (const n of stages) await addStageEvent(picked.id, n, '확정 취소', null, `${what} — 정리하려고 취소(한 번에 정리)`);
    } catch (e) {
      setErr(`v${after} 는 만들었지만 확정 취소를 하지 못했습니다 — ${e instanceof Error ? e.message : ''} 단계 화면에서 [확정 취소…] 를 직접 누르세요.`);
      return;
    }
    await refreshProgress();
    setAutoConfirm(low);
    goView(STAGE_VIEW[low]);
    setMsg(`v${after} — ${what}. ${label}을 취소했습니다. 이제 ${low}차 확정 창에서 확인하고 [확정]을 누르세요${stages.length > 1 ? ` — 그다음 ${stages.filter((n) => n !== low).sort().map((n) => `${n}차`).join('·')}도 차례로 다시 확정하세요` : ''}.`);
  }
  /** 정리 카드의 버튼 글자 — 확정된 단계가 있으면 세 걸음을 다 적는다. */
  const fixLabel = (busyNow: boolean, act = '정리해서', ing = '정리하는 중…') => busyNow ? ing
    : confirmedHere.length
      ? `${[...confirmedHere].sort().map((n) => `${n}차`).join('·')} 확정 취소 → ${act} v${(latest?.version ?? 0) + 1} → 다시 확정`
      : `${act} v${(latest?.version ?? 0) + 1} 만들기`;
  /** 정리 카드의 안내 한 줄 */
  const fixNote = confirmedHere.length
    ? <div style={{ fontSize: 'var(--fs-1)', color: 'var(--warn)', marginTop: 4 }}>{[...confirmedHere].sort().map((n) => `${n}차`).join('·')} 확정이 되어 있어 — 버튼 하나로 확정 취소 → 정리 → 확정 창 열기까지 합니다(확정했던 판은 남음).</div>
    : null;

  /** 초도 — 양식만으로. 계속감사(newCont)면 표지 수임구분만 「계속감사」 — 작년 파일이 옛 양식이라 이을 수 없는 회사. */
  async function makeNew() {
    if (!picked || !tpl || !year) return;
    setBusy('new'); setErr(null); setMsg(null); setReport(null); setAssembled(null);
    try {
      const { catalog, files } = readBundle(await fileBytes(tpl.storagePath));
      const period = `제${picked.termNo ?? ''}기 ${kdate(picked.periodFrom)} ～ ${kdate(picked.periodTo)}`;
      const r = assembleWorkbook(catalog, files, {
        company: picked.entityName, closing: picked.periodTo ?? '', period, basis: year.auditBasis, firstYear: !newCont, reviewer: year.partner ?? '',
      });
      const name = `일반조서_${safeName(picked.entityName)}_FY${picked.fy}_${newCont ? '새양식' : '초도'}.xlsx`;
      const cat = buildCatalog(readWorkbook(r.bytes));
      const book = await addBook(picked.id, '이월본', { name, bytes: r.bytes }, cat,
        `${tpl.fy} ${tpl.basis} 양식으로 새로 지음(${newCont ? '계속감사 — 작년 파일이 옛 양식이라 잇지 않음' : '초도'})`);
      download(book.bytes, versionedName(book.fileName, book.version), XLSX);
      setBooks(await listBooks(picked.id));
      setAssembled(r.report);
      setMsg(`양식으로 새 워크북 v${book.version}을 지어 올리고 내려받았습니다 — 조서 시트 ${r.report.added.length}장.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '만들지 못했습니다.');
    } finally {
      setBusy('');
    }
  }

  /** 사람이 채운 파일을 새 판으로. */
  async function upload(f: File | undefined) {
    if (!f || !picked) return;
    setBusy('up'); setErr(null); setMsg(null);
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const cat = buildCatalog(readWorkbook(bytes));
      const papers = cat.sheets.filter((s) => s.kind === 'paper').length;
      if (!papers) throw new Error('이 파일에서 조서 시트(1100·2110 … 꼴)를 찾지 못했습니다.');
      if (cat.company && !cat.company.replace(/\s|주식회사|㈜|\(주\)/g, '').includes(picked.entityName.replace(/\s|주식회사|㈜|\(주\)/g, ''))
        && !picked.entityName.replace(/\s|주식회사|㈜|\(주\)/g, '').includes(cat.company.replace(/\s|주식회사|㈜|\(주\)/g, ''))) {
        throw new Error(`표지의 회사명이 「${cat.company}」입니다 — 고른 작업 건(${picked.entityName})과 다릅니다.`);
      }
      // 옛 판에서 받은 파일인가 — 그 뒤 판에서 바뀐 것이 빠진다(팀원 UI 점검 ①, 2026-12-05).
      const stale = staleWarning(readStamp(bytes), picked.id, latest, books);
      if (stale && !confirm(stale)) { setMsg('올리지 않았습니다 — 판 기록에서 지금 판을 내려받아 거기에 고친 뒤 올리세요.'); return; }
      const book = await addBook(picked.id, asFinal ? '최종본' : '작업중', { name: f.name, bytes }, cat);
      setBooks(await listBooks(picked.id));
      // 📎 엑셀로 넘긴 조서에 붙인 별도조서 — 앞 판에 없던 시트를 알려 준다.
      const before = new Set((latest?.catalog.sheets ?? []).map((s) => s.name));
      const added = latest ? cat.sheets.filter((s) => !before.has(s.name)).map((s) => s.name) : [];
      setMsg(`v${book.version}(${book.kind})으로 올렸습니다 — 조서 시트 ${papers}장.${added.length ? ` 새로 붙은 시트: ${added.join(', ')}.` : ''}`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : '올리지 못했습니다.');
    } finally {
      setBusy('');
    }
  }

  /** 준비물 — 전기 DSD 를 이 건 자료함에 올린다(1차 화면 자료함과 같은 검사: 해가 다르면 막음). */
  async function uploadPriorDsd(f: File | undefined) {
    if (!f || !picked) return;
    setBusy('dsd'); setErr(null);
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const { meta, want, wrong } = checkForKind('전기DSD', picked.fy, bytes);
      if (wrong) throw new Error(`전기 DSD — ${wrong}`);
      if (meta.fy == null && !confirm(`이 파일이 몇 년 것인지 알아내지 못했습니다(${meta.note}).\nFY${want} 파일이 맞으면 [확인]을 누르세요.`)) return;
      await uploadFile(picked.id, '전기DSD', { name: f.name, bytes }, { ...meta, inspected: true });
      setEngFiles(await listFiles(picked.id));
      setMsg(`자료함에 전기 DSD 를 올렸습니다 — ${f.name}${meta.fy ? ` (FY${meta.fy} · ${meta.periodEnd})` : ''}.`);
    } catch (e) { setErr(e instanceof Error ? e.message : '올리지 못했습니다.'); } finally { setBusy(''); }
  }

  async function markFinal(b: GwpBook) {
    try {
      await setBookKind(b.id, '최종본');
      setBooks(await listBooks(b.engagementId));
      setMsg(`v${b.version}을 최종본으로 표시했습니다. 내년 이월은 이 판에서 시작합니다.`);
    } catch (e) { setErr(e instanceof Error ? e.message : '바꾸지 못했습니다.'); }
  }

  // 말풍선 단계 안내(팀원 UI 점검 ⑩, 2026-12-06) — 지금 할 일 하나만 뜬다(CoachBubble).
  //   회사 고르기 → 당기 세팅 → 이월본 → 단계마다 웹 조서 확인 · 확정 · Audit Lobby 올림 완료 → 최종본.
  //   그 단계 화면이 아니면 진행줄의 그 칸 위에 「눌러서 가세요」. 단계 안 세 걸음은 GwpStageBoard 가 띄운다.
  const stageDone = (n: StageNo) => confirmedHere.includes(n) && closedAt(n);
  const coach = useCoach('gwp', [
    { id: 'pick', done: !!picked },
    { id: 'setup', done: !!year },
    { id: 'roll', done: !!latest },
    { id: 's1', done: stageDone(1) },
    { id: 's2', done: stageDone(2) },
    { id: 's3', done: stageDone(3) },
    { id: 'final', done: !!final },
  ]);
  const cstep = canWrite && !loading && sub === 'work' ? coach.step : null;
  const needView = cstep ? COACH_VIEW[cstep] : undefined;
  const coachOff = () => coach.setOff(true);

  if (loading) return <div className="card">불러오는 중…</div>;

  // 조서 목록·상태 — 최신 판의 목록에서.
  const cat: Catalog | null = latest?.catalog ?? null;
  const papers = (cat?.sheets ?? []).filter((s) => s.kind === 'paper');
  const indexBy = new Map((cat?.index ?? []).map((r) => [r.code, r]));
  const fromRoll = latest?.kind === '이월본';
  const counts = papers.reduce((m, s) => { const k = statusOf(s, fromRoll); m[k] = (m[k] ?? 0) + 1; return m; }, {} as Record<Status, number>);


  return (
    <div>
      <div className="card">
        <div className="chdr">
          📘 일반조서 관리
          <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>
            {picked ? `${picked.entityName} · ${kindLabel(kind)} · FY${picked.fy} ${picked.scope} · 조서 ${year ? AUDIT_BASIS_LABEL[year.auditBasis] : '세팅 전'}` : '작업 건을 고르세요'}
          </span>
          <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            <button className={`btn-sm${sub === 'work' ? ' btn-sm-navy' : ''}`} onClick={() => { setSub('work'); setGearOpen(false); }}>회사별 조서</button>
            <button className={`btn-sm${sub === 'qc' ? ' btn-sm-navy' : ''}`} onClick={() => { setSub('qc'); setGearOpen(false); }} title="외감·상장 회사의 계획조서(2000번대) 작성·Audit Lobby 업로드 진행 — 담당이사별 확인 파일(감사필수절차수행및조서화확인)로">Audit Lobby 진행</button>
            <button className={`btn-sm${['tpl', 'proc', 'rule'].includes(sub) ? ' btn-sm-navy' : ''}`} onClick={() => setGearOpen((v) => !v)} title="표준양식 · 표준 절차 · 조서 규칙 — 1년에 몇 번 고치는 기준표">⚙ 기준표 {gearOpen ? '▴' : '▾'}</button>
            {canWrite && coach.off && <button className="btn-sm" onClick={() => coach.setOff(false)} title="지금 할 일을 말풍선으로 하나씩 보여 줍니다">💬 단계 안내 켜기</button>}
            <button className="btn-sm" onClick={() => setHelpOpen((v) => !v)} title="이 화면 쓰는 법">?</button>
            {canWriteShared && <button className="btn-sm" onClick={() => setAdding(true)}>+ 새 건 만들기</button>}
          </span>
        </div>
        {gearOpen && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 'var(--fs-1)', marginBottom: 6 }}>
            <span style={{ color: 'var(--ink-3)' }}>⚙ 기준표 —</span>
            <button className={`btn-sm${sub === 'tpl' ? ' btn-sm-navy' : ''}`} onClick={() => setSub('tpl')}>표준양식 ({templates.length})</button>
            <button className={`btn-sm${sub === 'proc' ? ' btn-sm-navy' : ''}`} onClick={() => setSub('proc')} title="2120A 주요 감사절차(K열) 표준">표준 절차</button>
            <button className={`btn-sm${sub === 'rule' ? ' btn-sm-navy' : ''}`} onClick={() => setSub('rule')} title="조서마다 단계·갱신유형·적용조건·고정 문구">조서 규칙</button>
          </div>
        )}
        {helpOpen && (
          <div style={{ fontSize: 'var(--fs-2)', color: 'var(--ink-2)', lineHeight: 1.7 }}>
            회사를 고르면 감사 순서대로 <b>준비</b>(세팅·이월본) → <b>1차 계획</b>(중간감사 전) → <b>2차 기말 착수</b>(기말감사 시작 전 — 2110-2) → <b>3차 기말 완료</b>(기말감사 완료 후) → <b>최종본</b>이 보입니다.
            단계마다 같은 세 칸 — <b>① 웹 조서 확인</b> · <b>② 엑셀 손보기</b>(계획단계 맞추기·체크·문구) · <b>③ 확정·올리기</b>(N차 확정 또는 엑셀 판 그대로 확정 → Audit Lobby).
            엑셀에서 고친 파일은 오른쪽 위 <b>「채운 파일 올리기」</b>로 올리면 새 판이 됩니다. <b>판 기록</b>·<b>조서 현황</b>(시트 탭 색)은 언제든 오른쪽 위에서.
            <span style={{ color: 'var(--ink-3)' }}> 조서 파일은 판이 쌓일 뿐 지우지 않습니다(외부감사법 제19조). 감사팀만 봅니다.</span>
            <details style={{ marginTop: 6 }} open>
              <summary style={{ cursor: 'pointer', fontWeight: 700 }}>📖 용어 풀이 <span style={{ fontWeight: 400, color: 'var(--ink-3)' }}>— 화면에서 점선 밑줄 말에 마우스를 올려도 나옵니다</span></summary>
              <TermTable />
            </details>
          </div>
        )}
      </div>

      {err && <div className="card" style={{ color: 'var(--bad)', background: 'var(--bad-bg)' }}>{err}</div>}
      {msg && (
        <div className="card" style={{ color: 'var(--good)', background: 'var(--good-bg)', display: 'flex' }}>
          {msg}<button className="btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setMsg(null)}>닫기</button>
        </div>
      )}

      {sub === 'tpl' && <GwpTemplatesCard templates={templates} canWrite={canEditStd} onChange={() => load(pickedId ?? undefined)} />}
      {sub === 'proc' && <GwpProcStdCard canWrite={canEditStd} />}
      {sub === 'rule' && <GwpRulesCard canWrite={canEditStd} />}
      {sub === 'qc' && <GwpQcBoard canWrite={canWriteShared} />}

      {sub === 'work' && (
        <>
          <div className="card" style={{ padding: '10px 12px 12px' }}>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 9 }}>
              <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)', letterSpacing: '.04em' }}>사업연도</span>
              {years.map((y) => (
                <button key={y} onClick={() => { setFyAt(y); setListOpen(true); setProgFilter(null); setKindFilter(null); setCpaFilter(null); }} style={{
                  cursor: 'pointer', fontFamily: 'inherit', fontSize: 'var(--fs-1)',
                  border: `1px solid ${y === fy ? 'var(--navy)' : 'var(--rule)'}`, background: y === fy ? 'var(--navy)' : '#fff',
                  color: y === fy ? '#fff' : 'var(--ink-2)', fontWeight: y === fy ? 700 : 400, borderRadius: 999, padding: '3px 11px',
                }}>FY{y}<span style={{ opacity: 0.7, marginLeft: 6, fontWeight: 400 }}>· {engs.filter((e) => e.fy === y).length}건</span></button>
              ))}
            </div>
            {engs.length === 0 && <Empty text="아직 작업 건이 없습니다. 「새 건 만들기」로 시작하세요." />}
            {inYear.length > 0 && (() => {
              const shown = picked && !listOpen ? inYear.filter((e) => e.id === picked.id) : filtered;
              const chip = (on: boolean, n: number) => ({
                display: 'inline-flex', alignItems: 'center', gap: 5, cursor: n ? 'pointer' : 'default', fontFamily: 'inherit', fontSize: 'var(--fs-1)',
                border: `1px solid ${on ? 'var(--navy)' : 'var(--rule)'}`, background: on ? 'var(--navy-bg)' : '#fff', color: 'var(--ink-2)',
                fontWeight: on ? 700 : 400, borderRadius: 999, padding: '2px 10px', opacity: n ? 1 : 0.45,
              } as const);
              return (
                <>
                  {facetOf && (
                    <KindCpaChips kind={kindFilter} cpa={cpaFilter} kindCounts={kindCounts} cpaCounts={cpaCounts}
                      onKind={(k) => { setKindFilter(k); setListOpen(true); }} onCpa={(c) => { setCpaFilter(c); setListOpen(true); }} />
                  )}
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', fontSize: 'var(--fs-1)', color: 'var(--ink-2)', marginBottom: 6 }}>
                    {mineIn.length > 0 && (
                      <span style={{ display: 'inline-flex', border: '1px solid var(--navy)', borderRadius: 999, overflow: 'hidden' }} title="내 회사 = 감사 매출계약 담당회계사이거나 일반조서 세팅의 작성자가 나인 회사">
                        {([[true, `👤 내 회사 ${mineIn.length}`], [false, `모든 회사 ${inYear.length}`]] as const).map(([v, t]) => (
                          <button key={String(v)} onClick={() => { setMineOnly(v); setProgFilter(null); setListOpen(true); }} style={{
                            cursor: 'pointer', fontFamily: 'inherit', fontSize: 'var(--fs-1)', border: 0, padding: '2px 11px',
                            background: mineOn === v ? 'var(--navy)' : '#fff', color: mineOn === v ? '#fff' : 'var(--ink-2)', fontWeight: mineOn === v ? 700 : 400,
                          }}>{t}</button>
                        ))}
                      </span>
                    )}
                    <button style={chip(!progFilter, baseN)} onClick={() => { setProgFilter(null); setListOpen(true); }}>전체 {baseN}</button>
                    {(Object.keys(PROGRESS) as (keyof typeof PROGRESS)[]).map((k) => (
                      <button key={k} style={chip(progFilter === k, progCounts.get(k) ?? 0)} disabled={!progCounts.get(k)} title={`${PROGRESS[k].label}인 회사만 보기 — 다시 누르면 전체`}
                        onClick={() => { setProgFilter(progFilter === k ? null : k); setListOpen(true); }}>
                        <span style={{ width: 10, height: 10, borderRadius: 3, background: PROGRESS[k].color }} />{PROGRESS[k].label} {progCounts.get(k) ?? 0}
                      </button>
                    ))}
                    <button className="btn-sm" style={{ marginLeft: picked ? undefined : 'auto' }} disabled={!!busy || !filtered.length} onClick={() => void attachCheck()}
                      title={`경영자확인서 별첨 1 담보 · 2 견질어음 · 5 의사록이 회사마다 무엇으로 채워질지 한 엑셀로 — 지금 걸러진 목록 ${filtered.length}곳`}>
                      {busy === 'attach' ? '점검 중…' : '📋 확인서 별첨 점검'}
                    </button>
                    {picked && (
                      <button className="btn-sm" style={{ marginLeft: 'auto' }} onClick={() => setListOpen(!listOpen)}>
                        {listOpen ? '목록 접기 ▲' : `다른 회사 고르기 ▼ (${listBase.length - (listBase.some((e) => e.id === picked.id) ? 1 : 0)})`}
                      </button>
                    )}
                  </div>
                  <CoachSpot>
                  <CoachBubble show={cstep === 'pick'} n={COACH_N.pick} of={COACH_OF} onOff={coachOff}>
                    감사할 회사를 고르세요{mineIn.length > 0 ? ' — 「👤 내 회사」를 누르면 내 담당 회사만 보입니다' : ''}. 색 띠는 진행 정도(회색 세팅 전 · 노랑 판 없음 · 파랑 작성 중 · 초록 확정).
                  </CoachBubble>
                  <div style={{ border: '1px solid var(--rule)', borderRadius: 'var(--r-sm)', overflow: 'hidden' }}>
                    {shown.map((e, i) => {
                      const pg = progOf(e.id);
                      const y = yearsBy.get(e.id);
                      const books = progressBy.get(e.id)?.books ?? 0;
                      const on = e.id === pickedId;
                      return (
                        <button key={e.id} onClick={() => { nav.mark(); restoreRef.current = null; void pick(e.id); setListOpen(false); }} style={{
                          display: 'grid', gridTemplateColumns: '6px minmax(0, 1fr) auto auto', gap: 10, alignItems: 'center', width: '100%',
                          textAlign: 'left', cursor: 'pointer', fontFamily: 'inherit', border: 0, borderTop: i ? '1px solid var(--rule)' : 0,
                          background: on ? 'var(--navy-bg)' : '#fff', padding: '7px 10px 7px 0',
                        }}>
                          <span style={{ alignSelf: 'stretch', background: pg.color }} />
                          <span style={{ minWidth: 0 }}>
                            <span style={{ fontSize: 'var(--fs-2)', fontWeight: 700, color: 'var(--navy)' }}>{e.entityName}</span>
                            <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)', marginLeft: 8 }}>
                              {kindLabel(kindOf(e))} · {e.scope}{y ? ` · 조서 ${AUDIT_BASIS_LABEL[y.auditBasis]}` : ''}{books ? ` · 최신 판 v${books}` : ''}
                              {facetOf && (() => { const c = facetOf(e.fy, e.entityId).cpa; const g = cpaGroupOf(c); return ` · ${g === '기타' ? (c ?? '담당 없음') : g}`; })()}
                            </span>
                          </span>
                          <span style={{ fontSize: 'var(--fs-1)', fontWeight: 700, color: '#fff', background: pg.color, borderRadius: 999, padding: '1px 9px', whiteSpace: 'nowrap' }}>{pg.label}</span>
                          <span style={{ color: 'var(--ink-4)', fontSize: 'var(--fs-1)' }}>{on ? '●' : '›'}</span>
                        </button>
                      );
                    })}
                  </div>
                  </CoachSpot>
                </>
              );
            })()}
          </div>

          {!picked ? (
            <div className="card"><Empty text="위에서 회사를 고르세요." /></div>
          ) : (
            <>
              {(!year || setupOpen) && (
                <CoachSpot>
                <CoachBubble show={cstep === 'setup'} n={COACH_N.setup} of={COACH_OF} onOff={coachOff}>
                  먼저 <b>당기 세팅</b> — 조서 기준(일반 · 소규모 · K-IFRS), 검토자, 작성자를 정하고 저장하세요. 작년 세팅이 있으면 그대로 채워져 있습니다.
                </CoachBubble>
                <GwpSetupCard key={`${picked.id}:${year?.updatedAt ?? 'new'}`} eng={picked} year={year} prior={prior} contractCpa={contractCpa} canWrite={canWrite}
                  onCancel={year ? () => setSetupOpen(false) : undefined}
                  onSaved={(y) => {
                    setYearsBy((m) => new Map(m).set(y.engagementId, y)); setSetupOpen(false);
                    setMsg(`당기 세팅을 저장했습니다 — 조서 ${AUDIT_BASIS_LABEL[y.auditBasis]} · 검토자 ${y.partner} · 작성자 ${y.authorDefault ?? '-'}.`);
                  }} />
                </CoachSpot>
              )}
              {/* 작업 건 머리 + 진행 순서 — 사용자 2026-09-27 「이월 결과·조서목록상태가 이해가 안 간다, 순서와 UI 를 직관적으로」 */}
              <div className="card">
                <div className="chdr">
                  {picked.entityName}
                  <span style={{ fontSize: 'var(--fs-2)', fontWeight: 400, color: 'var(--ink-2)' }}>
                    FY{picked.fy} · {picked.scope}{picked.periodFrom ? ` · ${picked.periodFrom} ~ ${picked.periodTo}` : ''}
                  </span>
                  {year && (
                    <span style={{ marginLeft: 'auto', fontSize: 'var(--fs-1)', color: 'var(--ink-2)', display: 'flex', gap: 8, alignItems: 'center' }}>
                      조서 <b>{AUDIT_BASIS_LABEL[year.auditBasis]}</b> · 검토자 <b>{year.partner}</b> · 작성자 <b>{year.authorDefault ?? '-'}</b>
                      {canWrite && <button className="btn-sm" onClick={() => setSetupOpen(true)}>세팅 고치기</button>}
                    </span>
                  )}
                </div>
                {year && basisMismatch(year.auditBasis, picked.basis) && (
                  <div style={{ color: 'var(--bad)', fontSize: 'var(--fs-2)', marginBottom: 8 }}>
                    조서는 「{AUDIT_BASIS_LABEL[year.auditBasis]}」인데 주석·DSD 의 재무제표 회계기준은 「{picked.basis}」입니다 — 둘 중 하나를 확인하세요.
                  </div>
                )}
                {/* 진행 순서 — 감사 순서대로, 눌러서 그 화면으로(사용자 2026-12-04) */}
                {(() => {
                  const go = cstep && needView && view !== needView ? needView : null;
                  const label = go === 'prep' ? '준비' : go === 'final' ? '최종본' : go ? STAGES[Number(go.slice(1)) - 1].title : '';
                  return (
                    <CoachBubble show={!!go} n={cstep ? COACH_N[cstep] : undefined} of={COACH_OF} onOff={coachOff}>
                      다음 할 일은 <b>{label}</b> — 아래 진행줄의 점선 칸을 누르거나 <button type="button" className="coach-go" onClick={() => go && goView(go)}>{label} 화면으로 →</button>
                    </CoachBubble>
                  );
                })()}
                <div style={{ display: 'flex', gap: 6, alignItems: 'stretch', flexWrap: 'wrap' }}>
                  {([
                    { k: 'prep' as const, t: '준비', d: latest ? `v${latest.version} · 세팅·이월본` : '세팅 → 이월본', done: !!latest, off: false },
                    ...([1, 2, 3] as StageNo[]).map((n) => ({
                      k: STAGE_VIEW[n], t: STAGES[n - 1].title,
                      d: confirmedHere.includes(n)
                        ? (lobby ? (lobbyUp.includes(n) ? '확정 · Audit Lobby 올림' : '확정함 · Audit Lobby 올림 전')
                          : n < 3 ? '확정' : lobbyUp.includes(3) ? '확정 · IBCENTER 첨부' : '확정함 · IBCENTER 첨부 전')
                        : ['1000·2000번대 · 중간감사 전', '2110-2 · 기말감사 시작 전', '기말감사 완료 후'][n - 1],
                      done: stageDone(n), off: !latest || !year,
                    })),
                    { k: 'final' as const, t: '최종본', d: final ? `v${final.version} · 내년 이월은 이 판에서` : '감사 끝나면 마지막 판을', done: !!final, off: !latest },
                  ]).map((s, i) => (
                    <Fragment key={s.k}>
                      {i > 0 && <span style={{ alignSelf: 'center', color: 'var(--ink-4)' }}>→</span>}
                      <button onClick={() => goView(s.k)} disabled={s.off} style={{
                        flex: '1 1 120px', textAlign: 'left', cursor: s.off ? 'default' : 'pointer', fontFamily: 'inherit',
                        border: `1.5px solid ${view === s.k ? 'var(--navy)' : 'var(--rule)'}`, background: view === s.k ? 'var(--navy-bg)' : s.done ? 'var(--good-bg)' : '#fff',
                        borderRadius: 10, padding: '7px 10px', opacity: s.off ? 0.5 : 1,
                        outline: cstep && needView === s.k && view !== s.k ? '2px dashed var(--info, #2563eb)' : undefined, outlineOffset: 2,
                      }}>
                        <div style={{ fontWeight: 700, color: 'var(--navy)' }}>{s.t}{s.done ? ' ✓' : ''}</div>
                        <div style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)', marginTop: 2 }}>{s.d}</div>
                      </button>
                    </Fragment>
                  ))}
                </div>
                {/* 언제든 쓰는 것 — 채운 파일 올리기 · 판 기록 · 조서 현황 · 정산표 */}
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, fontSize: 'var(--fs-1)', flexWrap: 'wrap' }}>
                  <label className="btn-sm btn-sm-navy" style={{ cursor: canWrite && !busy ? 'pointer' : 'default', opacity: canWrite ? 1 : 0.5 }}
                    title={latest
                      ? '엑셀에서 조서를 쓴 뒤 여기로 올리세요 — 새 판이 됩니다(별도조서를 붙였으면 새로 붙은 시트를 알려 드립니다).'
                      : '올해 조서 파일을 바깥에서 만들었으면(초도 등) 여기로 올리세요 — 첫 판이 됩니다. 표지 회사명이 이 건과 같아야 합니다.'}>
                    {busy === 'up' ? '올리는 중…' : '⬆ 채운 파일 올리기'}
                    <input type="file" accept=".xlsx" style={{ display: 'none' }} disabled={!canWrite || !!busy}
                      onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                  <label style={{ color: 'var(--ink-3)' }} title="올리는 파일을 바로 최종본으로">
                    <input type="checkbox" checked={asFinal} onChange={(e) => setAsFinal(e.target.checked)} /> 최종본으로
                  </label>
                  <span style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
                    <button className={`btn-sm${view === 'final' ? ' btn-sm-navy' : ''}`} disabled={!books.length} onClick={() => goView('final')}>🗂 <Term k="판">판</Term> 기록 ({books.length})</button>
                    <button className={`btn-sm${view === 'status' ? ' btn-sm-navy' : ''}`} disabled={!latest} onClick={() => goView('status')}
                      title="지금 판의 시트 탭 색 — 빨강 손 안 댐 · 노랑 수정함 · 초록 변경 없음">
                      조서 현황 🔴{counts['손 안 댐'] ?? 0} 🟡{counts['수정함'] ?? 0} 🟢{counts['변경 없음'] ?? 0}
                    </button>
                    <button className="btn-sm" onClick={() => { pickEngagementFor(picked.id); onNavigate?.('wtb'); }} title="📒 정산표 관리에서 중간 이월 · 기말 갱신">📒 정산표 ›</button>
                  </span>
                </div>
              </div>

              {/* 업무 폴더에서 가져오기 — 내가 담당회계사인 건만(사용자 2026-09-28). 다른 건은 직접 올리기. */}
              {/* 내 건 = 감사계약 담당회계사가 나, 또는 당기 세팅 작성자가 나(지정감사는 담당이 「법인(지정)」 — 윤성, 사용자 2026-09-28). */}
              {/* 세팅 전에도 보인다 — 폴더 연결·찾기는 세팅과 상관없다(사용자 2026-09-28 「어디인지 모르겠다」). 이월본만 세팅 뒤. */}
              {view === 'prep' && !!profileName && (contractCpa === profileName || year?.authorDefault === profileName) && (
                <GwpFolderCard key={`folder:${picked.id}`} eng={picked} canWrite={canWrite} canRoll={!!year && !!tpl && canWrite} hasBook={!!latest}
                  onRoll={(bytes, label) => rollFromBytes(bytes, label)} onMsg={(m) => setMsg(m)} />
              )}

              {/* 준비 — 세팅·이월본·정리 ─────────────────────── */}
              {view === 'prep' && (
                <div className="card">
                  <div className="chdr">준비 — 올해 조서 파일
                    <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>작년 조서를 이어 올해 조서 파일을 만듭니다 — 한 번이면 됩니다</span>
                  </div>
                  {/* 준비물 체크리스트 — 무엇이 있고 무엇을 올려야 하는지 한눈에(팀원 UI 점검 ④, 2026-12-05). */}
                  {(() => {
                    const dsd = latestFile(engFiles, '전기DSD', picked.fy);
                    const fs = engFiles.filter((f) => f.kind === '전기FS' && !f.meta.void && fitsEngagement('전기FS', f.meta, picked.fy) !== false);
                    const items: { ok: boolean; t: string; d: ReactNode; act?: ReactNode }[] = [
                      { ok: !!year, t: '당기 세팅',
                        d: year ? <>조서 {AUDIT_BASIS_LABEL[year.auditBasis]} · 검토자 {year.partner} · 작성자 {year.authorDefault ?? '-'}</> : '조서 양식 기준·검토자·작성자 — 위 세팅 카드에서 정하세요(감사계약 때 정한 기준).' },
                      { ok: !!tpl, t: '표준양식',
                        d: !year ? '세팅을 마치면 조서 기준에 맞는 양식을 고릅니다.' : tpl ? `${tpl.fy} ${tpl.basis} · ${tpl.fileName}`
                          : canEditStd ? `FY${picked.fy} ${year.auditBasis} 묶음이 없습니다 — 등록하세요.` : `FY${picked.fy} ${year.auditBasis} 묶음이 없습니다 — 최고관리자(정우철)에게 등록을 부탁하세요.`,
                        act: year && !tpl && canEditStd ? <button className="btn-sm" onClick={() => { setSub('tpl'); setGearOpen(true); }}>⚙ 표준양식 등록 ›</button> : undefined },
                      { ok: !!latest || !!priorBook, t: `전기(FY${picked.fy - 1}) 일반조서`,
                        d: latest ? `올해 파일이 이미 있습니다(v${latest.version}) — 이월 끝.`
                          : priorBook ? `시스템에 FY${priorBook.fy} v${priorBook.book.version}(${priorBook.book.kind})이 있습니다 — 아래 [이월본 만들기]가 그대로 씁니다.`
                          : '시스템에 없습니다 — 드롭박스의 전기 최종 일반조서 엑셀을 고르면 바로 이월본을 만듭니다. 초도 감사면 아래 [양식으로 새로 만들기].',
                        act: !latest && !priorBook ? (
                          <label className="btn-sm btn-sm-navy" style={{ cursor: canWrite && year && tpl && !busy ? 'pointer' : 'default', opacity: canWrite && year && tpl ? 1 : 0.5 }}
                            title={!year || !tpl ? '당기 세팅·표준양식이 먼저입니다' : '고른 파일로 이월본을 만들어 올리고 내려받습니다'}>
                            {busy === 'roll' ? '이월하는 중…' : '전기 파일 고르기'}
                            <input type="file" accept=".xlsx" style={{ display: 'none' }} disabled={!canWrite || !year || !tpl || !!busy}
                              onChange={(e) => { void rollFromFile(e.target.files?.[0]); e.target.value = ''; }} />
                          </label>
                        ) : undefined },
                      { ok: !!dsd || fs.length > 0, t: `전기(FY${picked.fy - 1}) DSD`,
                        d: dsd ? `${dsd.fileName} — 1차 웹 조서(2120A·2301·2700A-2)가 씁니다.`
                          : fs.length ? `전기 DSD 대신 전기 재무제표 ${fs.length}개(초도) — 1차 웹 조서가 씁니다.`
                          : '1차 웹 조서(2120A 분석적절차·2301·2700A-2 중요성)의 전기 금액이 여기서 나옵니다. 초도라 DSD 가 없으면 1차 계획 자료함에 전기 재무제표 엑셀을 올리세요.',
                        act: !dsd ? (
                          <label className="btn-sm btn-sm-navy" style={{ cursor: canWrite && !busy ? 'pointer' : 'default', opacity: canWrite ? 1 : 0.5 }}>
                            {busy === 'dsd' ? '올리는 중…' : '전기 DSD 올리기'}
                            <input type="file" accept=".dsd" style={{ display: 'none' }} disabled={!canWrite || !!busy}
                              onChange={(e) => { void uploadPriorDsd(e.target.files?.[0]); e.target.value = ''; }} />
                          </label>
                        ) : undefined },
                    ];
                    const done = items.filter((x) => x.ok).length;
                    return (
                      <div style={{ marginBottom: 12, border: '1px solid var(--line)', borderRadius: 10, overflow: 'hidden' }}>
                        <div style={{ padding: '6px 10px', background: 'var(--surface-2)', fontSize: 'var(--fs-1)', fontWeight: 700, color: done === items.length ? 'var(--good)' : 'var(--ink-2)' }}>
                          준비물 {done}/{items.length}{done === items.length ? ' — 다 갖췄습니다' : ' — 빨간 것부터 채우세요'}
                        </div>
                        {items.map((x, i) => (
                          <div key={x.t} style={{ display: 'grid', gridTemplateColumns: '22px 150px minmax(0, 1fr) auto', gap: 8, alignItems: 'center', padding: '6px 10px', borderTop: i ? '1px solid var(--rule)' : 0, fontSize: 'var(--fs-2)' }}>
                            <span style={{ fontWeight: 700, color: x.ok ? 'var(--good)' : 'var(--bad)' }}>{x.ok ? '✓' : '○'}</span>
                            <b style={{ color: x.ok ? 'var(--ink)' : 'var(--bad)' }}>{x.t}</b>
                            <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)', minWidth: 0 }}>{x.d}</span>
                            <span>{x.act}</span>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                  <CoachSpot style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                    <CoachBubble show={cstep === 'roll' && view === 'prep'} n={COACH_N.roll} of={COACH_OF} onOff={coachOff}>
                      올해 조서 파일을 만드세요 — 작년 조서가 있으면 <b>「이월본 만들기」</b>(날짜·기수를 한 해 올리고 탭은 빨강), 작년 파일이 없는 초도면 「양식으로 새로 만들기」. 위 준비물이 다 ✓ 인지 먼저 보세요.
                    </CoachBubble>
                    <button className="btn-p" disabled={!canWrite || !tpl || !!busy} onClick={() => void makeRoll()}
                      title="작년 조서 파일을 이어 올해 시작 파일(이월본)을 짓습니다.">
                      {busy === 'roll' ? '만드는 중…' : `${latest ? '이월본 다시 만들기' : '이월본 만들기'} (FY${picked.fy - 1} → FY${picked.fy})`}
                    </button>
                    <button className="btn-s" disabled={!canWrite || !tpl || !!busy} onClick={() => void makeNew()}
                      title={newCont ? '작년 파일이 옛 양식인 계속감사 — 올해 양식만으로 표지·목록·조서 시트를 새로 짓습니다(수임구분 계속감사).' : '전기 파일이 없는 초도 외감 — 양식만으로 표지·목록·조서 시트를 짓습니다.'}>
                      {busy === 'new' ? '만드는 중…' : `양식으로 새로 만들기 (${newCont ? '계속감사' : '초도'})`}
                    </button>
                    <label style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)', whiteSpace: 'nowrap' }}
                      title="작년에 감사했지만 작년 조서 파일이 옛 번호 체계(210·310·410…)라 이월본으로 잇기 어려울 때 — 표지 수임구분을 「계속감사」로 짓습니다. 작년 내용은 옮겨지지 않습니다(옛 판은 그대로 남음).">
                      <input type="checkbox" checked={newCont} disabled={!canWrite || !!busy} onChange={(e) => setNewCont(e.target.checked)} /> 계속감사(작년 파일이 옛 양식)
                    </label>
                    {latest && <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>이미 올해 파일이 있습니다 — 다시 만들 일은 거의 없습니다. 다음은 <button className="btn-sm" onClick={() => goView('s1')}>1차 계획 →</button></span>}
                  </CoachSpot>

                  {askPrior && (
                    <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 12, background: 'var(--surface-2)', fontSize: 'var(--fs-2)', lineHeight: 1.7 }}>
                      <b>FY{picked.fy - 1} 조서가 시스템에 아직 없습니다</b> — 이 시스템을 처음 쓰는 해라 그렇습니다.
                      드롭박스에 있는 <b>전기 최종 일반조서 파일</b>을 골라 주시면 그 파일로 이월합니다.
                      <span style={{ color: 'var(--ink-3)' }}> 내년부터는 올해 최종본에서 저절로 이어집니다.</span>
                      <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                        <label className="btn-p" style={{ cursor: busy ? 'default' : 'pointer' }}>
                          {busy === 'roll' ? '이월하는 중…' : '전기 파일 고르기'}
                          <input type="file" accept=".xlsx" style={{ display: 'none' }} disabled={!!busy}
                            onChange={(e) => { void rollFromFile(e.target.files?.[0]); e.target.value = ''; }} />
                        </label>
                        <button className="btn-sm" disabled={!!busy} onClick={() => setAskPrior(false)}>취소</button>
                      </div>
                    </div>
                  )}

                  {report && (
                    <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, background: 'var(--good-bg)', fontSize: 'var(--fs-2)', lineHeight: 1.75 }}>
                      <b>✓ 이월본을 만들었습니다</b> — 작년 조서를 그대로 이었고, 이렇게 바꿨습니다:
                      <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                        <li>결산일·대상기간 <b>{report.cover.closing ?? '-'}</b> · 본문 날짜 {report.sheets.reduce((n, s) => n + (s.dates ?? 0), 0)}칸을 한 해 올림</li>
                        <li>2120A·8110(ARP·A) 는 당기 숫자를 전기 열로 옮김({report.sheets.reduce((n, s) => n + (s.carried ?? 0), 0)}줄)</li>
                        <li>조서 머리는 표지·조서목록에 잇고 검토자는 <b>{year?.partner ?? '-'}</b>, 조서목록 작성일 {report.index.datesCleared}칸은 비움</li>
                        <li>바꾼 칸은 <span style={{ background: '#FFFF00', color: '#000', padding: '0 4px' }}>노랑</span>, 조서 탭은 모두 <b style={{ color: '#FF0000' }}>빨강</b>(올해 아직 손 안 댐)</li>
                      </ul>
                      {report.warnings.map((w) => <div key={w} style={{ color: 'var(--warn)' }}>{w}</div>)}
                      <div style={{ marginTop: 6 }}>
                        다음은 <button className="btn-sm btn-sm-navy" onClick={() => goView('s1')}>1차 계획 →</button>
                        <button className="btn-sm" style={{ marginLeft: 6 }} onClick={() => setRollDetail(!rollDetail)}>{rollDetail ? '자세히 접기' : '자세히(조서별 처리·올해 양식과 다른 곳)'}</button>
                      </div>
                    </div>
                  )}
                  {report && rollDetail && (
                    <div style={{ marginTop: 10 }}>
                      {(() => {
                    const differ = report.sheets.filter((s) => s.action === '그대로' && s.templateDiffers);
                    const extra = report.sheets.filter((s) => s.action === '양식에만 있음');
                    if (!differ.length && !extra.length) return null;
                    return (
                      <div style={{ fontSize: 'var(--fs-2)', lineHeight: 1.7, marginBottom: 8 }}>
                        <b>고를 것(선택)</b> — 올해 양식과 문구가 다른 조서 {differ.length}개는 작년 그대로 두었고, 올해 양식에만 있는 조서 {extra.length}개는 넣지 않았습니다.
                        「다른 문구」 칸의 숫자는 <b>올해 양식 문구 가운데 작년 시트에 없는 것</b>의 수입니다(줄 자리만 밀린 것은 세지 않습니다). 눌러 보면 무엇이 다른지 나오고,
                        <b>「올해 양식 참고 파일」</b>은 그 조서들의 올해 양식을 다른 문구에 노란 바탕을 칠해 내려받습니다.
                        올해 양식으로 바꾸거나 넣고 싶은 조서만 아래 표에서 체크한 뒤 <b>「고른 것 반영해 다시 만들기」</b>를 누르세요. 대부분은 그대로 두시면 됩니다.
                        <span style={{ color: 'var(--ink-3)' }}> 다시 만들면 새 판이 하나 더 쌓입니다.</span>
                        <div style={{ marginTop: 6 }}>
                          <button className="btn-p" disabled={!canWrite || !!busy || !lastPrior || (!pickReplace.size && !pickAdd.size)}
                            onClick={() => lastPrior && void rollFrom(lastPrior.bytes, lastPrior.label, { replace: [...pickReplace], addCodes: [...pickAdd] })}>
                            {busy === 'roll' ? '만드는 중…' : `고른 것 반영해 다시 만들기 (양식 교체 ${pickReplace.size} · 넣기 ${pickAdd.size})`}
                          </button>{' '}
                          <button className="btn-sm" disabled={!!busy || !differ.length} onClick={() => void downloadReference(differ)}>
                            {busy === 'ref' ? '만드는 중…' : `📄 올해 양식 참고 파일 (${differ.length}개 조서)`}
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                  <div className="tbl-wide">
                    <table className="tbl">
                      <thead><tr style={{ background: 'var(--surface-2)' }}>
                        <th style={{ width: 54 }}>고르기</th><th style={{ width: 96 }}>처리</th><th style={{ width: 110 }}>조서</th><th>시트</th><th style={{ width: 90 }} title="올해 양식 문구 가운데 작년 시트에 없는 것">다른 문구</th><th style={{ width: 64 }}>날짜 올림</th><th style={{ width: 64 }}>전기 이동</th><th style={{ width: 60 }}>옮김</th><th style={{ width: 70 }}>못 옮김</th><th>비고</th>
                      </tr></thead>
                      <tbody>
                        {report.sheets.map((s) => {
                          const canReplace = s.action === '그대로' && s.templateDiffers;
                          const canAdd = s.action === '양식에만 있음';
                          const on = canReplace ? pickReplace.has(s.code) : canAdd ? pickAdd.has(s.code) : false;
                          const toggle = () => {
                            const set = canReplace ? setPickReplace : setPickAdd;
                            set((prev) => { const n = new Set(prev); if (n.has(s.code)) n.delete(s.code); else n.add(s.code); return n; });
                          };
                          return (
                            <Fragment key={s.name + s.action}>
                            <tr style={{ opacity: s.action === '숨김 그대로' || s.action === '양식에만 있음' ? 0.6 : 1 }}>
                              <td style={{ textAlign: 'center' }}>
                                {(canReplace || canAdd) && (
                                  <input type="checkbox" checked={on} disabled={!canWrite} onChange={toggle}
                                    title={canReplace ? '올해 양식으로 교체하고 작년 값을 옮깁니다' : '올해 양식의 이 조서를 넣습니다'} />
                                )}
                              </td>
                              <td style={{ fontWeight: s.action === '갈아끼움' || s.action === '새 조서' ? 700 : 400, color: s.action === '양식 없음' ? 'var(--ink-2)' : undefined }}>{s.action === '갈아끼움' ? <Term k="양식 교체">{ROLL_ACTION_LABEL[s.action]}</Term> : ROLL_ACTION_LABEL[s.action] ?? s.action}</td>
                              <td>{s.code}</td>
                              <td>{s.name}</td>
                              <td style={{ textAlign: 'right' }}>
                                {s.templateDiffers
                                  ? <button className="btn-sm" style={{ color: 'var(--warn)' }} onClick={() => setOpenDiff(openDiff === s.name ? null : s.name)} title="무엇이 다른지 보기">{s.differ}개 {openDiff === s.name ? '▲' : '▼'}</button>
                                  : s.score != null ? <span style={{ color: 'var(--ink-3)' }}>같음</span> : ''}
                              </td>
                              <td style={{ textAlign: 'right' }}>{s.dates || ''}</td>
                              <td style={{ textAlign: 'right' }}>{s.carried != null ? `${s.carried}줄` : ''}</td>
                              <td style={{ textAlign: 'right' }}>{s.moved ?? ''}</td>
                              <td style={{ textAlign: 'right', color: s.left?.length ? 'var(--warn)' : undefined }}>{s.left?.length || ''}</td>
                              <td style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)' }}>{s.note ?? (s.template ? s.template.split('/').pop() : '')}</td>
                            </tr>
                            {openDiff === s.name && s.diffs && (
                              <tr><td colSpan={10} style={{ background: 'var(--surface-2)', fontSize: 'var(--fs-0)', lineHeight: 1.6 }}>
                                <div style={{ color: 'var(--ink-3)', marginBottom: 4 }}>올해 양식 문구 가운데 작년 시트에 없는 것{s.differ! > s.diffs.length ? ` (앞 ${s.diffs.length}개 / 모두 ${s.differ}개)` : ''} — 같은 칸의 작년 글자를 옆에 둡니다.</div>
                                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                                  <tbody>
                                    {s.diffs.map((d) => (
                                      <tr key={d.ref}>
                                        <td style={{ width: 50, color: 'var(--ink-4)', verticalAlign: 'top' }}>{d.ref}</td>
                                        <td style={{ verticalAlign: 'top', paddingRight: 8 }}><b>올해</b> {d.tpl.slice(0, 120)}</td>
                                        <td style={{ verticalAlign: 'top', color: 'var(--ink-3)' }}><b>작년</b> {d.prior ? d.prior.slice(0, 120) : '(비어 있음)'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </td></tr>
                            )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {report.sheets.some((s) => s.left?.length) && (
                    <div style={{ marginTop: 8 }}>
                      <button className="btn-sm" onClick={() => setShowLeft(!showLeft)}>
                        {showLeft ? '못 옮긴 것 접기' : `못 옮긴 것 펴기 (${report.sheets.reduce((n, s) => n + (s.left?.length ?? 0), 0)}칸)`}
                      </button>
                      {showLeft && (
                        <div style={{ marginTop: 6, maxHeight: 320, overflow: 'auto', fontSize: 'var(--fs-0)', color: 'var(--ink-2)', lineHeight: 1.6 }}>
                          {report.sheets.filter((s) => s.left?.length).map((s) => (
                            <div key={s.name} style={{ marginBottom: 6 }}>
                              <b>{s.name}</b>
                              {s.left!.map((l) => <div key={l.from} style={{ paddingLeft: 10 }}>{l.from} = {l.value.slice(0, 60)} <span style={{ color: 'var(--ink-4)' }}>— {l.why}</span></div>)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                    </div>
                  )}
                  {assembled && (
                    <div style={{ marginTop: 10, fontSize: 'var(--fs-2)', lineHeight: 1.7 }}>
                      <b>양식으로 지은 시트 {assembled.added.length}장</b> — {assembled.added.map((a) => a.code).join(' · ')}
                      {assembled.skipped.length > 0 && <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-0)' }}>뺀 것: {assembled.skipped.map((s) => `${s.name}(${s.why})`).join(' · ')}</div>}
                    </div>
                  )}

                  {smallPlan && (
                    <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, border: '1.5px solid var(--warn)', fontSize: 'var(--fs-2)', lineHeight: 1.7 }}>
                      <b><Term k="소규모 시트 정리">소규모 시트 정리</Term>가 필요합니다</b> — 같은 번호가 두 벌 있습니다. 소규모 감사이니 <b>「번호(소규모)」</b> 시트를 쓰고 일반 양식은 숨기겠습니다(지우지 않고 숨길 뿐 — 작년 내용은 그대로 남습니다).
                      <table className="tbl" style={{ marginTop: 6 }}>
                        <thead><tr style={{ background: 'var(--surface-2)' }}><th>번호</th><th>쓸 시트(보이게)</th><th>숨길 시트</th></tr></thead>
                        <tbody>
                          {smallPlan.pairs.map((p) => <tr key={p.code}><td>{p.code}</td><td><b>{p.small}</b> <span style={{ color: 'var(--ink-3)' }}>(작년 값은 줄 이름이 같은 곳만 옮김)</span></td><td>{p.plain}</td></tr>)}
                          {smallPlan.hide.map((n) => <tr key={n}><td>{n}</td><td style={{ color: 'var(--ink-3)' }}>— 올해 소규모 양식에 없는 일반 양식 부속 시트</td><td>{n}</td></tr>)}
                        </tbody>
                      </table>
                      <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)', marginTop: 4 }}>작년 일반 양식과 올해 소규모 양식은 모양이 달라 옮겨지지 않는 칸이 많습니다 — 숨긴 일반 시트를 보면서 소규모 시트에 적으세요.</div>
                      <button className="btn-p" style={{ marginTop: 8 }} disabled={!canWrite || !!busy} onClick={() => void withReopen('소규모 시트 정리', fixSmall)}>
                        {fixLabel(busy === 'small')}
                      </button>{fixNote}
                    </div>
                  )}

                  {toSmallPlan && !smallPlan && (
                    <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, border: '1.5px solid var(--warn)', fontSize: 'var(--fs-2)', lineHeight: 1.7 }}>
                      <b>일반 → 소규모 정리가 필요합니다</b> — 조서 기준은 소규모인데 작년 조서가 일반 양식 시트를 쓰고 있습니다.
                      올해 소규모 양식의 「번호(소규모)」 시트를 넣고, 작년 값은 줄 이름이 같은 칸만 옮기고(노랑), 일반 시트는 숨기겠습니다(지우지 않음).
                      <table className="tbl" style={{ marginTop: 6 }}>
                        <thead><tr style={{ background: 'var(--surface-2)' }}><th>번호</th><th>숨길 시트</th><th>쓸 시트(보이게)</th></tr></thead>
                        <tbody>
                          {toSmallPlan.steps.map((p) => <tr key={p.to}><td>{p.code}</td><td>{p.plain}</td><td><b>{p.to}</b> <span style={{ color: 'var(--ink-3)' }}>(올해 양식에서 새로)</span></td></tr>)}
                          {toSmallPlan.hide.map((n) => <tr key={`h:${n}`}><td>{n}</td><td>{n}</td><td style={{ color: 'var(--ink-3)' }}>— 소규모 양식에 없는 일반 양식 부속 시트</td></tr>)}
                        </tbody>
                      </table>
                      <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)', marginTop: 4 }}>
                        1000~8000번대 모두 — 올해 소규모 양식에 「번호(소규모)」가 있는 조서는 다 바꿉니다(소규모 양식에 없는 8110·3500A 같은 시트는 그대로).
                        일반과 소규모 양식은 모양이 달라 옮겨지지 않는 칸이 많습니다 — 숨긴 일반 시트를 보면서 적으세요. 웹 조서(2110A · 2110 · 2120A · 2301 · 2520 · 2530)는 1차 확정을 하면 소규모 시트에 들어갑니다.
                      </div>
                      <button className="btn-p" style={{ marginTop: 8 }} disabled={!canWrite || !!busy} onClick={() => void withReopen('일반 → 소규모 정리', fixToSmall)}>
                        {fixLabel(busy === 'tosmall')}
                      </button>{fixNote}
                    </div>
                  )}

                  {largePlan && (
                    <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, border: '1.5px solid var(--warn)', fontSize: 'var(--fs-2)', lineHeight: 1.7 }}>
                      <b>소규모 → {AUDIT_BASIS_LABEL[year!.auditBasis]} 정리가 필요합니다</b> — 조서 기준은 {AUDIT_BASIS_LABEL[year!.auditBasis]}인데 작년 조서가 「번호(소규모)」 시트를 쓰고 있습니다.
                      올해 {year!.auditBasis} 양식 시트로 바꾸고, 작년 값은 줄 이름이 같은 칸만 옮기고, 소규모 시트는 숨기겠습니다(지우지 않음).
                      <table className="tbl" style={{ marginTop: 6 }}>
                        <thead><tr style={{ background: 'var(--surface-2)' }}><th>번호</th><th>숨길 시트</th><th>쓸 시트(보이게)</th></tr></thead>
                        <tbody>
                          {largePlan.tidy?.show.map((n) => <tr key={`s:${n}`}><td>—</td><td>—</td><td><b>{n}</b> <span style={{ color: 'var(--ink-3)' }}>(숨어 있음 → 보이게)</span></td></tr>)}
                          {largePlan.unsorted && <tr><td>—</td><td>—</td><td><b>시트 차례를 조서 번호 순서로</b> <span style={{ color: 'var(--ink-3)' }}>(맨 뒤에 붙은 시트 포함)</span></td></tr>}
                          {largePlan.steps.map((p) => (
                            <tr key={p.to}><td>{p.code}</td><td>{p.small || '—'}</td><td><b>{p.to}</b> <span style={{ color: 'var(--ink-3)' }}>{p.how === '양식에서' ? (p.small ? '(올해 양식에서 새로)' : '(2700A 요약이 쓰는 짝 — 올해 양식에서 새로)') : p.how === '보이기' ? '(숨겨 둔 일반 시트)' : ''}</span></td></tr>
                          ))}
                        </tbody>
                      </table>
                      <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)', marginTop: 4 }}>
                        소규모와 일반 양식은 모양이 달라 옮겨지지 않는 칸이 많습니다(2100 · 1200 등) — 숨긴 소규모 시트를 보면서 적으세요. 웹 조서(2110A · 2110 · 2700A)는 1차 확정을 다시 하면 새 시트에 들어갑니다.
                      </div>
                      <button className="btn-p" style={{ marginTop: 8 }} disabled={!canWrite || !!busy} onClick={() => void withReopen(`소규모 → ${year!.auditBasis} 정리`, fixLarge)}>
                        {fixLabel(busy === 'large')}
                      </button>{fixNote}
                    </div>
                  )}

                  {needSort && !largePlan && !smallPlan && !toSmallPlan && (
                    <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, border: '1.5px solid var(--warn)', fontSize: 'var(--fs-2)', lineHeight: 1.7 }}>
                      <b>시트 차례가 조서 번호 순서가 아닙니다</b> — 양식에서 새로 넣은 시트가 맨 뒤에 붙어 있습니다. 조서 번호 순서로 늘어놓겠습니다(내용은 그대로, 부속 시트는 제 조서 뒤를 따라감).
                      <div><button className="btn-p" style={{ marginTop: 8 }} disabled={!canWrite || !!busy} onClick={() => void withReopen('시트 차례 정리', fixOrder)}>
                        {fixLabel(busy === 'order')}
                      </button>{fixNote}</div>
                    </div>
                  )}

                  {missing.length > 0 && !largePlan && !smallPlan && !toSmallPlan && (
                    <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 10, border: `1.5px solid ${missing.some((m) => m.suggested) ? 'var(--warn)' : 'var(--line)'}`, fontSize: 'var(--fs-2)', lineHeight: 1.7 }}>
                      <b>올해 양식에 있는데 이 파일에 없는 조서 {missing.length}개</b>
                      {missing.some((m) => m.suggested)
                        ? <> — 작년 파일에 시트가 없던 조서입니다. 체크한 것을 올해 양식에서 넣습니다(머리는 표지·조서목록으로, 탭은 빨강). 3000번대는 미리 체크해 두었습니다 — 일부러 숨긴 번호대(3150·3650)와 8000번대는 고를 때만.</>
                        : <span style={{ color: 'var(--ink-3)' }}> — 필요한 것만 골라 넣으세요(대개 7000 그룹·9000 내부회계 등 이 회사에 안 쓰는 조서).</span>}
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', marginTop: 6 }}>
                        {missing.filter((m) => m.suggested || showAllMissing).map((m) => (
                          <label key={m.code} style={{ whiteSpace: 'nowrap' }}>
                            <input type="checkbox" checked={pickMissing.has(m.code)} disabled={!canWrite || !!busy}
                              onChange={(e) => setPickMissing((s) => { const n = new Set(s); if (e.target.checked) n.add(m.code); else n.delete(m.code); return n; })} /> {m.name}
                          </label>
                        ))}
                        {missing.some((m) => !m.suggested) && (
                          <button className="btn-sm" onClick={() => setShowAllMissing((v) => !v)}>
                            {showAllMissing ? '접기' : `그 밖의 조서 ${missing.filter((m) => !m.suggested).length}개 보기`}
                          </button>
                        )}
                      </div>
                      {pickMissing.size > 0 && (
                        <div><button className="btn-p" style={{ marginTop: 8 }} disabled={!canWrite || !!busy} onClick={() => void withReopen(`조서 ${pickMissing.size}개 넣기`, addMissing)}>
                          {fixLabel(busy === 'add', `${pickMissing.size}개 넣어서`, '넣는 중…')}
                        </button>{fixNote}</div>
                      )}
                    </div>
                  )}

                </div>
              )}

              {/* 단계 화면 — ① 웹 조서 확인 · ② 엑셀 손보기 · ③ 확정·올리기 ───── */}
              {(view === 's1' || view === 's2' || view === 's3') && year && latest && (() => {
                const no = Number(view[1]) as StageNo;
                const onBooks = async () => { setBooks(await listBooks(picked.id)); void refreshProgress(); };
                return (
                  <GwpStageBoard key={`${picked.id}:${no}`} only={no} eng={picked} latest={latest} tpl={tpl} basis={year.auditBasis} canWrite={canWrite}
                    handEdited={handEditedChain} autoConfirm={autoConfirm === no} onAutoDone={() => setAutoConfirm(null)}
                    coach={cstep === `s${no}` ? { lobbyDone: closedAt(no), n0: COACH_N[cstep], of: COACH_OF, onOff: coachOff } : undefined}
                    partner={year.partner} author={year.authorDefault} onBooks={onBooks} setMsg={setMsg} setErr={setErr}
                    tools={<GwpMarksCard key={`m-${latest.id}:${no}`} stage={no} engagementId={picked.id} latest={latest} basis={year.auditBasis} fy={picked.fy} partner={year.partner} canWrite={canWrite}
                      onBooks={onBooks} setMsg={setMsg} setErr={setErr} />}
                    closeBy={lobby ? 'lobby' : no === 3 ? 'ibcenter' : 'none'}
                    after={!lobby && no < 3
                      ? <div style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)', marginTop: 8 }}>✓ {kindLabel(kind)} 감사 — Audit Lobby 에 올리지 않으니 확정으로 이 단계가 끝났습니다. 조서는 기말감사 뒤 <b>3차</b>에서 IBCENTER 심리요청에 한 번 첨부합니다.</div>
                      : (coachNote) => <GwpLobbyCard key={`l-${latest.id}:${no}`} coach={coachNote} book={latest} company={picked.entityName} fy={picked.fy} stage={no} canWrite={canWrite} ibcenter={!lobby}
                      onUploaded={(n, on) => setLobbyUp((p) => (on ? [...new Set([...p, n])] : p.filter((x) => x !== n)))} setMsg={setMsg} setErr={setErr} />} />
                );
              })()}

              {/* 경영자확인서(서면진술서) — 기본양식 8300A + 작년 참조, 외감·임의·PAPER 공통(사용자 2026-12-06) ─── */}
              {view === 'final' && (
                <GwpRepLetterCard key={`rep-${picked.id}`} fy={picked.fy} entityId={picked.entityId} engagementId={picked.id} company={picked.entityName} kind={kind}
                  basis={year?.auditBasis ?? '일반기업회계기준'} closing={picked.periodTo ?? null}
                  book={latest ? { storagePath: latest.storagePath, version: latest.version } : null}
                  canWrite={canWrite} setMsg={setMsg} setErr={setErr} />
              )}

              {/* 최종본 · 판 기록 ─────────────────────────── */}
              {view === 'final' && (
                <div className="card">
                  <CoachSpot>
                    <CoachBubble show={cstep === 'final'} n={COACH_N.final} of={COACH_OF} onOff={coachOff}>
                      3차까지 끝났습니다. 감사가 마무리되면 맨 위 판의 <b>「최종본으로」</b>를 누르세요 — 내년 이월은 이 판에서 시작합니다.
                    </CoachBubble>
                  </CoachSpot>
                  <div className="chdr">🗂 판 기록 · 최종본
                    <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>{final ? `최종본 v${final.version}` : '아직 최종본 없음'}</span>
                  </div>
                  {books.length > 0 && (
                    <div>
                      <div style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)', marginBottom: 6 }}>조서 파일은 판이 쌓일 뿐 지우지 않습니다(외부감사법 제19조). 맨 위가 지금 판입니다. 감사가 끝나면 마지막 판을 <b>「최종본으로」</b> — 내년 이월은 그 판에서 합니다.</div>
                      <div className="tbl-wide">
                        <table className="tbl">
                          <thead>
                            <tr style={{ background: 'var(--surface-2)' }}>
                              <th style={{ width: 40 }}>판</th><th style={{ width: 70 }}>종류</th><th>파일</th>
                              <th style={{ width: 90 }}>올린 날</th><th style={{ width: 150 }}>올린 사람</th><th style={{ width: 170 }}></th>
                            </tr>
                          </thead>
                          <tbody>
                            {books.map((b) => (
                              <tr key={b.id}>
                                <td style={{ textAlign: 'center' }}>v{b.version}</td>
                                <td><span style={{ padding: '1px 8px', borderRadius: 999, fontSize: 'var(--fs-0)', fontWeight: 700, background: KIND_TONE[b.kind].bg, color: KIND_TONE[b.kind].ink }}><Term k={b.kind} /></span></td>
                                <td>{b.fileName} <span style={{ color: 'var(--ink-3)' }}>· {fmtKb(b.fileSize)}</span>{b.memo && <div style={{ fontSize: 'var(--fs-0)', color: /확정본/.test(b.memo) ? 'var(--good)' : 'var(--ink-4)', fontWeight: /확정본/.test(b.memo) ? 700 : 400 }}>{b.memo}</div>}</td>
                                <td style={{ color: 'var(--ink-3)' }}>{b.createdAt.slice(0, 10)}</td>
                                <td style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-0)' }}>{b.uploadedEmail ?? ''}</td>
                                <td style={{ whiteSpace: 'nowrap' }}>
                                  <button className="btn-sm" onClick={() => void downloadFile(b.storagePath, versionedName(b.fileName, b.version)).catch((e) => setErr(e instanceof Error ? e.message : '내려받지 못했습니다.'))}>내려받기</button>{' '}
                                  {canWrite && b.kind !== '최종본' && <button className="btn-sm" onClick={() => void markFinal(b)}>최종본으로</button>}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                  {!books.length && <Empty text="아직 판이 없습니다 — 준비에서 이월본을 만들거나 채운 파일을 올리세요." />}
                </div>
              )}

              {/* 조서 현황 ─────────────────────────── */}
              {view === 'status' && (
                <div className="card">
                  <div className="chdr">
                    조서 현황(시트 <Term k="탭 색">탭 색</Term>)
                    <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>
                      {latest ? `지금 판 v${latest.version} 의 시트 탭 색으로 봅니다` : '올린 파일이 없습니다'}
                    </span>
                  </div>
                  {!cat ? (
                    <Empty text="이월본을 만들거나 파일을 올리면 조서마다 진행이 여기에 보입니다." />
                  ) : (
                    <>
                      <div style={{ fontSize: 'var(--fs-2)', color: 'var(--ink-2)', lineHeight: 1.7, marginBottom: 8 }}>
                        엑셀에서 조서를 쓰면서 <b>시트 탭 색</b>을 바꿔 두세요 — <b style={{ color: '#FF0000' }}>빨강</b> 손 안 댐 ·
                        <b style={{ color: '#B8A000' }}> 노랑</b> 수정함 · <b style={{ color: '#00B050' }}>초록</b> 확인했고 새로 넣을 것 없음.
                        저장해 「채운 파일 올리기」로 올리면 여기 숫자가 바뀝니다.
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                        {(['all', ...STATUS_ORDER] as const).filter((k) => k === 'all' || counts[k]).map((k) => (
                          <button key={k} className={`btn-sm${statusFilter === k ? ' btn-sm-navy' : ''}`} onClick={() => setStatusFilter(k)}>
                            {k === 'all' ? `모두 ${papers.length}` : <>{STATUS_TONE[k].dot && <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: STATUS_TONE[k].dot, border: '1px solid var(--line)', marginRight: 4, verticalAlign: 'middle' }} />}{k} {counts[k]}</>}
                          </button>
                        ))}
                      </div>
                      <div className="tbl-wide">
                        <table className="tbl">
                          <thead><tr style={{ background: 'var(--surface-2)' }}>
                            <th style={{ width: 90 }}>묶음</th><th style={{ width: 90 }}>조서</th><th>조서명</th><th style={{ width: 110 }}>시트</th>
                            <th style={{ width: 170 }}>규칙</th><th style={{ width: 80 }}>작성자</th><th style={{ width: 80 }}>검토자</th><th style={{ width: 100 }}>일자</th><th style={{ width: 90 }}>상태</th>
                          </tr></thead>
                          <tbody>
                            {papers.filter((s) => statusFilter === 'all' || statusOf(s, fromRoll) === statusFilter).map((s) => {
                              const st = statusOf(s, fromRoll);
                              const ix = indexBy.get((s.code ?? '').replace(/\(.*$/, ''));
                              return (
                                <tr key={s.name} style={{ opacity: s.hidden ? 0.5 : 1 }}>
                                  <td style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-0)' }}>{sectionOf(s.code ?? '')}</td>
                                  <td>{s.code}</td>
                                  <td>{ix?.title ?? ''}</td>
                                  <td style={{ color: 'var(--ink-3)' }}>{s.name}</td>
                                  {(() => {
                                    const r = picked ? ruleFor(rules, s.name, year?.auditBasis, picked.fy) : null;
                                    return (
                                      <td style={{ fontSize: 'var(--fs-0)', color: r?.applies === '해당없음' ? 'var(--ink-4)' : 'var(--ink-2)' }}
                                        title={r ? [r.title, r.condition, r.note].filter(Boolean).join(' / ') : '조서 규칙 없음'}>
                                        {ruleLine(r)}{r?.phrases.length ? ' · 📌' : ''}
                                      </td>
                                    );
                                  })()}
                                  <td>{fromRoll ? '' : clean(s.head.author)}</td>
                                  <td>{clean(s.head.reviewer)}</td>
                                  <td style={{ fontVariantNumeric: 'tabular-nums' }}>{fromRoll ? '' : clean(s.head.date)}</td>
                                  <td><span style={{ padding: '1px 8px', borderRadius: 999, fontSize: 'var(--fs-0)', fontWeight: 600, background: STATUS_TONE[st].bg, color: STATUS_TONE[st].ink, whiteSpace: 'nowrap' }}>
                                    {STATUS_TONE[st].dot && <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: 2, background: STATUS_TONE[st].dot, border: '1px solid var(--line)', marginRight: 4, verticalAlign: 'middle' }} />}{st}
                                  </span></td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <div style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-4)', marginTop: 6 }}>
                        작성자·일자는 각 조서 머리에서 읽습니다(조서목록에 적으면 각 조서로 따라 들어갑니다). 숨긴 시트(안 쓰는 조서)는 흐리게 보입니다.
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}

      {adding && (
        <NewEngagementModal purpose="gwp"
          entities={ents} auditIds={auditIds}
          onClose={() => setAdding(false)}
          onDone={async (id) => { setAdding(false); await load(id); setMsg('작업 건을 만들었습니다.'); }}
          onError={(m) => setErr(m)}
        />
      )}
    </div>
  );
}
