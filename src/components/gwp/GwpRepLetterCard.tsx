// 경영자확인서(서면진술서) — 일반조서 › 최종본(사용자 2026-12-06 재설계). 외감·임의·PAPER 공통.
//   ① 기본양식 = 일반조서 표준양식 묶음의 8300A 서면진술서(기준별) · 통합감사면 8300B(K-IFRS 묶음)
//   ② 전기 확인서 = 참조 — 항목마다 비슷한 작년 문장을 찾아 기본 선택을 정하고, 작년에만 있던 회사 고유 문장을 보여 준다
//   ③ 당기 = 항목 고르기 · 회사 이름 · 계약일 · 별첨 넣기/해당없음 → 초안(언제든) / 완성본(심리 완료 뒤, 색 글씨 검정)
//   별첨 파일: 금융기관명세(조회서 메뉴로 매년 새로) · 재무제표·주석 PDF · 그 밖의 첨부 · 날인본(수령)
// 올해 고른 것은 내년의 기본값, 올해 완성본은 내년의 「작년 확인서」가 된다.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { zipSync } from 'fflate';
import DateParts from '../common/DateParts';
import type { AuditKind } from '../../lib/auditKind';
import type { AuditBasis } from '../../lib/gwpSetup';
import { reportDateOf, type ProgressRec } from '../../lib/auditProgress';
import { getProgressRec, saveProgress } from '../../lib/auditProgressApi';
import { repFileName, extOf, type RepKind } from '../../lib/repLetter';
import {
  parseStatement, buildStatement, matchPrior, priorParas, picked, defaultPick, MATCH_ON, type StBase, type PriorMatch, type AttachMode,
} from '../../lib/repStatement';
import { buildPledgeXlsx } from '../../lib/repCollateral';
import {
  bankItems, buildBankXlsx, listRepFiles, repBytes, uploadRepFile, loadBaseStatement, letterXml, statementDocx,
  getLetterStates, saveLetterState, EMPTY_LETTER, bookMisstate, dsdFacts, type RepFile, type LetterState, type StForm, type DsdFacts,
} from '../../lib/repLetterApi';
import { misEmpty, type Misstate } from '../../lib/repMisstate';
import GwpRepMinutes from './GwpRepMinutes';
import GwpRepLetterSend, { type SendFile } from './GwpRepLetterSend';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
function save(bytes: Uint8Array, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
const err = (e: unknown, d: string) => (e instanceof Error ? e.message : d);
const small = { fontSize: 'var(--fs-1)', color: 'var(--ink-3)' } as const;
type ModeKey = 'in' | 'file' | 'none';
const modeKey = (m: AttachMode | undefined): ModeKey => (m === false ? 'none' : m === 'file' ? 'file' : 'in');
const MODE_OF: Record<ModeKey, AttachMode> = { in: true, file: 'file', none: false };

/** 작년 확인서 첫 문단에서 회사 정식 이름 — 「이 확인서한은 주식회사 더그림엔터테인먼트의 2025년…」 */
function companyFromPrior(paras: string[]): string | null {
  for (const t of paras.slice(0, 8)) {
    const m = /이\s*(?:확인서한|진술서)은\s*(.+?)(?:\s*\(이하|의\s*\d{4}\s*년)/.exec(t);
    if (m) return m[1].trim();
  }
  return null;
}
/** 결산일 → 사업연도 개시일(12-31 → 같은 해 01-01, 06-30 → 전년 07-01) */
const fyStartOf = (end: string) => { const d = new Date(`${end}T00:00:00`); d.setFullYear(d.getFullYear() - 1); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const legalName = (n: string) => (/주식회사|㈜|\(주\)|유한|합자|합명|조합|펀드|사모/.test(n) ? n : `주식회사 ${n}`);

/** 일반조서 단계 한 칸 — 고른 것을 저장하지 않은 줄이면 작년 고른 것·작년 문장 닮음으로 처음 값 */
function derive(base: StBase, prev: LetterState | null, match: PriorMatch | null, company: string): LetterState {
  const picks: Record<string, boolean> = {};
  for (const it of base.items) {
    if (it.fixed) continue;
    picks[it.key] = prev?.picks[it.key] ?? (it.guide ? (match?.byItem[it.key]?.score ?? 0) >= MATCH_ON : defaultPick(it));
    for (const s of it.subs) picks[s.key] = prev?.picks[s.key] ?? false;
  }
  return {
    ...EMPTY_LETTER, picks, extras: prev?.extras ?? [], attach: prev?.attach ?? {},
    fills: { company: prev?.fills.company ?? company, currency: prev?.fills.currency ?? '한국원화' },
    questionLine: prev?.questionLine ?? false,
  };
}

export default function GwpRepLetterCard({ fy, entityId, engagementId, company, kind, basis, closing, book, canWrite, setMsg, setErr }: {
  fy: number; entityId: string; company: string; kind: AuditKind;
  /** 일반조서 건 — 올린 감사보고서 DSD(당기·전기)에서 별첨4 특수관계자를 읽는다 */ engagementId: string;
  /** 일반조서 최신 판 — 8100A 에서 미수정 왜곡표시를 읽는다 */ book: { storagePath: string; version: number } | null;
  /** 일반조서 기준 — 기본양식(8300A)을 어느 묶음에서 꺼낼지 */ basis: AuditBasis;
  /** 결산일 YYYY-MM-DD — 비면 12-31 */ closing: string | null;
  canWrite: boolean; setMsg: (s: string) => void; setErr: (s: string) => void;
}) {
  const std = basis === 'K-IFRS' ? 'K-IFRS' : '일반기업회계기준';
  const [files, setFiles] = useState<RepFile[]>([]);
  const [prog, setProg] = useState<{ rec: ProgressRec; saved: boolean } | null>(null);
  const [bankN, setBankN] = useState<number | null>(null);
  const [base, setBase] = useState<(StBase & { name: string; docx: Uint8Array; fy: number; basis: AuditBasis; form: StForm }) | null>(null);
  /** 화면에서 바꾼 양식 — 저장값보다 먼저(저장이 끝나기 전에 다시 읽어도 바뀐 양식으로) */
  const [formPick, setFormPick] = useState<StForm | null>(null);
  const [baseErr, setBaseErr] = useState<string | null>(null);
  const [prior, setPrior] = useState<{ paras: string[]; match: PriorMatch } | null>(null);
  const [st, setSt] = useState<LetterState | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [result, setResult] = useState<{ checks: string[]; count: number; what: string } | null>(null);
  const [showAllPrior, setShowAllPrior] = useState(false);
  const [mis, setMis] = useState<{ m: Misstate | null; version: number; err?: string } | null>(null);
  /** 감사보고서 DSD 에서 읽은 별첨 1·2·4 거리 */
  const [dsd, setDsd] = useState<{ v: DsdFacts | null; err?: string } | null>(null);
  const bookPath = book?.storagePath ?? null; const bookVer = book?.version ?? 0;
  const [open, setOpen] = useState(false);
  const pickRef = useRef<HTMLInputElement>(null);
  const pickFor = useRef<{ kind: RepKind; fy: number } | null>(null);

  const latest = useCallback((k: RepKind, y: number) => files.find((f) => f.kind === k && f.fy === y) ?? null, [files]);
  const priorFile = latest('letter', fy - 1);

  const load = useCallback(async () => {
    const [f, p, b, ls] = await Promise.all([listRepFiles(fy, entityId), getProgressRec(fy, entityId, kind), bankItems(fy, entityId), getLetterStates(fy, entityId)]);
    setFiles(f); setProg(p); setBankN(b.length);
    let bs: (StBase & { name: string; docx: Uint8Array; fy: number; basis: AuditBasis; form: StForm }) | null = null;
    const form: StForm = formPick ?? ls.cur?.fills.form ?? ls.prev?.fills.form ?? 'A';
    try {
      const raw = await loadBaseStatement(fy, basis, form);
      bs = { ...parseStatement(raw.xml), name: raw.name, docx: raw.docx, fy: raw.fy, basis: raw.basis, form };
      setBase(bs); setBaseErr(null);
    } catch (e) { setBaseErr(err(e, '기본양식을 읽지 못했습니다.')); }
    const pf = f.find((x) => x.kind === 'letter' && x.fy === fy - 1) ?? null;
    let pr: { paras: string[]; match: PriorMatch } | null = null;
    if (pf && bs) {
      try { const paras = priorParas(await letterXml(pf)); pr = { paras, match: matchPrior(bs.items, paras) }; } catch (e) { setErr(err(e, '작년 확인서를 읽지 못했습니다.')); }
    }
    setPrior(pr);
    if (bookPath) {
      try { setMis({ m: await bookMisstate(bookPath), version: bookVer }); } catch (e) { setMis({ m: null, version: bookVer, err: err(e, '일반조서를 읽지 못했습니다.') }); }
    } else setMis(null);
    try { setDsd({ v: await dsdFacts(engagementId, fy) }); } catch (e) { setDsd({ v: null, err: err(e, 'DSD 를 읽지 못했습니다.') }); }
    const s0 = ls.cur ?? (bs ? derive(bs, ls.prev, pr?.match ?? null, (pr && companyFromPrior(pr.paras)) || legalName(company)) : null);
    setSt(s0 ? { ...s0, fills: { ...s0.fills, form } } : null);
  }, [fy, entityId, engagementId, kind, basis, company, bookPath, bookVer, formPick, setErr]);
  useEffect(() => { void load().catch((e) => setErr(err(e, '불러오지 못했습니다.'))); }, [load, setErr]);

  const rec = prog?.rec ?? null;
  const letterDate = rec ? reportDateOf(rec) : null;
  const reviewDone = !!rec?.reviewDone;
  const fyEnd = closing ?? `${fy}-12-31`;
  const priorEnd = `${Number(fyEnd.slice(0, 4)) - 1}${fyEnd.slice(4)}`;
  const nameOf = (k: RepKind, ext: string, suffix = '') => repFileName(k, company, fy, std, ext).replace(/(\.[a-z]+)$/, `${suffix}$1`);

  async function patchProg(p: Partial<ProgressRec>) {
    if (!prog) return;
    const next = { ...prog.rec, ...p };
    setProg({ rec: next, saved: true });
    try { await saveProgress(fy, entityId, prog.saved ? p : next); } catch (e) { setProg(prog); setErr(err(e, '저장하지 못했습니다.')); }
  }
  async function patchSt(p: Partial<LetterState>) {
    if (!st) return;
    const next = { ...st, ...p };
    setSt(next);
    if (!canWrite) return;
    try { await saveLetterState(fy, entityId, next); } catch (e) { setSt(st); setErr(err(e, '저장하지 못했습니다.')); }
  }

  function askUpload(k: RepKind, y: number) { pickFor.current = { kind: k, fy: y }; pickRef.current?.click(); }
  async function onPick(f: File | undefined) {
    const to = pickFor.current;
    if (!f || !to) return;
    if (to.kind === 'letter' && !/\.docx$/i.test(f.name)) { setErr('확인서는 docx 로 올려 주세요(Word 에서 「다른 이름으로 저장 → Word 문서」).'); return; }
    setBusy(`up-${to.kind}`);
    try {
      await uploadRepFile(to.fy, entityId, to.kind, { name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), type: f.type });
      if (to.kind === 'signed') await patchProg({ repLetter: '수령완료' });
      await load();
      setMsg(`${f.name} 을 올렸습니다.${to.kind === 'signed' ? ' 경영자확인서를 수령완료로 적었습니다.' : ''}`);
    } catch (e) { setErr(err(e, '올리지 못했습니다.')); } finally { setBusy(null); }
  }

  // 미수정 왜곡표시 별첨 — 고른 적 없으면 일반조서 8100A 에 줄이 있을 때만 넣는다
  // 담보(별첨1)·견질어음(별첨2) — DSD 주석에 회사가 제공한 것이 없으면 「해당사항 없음」
  const misN = base?.attach.find((a) => /미수정/.test(a.title))?.n ?? null;
  const pledN = base?.attach.find((a) => /담보/.test(a.title))?.n ?? null;
  const billN = base?.attach.find((a) => /견질/.test(a.title))?.n ?? null;
  const minN = base?.attach.find((a) => /의사록|주주총회|이사회/.test(a.title))?.n ?? null;
  // 별첨 정비(2026-12-07) — 실무는 확인서 안 쪽보다 「경영자확인서 별첨파일_…」 를 따로 받는다.
  // 담보는 기본 따로 파일(DSD 로 담보및지급보증명세서 엑셀), 의사록은 목록을 적었을 때만 확인서 안에.
  const dv = dsd?.v ?? null;
  const attachOf = (s: LetterState) => {
    const a = { ...s.attach };
    if (misN != null && a[misN] === undefined && mis && !mis.err) a[misN] = !misEmpty(mis.m);
    if (pledN != null && a[pledN] === undefined) a[pledN] = dv?.pledges?.none ? false : 'file';
    if (billN != null && a[billN] === undefined && dv) a[billN] = dv.bills.pieces.length > 0;
    if (minN != null && a[minN] === undefined) a[minN] = s.fills.minutes?.length ? true : 'file';
    return a;
  };

  function build(final: boolean) {
    if (!base || !st) throw new Error(baseErr ?? '기본양식을 아직 읽지 못했습니다.');
    return buildStatement(base, {
      fills: { company: st.fills.company || legalName(company), firm: '인덕회계법인', fyEnd, priorEnd, letterDate, contractDate: rec?.contractDate ?? null, currency: st.fills.currency || '한국원화' },
      picks: st.picks, attach: attachOf(st), extras: st.extras, final, questionLine: st.questionLine,
      misstate: mis?.m ?? null,
      related: dv?.related ? { r: dv.related, from: dv.from, file: dv.file } : null,
      pledges: dv?.pledges ? { p: dv.pledges, from: dv.from, file: dv.file } : null,
      bills: dv ? { b: dv.bills, from: dv.from, file: dv.file } : null,
      minutes: st.fills.minutes ?? [],
    });
  }

  async function makeLetter(final: boolean) {
    setBusy(final ? 'final' : 'draft');
    try {
      if (final && !reviewDone) throw new Error('완성본은 심리 완료 뒤에 만듭니다 — 📊 감사 진행 현황에 심리완료일을 적어 주세요.');
      const r = build(final);
      const bytes = await statementDocx(base!.docx, r.xml);
      const name = nameOf('letter', 'docx', final ? '' : '_초안');
      const checks = [...r.checks];
      if (final && !latest('fs', fy)) checks.push('재무제표·주석(날인용) PDF 가 아직 없습니다 — 아래 별첨 파일에 올려 주세요.');
      if (pledgeMode === 'file' && !latest('pledge', fy) && !pledgeCanMake) checks.push('별첨1 담보는 「별도 파일 첨부」 인데 담보및지급보증명세서가 아직 없습니다 — 회사에서 받아 아래에 올리거나 당기 DSD 를 올려 주세요.');
      if (final && canWrite) {
        await uploadRepFile(fy, entityId, 'letter', { name, bytes, type: DOCX });
        await patchSt({ finalAt: new Date().toISOString() });
        setFiles(await listRepFiles(fy, entityId));
      }
      save(bytes, name, DOCX);
      setResult({ checks, count: r.count, what: final ? '완성본' : '초안' });
      setMsg(`${name} 을 내려받았습니다 — 항목 ${r.count}개.${final && canWrite ? ' 완성본으로 남겼습니다(내년의 작년 확인서).' : ''}`);
    } catch (e) { setErr(err(e, '만들지 못했습니다.')); } finally { setBusy(null); }
  }

  async function bankXlsx() {
    const rows = await bankItems(fy, entityId);
    if (!rows.length) return null;
    return buildBankXlsx(st?.fills.company || legalName(company), rows);
  }
  async function downloadBank() {
    setBusy('bank');
    try {
      const b = await bankXlsx();
      if (!b) throw new Error('📨 조회서 메뉴에 올해 조회처가 없습니다.');
      save(b, nameOf('bank', 'xlsx'), XLSX);
    } catch (e) { setErr(err(e, '만들지 못했습니다.')); } finally { setBusy(null); }
  }
  /** 별첨파일 담보및지급보증명세서 — 회사에서 받아 올린 것, 없으면 당기 DSD 로 만든다(작년 DSD 로는 만들지 않는다) */
  const pledgeMode = attachOf(st ?? EMPTY_LETTER)[pledN ?? 1];
  const pledgeCanMake = dv?.from === '당기DSD' && !!dv.pledges;
  async function pledgeFile(): Promise<SendFile | null> {
    const up = latest('pledge', fy);
    if (up) return { name: nameOf('pledge', extOf(up.fileName)), bytes: await repBytes(up), type: '' };
    if (!pledgeCanMake) return null;
    return { name: nameOf('pledge', 'xlsx'), bytes: await buildPledgeXlsx(st?.fills.company || legalName(company), fyEnd, dv!.pledges!), type: XLSX };
  }
  async function downloadPledge() {
    setBusy('pledge');
    try { const f = await pledgeFile(); if (!f) throw new Error('당기 감사보고서 DSD 가 없어 만들 수 없습니다 — 회사에서 받은 명세서를 올려 주세요.'); save(f.bytes, f.name, f.type || 'application/octet-stream'); }
    catch (e) { setErr(err(e, '만들지 못했습니다.')); } finally { setBusy(null); }
  }
  /** 미반영수정사항집계표 — 일반조서 8100A 에 미수정 왜곡표시가 없으면 이름 끝에 _NA */
  const adjNa = !!mis?.m && misEmpty(mis.m);
  async function downloadFile(f: RepFile) { try { save(await repBytes(f), f.fileName, 'application/octet-stream'); } catch (e) { setErr(err(e, '내려받지 못했습니다.')); } }

  /** 보낼·묶을 파일 — 본문(완성본 있으면 그것, 없으면 지금 초안) · 금융기관 명세 · 올려 둔 별첨 파일 */
  async function gather(): Promise<SendFile[]> {
    const got: SendFile[] = [];
    const done = latest('letter', fy);
    if (done && st?.finalAt) got.push({ name: nameOf('letter', 'docx'), bytes: await repBytes(done), type: DOCX });
    else { const r = build(false); got.push({ name: nameOf('letter', 'docx', '_초안'), bytes: await statementDocx(base!.docx, r.xml), type: DOCX }); }
    const b = await bankXlsx(); if (b) got.push({ name: nameOf('bank', 'xlsx'), bytes: b, type: XLSX });
    if (pledgeMode === 'file') { const p = await pledgeFile(); if (p) got.push(p); }
    for (const k of ['rp', 'adjNa', 'adjCo', 'fs'] as RepKind[]) {
      const f = latest(k, fy);
      if (f) got.push({ name: repFileName(k, company, fy, std, extOf(f.fileName), k === 'adjNa' && adjNa), bytes: await repBytes(f), type: '' });
    }
    return got;
  }
  async function downloadAll() {
    setBusy('zip');
    try {
      const got = await gather();
      const folder = `경영자확인서_${company.replace(/[\\/:*?"<>|]/g, '')}_FY${String(fy % 100).padStart(2, '0')}${st?.finalAt ? '' : '_초안'}`;
      save(zipSync(Object.fromEntries(got.map((g) => [`${folder}/${g.name}`, g.bytes])), { level: 6 }), `${folder}.zip`, 'application/zip');
      setMsg(`묶음 ${got.length}개를 내려받았습니다.${st?.finalAt ? '' : ' (완성본 전이라 본문은 초안)'}`);
    } catch (e) { setErr(err(e, '내려받지 못했습니다.')); } finally { setBusy(null); }
  }

  const choosable = useMemo(() => (base ? base.items.filter((i) => !i.fixed) : []), [base]);
  const fixedN = base ? base.items.length - choosable.length : 0;
  const pickedN = base && st ? base.items.filter((i) => picked(st.picks, i)).length + st.extras.length : 0;
  const ownPrior = prior?.match.onlyPrior.filter((x) => x.own || /새로이\s*적용|회계변경|피투자|종속|휴면|합병/.test(x.text)) ?? [];
  const restPrior = prior?.match.onlyPrior.filter((x) => !ownPrior.includes(x)) ?? [];
  const status = st?.finalAt ? `완성본 ${st.finalAt.slice(0, 10)}` : '초안';
  const cell = { padding: '4px 8px', verticalAlign: 'top' as const };
  const toggleExtra = (t: string, on: boolean) => st && void patchSt({ extras: on ? [...st.extras, t] : st.extras.filter((x) => x !== t) });

  return (
    <div className="card">
      <div className="chdr">✉️ 경영자확인서(서면진술서)
        <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>기본양식 + 작년 확인서 참조 → 올해 확인서 · 외감·임의·PAPER 공통</span>
        <span style={{ marginLeft: 'auto', padding: '1px 10px', borderRadius: 999, fontSize: 'var(--fs-0)', fontWeight: 700, background: st?.finalAt ? 'var(--good-bg)' : 'var(--surface-2)', color: st?.finalAt ? 'var(--good)' : 'var(--ink-2)' }}>{status}</span>
      </div>
      <input ref={pickRef} type="file" style={{ display: 'none' }} onChange={(e) => { void onPick(e.target.files?.[0]); e.target.value = ''; }} />

      {/* ① ② 출처 */}
      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 12px', fontSize: 'var(--fs-2)', marginBottom: 8 }}>
        <span style={small}>① 기본양식</span>
        <span style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
          <select value={base?.form ?? formPick ?? 'A'} disabled={!st} title="통합감사(내부회계관리제도 감사 함께)면 8300B — 보라색 내부회계관리제도 문구가 더해집니다"
            onChange={(e) => { const v = e.target.value as StForm; setFormPick(v); if (st) void patchSt({ fills: { ...st.fills, form: v } }); }}>
            <option value="A">8300A 일반</option>
            <option value="B">8300B 통합감사</option>
          </select>
          {base ? <>{base.name} <span style={small}>· FY{base.fy} {base.basis} 표준양식 묶음 · 항목 {base.items.length}개{base.form === 'B' && basis !== 'K-IFRS' ? ' · 8300B 는 K-IFRS 묶음에만 있어 그것을 씁니다' : ''}</span></> : baseErr ? <span style={{ color: 'var(--bad)' }}>{baseErr}</span> : '읽는 중…'}
        </span>
        <span style={small}>② 작년 확인서</span>
        <span>
          {priorFile ? <button type="button" onClick={() => void downloadFile(priorFile)} style={{ background: 'none', border: 0, padding: 0, color: 'var(--accent, #1b64be)', textDecoration: 'underline', cursor: 'pointer' }}>{priorFile.fileName}</button>
            : <span style={{ color: 'var(--ink-3)' }}>없음 — 신규 회사는 기본양식만으로, 아니면 작년(FY{fy - 1}) 확인서 docx 를 올려 주세요</span>}
          {canWrite && <button type="button" className="btn-sm" disabled={!!busy} onClick={() => askUpload('letter', fy - 1)} style={{ marginLeft: 6 }}>{priorFile ? '바꾸기' : '작년 것 올리기'}</button>}
          {prior && <span style={{ ...small, marginLeft: 8 }}>문장 {prior.paras.length}개 맞대 봄</span>}
        </span>
      </div>

      {/* 값 */}
      {st && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 16px', alignItems: 'center', fontSize: 'var(--fs-2)', marginBottom: 8 }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>회사 이름
            <TextOnBlur value={st.fills.company ?? ''} ro={!canWrite} width={220} onSave={(v) => void patchSt({ fills: { ...st.fills, company: v } })} />
          </label>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>감사계약일
            {canWrite && prog ? <DateParts value={rec?.contractDate ?? ''} onChange={(v) => { if (v && v !== rec?.contractDate) void patchProg({ contractDate: v }); }} style={{ fontSize: 'var(--fs-1)' }} /> : <b>{rec?.contractDate ?? '—'}</b>}
            {canWrite && rec?.contractDate && <button type="button" className="btn-sm" onClick={() => void patchProg({ contractDate: null })} style={{ padding: '0 5px', fontSize: 'var(--fs-0)' }}>×</button>}
          </span>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>기능통화
            <TextOnBlur value={st.fills.currency ?? '한국원화'} ro={!canWrite} width={90} onSave={(v) => void patchSt({ fills: { ...st.fills, currency: v } })} />
          </label>
          <span>서면진술 일자 <b>{letterDate ?? '—'}</b> <span style={small}>= 감사보고서일(심리완료일){letterDate ? '' : ' · 비면 빈칸'}</span></span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>발송
            <select value={rec?.repLetter ?? ''} disabled={!canWrite || !prog} onChange={(e) => void patchProg({ repLetter: (e.target.value || null) as ProgressRec['repLetter'] })} style={{ width: 'auto', fontSize: 'var(--fs-1)' }}>
              <option value="">전</option><option value="발송">발송</option><option value="수령완료">수령완료</option>
            </select>
          </span>
        </div>
      )}

      {/* ③ 항목 고르기 */}
      {base && st && (
        <div style={{ border: '1px solid var(--line)', borderRadius: 6, marginBottom: 8 }}>
          <button type="button" onClick={() => setOpen((v) => !v)} style={{ width: '100%', textAlign: 'left', background: 'var(--surface-2)', border: 0, padding: '6px 10px', cursor: 'pointer', fontSize: 'var(--fs-2)' }}>
            {open ? '▾' : '▸'} <b>③ 항목 고르기</b> — 넣는 항목 {pickedN}개(1~{fixedN}번은 늘) · 작년에만 있던 문장 {ownPrior.length}개{st.extras.length ? ` · 덧붙임 ${st.extras.length}` : ''}
          </button>
          {open && (
            <div style={{ padding: 8 }}>
              <div style={{ ...small, marginBottom: 4 }}>검정 글씨 1~{fixedN}번은 늘 들어갑니다. 파란 항목은 회사에 맞지 않으면 빼고, 「(…경우 기재)」 조건부 항목은 해당할 때만 넣습니다. 「작년」 칸은 작년 확인서에서 가장 비슷한 문장입니다(마우스를 올리면 문장).</div>
              <div className="tbl-wide" style={{ maxHeight: 380, overflow: 'auto' }}>
                <table className="tbl">
                  <thead><tr style={{ background: 'var(--surface-2)' }}><th style={{ width: 36 }}></th><th style={{ width: 34 }}>번호</th><th>항목</th><th style={{ width: 90 }}>작년</th></tr></thead>
                  <tbody>
                    {choosable.flatMap((it) => {
                      const m = prior?.match.byItem[it.key];
                      const on = picked(st.picks, it);
                      const row = (
                        <tr key={it.key} style={{ opacity: on ? 1 : 0.55 }}>
                          <td style={cell}><input type="checkbox" checked={on} onChange={(e) => void patchSt({ picks: { ...st.picks, [it.key]: e.target.checked } })} /></td>
                          <td style={{ ...cell, textAlign: 'center', color: 'var(--ink-3)' }}>{it.no}</td>
                          <td style={cell}>
                            {it.guide && <div style={{ fontSize: 'var(--fs-0)', color: it.sky ? '#0891b2' : '#1d4ed8' }}>{it.guide.slice(0, 90)}{it.guide.length > 90 ? '…' : ''}</div>}
                            <span style={{ fontSize: 'var(--fs-1)' }}>{it.title}…</span>
                          </td>
                          <td style={{ ...cell, fontSize: 'var(--fs-0)' }} title={m?.text}>{!prior ? '' : m && m.score >= MATCH_ON ? <span style={{ color: 'var(--good)' }}>있음 {m.score.toFixed(2)}</span> : <span style={{ color: 'var(--ink-4)' }}>없음</span>}</td>
                        </tr>
                      );
                      const subs = on ? it.subs.map((s) => (
                        <tr key={s.key} style={{ opacity: st.picks[s.key] ? 1 : 0.55 }}>
                          <td style={cell}><input type="checkbox" checked={!!st.picks[s.key]} onChange={(e) => void patchSt({ picks: { ...st.picks, [s.key]: e.target.checked } })} /></td>
                          <td style={cell}></td>
                          <td style={{ ...cell, paddingLeft: 22 }}><div style={{ fontSize: 'var(--fs-0)', color: '#1d4ed8' }}>{s.guide}</div><span style={{ fontSize: 'var(--fs-1)' }}>{s.title}…</span></td>
                          <td style={cell}></td>
                        </tr>
                      )) : [];
                      return [row, ...subs];
                    })}
                  </tbody>
                </table>
              </div>
              <label style={{ display: 'inline-flex', gap: 6, alignItems: 'center', fontSize: 'var(--fs-1)', marginTop: 6 }}>
                <input type="checkbox" checked={st.questionLine} onChange={(e) => void patchSt({ questionLine: e.target.checked })} /> 머리말에 「또한 우리는 적절한 정보입수 목적에 필요하다고 판단한 경우 … 질문을 수행하였습니다」 넣기
              </label>

              {prior && (
                <div style={{ marginTop: 10 }}>
                  <div style={{ fontSize: 'var(--fs-2)', fontWeight: 700 }}>작년에만 있던 문장 <span style={{ ...small, fontWeight: 400 }}>— 기본양식 어느 항목과도 닮지 않은 작년 문장. 체크하면 「기타」 끝에 번호를 이어 덧붙입니다(덧붙인 뒤 Word 에서 다듬기).</span></div>
                  {[...ownPrior, ...(showAllPrior ? restPrior : [])].map((x) => (
                    <label key={x.text} style={{ display: 'flex', gap: 6, alignItems: 'flex-start', fontSize: 'var(--fs-1)', padding: '3px 0', color: ownPrior.includes(x) ? undefined : 'var(--ink-3)' }}>
                      <input type="checkbox" checked={st.extras.includes(x.text)} onChange={(e) => toggleExtra(x.text, e.target.checked)} style={{ marginTop: 3 }} />
                      <span>{ownPrior.includes(x) && <b style={{ color: '#b45309' }}>회사 고유로 보임 · </b>}{x.text}</span>
                    </label>
                  ))}
                  {!ownPrior.length && <div style={small}>회사 고유로 보이는 문장은 없습니다.</div>}
                  {restPrior.length > 0 && <button type="button" className="btn-sm" onClick={() => setShowAllPrior((v) => !v)} style={{ marginTop: 4 }}>{showAllPrior ? '접기' : `작년 양식 문구 ${restPrior.length}개 더 보기`}</button>}
                  {st.extras.filter((t) => !prior.match.onlyPrior.some((x) => x.text === t)).map((t) => (
                    <label key={t} style={{ display: 'flex', gap: 6, fontSize: 'var(--fs-1)' }}><input type="checkbox" checked onChange={() => toggleExtra(t, false)} /> {t}</label>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 별첨 */}
      {base && st && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', alignItems: 'center', fontSize: 'var(--fs-1)', marginBottom: 8 }}>
          <b style={{ fontSize: 'var(--fs-2)' }}>본문 별첨</b>
          {base.attach.map((a) => (
            <label key={a.n} style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }} title={a.title}>
              {a.n}. {a.title.replace(/명세서|내역서|목록.*$/, '').slice(0, 14)}
              <select value={modeKey(attachOf(st)[a.n])} disabled={!canWrite} onChange={(e) => void patchSt({ attach: { ...st.attach, [a.n]: MODE_OF[e.target.value as ModeKey] } })}
                style={{ width: 'auto', fontSize: 'var(--fs-1)', color: attachOf(st)[a.n] === false ? 'var(--ink-4)' : undefined }}>
                <option value="in">확인서 안에</option><option value="file">따로 파일</option><option value="none">해당없음</option>
              </select>
            </label>
          ))}
          <span style={small}>따로 파일 = 그 쪽을 빼고 목록에 「별도 파일 첨부」(아래 별첨파일로) · 해당없음 = 쪽을 빼고 「해당사항 없음」.</span>
          <span style={{ ...small, flexBasis: '100%' }}>
            {misN != null && (!bookPath ? `별첨${misN} 미수정 왜곡표시: 일반조서 판이 없어 표를 빈칸으로 둡니다.`
              : !mis ? '일반조서 읽는 중…'
                : mis.err ? `별첨${misN} 미수정 왜곡표시: ${mis.err}`
                  : !mis.m ? `별첨${misN} 미수정 왜곡표시: 일반조서 v${mis.version} 에 8100A 왜곡표시 집계표가 없어 표를 빈칸으로 둡니다.`
                    : `별첨${misN} 미수정 왜곡표시 ← 일반조서 v${mis.version} ${mis.m.sheet}: 재무제표 ${mis.m.bs.length}건 · 주석 ${mis.m.notes.length}건${misEmpty(mis.m) ? ' — 없으므로 기본은 「해당사항 없음」' : ' 을 표에 넣습니다'}${mis.m.samples.length ? ` (한공회 예시 줄 ${mis.m.samples.length}개는 뺌)` : ''}.`)}
          </span>
          <span style={{ ...small, flexBasis: '100%' }}>
            {!dsd ? 'DSD 읽는 중…'
              : dsd.err ? `별첨 1·2·4: ${dsd.err}`
                : !dv ? '별첨 1·2·4: 일반조서에 감사보고서 DSD(전기·당기)를 올리지 않아 Word 에서 채웁니다.'
                  : <>
                    {`별첨1 담보·채무보증 ← ${dv.from === '당기DSD' ? '당기' : '작년(전기)'} DSD `}
                    {!dv.pledges ? '— 담보·우발 주석이 없어 Word 에서 채웁니다.'
                      : dv.pledges.none ? `— 회사가 제공한 담보·보증이 없어(${dv.pledges.notes.join('·') || '제공받은 것만 있음'}) 기본은 「해당사항 없음」.`
                        : dv.from === '당기DSD' ? `「${dv.pledges.notes.join('」·「')}」 의 문단·표 ${dv.pledges.pieces.length}개 — ${attachOf(st)[pledN ?? 1] === 'file' ? '「담보및지급보증명세서」 엑셀로 따로 만듭니다.' : '확인서 안 표 자리에 옮깁니다.'}`
                          : `「${dv.pledges.notes.join('」·「')}」 에 있지만 작년 금액이라 쓰지 않습니다 — 회사에서 받은 명세서를 아래에 올리거나 당기 DSD 를 올리면 만듭니다.`}
                    <br />
                    {`별첨2 견질어음·수표 ← ${dv.bills.pieces.length ? `「${dv.bills.notes.join('」·「')}」${dv.from === '당기DSD' ? ' 를 옮깁니다.' : ' — 작년 것이라 당기 DSD 를 올리면 채웁니다.'}` : 'DSD 주석에 견질 언급이 없어 기본은 「해당사항 없음」.'}`}
                    <br />
                    {!dv.related ? '별첨4 특수관계자: DSD 에 특수관계자 주석이 없어 Word 에서 채웁니다.'
                      : dv.from === '당기DSD' ? `별첨4 특수관계자 ← 당기 DSD 「${dv.related.note}」: 목록 ${dv.related.list.rows.length}곳 · 거래 명세 표 ${dv.related.trade.filter((t) => t.kind === 't').length}개.`
                        : `별첨4 특수관계자 ← 작년(전기) DSD 「${dv.related.note}」: 목록 ${dv.related.list.rows.length}곳만 — 거래 명세서는 일반조서 3차에 당기 감사보고서 DSD 를 올리면 채웁니다.`}
                  </>}
            <br />별첨5 의사록 ← 아래 「별첨5 의사록 목록」{st.fills.minutes?.length ? ` ${st.fills.minutes.length}건` : '(비어 있음 — 기본은 「별도 파일 첨부」)'}.
          </span>
        </div>
      )}

      {base && st && (
        <GwpRepMinutes rows={st.fills.minutes ?? []} ro={!canWrite} fyStart={fyStartOf(fyEnd)} letterDate={letterDate}
          onSave={(rows) => void patchSt({ fills: { ...st.fills, minutes: rows } })} />
      )}

      {/* 따로 붙이는 파일 */}
      <div className="tbl-wide">
        <table className="tbl">
          <thead><tr style={{ background: 'var(--surface-2)' }}><th style={{ width: 190 }}>따로 붙이는 파일</th><th>올해(FY{fy})</th><th style={{ width: 230 }}>작년</th><th style={{ width: 200 }}></th></tr></thead>
          <tbody>
            <tr>
              <td style={cell}><b>거래 금융기관 명세</b></td>
              <td style={cell}>{bankN ? <span>📨 조회서 메뉴 {bankN}곳으로 만듭니다(매년 새로)</span> : <span style={{ color: 'var(--ink-3)' }}>조회서 메뉴에 올해 조회처가 없습니다</span>}</td>
              <td style={cell}>{latest('bank', fy - 1) ? <span style={small}>{latest('bank', fy - 1)!.fileName}</span> : <span style={small}>—</span>}</td>
              <td style={cell}>{!!bankN && <button type="button" className="btn-sm" disabled={!!busy} onClick={() => void downloadBank()}>만들어 받기</button>}</td>
            </tr>
            <tr>
              <td style={cell}><b>담보 및 지급보증 명세</b><div style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-4)' }}>별첨1 · 회사에서 받은 것을 올리면 그것으로</div></td>
              <td style={cell}>{latest('pledge', fy)
                ? <button type="button" onClick={() => void downloadFile(latest('pledge', fy)!)} style={{ background: 'none', border: 0, padding: 0, color: 'var(--good)', cursor: 'pointer', textAlign: 'left' }}>✓ {latest('pledge', fy)!.fileName}</button>
                : pledgeMode === false ? <span style={{ color: 'var(--ink-4)' }}>해당없음</span>
                  : pledgeCanMake ? <span>당기 DSD {dv!.pledges!.none ? '— 「해당사항 없음」 한 장' : `「${dv!.pledges!.notes.join('」·「')}」`}으로 만듭니다{pledgeMode !== 'file' && <span style={small}> (지금은 확인서 안에 — 묶음에는 안 넣음)</span>}</span>
                    : <span style={{ color: 'var(--ink-4)' }}>없음 — 당기 DSD 가 없어 만들 수 없습니다</span>}</td>
              <td style={cell}>{latest('pledge', fy - 1) ? <button type="button" onClick={() => void downloadFile(latest('pledge', fy - 1)!)} style={{ background: 'none', border: 0, padding: 0, color: 'var(--accent, #1b64be)', textDecoration: 'underline', cursor: 'pointer', fontSize: 'var(--fs-1)', textAlign: 'left' }}>{latest('pledge', fy - 1)!.fileName}</button> : <span style={small}>—</span>}</td>
              <td style={cell}>
                {(pledgeCanMake || latest('pledge', fy)) && <button type="button" className="btn-sm" disabled={!!busy} onClick={() => void downloadPledge()}>{busy === 'pledge' ? '…' : latest('pledge', fy) ? '받기' : '만들어 받기'}</button>}{' '}
                {canWrite && <button type="button" className="btn-sm" disabled={!!busy} onClick={() => askUpload('pledge', fy)}>{busy === 'up-pledge' ? '…' : latest('pledge', fy) ? '다시 올리기' : '올리기'}</button>}
              </td>
            </tr>
            {([['rp', '특수관계자 명세', '회사에서 받은 엑셀'], ['adjNa', '미반영 수정사항 집계표', adjNa ? '미수정 왜곡표시 없음 — 이름 끝에 _NA' : '미수정 왜곡표시(일반조서 8100A)'], ['adjCo', '회사제시 수정사항 집계표', '회사가 반영한 수정사항'], ['fs', '재무제표&주석(날인용)', '심리 완료 뒤 최종본 PDF'], ['signed', '날인본(수령)', '올리면 수령완료']] as [RepKind, string, string][]).map(([k, label, hint]) => {
              const cur = latest(k, fy); const prev = latest(k, fy - 1) ?? (k === 'adjNa' || k === 'adjCo' ? latest('adj', fy - 1) : null);
              return (
                <tr key={k}>
                  <td style={cell}><b>{label}</b><div style={{ fontSize: 'var(--fs-0)', color: 'var(--ink-4)' }}>{hint}</div></td>
                  <td style={cell}>{cur ? <button type="button" onClick={() => void downloadFile(cur)} style={{ background: 'none', border: 0, padding: 0, color: 'var(--good)', cursor: 'pointer', textAlign: 'left' }}>✓ {cur.fileName}</button> : <span style={{ color: 'var(--ink-4)' }}>없음</span>}</td>
                  <td style={cell}>{prev ? <button type="button" onClick={() => void downloadFile(prev)} style={{ background: 'none', border: 0, padding: 0, color: 'var(--accent, #1b64be)', textDecoration: 'underline', cursor: 'pointer', fontSize: 'var(--fs-1)', textAlign: 'left' }}>{prev.fileName}</button> : <span style={small}>—</span>}</td>
                  <td style={cell}>{canWrite && <button type="button" className="btn-sm" disabled={!!busy} onClick={() => askUpload(k, fy)}>{busy === `up-${k}` ? '…' : cur ? '다시 올리기' : '올리기'}</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* 만들기 */}
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 10 }}>
        <button type="button" className="btn-sm" disabled={!!busy || !base} onClick={() => void makeLetter(false)}>{busy === 'draft' ? '…' : '📝 초안 받기'}</button>
        <button type="button" className="btn" disabled={!!busy || !base || !reviewDone} onClick={() => void makeLetter(true)}
          title={reviewDone ? '서면진술 일자를 넣고 색 글씨를 검정으로 — 올해 완성본으로 남깁니다' : '심리 완료 뒤에 만듭니다(최종 재무제표·주석이 그때 나옵니다)'}>
          {busy === 'final' ? '…' : '✅ 완성본 만들기'}
        </button>
        <button type="button" className="btn-sm" disabled={!!busy || !base} onClick={() => void downloadAll()}>{busy === 'zip' ? '묶는 중…' : '📦 묶음 ZIP'}</button>
        <span style={small}>{reviewDone ? `심리완료 ${rec?.reviewDone} — 완성본을 만들 수 있습니다.` : '완성본은 심리 완료 뒤(📊 감사 진행 현황의 심리완료일). 그 전에는 초안으로 회사와 문구를 맞춥니다.'}</span>
      </div>

      {base && st && (
        <GwpRepLetterSend fy={fy} entityId={entityId} company={company} final={!!(st.finalAt && latest('letter', fy))} canWrite={canWrite}
          gather={gather} onSent={async () => { if (rec && !rec.repLetter) await patchProg({ repLetter: '발송' }); }} setMsg={setMsg} setErr={setErr} />
      )}

      {result && (
        <div style={{ marginTop: 10, padding: '8px 10px', borderRadius: 6, background: 'var(--surface-2)', fontSize: 'var(--fs-1)', lineHeight: 1.7 }}>
          <b>{result.what}</b> — 항목 {result.count}개.
          {result.checks.length > 0 ? (
            <div style={{ color: 'var(--warn, #b45309)' }}><b>Word 에서 채울 곳</b>
              <ul style={{ margin: '2px 0 0 18px', padding: 0 }}>{result.checks.map((c, i) => <li key={i}>{c}</li>)}</ul>
            </div>
          ) : ' 채울 곳 없음.'}
        </div>
      )}
    </div>
  );
}

/** 글자 칸 — 칠 때는 화면만, 떠날 때 저장(입력 칸 초점 문제 v3.107.1 교훈: 저장이 다시 그리기를 부르지 않게) */
function TextOnBlur({ value, onSave, ro, width }: { value: string; onSave: (v: string) => void; ro: boolean; width: number }) {
  const [v, setV] = useState(value);
  useEffect(() => { setV(value); }, [value]);
  if (ro) return <b>{value || '—'}</b>;
  return <input value={v} onChange={(e) => setV(e.target.value)} onBlur={() => { if (v.trim() !== value) onSave(v.trim()); }} style={{ width, fontSize: 'var(--fs-1)' }} />;
}
