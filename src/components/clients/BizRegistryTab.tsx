// 거래처관리 › 거래처등록 (거래처관리 2.0.0 · step 1)
// 귀속주체(법인/개인) → 사업장(본사 강제) 등록 + 담당직원 배정 + 대표이사/공동사업자 + 민감정보 열람.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavSub, readNavSub } from '../../lib/useNavSub';
import Empty, { EmptyRow } from '../common/Empty';
import { useEscape } from '../../lib/useEscape';
import { useUnsaved } from '../../lib/unsaved';
import { bizErr } from '../../lib/bizErrors';
import { confirmDanger } from '../common/DangerConfirm';
import Loading from '../common/Loading';
import { takeNavQuery } from '../../lib/navSearch';
import { useAuth } from '../../context/AuthContext';
import BizImportPanel from './BizImportPanel';
import {
  listBizEntities,
  listInternalStaff,
  createBizEntity,
  updateBizEntity,
  deleteBizEntity,
  createBizPlace,
  updateBizPlace,
  deleteBizPlace,
  setPlaceHometaxPw,
  setEntityResident,
  CPA_OPTIONS,
  createBizRepresentative,
  deleteBizRepresentative,
  createBizPartner,
  deleteBizPartner,
  assignStaff,
  unassignStaff,
  revealEntityResident,
  revealAllResidents,
  revealRepResident,
  revealPlaceHometaxPw,
  updateBizRepresentative, setEntityRepType, setPrimaryRepresentative,
  revealAllHometaxPws,
  createBizRelation,
  deleteBizRelation,
  corpDisplayName,
  SALES_TEAMS,
  CORP_FORMS,
  RELATION_TYPES,
  PLACE_STATUSES,
  STAFF_STATUSES,
  type BizEntityFull,
  type BizRepresentative,
  type BizKind,
  type BizNature,
  type BizPlace,
  type PlaceStatus,
  type StaffStatus,
  type SalesTeam,
  type TaxType,
  type Withholding,
  type RepType,
  type CorpForm,
  type StaffProfile,
} from '../../lib/bizRegistryApi';
import { listPlaceContractStaff } from '../../lib/salesContractApi';
import { ColFilter, useTableView, ColumnSettings, ResizeHandle, clip } from './tableKit';
import DateParts from '../common/DateParts';
import { VIEW_KEYS } from '../../lib/tableViewApi';
import { teamLabel } from '../../lib/teams';
import { isEmail, joinEmails, splitEmails } from '../../lib/taxEmailApi';

const TAX_TYPES: TaxType[] = ['과세', '겸영', '면세'];
const WITHHOLDINGS: Withholding[] = ['월별', '반기별', 'N/A'];
const REP_TYPES: RepType[] = ['단독', '공동대표', '각자대표'];

// ── 사업장 입력 draft ──────────────────────────────────────
interface PlaceDraft {
  placeName: string;
  branchType: '본점' | '지점';
  unitTaxation: boolean;
  filingPlaceId: string;
  bizRegNo: string;
  noBiz: boolean;
  address: string;
  nature: BizNature;
  salesTeams: SalesTeam[];
  taxType: TaxType | '';
  withholding: Withholding | '';
  openedDate: string;
  status: PlaceStatus;
  statusMonth: string;
  transferTo: string;
  transferContact: string;
  transferManager: string;
  cpa: string;
  hometaxId: string;
  hometaxPw: string;
  /** 세금계산서 받는 메일 — 여러 개면 쉼표로. */
  taxEmails: string;
  note: string;
  staffIds: string[];
  staffStatus: '' | StaffStatus;
}
const emptyPlace = (branchType: '본점' | '지점' = '본점'): PlaceDraft => ({
  placeName: '', branchType, unitTaxation: false, filingPlaceId: '', bizRegNo: '', noBiz: false, address: '',
  nature: '매출', salesTeams: [], taxType: '', withholding: '', openedDate: '',
  status: '정상', statusMonth: '', transferTo: '', transferContact: '', transferManager: '',
  cpa: '', hometaxId: '', hometaxPw: '', taxEmails: '', note: '', staffIds: [], staffStatus: '',
});
const placeToDraft = (p: BizPlace): PlaceDraft => ({
  placeName: p.placeName, branchType: p.branchType ?? '본점', unitTaxation: p.unitTaxation,
  filingPlaceId: p.filingPlaceId ?? '', bizRegNo: p.bizRegNo, noBiz: p.noBiz, address: p.address,
  nature: p.nature, salesTeams: p.salesTeams, taxType: p.taxType ?? '', withholding: p.withholding ?? '',
  openedDate: p.openedDate ?? '', status: p.status, statusMonth: p.statusMonth,
  transferTo: p.transferTo, transferContact: p.transferContact, transferManager: p.transferManager,
  cpa: p.cpa, hometaxId: p.hometaxId, hometaxPw: '', taxEmails: joinEmails(p.taxEmails), note: p.note, staffIds: [], staffStatus: p.staffStatus ?? '',
});

/** 주민번호 표기 통일 — 원본이 하이픈 유무가 섞여 있어 타이핑용으로 ######-####### 로 맞춘다. */
function fmtRrn(v: string): string {
  const d = v.replace(/\D/g, '');
  return d.length === 13 ? `${d.slice(0, 6)}-${d.slice(6)}` : v;
}

export default function BizRegistryTab() {
  const { readonly, role } = useAuth();
  const canWrite = !readonly; // 인당회계사도 등록·수정(2026-11-18, 서버 0196)
  // 기장팀원은 고치기만 — 거래처·사업장 새로 만들기와 지우기(일괄 포함)는 못 한다(roles.ts, 서버 0167 과 같은 선).
  const canCreate = canWrite && role !== 'team_member';
  // 거래처·사업장 지우기 — 기장팀원·인당회계사 제외(서버 0167·0196 과 같은 선).
  const canDelete = canCreate && role !== 'per_head_accountant';
  const [entities, setEntities] = useState<BizEntityFull[]>([]);
  const [staff, setStaff] = useState<StaffProfile[]>([]);
  // 사업장별 '최근 매출계약 담당직원'(place_id → 이름[]). 계약이 있으면 담당직원 표시를 이걸로 대체.
  const [contractStaff, setContractStaff] = useState<Map<string, string[]>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  const [kindFilter, setKindFilter] = useState<'' | BizKind>('');
  const [natureFilter, setNatureFilter] = useState<'' | BizNature>('');
  const [noBizOnly, setNoBizOnly] = useState(false);
  // Ctrl+K 에서 거래처를 골라 왔으면 그 이름으로 걸러 놓고 연다.
  const [q, setQ] = useState(() => takeNavQuery('biz-register'));
  const [residents, setResidents] = useState<Map<string, string> | null>(null);   // 표뷰 주민번호 열람분
  const [hometaxPws, setHometaxPws] = useState<Map<string, string> | null>(null); // 표뷰 홈택스PW 열람분

  const [showAdd, setShowAdd] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [addPlaceFor, setAddPlaceFor] = useState<BizEntityFull | null>(null);
  /** 주소로 들어온 화면 안 위치(useNavSub) */
  const navStart = useState(() => (new URLSearchParams(window.location.search).get('tab') === 'biz-register' ? readNavSub('b') : null))[0];
  const [editEntity, setEditEntity] = useState<BizEntityFull | null>(null);
  // 대표자를 저장한 뒤 목록(entities)이 새로 읽혀도 모달은 옛 객체를 보고 있었다 → 같은 거래처로 갈아끼운다.
  useEffect(() => {
    if (!editEntity) return;
    const fresh = entities.find((x) => x.id === editEntity.id);
    if (fresh && fresh !== editEntity) setEditEntity(fresh);
  }, [entities]); // eslint-disable-line react-hooks/exhaustive-deps
  const [editPlace, setEditPlace] = useState<{ place: BizPlace; entity: BizEntityFull } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<'box' | 'table'>(() => (navStart === 'box' ? 'box' : 'table'));
  // 뒤로가기가 수정 창·보기 방식으로(사용자 2026-12-06) — 주소 `?tab=biz-register&b=e.거래처id | p.사업장id | box`.
  // 목록을 읽기 전에 주소로 들어오면 읽은 뒤 연다(wantRef).
  const wantRef = useRef<string | null>(navStart && navStart !== 'box' ? navStart : null);
  const entitiesRef = useRef(entities);
  entitiesRef.current = entities;
  /** 'e.id' · 'p.id' 를 지금 목록에서 찾아 수정 창으로 — 찾았으면 true */
  const openFrom = (v: string, ents: BizEntityFull[]): boolean => {
    const [k, id] = [v.slice(0, 1), v.slice(2)];
    if (k === 'e') { const e = ents.find((x) => x.id === id); if (e) { setEditPlace(null); setEditEntity(e); return true; } }
    if (k === 'p') for (const e of ents) { const pl = e.places.find((x) => x.id === id); if (pl) { setEditEntity(null); setEditPlace({ place: pl, entity: e }); return true; } }
    return false;
  };
  const navValue = editEntity ? `e.${editEntity.id}` : editPlace ? `p.${editPlace.place.id}` : viewMode === 'box' ? 'box' : null;
  const nav = useNavSub('biz-register', 'b', navValue, (v) => {
    wantRef.current = null;
    setAddPlaceFor(null);
    if (!v || v === 'box') { setEditEntity(null); setEditPlace(null); setViewMode(v === 'box' ? 'box' : 'table'); return; }
    if (!openFrom(v, entitiesRef.current)) wantRef.current = v;
  });
  useEffect(() => {
    const v = wantRef.current;
    if (v && entities.length && openFrom(v, entities)) wantRef.current = null;
  }, [entities]); // eslint-disable-line react-hooks/exhaustive-deps
  const openEntity = (e: BizEntityFull) => { nav.mark(); wantRef.current = null; setEditEntity(e); };
  const closeEntity = () => { nav.mark(); setEditEntity(null); };
  const openPlace = (pl: BizPlace, e: BizEntityFull) => { nav.mark(); wantRef.current = null; setEditPlace({ place: pl, entity: e }); };
  const closePlace = () => { nav.mark(); setEditPlace(null); };
  const tv = useTableView(VIEW_KEYS.bizRegistry);
  const { widthOf, startResize } = tv;
  const [colF, setColF] = useState<Record<string, string>>({});
  const [sort, setSort] = useState<{ key: string; dir: 'asc' | 'desc' } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set()); // 일괄삭제 선택(거래처 id)

  async function load() {
    try {
      setError(null);
      const [ents, stf, cstaff] = await Promise.all([listBizEntities(), listInternalStaff(), listPlaceContractStaff()]);
      setEntities(ents);
      setStaff(stf);
      setContractStaff(cstaff);
    } catch (e) {
      setError(e instanceof Error ? e.message : '불러오지 못했습니다.');
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => { void load(); }, []);
  function flash(t: string) { setMsg(t); setTimeout(() => setMsg(''), 2500); }
  function toggleExpand(id: string) {
    setExpanded((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }

  const staffName = (id: string) => staff.find((s) => s.id === id)?.name ?? '';

  const view = useMemo(() => {
    let list = entities;
    if (kindFilter) list = list.filter((e) => e.kind === kindFilter);
    if (natureFilter) list = list.filter((e) => e.places.some((p) => p.nature === natureFilter));
    if (noBizOnly) list = list.filter((e) => e.places.some((p) => p.noBiz) || e.places.length === 0);
    if (q.trim()) {
      const s = q.trim().toLowerCase();
      list = list.filter((e) =>
        e.name.toLowerCase().includes(s) ||
        e.code.toLowerCase().includes(s) ||
        e.corpRegNo.includes(s) ||
        e.places.some((p) => p.placeName.toLowerCase().includes(s) || p.bizRegNo.includes(s)),
      );
    }
    return list;
  }, [entities, kindFilter, natureFilter, noBizOnly, q]);

  // 담당직원 표시값 — 매출계약이 있으면 '최근 계약 담당직원', 없으면 등록 담당직원, 그것도 없으면 상태(배정예정/N/A).
  const effStaff = (p: BizPlace | null): string => {
    if (!p) return '';
    const cs = contractStaff.get(p.id);
    if (cs?.length) return cs.join(',');
    if (p.staff.length) return p.staff.map((s) => s.staffName).join(',');
    return p.staffStatus ?? '';
  };

  // 담당직원 필터 드롭다운 후보 — 현재 데이터에 존재하는 값들만.
  const staffOpts = useMemo(() => {
    const set = new Set<string>();
    for (const e of view) for (const p of e.places) effStaff(p).split(',').forEach((s) => { const t = s.trim(); if (t) set.add(t); });
    return [...set].sort((a, b) => a.localeCompare(b, 'ko'));
  }, [view, contractStaff]); // eslint-disable-line react-hooks/exhaustive-deps

  // 표(list)형 — 사업장 1행 플랫. 각 컬럼 val 로 필터·정렬. opts 있으면 필터가 드롭다운. (view 뒤에 선언 — 순서 중요)
  const COLUMNS: { key: string; label: string; val: (e: BizEntityFull, p: BizPlace | null) => string; w?: number; opts?: readonly string[] }[] = [
    { key: 'code', label: '코드', val: (e, p) => (p ? `${e.code}-${String(p.placeNo).padStart(2, '0')}` : e.code), w: 68 },
    { key: 'status', label: '상태', val: (_e, p) => p?.status ?? '', w: 56, opts: PLACE_STATUSES },
    // 폐업·이관 귀속월은 상태 옆에 붙이지 않고 따로 둔다(2026-09-21 요청 — 상태 열이 날짜로 어지러웠다).
    { key: 'statusMonth', label: '상태월', val: (_e, p) => p?.statusMonth ?? '', w: 62 },
    { key: 'kind', label: '구분', val: (e) => e.kind, w: 46, opts: ['법인', '개인'] },
    { key: 'place', label: '사업장명', val: (_e, p) => p?.placeName ?? '', w: 84 },
    { key: 'name', label: '상호/성명', val: (e) => corpDisplayName(e.name, e.corpForm, e.corpFormPosition), w: 150 },
    { key: 'rep', label: '대표', val: (e) => repNames(e.representatives), w: 54 },
    { key: 'resident', label: '주민번호', w: 112,
      val: (e) => (residents ? fmtRrn(residents.get(e.id) ?? '')
        : (e.kind === '개인' ? (e.hasResidentNo ? '등록됨' : '') : (e.representatives.some((r) => r.hasResidentNo) ? '등록됨' : ''))) },
    { key: 'bizno', label: '사업자번호', val: (_e, p) => (p ? (p.bizRegNo || (p.noBiz ? '없음' : '')) : ''), w: 90 },
    { key: 'branch', label: '본/지점', val: (_e, p) => p?.branchType ?? '', w: 54, opts: ['본점', '지점'] },
    { key: 'htid', label: '홈텍스ID', val: (_e, p) => p?.hometaxId ?? '', w: 88 },
    { key: 'htpw', label: '홈텍스PW', w: 82, opts: ['있음'],
      val: (_e, p) => (hometaxPws ? (p ? hometaxPws.get(p.id) ?? '' : '') : (p?.hasHometaxPw ? '있음' : '')) },
    // 세금계산서 받는 메일 — 글자로 찾으면 주소로, 빈칸 찾기는 정렬로.
    { key: 'taxmail', label: '계산서메일', val: (_e, p) => (p?.taxEmails ?? []).join(', '), w: 150 },
    { key: 'nature', label: '성격', val: (_e, p) => p?.nature ?? '', w: 50, opts: ['매출', '일반'] },
    { key: 'teams', label: '매출팀', val: (_e, p) => (p?.salesTeams ?? []).map(teamLabel).join(','), w: 88, opts: SALES_TEAMS.map(teamLabel) },
    { key: 'tax', label: '과세', val: (_e, p) => p?.taxType ?? '', w: 50, opts: TAX_TYPES },
    { key: 'wht', label: '원천', val: (_e, p) => p?.withholding ?? '', w: 56, opts: WITHHOLDINGS },
    { key: 'cpa', label: '담당CPA', val: (_e, p) => p?.cpa ?? '', w: 66, opts: CPA_OPTIONS },
    { key: 'staff', label: '담당직원', val: (_e, p) => effStaff(p), w: 96, opts: staffOpts },
    { key: 'note', label: '비고', val: (e, p) => p?.note || e.note, w: 120 },
  ];
  // 숨긴 열은 표에서 빼되, 필터·정렬 로직은 전체 COLUMNS 기준을 그대로 둔다(숨겨도 걸어둔 필터는 유효).
  const orderedCols = tv.orderCols(COLUMNS);            // 개인 표시순서 적용
  const shownCols = orderedCols.filter((c) => !tv.isHidden(c.key));
  const tableW = (canDelete ? 26 : 0) + shownCols.reduce((s, c) => s + widthOf(c.key, c.w), 0) + (canWrite ? 100 : 0);
  const flatRows = useMemo(() => view.flatMap((e) => (e.places.length ? e.places.map((p) => ({ e, p: p as BizPlace | null })) : [{ e, p: null as BizPlace | null }])), [view]);
  const tableRows = useMemo(() => flatRows.filter(({ e, p }) => COLUMNS.every((c) => {
    const fv = (colF[c.key] || '').trim().toLowerCase();
    return !fv || c.val(e, p).toLowerCase().includes(fv);
  })), [flatRows, colF]); // eslint-disable-line react-hooks/exhaustive-deps
  const sortedRows = useMemo(() => {
    if (!sort) return tableRows;
    const col = COLUMNS.find((c) => c.key === sort.key);
    if (!col) return tableRows;
    return [...tableRows].sort((a, b) => { const cmp = col.val(a.e, a.p).localeCompare(col.val(b.e, b.p), 'ko'); return sort.dir === 'asc' ? cmp : -cmp; });
  }, [tableRows, sort]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggleSort = (k: string) => setSort((s) => (s?.key === k ? (s.dir === 'asc' ? { key: k, dir: 'desc' } : null) : { key: k, dir: 'asc' }));

  const stats = useMemo(() => {
    const corp = entities.filter((e) => e.kind === '법인').length;
    const person = entities.filter((e) => e.kind === '개인').length;
    const places = entities.reduce((n, e) => n + e.places.length, 0);
    const sales = entities.reduce((n, e) => n + e.places.filter((p) => p.nature === '매출').length, 0);
    return { corp, person, places, sales };
  }, [entities]);

  // ── 액션 ───────────────────────────────────────────────
  /**
   * 신규 거래처 등록 — **거래처 → 본사 사업장 → 담당직원**, 세 번 쓴다.
   *
   * 2026-09-10 에 「태양빛」이 세 번 등록됐다(L0153·L0154·L0155). 두 가지가 겹쳤다.
   *
   *   ① **되돌리지 않았다.** 사업장에서 실패해도 앞서 만든 거래처가 남았다. 창은 닫히지
   *      않으니 다시 누르게 되고, 누를 때마다 **빈 거래처가 하나씩 쌓였다.**
   *   ② **목록 새로고침 실패를 저장 실패로 알렸다.** `load()` 가 같은 try 안에 있어,
   *      저장이 다 끝난 뒤 화면 갱신만 실패해도 「등록 실패」가 떴다. 실제로 첫 시도는
   *      거래처·사업장이 모두 저장된 상태였다.
   *
   * 그래서 **저장과 화면 갱신을 갈라 놓고**, 저장이 도중에 깨지면 만들다 만 것을 지운다.
   */
  async function handleRegister(
    ent: { kind: BizKind; name: string; corpForm: CorpForm | ''; corpFormPosition: '앞' | '뒤'; corpRegNo: string; establishedDate: string; note: string; residentNo: string },
    hq: PlaceDraft,
  ) {
    let orphan: string | null = null;   // 되돌려야 할 거래처 id
    try {
      orphan = await createBizEntity({
        kind: ent.kind, name: ent.name.trim(),
        corpForm: ent.kind === '법인' ? (ent.corpForm || null) : null,
        corpFormPosition: ent.kind === '법인' && ent.corpForm ? ent.corpFormPosition : null,
        corpRegNo: ent.kind === '법인' ? ent.corpRegNo.trim() : undefined,
        establishedDate: ent.kind === '법인' ? ent.establishedDate || null : null,
        note: ent.note.trim(), residentNo: ent.kind === '개인' ? ent.residentNo.trim() : undefined,
      });
      const placeId = await createBizPlace(placeInput(orphan, hq, true));
      for (const sid of hq.staffIds) await assignStaff(placeId, sid, staffName(sid));
      orphan = null;   // 여기까지 왔으면 되돌릴 것이 없다
    } catch (e) {
      // 만들다 만 거래처를 지운다. 이것까지 실패하면 알려 준다 — 조용히 남기면
      // 사장님은 모르는 채로 빈 거래처를 안게 된다.
      let left = false;
      if (orphan) {
        try { await deleteBizEntity(orphan); } catch { left = true; }
      }
      await load().catch(() => {});
      alert(`등록 실패: ${bizErr(e)}${left ? '\n\n※ 만들다 만 거래처가 남았습니다. 목록에서 지워 주세요.' : ''}`);
      return;
    }
    // 저장은 끝났다. 여기서부터는 화면 문제일 뿐이니 「실패」라고 말하지 않는다.
    setShowAdd(false);
    flash('✓ 거래처 등록됨 (본사 사업장 포함)');
    try { await load(); }
    catch { alert('등록은 되었습니다. 다만 목록을 새로 읽지 못했으니 새로고침해 주세요.'); }
  }
  async function handleAddPlace(entityId: string, d: PlaceDraft) {
    try {
      const placeId = await createBizPlace(placeInput(entityId, d, false));
      for (const sid of d.staffIds) await assignStaff(placeId, sid, staffName(sid));
      setAddPlaceFor(null);
      await load();
      flash('✓ 사업장 추가됨');
    } catch (e) {
      alert('추가 실패: ' + bizErr(e));
    }
  }
  async function handleEditEntity(e: BizEntityFull, p: { name: string; corpForm: CorpForm | ''; corpFormPosition: '앞' | '뒤'; corpRegNo: string; establishedDate: string; note: string; residentNo: string }) {
    try {
      await updateBizEntity(e.id, {
        name: p.name.trim(),
        corpForm: e.kind === '법인' ? (p.corpForm || null) : null,
        corpFormPosition: e.kind === '법인' && p.corpForm ? p.corpFormPosition : null,
        corpRegNo: e.kind === '법인' ? p.corpRegNo.trim() : undefined,
        establishedDate: e.kind === '법인' ? (p.establishedDate || null) : null,
        note: p.note.trim(),
      });
      if (e.kind === '개인' && p.residentNo.trim()) await setEntityResident(e.id, p.residentNo.trim());
      closeEntity();
      await load();
      flash('✓ 거래처 수정됨');
    } catch (er) { alert('수정 실패: ' + bizErr(er)); }
  }
  async function handleEditPlace(place: BizPlace, d: PlaceDraft) {
    try {
      await updateBizPlace(place.id, placeInput(place.entityId, d, place.isHeadquarters));
      if (d.hometaxPw.trim()) await setPlaceHometaxPw(place.id, d.hometaxPw.trim());
      for (const sid of d.staffIds) if (!place.staff.some((s) => s.staffId === sid)) await assignStaff(place.id, sid, staffName(sid));
      closePlace();
      await load();
      flash('✓ 사업장 수정됨');
    } catch (er) { alert('수정 실패: ' + bizErr(er)); }
  }
  async function handleDeleteEntity(e: BizEntityFull) {
    if (!await confirmDanger({
      title: '거래처를 삭제합니다',
      level: 'purge',
      target: e.name,
      detail: `[${e.code}] 사업장 · 담당자 · 대표이사 · 공동사업자가 모두 함께 삭제됩니다.`,
    })) return;
    try { await deleteBizEntity(e.id); await load(); flash('삭제됨'); }
    catch (er) { alert('삭제 실패: ' + bizErr(er)); }
  }
  const toggleSelect = (id: string) => setSelected((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  async function bulkDeleteSelected() {
    const ids = [...selected];
    if (!ids.length) return;
    const names = entities.filter((e) => selected.has(e.id)).map((e) => `${e.code} ${e.name}`);
    if (!await confirmDanger({
      title: `거래처 ${ids.length}개를 한꺼번에 삭제합니다`,
      level: 'purge',
      targets: names,
      confirmWord: `${ids.length}개 삭제`,
      detail: '각 거래처의 사업장 · 매출계약 · 담당자 · 대표이사가 모두 함께 삭제됩니다.',
    })) return;
    let ok = 0; const failed: string[] = [];
    for (const id of ids) { try { await deleteBizEntity(id); ok++; } catch { failed.push(entities.find((e) => e.id === id)?.name ?? id); } }
    setSelected(new Set());
    await load();
    flash(`${ok}개 삭제됨${failed.length ? ` · 실패 ${failed.length}` : ''}`);
    if (failed.length) alert('삭제 실패: ' + failed.join(', '));
  }
  async function handleDeletePlace(p: BizPlace) {
    if (!await confirmDanger({
      title: '사업장을 삭제합니다',
      target: p.placeName,
      detail: '이 사업장에 걸린 담당직원 배정도 함께 지워집니다.',
    })) return;
    try { await deleteBizPlace(p.id); await load(); flash('사업장 삭제됨'); }
    catch (er) { alert('삭제 실패: ' + bizErr(er)); }
  }
  async function toggleStaff(place: BizPlace, sid: string) {
    try {
      const existing = place.staff.find((s) => s.staffId === sid);
      if (existing) await unassignStaff(existing.id);
      else {
        await assignStaff(place.id, sid, staffName(sid));
        if (place.staffStatus) await updateBizPlace(place.id, { staffStatus: null }); // 실제 배정 시 상태 해제
      }
      await load();
    } catch (e) { alert('담당직원 변경 실패: ' + bizErr(e)); }
  }
  // 담당직원 상태(배정예정/N/A) 즉시 토글 — 실제 직원이 있으면 먼저 해제한다(배타적).
  async function setPlaceStaffStatus(place: BizPlace, st: StaffStatus) {
    try {
      const next = place.staffStatus === st ? null : st;
      if (next) for (const s of place.staff) await unassignStaff(s.id);
      await updateBizPlace(place.id, { staffStatus: next });
      await load();
    } catch (e) { alert('담당직원 상태 변경 실패: ' + bizErr(e)); }
  }
  // 표뷰 민감정보 열(주민번호·홈택스PW) — 직원들이 보고 타이핑하는 용도라 한 번에 열고 닫는다.
  // 두 정보의 열람 권한 게이트가 다르다(주민번호=내부자 전체, 홈택스PW=기장 실무자까지).
  // 한쪽만 막혀도 나머지는 열리게 따로 처리한다.
  async function toggleSecrets() {
    if (residents || hometaxPws) { setResidents(null); setHometaxPws(null); return; }
    // 전체를 한 번에 펼치는 것은 사실상 다운로드다 — 고시 제8조제2항이 '다운로드 상황 확인'을
    // 요구한다. 사유를 받아 접속기록에 남긴다(서버가 사유 없으면 거부한다).
    const reason = prompt(
      '주민등록번호·홈택스 비밀번호를 한 번에 펼칩니다.\n\n'
      + '무엇 때문에 필요한지 적어 주세요 — 접속기록에 그대로 남습니다.\n'
      + '(예: 2026년 종합소득세 신고자료 작성)', '업무');   // 기본값 '업무' — 그냥 Enter 를 쳐도 된다(2026-09-21)
    if (reason === null) return;
    if (!reason.trim()) return alert('사유 없이는 펼칠 수 없습니다.');
    const failed: string[] = [];
    try {
      const rows = await revealAllResidents(reason);
      const m = new Map<string, string>();
      for (const r of rows) if (!m.has(r.entityId)) m.set(r.entityId, r.residentNo);
      setResidents(m);
    } catch { failed.push('주민번호'); }
    try { setHometaxPws(await revealAllHometaxPws(reason)); } catch { failed.push('홈택스PW'); }
    if (failed.length) alert(`${failed.join('·')} 은(는) 열람 권한이 없습니다.`);
  }

  async function reveal(kind: 'entity' | 'rep' | 'hometax', id: string, label: string) {
    try {
      // 한 건 열람은 업무 중 흔한 일이라 사유를 묻지 않는다 — 대신 무엇을 열었는지는
      // 서버가 접속기록에 남긴다(누가·언제·어디서·누구의 것을).
      const v = kind === 'entity' ? await revealEntityResident(id)
        : kind === 'rep' ? await revealRepResident(id)
        : await revealPlaceHometaxPw(id);
      alert(`${label}: ${v ?? '(없음)'}`);
    } catch (e) { alert('열람 권한이 없거나 오류입니다: ' + bizErr(e)); }
  }

  if (loading) return <Loading title="🏢 거래처등록" rows={10} />;

  return (
    <div className="card">
      <div className="chdr" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        🏢 거래처등록
        <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>
          법인 {stats.corp} · 개인 {stats.person} · 사업장 {stats.places}(매출 {stats.sales})
        </span>
        <button className="btn-sm btn-sm-blue" onClick={() => setShowHelp(true)} style={{ marginLeft: 8 }}>❓ 도움말</button>
        {msg && <span style={{ marginLeft: 'auto', fontSize: 'var(--fs-2)', color: 'var(--good)' }}>{msg}</span>}
      </div>

      {error && <div style={{ color: 'var(--bad)', fontSize: 'var(--fs-2)', marginBottom: 8 }}>{error}</div>}

      {/* 필터 바 */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <span style={{ display: 'flex', gap: 2 }}>
          <button className={viewMode === 'box' ? 'btn-p' : 'btn-sm'} onClick={() => { nav.mark(); setViewMode('box'); }}>▤ 박스</button>
          <button className={viewMode === 'table' ? 'btn-p' : 'btn-sm'} onClick={() => { nav.mark(); setViewMode('table'); }}>▦ 표</button>
        </span>
        <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value as '' | BizKind)} style={selStyle}>
          <option value="">구분 전체</option><option value="법인">법인</option><option value="개인">개인</option>
        </select>
        <select value={natureFilter} onChange={(e) => setNatureFilter(e.target.value as '' | BizNature)} style={selStyle}>
          <option value="">성격 전체</option><option value="매출">매출</option><option value="일반">일반(비매출)</option>
        </select>
        <label style={{ fontSize: 'var(--fs-2)', display: 'flex', alignItems: 'center', gap: 4 }}>
          <input type="checkbox" checked={noBizOnly} onChange={(e) => setNoBizOnly(e.target.checked)} /> 사업자없음만
        </label>
        <input placeholder="🔍 코드·법인명·성명·사업장·사업자번호" value={q} onChange={(e) => setQ(e.target.value)}
          style={{ flex: 1, minWidth: 200 }} />
        {viewMode === 'table' && <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>컬럼 아래 칸 필터 ({tableRows.length}행)</span>}
        {viewMode === 'table' && Object.keys(colF).length > 0 && <button className="btn-sm" onClick={() => setColF({})}>필터 초기화</button>}
        {viewMode === 'table' && (
          <button
            className={residents || hometaxPws ? 'btn-sm btn-sm-del' : 'btn-sm btn-sm-blue'}
            onClick={() => void toggleSecrets()}
            title="주민번호(개인은 본인·법인은 대표자)와 홈택스 비밀번호를 표에 함께 펼칩니다."
          >
            {residents || hometaxPws ? '🔒 주민번호및PASS 가리기' : '🔓 주민번호및PASS 보기'}
          </button>
        )}
        {viewMode === 'table' && <ColumnSettings cols={orderedCols} view={tv} onMessage={flash} />}
        {canCreate && (
          <button className="btn-p" onClick={() => setShowAdd((s) => !s)}>{showAdd ? '닫기' : '＋ 신규 거래처'}</button>
        )}
      </div>

      {showAdd && canCreate && <RegisterForm staff={staff} onSubmit={handleRegister} onCancel={() => setShowAdd(false)} />}

      {role === 'superuser' && <BizImportPanel entities={entities} staff={staff} onImported={load} />}

      {/* 목록(박스) */}
      {viewMode === 'box' && (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {view.length === 0 && (
          <Empty text="조건에 맞는 거래처가 없습니다"
            hint={`전체는 ${entities.length}곳입니다.`}
            action={{ label: '검색어 지우기', onClick: () => setQ('') }} />
        )}
        {view.map((e) => (
          <div key={e.id} style={{ border: '1px solid var(--rule)', borderRadius: 6, padding: '8px 10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button className="btn-sm" onClick={() => toggleExpand(e.id)} style={{ minWidth: 26 }}>
                {expanded.has(e.id) ? '▾' : '▸'}
              </button>
              <span style={codeBadge(e.kind)}>{e.code}</span>
              <b style={{ fontSize: 'var(--fs-3)' }}>{corpDisplayName(e.name, e.corpForm, e.corpFormPosition)}</b>
              <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>
                {e.kind === '법인' ? (e.corpRegNo ? `법인번호 ${e.corpRegNo}` : '법인번호 미입력') : (e.hasResidentNo ? '주민번호 등록됨' : '주민번호 미입력')}
              </span>
              <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-4)' }}>· 사업장 {e.places.length}</span>
              {canWrite && (
                <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
                  <button className="btn-sm btn-sm-blue" onClick={() => openEntity(e)}>수정</button>
                  {canCreate && <button className="btn-sm" onClick={() => setAddPlaceFor(e)}>＋사업장</button>}
                  {canDelete && <button className="btn-sm btn-sm-del" onClick={() => handleDeleteEntity(e)}>삭제</button>}
                </span>
              )}
            </div>

            {expanded.has(e.id) && (
              <div style={{ marginTop: 8, paddingLeft: 34, display: 'flex', flexDirection: 'column', gap: 8 }}>
                {/* 사업장들 */}
                {e.places.map((p) => (
                  <div key={p.id} style={{ background: '#faf8f4', borderRadius: 5, padding: '6px 8px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span style={placeCodeBadge}>{e.code}-{String(p.placeNo).padStart(2, '0')}</span>
                      {p.isHeadquarters && <span style={hqBadge}>본사</span>}
                      {p.branchType && <span style={branchBadge(p.branchType)}>{p.branchType}</span>}
                      <b style={{ fontSize: 'var(--fs-2)' }}>{p.placeName}</b>
                      {p.unitTaxation && <span style={unitBadge} title={p.filingPlaceId ? '사업자단위과세(지점)' : '사업자단위과세'}>단위과세</span>}
                      <span style={natureBadge(p.nature)}>{p.nature}</span>
                      {p.nature === '매출' && p.salesTeams.map((t) => <span key={t} style={teamBadge}>{teamLabel(t)}</span>)}
                      <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>
                        {p.noBiz ? '🚫 사업자없음' : p.bizRegNo || '사업자번호 미입력'}
                      </span>
                      {p.status !== '정상' && (
                        <span style={statusBadge(p.status)}>
                          {p.status}
                          {p.status === '이관' && p.transferTo ? ` → ${p.transferTo}` : ''}
                        </span>
                      )}
                      {p.salesTeams.includes('taxteam') && (p.taxType || p.withholding) && (
                        <span style={{ fontSize: 'var(--fs-1)', color: '#a66' }}>
                          {p.taxType}{p.taxType && p.withholding ? ' · ' : ''}{p.withholding && `원천 ${p.withholding}`}
                        </span>
                      )}
                      {canWrite && (
                        <span style={{ marginLeft: 'auto', display: 'flex', gap: 4 }}>
                          {p.hasHometaxPw && <button className="btn-sm btn-sm-blue" onClick={() => reveal('hometax', p.id, '홈텍스PW')}>PW보기</button>}
                          <button className="btn-sm btn-sm-blue" onClick={() => openPlace(p, e)}>수정</button>
                          {canDelete && <button className="btn-sm btn-sm-del" onClick={() => handleDeletePlace(p)}>삭제</button>}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 'var(--fs-1)', color: '#777', marginTop: 3 }}>
                      {p.address && <span>📮 {p.address} · </span>}
                      {p.cpa && <span>CPA {p.cpa} · </span>}
                      {p.hometaxId && <span>홈텍스 {p.hometaxId} · </span>}
                      {p.taxEmails.length > 0
                        ? <span>🧾 {p.taxEmails.join(', ')} · </span>
                        : p.status === '정상' && <span style={{ color: '#b45309' }}>🧾 세금계산서 메일 없음 · </span>}
                      {p.openedDate && <span>개업 {p.openedDate}</span>}
                    </div>
                    {/* 매출계약이 있으면 최근 계약의 담당직원이 실제 담당(등록 담당보다 우선 표시) */}
                    {(contractStaff.get(p.id)?.length ?? 0) > 0 && (
                      <div style={{ marginTop: 4, fontSize: 'var(--fs-1)', color: '#175' }}>
                        📄 <b>계약 담당직원: {contractStaff.get(p.id)!.join(', ')}</b>
                        <span style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)' }}> (최근 매출계약 기준)</span>
                      </div>
                    )}
                    {/* 등록 담당직원 배정 (배정예정/N/A 상태 + 실제 직원, 배타적) */}
                    <div style={{ marginTop: 5, display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)' }}>{(contractStaff.get(p.id)?.length ?? 0) > 0 ? '등록 담당:' : '담당직원:'}</span>
                      {STAFF_STATUSES.map((st) => (
                        <button key={st} disabled={!canWrite} onClick={() => setPlaceStaffStatus(p, st)}
                          style={statusChip(p.staffStatus === st)}>{st}</button>
                      ))}
                      <span style={{ width: 1, alignSelf: 'stretch', background: '#e2e2e2', margin: '0 2px' }} />
                      {staff.map((s) => {
                        const on = p.staff.some((x) => x.staffId === s.id);
                        return (
                          <button key={s.id} disabled={!canWrite || !!p.staffStatus} onClick={() => toggleStaff(p, s.id)}
                            style={staffChip(on)}>{s.name}</button>
                        );
                      })}
                    </div>
                  </div>
                ))}
                {e.places.length === 0 && (
                  <div style={{ fontSize: 'var(--fs-1)', color: '#c80' }}>⚠️ 사업장이 없습니다 — 법인/개인 본체만 등록된 상태입니다.</div>
                )}

                {/* 대표이사(법인) / 공동사업자·개인관계(개인) */}
                {e.kind === '법인' ? (
                  <RepEditor entity={e} allEntities={entities} canWrite={canWrite} onChanged={load} onReveal={reveal} />
                ) : (
                  <>
                    <PartnerSection entity={e} allEntities={entities} canWrite={canWrite} onChanged={load} />
                    <RelationSection entity={e} allEntities={entities} canWrite={canWrite} onChanged={load} />
                  </>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
      )}

      {/* 목록(표) */}
      {viewMode === 'table' && (
        <>
        {canDelete && selected.size > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#fbecec', border: '1px solid #e6b8b8', borderRadius: 6, padding: '6px 10px', marginBottom: 8 }}>
            <b style={{ fontSize: 'var(--fs-2)', color: 'var(--bad)' }}>✔ {selected.size}개 거래처 선택됨</b>
            <button className="btn-sm btn-sm-del" onClick={bulkDeleteSelected}>🗑 선택 일괄삭제</button>
            <button className="btn-sm" onClick={() => setSelected(new Set())}>선택 해제</button>
          </div>
        )}
        {/* 세로·가로 스크롤 영역 — 헤더(제목·필터) 고정(sticky) 상태로 본문만 스크롤 */}
        <div style={{ overflow: 'auto', maxHeight: '68vh', border: '1px solid var(--rule-2)', borderRadius: 6 }}>
          <table style={{ tableLayout: 'fixed', width: tableW, borderCollapse: 'separate', borderSpacing: 0, fontSize: 'var(--fs-1)' }}>
            <colgroup>
              {canDelete && <col style={{ width: 26 }} />}
              {shownCols.map((col) => <col key={col.key} style={{ width: widthOf(col.key, col.w) }} />)}
              {canWrite && <col style={{ width: 100 }} />}
            </colgroup>
            <thead>
              <tr>
                {canDelete && (() => { const ids = [...new Set(sortedRows.map((r) => r.e.id))]; const all = ids.length > 0 && ids.every((id) => selected.has(id)); return (
                  <th style={{ ...thc, height: 26, position: 'sticky', top: 0, zIndex: 3, background: '#f4efe4' }}><input type="checkbox" checked={all} onChange={() => setSelected(all ? new Set() : new Set(ids))} title="현재 목록 전체 선택" /></th>
                ); })()}
                {shownCols.map((col) => (
                  <th key={col.key} style={{ ...thc, ...clip, height: 26, cursor: 'pointer', userSelect: 'none', position: 'sticky', top: 0, zIndex: 2, background: '#f4efe4' }} onClick={() => toggleSort(col.key)} title="클릭: 정렬 · 우측 끝 드래그: 너비 조절">
                    {col.label}{sort?.key === col.key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ' ⇅'}
                    <ResizeHandle onMouseDown={startResize(col.key, widthOf(col.key, col.w))} onAutoFit={(px) => tv.setWidth(col.key, px)} />
                  </th>
                ))}
                {canWrite && <th style={{ ...thc, position: 'sticky', top: 0, zIndex: 2, background: '#f4efe4' }}></th>}
              </tr>
              <tr>
                {canDelete && <th style={{ padding: 2, position: 'sticky', top: 26, zIndex: 3, background: '#faf7f0' }}></th>}
                {shownCols.map((col) => (
                  <th key={col.key} style={{ padding: 2, position: 'sticky', top: 26, zIndex: 2, background: '#faf7f0' }}>
                    <ColFilter opts={col.opts} value={colF[col.key] || ''} onChange={(v) => setColF((p) => ({ ...p, [col.key]: v }))} />
                  </th>
                ))}
                {canWrite && <th style={{ padding: 2, position: 'sticky', top: 26, zIndex: 2, background: '#faf7f0' }}></th>}
              </tr>
            </thead>
            <tbody>
              {sortedRows.length === 0 && (
                <EmptyRow colSpan={shownCols.length + (canWrite ? 1 : 0) + (canDelete ? 1 : 0)}
                  text="조건에 맞는 거래처가 없습니다"
                  hint={`열 아래 칸에 넣은 값으로 걸러서 비었습니다 — 전체는 ${entities.length}곳입니다.`}
                  action={{ label: '필터 초기화', onClick: () => setColF({}) }} />
              )}
              {sortedRows.map(({ e, p }) => (
                <tr key={p ? p.id : e.id} style={{ background: selected.has(e.id) ? '#fdf3f3' : undefined }}>
                  {canDelete && <td style={{ ...tdc, textAlign: 'center', borderTop: '1px solid var(--rule-2)' }}><input type="checkbox" checked={selected.has(e.id)} onChange={() => toggleSelect(e.id)} /></td>}
                  {shownCols.map((col) => (
                    <td key={col.key} style={{ ...tdc, ...clip, fontWeight: col.key === 'name' ? 600 : 400, borderTop: '1px solid var(--rule-2)' }} title={col.val(e, p)}>
                      {col.key === 'htpw' && !hometaxPws
                        ? (p?.hasHometaxPw ? <button className="btn-sm btn-sm-blue" onClick={() => reveal('hometax', p.id, '홈텍스PW')}>🔒 보기</button> : '')
                        : col.val(e, p)}
                    </td>
                  ))}
                  {canWrite && (
                    <td style={{ ...tdc, borderTop: '1px solid var(--rule-2)' }}>
                      <span style={{ display: 'flex', gap: 3 }}>
                        <button className="btn-sm btn-sm-blue" onClick={() => openEntity(e)}>거래처</button>
                        {p && <button className="btn-sm btn-sm-blue" onClick={() => openPlace(p, e)}>사업장</button>}
                        {canCreate && <button className="btn-sm" onClick={() => setAddPlaceFor(e)} title="이 거래처에 사업장을 하나 더 추가">＋</button>}
                      </span>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </>
      )}

      {showHelp && (
        <Modal title="❓ 거래처등록 도움말" onClose={() => setShowHelp(false)}>
          <BizHelpContent />
        </Modal>
      )}
      {addPlaceFor && (
        <Modal title={`＋ 사업장 추가 — [${addPlaceFor.code}] ${addPlaceFor.name}`} onClose={() => setAddPlaceFor(null)}>
          <PlaceFields staff={staff} siblings={addPlaceFor.places} submitLabel="사업장 추가"
            onSubmit={(d) => handleAddPlace(addPlaceFor.id, d)} onCancel={() => setAddPlaceFor(null)} />
        </Modal>
      )}
      {editEntity && (
        <Modal title={`✏️ 거래처 수정 — [${editEntity.code}] ${editEntity.name}`} onClose={() => closeEntity()}>
          <EntityEditForm entity={editEntity} allEntities={entities} canWrite={canWrite}
            onChanged={load} onReveal={reveal}
            onSave={(p) => handleEditEntity(editEntity, p)} onCancel={() => closeEntity()} />
        </Modal>
      )}
      {editPlace && (
        <Modal title={`✏️ 사업장 수정 — ${editPlace.place.placeName}`} onClose={() => closePlace()}>
          <PlaceFields staff={staff} siblings={editPlace.entity.places.filter((x) => x.id !== editPlace.place.id)}
            initial={placeToDraft(editPlace.place)} submitLabel="저장"
            onSubmit={(d) => handleEditPlace(editPlace.place, d)} onCancel={() => closePlace()} />
        </Modal>
      )}
    </div>
  );
}

// 사업장 draft 검증 — 통과하면 null, 아니면 오류 메시지.
function validatePlace(d: PlaceDraft): string | null {
  if (!d.placeName.trim()) return '사업장명은 필수입니다.';
  if ((d.status === '폐업' || d.status === '이관') && !d.statusMonth) return `${d.status} 귀속월을 입력하세요.`;
  const badMail = splitEmails(d.taxEmails).filter((m) => !isEmail(m));
  if (badMail.length) return `세금계산서 메일 형식이 맞지 않습니다: ${badMail.join(', ')}`;
  return null;
}

// placeDraft → PlaceInput
function placeInput(entityId: string, d: PlaceDraft, isHq: boolean) {
  const isTax = d.nature === '매출' && d.salesTeams.includes('taxteam');
  return {
    entityId, placeName: d.placeName.trim(), branchType: d.branchType,
    unitTaxation: d.unitTaxation, filingPlaceId: d.branchType === '지점' && d.unitTaxation ? (d.filingPlaceId || null) : null,
    bizRegNo: d.noBiz ? '' : d.bizRegNo.trim(), noBiz: d.noBiz,
    address: d.address.trim(), isHeadquarters: isHq, nature: d.nature,
    salesTeams: d.nature === '매출' ? d.salesTeams : [],
    taxType: isTax ? (d.taxType || null) : null, withholding: isTax ? (d.withholding || null) : null,
    openedDate: d.openedDate || null,
    status: d.status,
    statusMonth: d.status === '정상' ? null : (d.statusMonth || null),
    transferTo: d.status === '이관' ? (d.transferTo.trim() || null) : null,
    transferContact: d.status === '이관' ? (d.transferContact.trim() || null) : null,
    transferManager: d.status === '이관' ? (d.transferManager.trim() || null) : null,
    cpa: d.cpa.trim(), hometaxId: d.hometaxId.trim(),
    hometaxPw: d.hometaxPw.trim(), note: d.note.trim(),
    taxEmails: [...new Set(splitEmails(d.taxEmails).map((m) => m.toLowerCase()))],
    staffStatus: d.staffStatus || null,
  };
}

// ── 신규 등록 폼 (귀속주체 + 본사 사업장) ─────────────────────
function RegisterForm({
  staff, onSubmit, onCancel,
}: {
  staff: StaffProfile[];
  onSubmit: (ent: { kind: BizKind; name: string; corpForm: CorpForm | ''; corpFormPosition: '앞' | '뒤'; corpRegNo: string; establishedDate: string; note: string; residentNo: string }, hq: PlaceDraft) => void;
  onCancel: () => void;
}) {
  const [kind, setKind] = useState<BizKind>('법인');
  const [name, setName] = useState('');
  const [corpForm, setCorpForm] = useState<CorpForm | ''>('주식회사');
  const [corpFormPosition, setCorpFormPosition] = useState<'앞' | '뒤'>('앞');
  const [corpRegNo, setCorpRegNo] = useState('');
  const [establishedDate, setEstablishedDate] = useState('');
  const [residentNo, setResidentNo] = useState('');
  const [note, setNote] = useState('');
  const [hq, setHq] = useState<PlaceDraft>(emptyPlace());

  function submit() {
    if (!name.trim()) return alert(kind === '법인' ? '법인명(상호)은 필수입니다.' : '성명은 필수입니다.');
    if (!hq.placeName.trim()) return alert('본사 사업장명은 필수입니다. (법인·개인 모두 최소 1개 사업장 등록)');
    const err = validatePlace(hq);
    if (err) return alert(err);
    onSubmit({ kind, name, corpForm, corpFormPosition, corpRegNo, establishedDate, note, residentNo }, hq);
  }

  return (
    <div className="card" style={{ background: '#F5F1EB', marginBottom: 10 }}>
      <div style={{ fontSize: 'var(--fs-2)', fontWeight: 700, color: 'var(--ink-2)', marginBottom: 8 }}>＋ 새 거래처 등록</div>
      {/* 구분 토글 */}
      <div style={{ display: 'flex', gap: 6, marginBottom: 10 }}>
        {(['법인', '개인'] as BizKind[]).map((k) => (
          <button key={k} onClick={() => setKind(k)} className={kind === k ? 'btn-p' : 'btn-sm'}>{k}</button>
        ))}
      </div>
      {/* 귀속주체 필드 */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 14px' }}>
        <div className="frow">
          <span className="fl">{kind === '법인' ? '상호(법인격 제외)' : '성명'}<span className="req">*</span></span>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={kind === '법인' ? '예: 오톰 (㈜는 아래 법인격에서)' : '예: 홍길동'} />
        </div>
        {kind === '법인' ? (
          <>
            <div className="frow"><span className="fl">법인격</span>
              <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <select value={corpForm} onChange={(e) => setCorpForm(e.target.value as CorpForm | '')} style={selStyle}>
                  <option value="">없음</option>{CORP_FORMS.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
                <select value={corpFormPosition} onChange={(e) => setCorpFormPosition(e.target.value as '앞' | '뒤')} style={selStyle} disabled={!corpForm}>
                  <option value="앞">앞</option><option value="뒤">뒤</option>
                </select>
                {corpForm && name && <span style={{ fontSize: 'var(--fs-1)', color: '#2a6' }}>→ {corpDisplayName(name, corpForm, corpFormPosition)}</span>}
              </span></div>
            <div className="frow"><span className="fl">법인등록번호</span>
              <input value={corpRegNo} onChange={(e) => setCorpRegNo(e.target.value)} placeholder="000000-0000000" /></div>
            <div className="frow"><span className="fl">설립일</span>
              <DateParts value={establishedDate} onChange={setEstablishedDate} /></div>
          </>
        ) : (
          <div className="frow"><span className="fl">주민등록번호 🔒</span>
            <input value={residentNo} onChange={(e) => setResidentNo(e.target.value)} placeholder="암호화 저장 (선택)" /></div>
        )}
        <div className="frow" style={{ gridColumn: '1 / -1' }}><span className="fl">비고</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="(선택)" /></div>
      </div>

      <div style={{ fontSize: 'var(--fs-1)', fontWeight: 700, color: '#345', margin: '12px 0 6px' }}>
        · 본사 사업장 (필수 — 법인·개인 모두 최소 1개 사업장을 함께 등록합니다)
      </div>
      <PlaceFieldsInline d={hq} setD={setHq} staff={staff} />

      <div style={{ marginTop: 10, display: 'flex', gap: 6 }}>
        <button className="btn-p" onClick={submit}>거래처 등록</button>
        <button className="btn-sm" onClick={onCancel}>취소</button>
      </div>
    </div>
  );
}

// ── 사업장 필드 (인라인, 등록폼용) ──────────────────────────
function PlaceFieldsInline({ d, setD, staff, siblings = [] }: { d: PlaceDraft; setD: (f: (p: PlaceDraft) => PlaceDraft) => void; staff: StaffProfile[]; siblings?: BizPlace[] }) {
  const isTax = d.nature === '매출' && d.salesTeams.includes('taxteam');
  const toggleTeam = (t: SalesTeam) =>
    setD((p) => ({ ...p, salesTeams: p.salesTeams.includes(t) ? p.salesTeams.filter((x) => x !== t) : [...p.salesTeams, t] }));
  // 실제 직원 배정과 담당직원 상태(배정예정/N/A)는 배타적 — 하나를 켜면 다른 쪽을 비운다.
  const toggleStaff = (id: string) =>
    setD((p) => ({ ...p, staffStatus: '', staffIds: p.staffIds.includes(id) ? p.staffIds.filter((x) => x !== id) : [...p.staffIds, id] }));
  const toggleStatus = (st: StaffStatus) =>
    setD((p) => (p.staffStatus === st ? { ...p, staffStatus: '' } : { ...p, staffStatus: st, staffIds: [] }));
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 14px' }}>
      <div className="frow"><span className="fl">사업장명<span className="req">*</span></span>
        <input value={d.placeName} onChange={(e) => setD((p) => ({ ...p, placeName: e.target.value }))} placeholder="예: 본점 / ○○지점" /></div>
      <div className="frow"><span className="fl">본점/지점</span>
        <select value={d.branchType} onChange={(e) => setD((p) => ({ ...p, branchType: e.target.value as '본점' | '지점' }))} style={selStyle}>
          <option value="본점">본점</option><option value="지점">지점</option>
        </select></div>
      <div className="frow"><span className="fl">사업자번호</span>
        <input value={d.bizRegNo} disabled={d.noBiz} onChange={(e) => setD((p) => ({ ...p, bizRegNo: e.target.value }))} placeholder={d.noBiz ? '사업자없음' : '000-00-00000'} /></div>
      <div className="frow"><span className="fl">사업자단위과세</span>
        <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <label style={{ fontSize: 'var(--fs-1)', display: 'flex', gap: 4, alignItems: 'center' }}>
            <input type="checkbox" checked={d.unitTaxation} onChange={(e) => setD((p) => ({ ...p, unitTaxation: e.target.checked }))} /> 적용
          </label>
          {d.unitTaxation && d.branchType === '지점' && (
            siblings.length ? (
              <select value={d.filingPlaceId} onChange={(e) => setD((p) => ({ ...p, filingPlaceId: e.target.value }))} style={selStyle}>
                <option value="">신고기준(본점) 선택</option>
                {siblings.map((s) => <option key={s.id} value={s.id}>{s.placeName}</option>)}
              </select>
            ) : <span style={{ fontSize: 'var(--fs-0)', color: '#a80' }}>신고기준(본점)은 사업장 추가/수정에서 선택</span>
          )}
        </span></div>
      <div className="frow" style={{ gridColumn: '1 / -1' }}>
        <span className="fl"> </span>
        <label style={{ fontSize: 'var(--fs-1)', display: 'flex', gap: 4, alignItems: 'center' }}>
          <input type="checkbox" checked={d.noBiz} onChange={(e) => setD((p) => ({ ...p, noBiz: e.target.checked }))} />
          사업자없음(무사업자·폐업) — 개인은 주민번호가 식별값이 됩니다
        </label>
      </div>
      <div className="frow" style={{ gridColumn: '1 / -1' }}><span className="fl">사업장주소</span>
        <input value={d.address} onChange={(e) => setD((p) => ({ ...p, address: e.target.value }))} placeholder="(선택)" /></div>
      <div className="frow"><span className="fl">성격</span>
        <select value={d.nature} onChange={(e) => setD((p) => ({ ...p, nature: e.target.value as BizNature }))} style={selStyle}>
          <option value="매출">매출거래처</option><option value="일반">일반(비매출)</option>
        </select></div>
      <div className="frow"><span className="fl">매출팀</span>
        <span style={{ display: 'flex', gap: 8 }}>
          {SALES_TEAMS.map((t) => (
            <label key={t} style={{ fontSize: 'var(--fs-1)', display: 'flex', gap: 3, alignItems: 'center', opacity: d.nature === '매출' ? 1 : 0.4 }}>
              <input type="checkbox" disabled={d.nature !== '매출'} checked={d.salesTeams.includes(t)} onChange={() => toggleTeam(t)} />{teamLabel(t)}
            </label>
          ))}
        </span></div>
      {isTax && (
        <>
          <div className="frow"><span className="fl">과세유형</span>
            <select value={d.taxType} onChange={(e) => setD((p) => ({ ...p, taxType: e.target.value as TaxType | '' }))} style={selStyle}>
              <option value="">선택</option>{TAX_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select></div>
          <div className="frow"><span className="fl">원천세</span>
            <select value={d.withholding} onChange={(e) => setD((p) => ({ ...p, withholding: e.target.value as Withholding | '' }))} style={selStyle}>
              <option value="">선택</option>{WITHHOLDINGS.map((w) => <option key={w} value={w}>{w}</option>)}
            </select></div>
        </>
      )}
      <div className="frow"><span className="fl">개업일</span>
        <DateParts value={d.openedDate} onChange={(v) => setD((p) => ({ ...p, openedDate: v }))} /></div>
      <div className="frow"><span className="fl">상태<span className="req">*</span></span>
        <select value={d.status} onChange={(e) => setD((p) => ({ ...p, status: e.target.value as PlaceStatus }))} style={selStyle}>
          {PLACE_STATUSES.map((s) => <option key={s} value={s}>{s === '정상' ? '정상(현재 거래처)' : s}</option>)}
        </select></div>
      {(d.status === '폐업' || d.status === '이관') && (
        <div className="frow"><span className="fl">{d.status}귀속월<span className="req">*</span></span>
          <DateParts mode="month" value={d.statusMonth} onChange={(v) => setD((p) => ({ ...p, statusMonth: v }))} /></div>
      )}
      {d.status === '이관' && (
        <>
          <div className="frow"><span className="fl">이관업체</span>
            <input value={d.transferTo} onChange={(e) => setD((p) => ({ ...p, transferTo: e.target.value }))} placeholder="예: ○○회계법인 / ○○세무회계" /></div>
          <div className="frow"><span className="fl">이관업체 연락처</span>
            <input value={d.transferContact} onChange={(e) => setD((p) => ({ ...p, transferContact: e.target.value }))} placeholder="전화·이메일 등" /></div>
          <div className="frow"><span className="fl">이관업체 담당자</span>
            <input value={d.transferManager} onChange={(e) => setD((p) => ({ ...p, transferManager: e.target.value }))} placeholder="담당자명" /></div>
        </>
      )}
      <div className="frow"><span className="fl">담당 CPA</span>
        <>
          <input list="biz-cpa-options" value={d.cpa} onChange={(e) => setD((p) => ({ ...p, cpa: e.target.value }))} placeholder="입력·선택 (정우철/조현규/김준성)" />
          <datalist id="biz-cpa-options">{CPA_OPTIONS.map((c) => <option key={c} value={c} />)}</datalist>
        </>
      </div>
      <div className="frow"><span className="fl">홈텍스 ID</span>
        <input value={d.hometaxId} onChange={(e) => setD((p) => ({ ...p, hometaxId: e.target.value }))} placeholder="(선택)" /></div>
      <div className="frow"><span className="fl">홈텍스 PW 🔒</span>
        <input value={d.hometaxPw} onChange={(e) => setD((p) => ({ ...p, hometaxPw: e.target.value }))} placeholder="암호화 저장 (선택)" /></div>
      <div className="frow" style={{ gridColumn: '1 / -1' }}><span className="fl">세금계산서 메일</span>
        <input value={d.taxEmails} onChange={(e) => setD((p) => ({ ...p, taxEmails: e.target.value }))}
          placeholder="전자세금계산서 받는 메일 — 여러 개면 쉼표로 (발행요청·쏭비서 결재가 이 주소를 씁니다)" /></div>
      <div className="frow" style={{ gridColumn: '1 / -1' }}><span className="fl">비고</span>
        <input value={d.note} onChange={(e) => setD((p) => ({ ...p, note: e.target.value }))} placeholder="(선택)" /></div>
      <div className="frow" style={{ gridColumn: '1 / -1' }}><span className="fl">담당직원</span>
        <span style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
          {STAFF_STATUSES.map((st) => (
            <button key={st} type="button" onClick={() => toggleStatus(st)} style={statusChip(d.staffStatus === st)}>{st}</button>
          ))}
          <span style={{ width: 1, alignSelf: 'stretch', background: '#ddd', margin: '0 3px' }} />
          {staff.map((s) => (
            <button key={s.id} type="button" disabled={!!d.staffStatus} onClick={() => toggleStaff(s.id)} style={staffChip(d.staffIds.includes(s.id))}>{s.name}</button>
          ))}
          {staff.length === 0 && <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>내부 직원 없음</span>}
        </span></div>
    </div>
  );
}

// PlaceFields as standalone modal form (사업장 추가/수정)
function PlaceFields({ staff, siblings = [], initial, submitLabel, onSubmit, onCancel }: {
  staff: StaffProfile[]; siblings?: BizPlace[]; initial?: PlaceDraft; submitLabel: string;
  onSubmit: (d: PlaceDraft) => void; onCancel: () => void;
}) {
  const [d, setD] = useState<PlaceDraft>(initial ?? emptyPlace('지점'));
  return (
    <div>
      <PlaceFieldsInline d={d} setD={setD} staff={staff} siblings={siblings} />
      <div style={{ marginTop: 10, display: 'flex', gap: 6 }}>
        <button className="btn-p" onClick={() => { const err = validatePlace(d); if (err) return alert(err); onSubmit(d); }}>{submitLabel}</button>
        <button className="btn-sm" onClick={onCancel}>취소</button>
      </div>
    </div>
  );
}

// 귀속주체 수정 폼
function EntityEditForm({ entity, allEntities, canWrite, onChanged, onReveal, onSave, onCancel }: {
  entity: BizEntityFull; allEntities: BizEntityFull[]; canWrite: boolean;
  onChanged: () => Promise<void> | void;
  onReveal: (kind: 'entity' | 'rep' | 'hometax', id: string, label: string) => void;
  onSave: (p: { name: string; corpForm: CorpForm | ''; corpFormPosition: '앞' | '뒤'; corpRegNo: string; establishedDate: string; note: string; residentNo: string }) => void;
  onCancel: () => void;
}) {
  const [name, setName] = useState(entity.name);
  const [corpForm, setCorpForm] = useState<CorpForm | ''>(entity.corpForm ?? '');
  const [corpFormPosition, setCorpFormPosition] = useState<'앞' | '뒤'>(entity.corpFormPosition ?? '앞');
  const [corpRegNo, setCorpRegNo] = useState(entity.corpRegNo);
  const [establishedDate, setEstablishedDate] = useState(entity.establishedDate ?? '');
  const [note, setNote] = useState(entity.note);
  const [residentNo, setResidentNo] = useState('');
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 14px' }}>
        <div className="frow"><span className="fl">{entity.kind === '법인' ? '상호(법인격 제외)' : '성명'}<span className="req">*</span></span>
          <input value={name} onChange={(e) => setName(e.target.value)} /></div>
        {entity.kind === '법인' ? (
          <>
            <div className="frow"><span className="fl">법인격</span>
              <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <select value={corpForm} onChange={(e) => setCorpForm(e.target.value as CorpForm | '')} style={selStyle}>
                  <option value="">없음</option>{CORP_FORMS.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
                <select value={corpFormPosition} onChange={(e) => setCorpFormPosition(e.target.value as '앞' | '뒤')} style={selStyle} disabled={!corpForm}>
                  <option value="앞">앞</option><option value="뒤">뒤</option>
                </select>
                {corpForm && name && <span style={{ fontSize: 'var(--fs-1)', color: '#2a6' }}>→ {corpDisplayName(name, corpForm, corpFormPosition)}</span>}
              </span></div>
            <div className="frow"><span className="fl">법인등록번호</span>
              <input value={corpRegNo} onChange={(e) => setCorpRegNo(e.target.value)} placeholder="000000-0000000" /></div>
            <div className="frow"><span className="fl">설립일</span>
              <DateParts value={establishedDate} onChange={setEstablishedDate} /></div>
          </>
        ) : (
          <div className="frow"><span className="fl">주민등록번호 🔒</span>
            <input value={residentNo} onChange={(e) => setResidentNo(e.target.value)} placeholder={entity.hasResidentNo ? '변경 시에만 입력(등록됨)' : '암호화 저장 (선택)'} /></div>
        )}
        <div className="frow" style={{ gridColumn: '1 / -1' }}><span className="fl">비고</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} /></div>
      </div>
      {/* 법인은 주민번호가 거래처가 아니라 대표이사에 붙는다 — 여기서 바로 등록·수정한다.
          위 <저장>과 별개로 각 줄의 <저장>이 즉시 반영된다(암호화 저장이라 폼과 같이 묶기 어렵다). */}
      {entity.kind === '법인' && (
        <RepEditor entity={entity} allEntities={allEntities} canWrite={canWrite}
          onChanged={onChanged} onReveal={onReveal} />
      )}
      <div style={{ marginTop: 10, display: 'flex', gap: 6 }}>
        <button className="btn-p" onClick={() => { if (!name.trim()) return alert('필수 항목입니다.'); onSave({ name, corpForm, corpFormPosition, corpRegNo, establishedDate, note, residentNo }); }}>저장</button>
        <button className="btn-sm" onClick={onCancel}>취소</button>
      </div>
    </div>
  );
}

// ── 대표이사 (법인) ────────────────────────────────────────
// 등록·수정·삭제를 한자리에서. 거래처 수정 모달과 박스뷰 양쪽에서 같은 걸 쓴다.
// 주민번호는 값을 다시 읽어올 수 없으므로(암호화 저장) **빈칸이면 그대로 두고**,
// 무언가 적었을 때만 덮어쓴다.
function RepEditor({ entity, allEntities, canWrite, onChanged, onReveal }: {
  entity: BizEntityFull; allEntities: BizEntityFull[]; canWrite: boolean;
  onChanged: () => Promise<void> | void;
  onReveal: (kind: 'entity' | 'rep' | 'hometax', id: string, label: string) => void;
}) {
  const [reps, setReps] = useState(entity.representatives);
  useEffect(() => setReps(entity.representatives), [entity.representatives]);   // 목록이 새로 읽히면 따라간다
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const persons = allEntities.filter((e) => e.kind === '개인');

  // 새 대표의 형태는 이미 있는 대표를 따른다(형태는 거래처 단위).
  const [nf, setNf] = useState({ repName: '', repType: (entity.representatives[0]?.repType ?? '단독') as RepType, residentNo: '', linkedEntityId: '' });
  const [ef, setEf] = useState<Record<string, { repName: string; repType: RepType; residentNo: string; linkedEntityId: string }>>({});
  // 고치는 중인 대표자가 있으면 화면을 옮길 때 먼저 묻는다.
  useUnsaved('biz-rep-edit', Object.keys(ef).length > 0, '대표자 수정');
  const draft = (r: BizRepresentative) =>
    ef[r.id] ?? { repName: r.repName, repType: r.repType, residentNo: '', linkedEntityId: r.linkedEntityId ?? '' };
  const patch = (id: string, k: string, v: string) =>
    setEf((p) => ({ ...p, [id]: { ...draft(reps.find((r) => r.id === id)!), ...p[id], [k]: v } }));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); await onChanged(); }
    catch (e) { alert('실패: ' + bizErr(e)); }
    finally { setBusy(false); }
  };

  async function add() {
    if (!nf.repName.trim()) return alert('대표이사명은 필수입니다.');
    await run(async () => {
      const id = await createBizRepresentative({
        entityId: entity.id, repName: nf.repName.trim(), repType: nf.repType,
        residentNo: nf.residentNo.trim(), linkedEntityId: nf.linkedEntityId || null,
        isPrimary: reps.length === 0,   // 첫 대표는 곧 주 대표
      });
      setReps((p) => [...p, {
        id, entityId: entity.id, repName: nf.repName.trim(), repType: nf.repType,
        hasResidentNo: !!nf.residentNo.trim(), linkedEntityId: nf.linkedEntityId || null,
        isPrimary: reps.length === 0,
      }]);
      setNf({ repName: '', repType: '단독', residentNo: '', linkedEntityId: '' });
      setAdding(false);
    });
  }
  async function save(r: BizRepresentative) {
    const d = draft(r);
    if (!d.repName.trim()) return alert('대표이사명은 필수입니다.');
    await run(async () => {
      await updateBizRepresentative(r.id, {
        repName: d.repName.trim(), repType: d.repType,
        linkedEntityId: d.linkedEntityId || null, residentNo: d.residentNo.trim(),
      });
      // 형태(단독·공동·각자)는 거래처의 속성 — 한 줄에서 바꾸면 전원에 건다. 그래야 「공동대표 + 단독」이 안 생긴다.
      if (reps.length > 1 && reps.some((x) => x.id !== r.id && x.repType !== d.repType)) await setEntityRepType(entity.id, d.repType);
      setReps((p) => p.map((x) => x.id === r.id ? {
        ...x, repName: d.repName.trim(), repType: d.repType,
        linkedEntityId: d.linkedEntityId || null,
        hasResidentNo: x.hasResidentNo || !!d.residentNo.trim(),
      } : { ...x, repType: d.repType }));
      setEf((p) => { const n = { ...p }; delete n[r.id]; return n; });
    });
  }
  // 주 대표 — 공동·각자대표 중 우리 업무 상대방. 누르는 즉시 저장된다.
  async function makePrimary(r: BizRepresentative) {
    if (r.isPrimary) return;
    await run(async () => {
      await setPrimaryRepresentative(entity.id, r.id);
      setReps((p) => p.map((x) => ({ ...x, isPrimary: x.id === r.id })));
    });
  }
  async function del(r: BizRepresentative) {
    if (!await confirmDanger({ title: '대표이사를 삭제합니다', target: r.repName })) return;
    await run(async () => {
      await deleteBizRepresentative(r.id);
      setReps((p) => p.filter((x) => x.id !== r.id));
    });
  }

  const box: React.CSSProperties = { display: 'flex', gap: 5, flexWrap: 'wrap', alignItems: 'center', marginBottom: 4 };

  return (
    <div style={{ borderTop: '1px dashed #ddd', paddingTop: 8, marginTop: 8 }}>
      <div style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)', marginBottom: 5 }}>
        대표이사 <span style={{ color: 'var(--ink-4)' }}>· 주민번호는 암호화 저장됩니다. 이미 등록된 번호는 빈칸으로 두면 그대로 유지됩니다.
          {reps.length > 1 && ' · 형태(공동·각자)는 거래처 단위라 한 줄에서 바꿔 저장하면 전원에 적용됩니다. ★주 = 우리 업무 상대방.'}</span>
      </div>

      {reps.length === 0 && !adding && (
        <div style={{ fontSize: 'var(--fs-1)', color: '#c80', marginBottom: 4 }}>등록된 대표이사가 없습니다.</div>
      )}

      {reps.map((r) => {
        const d = draft(r);
        const dirty = !!ef[r.id];
        return (
          <div key={r.id} style={box}>
            {reps.length > 1 && (
              <label title="주 대표 — 우리 업무 상대방(main role). 표·문서에 먼저 나온다."
                style={{ display: 'inline-flex', alignItems: 'center', gap: 2, fontSize: 'var(--fs-1)', color: r.isPrimary ? '#c80' : 'var(--ink-4)', cursor: canWrite ? 'pointer' : 'default' }}>
                <input type="radio" name={`primary-${entity.id}`} checked={r.isPrimary} disabled={!canWrite || busy}
                  onChange={() => void makePrimary(r)} style={{ margin: 0 }} />★주
              </label>
            )}
            <input value={d.repName} onChange={(e) => patch(r.id, 'repName', e.target.value)}
              placeholder="대표이사명" style={{ width: 110 }} disabled={!canWrite} />
            <select value={d.repType} onChange={(e) => patch(r.id, 'repType', e.target.value)}
              style={selStyle} disabled={!canWrite}>{REP_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
            <input value={d.residentNo} onChange={(e) => patch(r.id, 'residentNo', e.target.value)}
              placeholder={r.hasResidentNo ? '주민번호🔒 변경 시에만' : '주민번호🔒 (선택)'}
              style={{ width: 150 }} disabled={!canWrite} />
            <select value={d.linkedEntityId} onChange={(e) => patch(r.id, 'linkedEntityId', e.target.value)}
              style={selStyle} disabled={!canWrite}>
              <option value="">개인거래처 연결(선택)</option>
              {persons.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
            </select>
            {r.hasResidentNo && <button className="btn-sm btn-sm-blue" onClick={() => onReveal('rep', r.id, `${r.repName} 주민번호`)}>🔓 보기</button>}
            {canWrite && <button className="btn-p" disabled={busy || !dirty} onClick={() => void save(r)}>저장</button>}
            {canWrite && <button className="btn-sm btn-sm-del" disabled={busy} onClick={() => void del(r)}>삭제</button>}
          </div>
        );
      })}

      {canWrite && !adding && <button className="btn-sm" onClick={() => setAdding(true)}>＋대표이사</button>}
      {canWrite && adding && (
        <div style={{ ...box, background: '#fbf8f0', padding: 5, borderRadius: 4 }}>
          <input value={nf.repName} onChange={(e) => setNf((p) => ({ ...p, repName: e.target.value }))}
            placeholder="대표이사명" style={{ width: 110 }} />
          <select value={nf.repType} onChange={(e) => setNf((p) => ({ ...p, repType: e.target.value as RepType }))}
            style={selStyle}>{REP_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <input value={nf.residentNo} onChange={(e) => setNf((p) => ({ ...p, residentNo: e.target.value }))}
            placeholder="주민번호🔒 (선택)" style={{ width: 150 }} />
          <select value={nf.linkedEntityId} onChange={(e) => setNf((p) => ({ ...p, linkedEntityId: e.target.value }))} style={selStyle}>
            <option value="">개인거래처 연결(선택)</option>
            {persons.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
          </select>
          <button className="btn-p" disabled={busy} onClick={() => void add()}>추가</button>
          <button className="btn-sm" disabled={busy} onClick={() => { setAdding(false); setNf({ repName: '', repType: '단독', residentNo: '', linkedEntityId: '' }); }}>취소</button>
        </div>
      )}
    </div>
  );
}

// ── 공동사업자 섹션 (개인) ──────────────────────────────────
function PartnerSection({ entity, allEntities, canWrite, onChanged }: {
  entity: BizEntityFull; allEntities: BizEntityFull[]; canWrite: boolean; onChanged: () => Promise<void> | void;
}) {
  const [placeId, setPlaceId] = useState(entity.places[0]?.id ?? '');
  const [partnerId, setPartnerId] = useState('');
  const [share, setShare] = useState('');
  const persons = allEntities.filter((e) => e.kind === '개인' && e.id !== entity.id);

  async function add() {
    if (!placeId || !partnerId) return alert('사업장과 공동사업자(개인)를 선택하세요.');
    try {
      await createBizPartner(placeId, partnerId, share ? Number(share) : null);
      setPartnerId(''); setShare('');
      await onChanged();
    } catch (e) { alert('추가 실패: ' + bizErr(e)); }
  }
  async function del(id: string, who: string) {
    if (!await confirmDanger({ title: '공동사업자 연결을 삭제합니다', target: who })) return;
    try { await deleteBizPartner(id); await onChanged(); } catch (e) { alert(e instanceof Error ? e.message : String(e)); }
  }

  return (
    <div style={{ borderTop: '1px dashed #ddd', paddingTop: 6 }}>
      <div style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)', marginBottom: 3 }}>공동사업자 (개인 귀속 → 소득세 매출단위 연결)</div>
      {entity.partners.map((pt) => {
        const person = allEntities.find((e) => e.id === pt.partnerEntityId);
        const place = entity.places.find((pl) => pl.id === pt.placeId);
        return (
          <div key={pt.id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 'var(--fs-2)', marginBottom: 2 }}>
            <b>{person ? `${person.code} ${person.name}` : '(삭제된 개인)'}</b>
            <span style={{ fontSize: 'var(--fs-0)', color: '#47a' }}>🏢 {place ? place.placeName : '(사업장?)'}</span>
            {pt.sharePct != null && <span style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)' }}>지분 {pt.sharePct}%</span>}
            {canWrite && <button className="btn-sm btn-sm-del" onClick={() => void del(pt.id, person ? `${person.code} ${person.name}` : '(삭제된 개인)')}>삭제</button>}
          </div>
        );
      })}
      {canWrite && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 4 }}>
          <select value={placeId} onChange={(e) => setPlaceId(e.target.value)} style={selStyle}>
            {entity.places.map((p) => <option key={p.id} value={p.id}>{p.placeName}</option>)}
          </select>
          <select value={partnerId} onChange={(e) => setPartnerId(e.target.value)} style={selStyle}>
            <option value="">공동사업자(개인) 선택</option>
            {persons.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
          </select>
          <input placeholder="지분%" value={share} onChange={(e) => setShare(e.target.value)} style={{ width: 60 }} />
          <button className="btn-p" onClick={add}>추가</button>
        </div>
      )}
    </div>
  );
}

// ── 개인 관계 섹션 (개인 ↔ 개인: 가족·동업) ─────────────────
function RelationSection({ entity, allEntities, canWrite, onChanged }: {
  entity: BizEntityFull; allEntities: BizEntityFull[]; canWrite: boolean; onChanged: () => Promise<void> | void;
}) {
  const [toId, setToId] = useState('');
  const [type, setType] = useState<string>(RELATION_TYPES[0]);
  const [note, setNote] = useState('');
  const persons = allEntities.filter((e) => e.kind === '개인' && e.id !== entity.id);

  async function add() {
    if (!toId) return alert('관계 대상(개인)을 선택하세요.');
    try {
      await createBizRelation(entity.id, toId, type, note.trim() || undefined);
      setToId(''); setNote('');
      await onChanged();
    } catch (e) { alert('추가 실패: ' + bizErr(e)); }
  }
  async function del(id: string, what: string) {
    if (!await confirmDanger({ title: '개인 관계를 삭제합니다', target: what })) return;
    try { await deleteBizRelation(id); await onChanged(); } catch (e) { alert(e instanceof Error ? e.message : String(e)); }
  }

  return (
    <div style={{ borderTop: '1px dashed #ddd', paddingTop: 6 }}>
      <div style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)', marginBottom: 3 }}>개인 관계 (가족·동업 — 예: 이도현 → 이소미 의 부)</div>
      {entity.relations.map((r) => {
        const to = allEntities.find((e) => e.id === r.toEntityId);
        return (
          <div key={r.id} style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 'var(--fs-2)', marginBottom: 2 }}>
            <span><b>{entity.name}</b> → <b>{to ? `${to.code} ${to.name}` : '(삭제된 개인)'}</b> 의 <span style={{ color: '#a55' }}>{r.relationType}</span></span>
            {r.note && <span style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-3)' }}>({r.note})</span>}
            {canWrite && <button className="btn-sm btn-sm-del" onClick={() => void del(r.id, `${entity.name} → ${to ? to.name : '(삭제된 개인)'} 의 ${r.relationType}`)}>삭제</button>}
          </div>
        );
      })}
      {canWrite && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', marginTop: 4 }}>
          <span style={{ fontSize: 'var(--fs-1)', color: '#777' }}>이 사람은</span>
          <select value={toId} onChange={(e) => setToId(e.target.value)} style={selStyle}>
            <option value="">대상 개인 선택</option>
            {persons.map((p) => <option key={p.id} value={p.id}>{p.code} {p.name}</option>)}
          </select>
          <span style={{ fontSize: 'var(--fs-1)', color: '#777' }}>의</span>
          <select value={type} onChange={(e) => setType(e.target.value)} style={selStyle}>{RELATION_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          <input placeholder="비고(선택)" value={note} onChange={(e) => setNote(e.target.value)} style={{ width: 120 }} />
          <button className="btn-p" onClick={add}>관계 추가</button>
        </div>
      )}
    </div>
  );
}

// ── 공용 모달 ──────────────────────────────────────────────
function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose: () => void }) {
  useEscape(onClose);
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', zIndex: 100, padding: 20, overflow: 'auto' }} onClick={onClose}>
      <div className="card" style={{ maxWidth: 720, width: '100%', marginTop: 30 }} onClick={(e) => e.stopPropagation()}>
        <div className="chdr" style={{ display: 'flex', alignItems: 'center' }}>{title}
          <button className="btn-sm" style={{ marginLeft: 'auto' }} onClick={onClose}>닫기</button></div>
        {children}
      </div>
    </div>
  );
}

// ── 도움말 내용 ────────────────────────────────────────────
function BizHelpContent() {
  const h: React.CSSProperties = { fontSize: 'var(--fs-2)', fontWeight: 700, color: '#2a4d69', margin: '12px 0 5px' };
  const li: React.CSSProperties = { fontSize: 'var(--fs-2)', lineHeight: 1.7, color: 'var(--ink-2)' };
  const b: React.CSSProperties = { color: '#c8541e' };
  return (
    <div style={{ maxHeight: '68vh', overflow: 'auto', padding: '2px 4px' }}>
      <div style={{ fontSize: 'var(--fs-2)', color: 'var(--ink-2)', background: '#f5f1eb', padding: '8px 10px', borderRadius: 6 }}>
        거래처는 <b style={b}>귀속주체(법인/개인)</b> 아래 <b style={b}>사업장</b>이 매달리는 2계층 구조입니다.
        법인·개인 모두 <b style={b}>최소 1개 사업장(본사)</b>을 함께 등록해야 하며, 매출·담당자·향후 매출계약은 사업장 단위로 연결됩니다.
      </div>

      <div style={h}>1. 신규 거래처 등록 (법인)</div>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        <li style={li}><b>＋ 신규 거래처</b> → <b>법인</b> 선택</li>
        <li style={li}>법인명(필수)·법인등록번호·설립일 입력</li>
        <li style={li}><b>본사 사업장(필수)</b>: 사업장명·<b>본점/지점</b>·사업자번호. 폐업/무사업자면 <b>사업자없음</b> 체크</li>
        <li style={li}><b>사업자단위과세</b>면 체크하고, 지점이면 신고기준(본점) 사업장을 선택</li>
        <li style={li}><b>성격</b> 매출/일반 선택 → 매출이면 매출팀(감사/tax) 체크. <b style={b}>기장팀 체크 시에만</b> 과세유형·원천세 입력칸이 나타납니다</li>
        <li style={li}>개업일·담당CPA(입력하면 자동완성)·홈텍스ID/PW(🔒 암호화 저장)·담당직원 칩 선택 → <b>거래처 등록</b></li>
        <li style={li}>등록되면 코드가 자동 부여됩니다 (법인 <b>L0001</b> / 개인 <b>I0001</b>, 사업장은 <b>L0001-01</b>)</li>
      </ul>

      <div style={h}>2. 신규 거래처 등록 (개인)</div>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        <li style={li}>개인 선택 → 성명·주민등록번호(🔒 암호화) 입력</li>
        <li style={li}>무사업자면 사업장에서 <b>사업자없음</b> 체크 — 주민번호가 식별값이 됩니다</li>
        <li style={li}>공동사업자는 등록 후 행을 펼쳐 추가(지분율 입력 가능)</li>
      </ul>

      <div style={h}>3. 등록 후 관리 (행 왼쪽 ▸ 펼치기)</div>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        <li style={li}><b>담당직원</b> 칩을 눌러 배정/해제 (정남지·김민섭·김동주·송현주)</li>
        <li style={li}><b>＋사업장</b>으로 지점 추가, <b>대표이사</b>(법인)/<b>공동사업자</b>(개인) 추가</li>
        <li style={li}><b>수정</b> 버튼으로 거래처·사업장 정보 변경</li>
        <li style={li}>🔒 <b>홈텍스PW</b>는 기장 실무자(담당직원)도 열람 · <b>주민번호</b>는 회계사·팀장·최고관리자만 열람됩니다</li>
      </ul>

      <div style={h}>4. 성격 구분</div>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        <li style={li}><b>매출거래처</b>: 매출이 발생하는 곳 (감사팀 / 기장팀)</li>
        <li style={li}><b>일반(비매출)</b>: 문서발송 등 정보관리만 하는 곳도 등록 가능</li>
      </ul>

      <div style={h}>주의</div>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        <li style={li}>같은 거래처 안에서 <b>사업장명 중복 불가</b>, <b>본사는 1개</b>, 사업자번호는 전역 중복 불가</li>
        <li style={li}>거래처 삭제 시 사업장·담당자·대표이사·공동사업자가 <b>함께 삭제</b>됩니다</li>
        <li style={li}>과세유형·원천세는 <b>기장팀 계약</b>에만 필요합니다</li>
      </ul>
    </div>
  );
}

// ── 스타일 헬퍼 ────────────────────────────────────────────
const selStyle: React.CSSProperties = { padding: '4px 7px', fontSize: 'var(--fs-2)' };
const thc: React.CSSProperties = { padding: '5px 6px', textAlign: 'left', fontWeight: 700, color: 'var(--ink-2)', whiteSpace: 'nowrap' };
const tdc: React.CSSProperties = { padding: '4px 6px', whiteSpace: 'nowrap' };
const codeBadge = (k: BizKind): React.CSSProperties => ({
  fontSize: 'var(--fs-0)', fontWeight: 700, padding: '1px 6px', borderRadius: 4, color: '#fff',
  background: k === '법인' ? '#4a6fa5' : '#7a9a4a',
});
const hqBadge: React.CSSProperties = { fontSize: 9.5, fontWeight: 700, padding: '1px 5px', borderRadius: 3, background: '#c8541e', color: '#fff' };
const placeCodeBadge: React.CSSProperties = { fontSize: 9.5, fontWeight: 700, padding: '1px 5px', borderRadius: 3, background: '#eef', color: '#446', border: '1px solid #ccd' };
const branchBadge = (b: '본점' | '지점'): React.CSSProperties => ({ fontSize: 9.5, fontWeight: 700, padding: '1px 5px', borderRadius: 3, background: b === '본점' ? '#3a5' : '#68a', color: '#fff' });
const unitBadge: React.CSSProperties = { fontSize: 9.5, padding: '1px 5px', borderRadius: 3, background: '#f3e6c8', color: '#85630f' };
const teamBadge: React.CSSProperties = { fontSize: 9.5, padding: '1px 5px', borderRadius: 3, background: '#eee4d4', color: '#845' };
const natureBadge = (n: BizNature): React.CSSProperties => ({
  fontSize: 9.5, padding: '1px 5px', borderRadius: 3, color: '#fff', background: n === '매출' ? '#2a8' : '#999',
});
/** 표의 '대표' 열 — 주 대표를 앞에 두고, 여럿이면 ★ 을 붙인다. */
function repNames(reps: BizRepresentative[]): string {
  const sorted = [...reps].sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  return sorted.map((r) => (reps.length > 1 && r.isPrimary ? `★${r.repName}` : r.repName)).join(',');
}
// 상태 배지 — 폐업(회색)·이관(주황)·종료(청회색). '정상'은 배지를 표시하지 않는다.
const statusBadge = (s: PlaceStatus): React.CSSProperties => ({
  fontSize: 9.5, fontWeight: 700, padding: '1px 5px', borderRadius: 3, color: '#fff',
  background: s === '폐업' ? '#888' : s === '이관' ? '#d1791f' : s === '종료' ? '#5a6b8c' : '#2a8',
});
const staffChip = (on: boolean): React.CSSProperties => ({
  fontSize: 'var(--fs-0)', padding: '2px 7px', borderRadius: 10, cursor: 'pointer', border: '1px solid',
  borderColor: on ? '#2a7' : '#ccc', background: on ? '#e3f5ec' : '#fff', color: on ? '#175' : '#888',
});
// 담당직원 상태 칩(배정예정/N/A) — 선택 시 주황 계열, 실제 직원 칩과 구분.
const statusChip = (on: boolean): React.CSSProperties => ({
  fontSize: 'var(--fs-0)', padding: '2px 7px', borderRadius: 10, cursor: 'pointer', border: '1px solid',
  borderColor: on ? '#c88a2a' : '#ddd', background: on ? '#fbf0dc' : '#fff', color: on ? '#8a5d13' : '#999',
});
