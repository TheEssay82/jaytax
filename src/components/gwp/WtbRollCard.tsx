// 정산표 이월 — 작년 확정 정산표 + 회사 제시 재무제표 → 올해 중간감사 정산표.
// 기말 갱신(mode='기말', 2026-10-05) — 중간 정산표(주석 시트가 붙은 것도) + 기말 회사 재무제표 → 회사제시 열만 바꾼 기말 정산표(refreshWtb).
//
// 사용자 2026-10-03: 이월 순서 16단계(wtbRoll.ts)를 버튼으로. 새 계정은 2120A 처럼 「이 줄에 더하기」 또는 「과목 끝에 새 줄」.
// 사용자 2026-10-05(아비즈): ERP 재무제표는 형식이 다르다 · 제조원가명세서가 3종 · **파일을 여러 개** 올릴 수 있어야 한다.
//   → 파일을 여러 개 받아 시트마다 종류(시산표·재무상태표·손익계산서·제조원가명세서)를 알아보고(고칠 수 있음),
//     정산표의 제조원가 표(WMS-CSI·WMS-sys·WMS-디텍 …)마다 회사 자료 시트를 짝짓는다.
// 파일 이름 「WTB_개별|별도|연결_회사명_FY26_중간|기말_261003」 — 개별 = 일반기업 비연결, 별도 = K-IFRS 비연결, 연결 = 연결.
// 만든 파일은 내려받고 자료함(이월정산표)에도 남긴다. 작년 확정 정산표는 작년 작업 건 자료함에 있으면 그것을 쓴다.
import { useEffect, useMemo, useState } from 'react';
import type { Engagement } from '../../lib/dsdApi';
import { findEngagement } from '../../lib/dsdApi';
import { readWorkbook, type SheetData } from '../../lib/xlsxRead';
import { unzip, zip, sheetEntries } from '../../lib/xlsxTransplant';
import { unshareFormulas } from '../../lib/xlsxCols';
import { CoachBubble, CoachSpot, useCoach } from '../common/CoachBubble';
import { rollWtb, refreshWtb, readLayout, reportKeyGaps, tbFromSheet, fsFromSheet, suggestMcPairs, wtbOutline, wtbA500People, pairKey, type TbLine, type WtbPlace, type WtbRollReport, type WtbRow, type TableKind } from '../../lib/wtbRoll';
import { listFiles, latestFile, uploadFile, type EngFile } from '../../lib/gwpStageApi';
import { fileBytes, downloadFile } from '../../lib/gwpApi';
import { wtbChecks, type WtbCheckResult } from '../../lib/wtbCheck';
import { listWtbMaps, saveWtbMaps, deleteWtbMap, mapsToPlaces, type WtbMap, type WtbMapInput } from '../../lib/wtbMapApi';
import { safeName, download } from '../dsd/dsdUi';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
type Src = { name: string; bytes: Uint8Array; from: string };
type Choice = { to: 'row'; label: string; row: number; fsli?: string } | { to: 'new'; fsli: string } | { to: 'skip' };
type SrcKind = 'TB' | 'BS' | 'PL' | 'MC' | 'skip';
const KIND_LABEL: Record<SrcKind, string> = { TB: '합계잔액시산표', BS: '재무상태표', PL: '손익계산서', MC: '제조원가명세서', skip: '쓰지 않음' };
type SrcSheet = { key: string; file: string; sheet: SheetData; kind: SrcKind };

/** 「WTB_개별_제이스튜디오_FY26_중간_261003」 */
export function wtbFileName(eng: Engagement, phase: '중간' | '기말', today = new Date()): string {
  const kind = eng.scope === '연결' ? '연결' : eng.basis === 'K-IFRS' ? '별도' : '개별';
  const ymd = `${String(today.getFullYear()).slice(2)}${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}`;
  return `WTB_${kind}_${safeName(eng.entityName)}_FY${String(eng.fy).slice(2)}_${phase}_${ymd}.xlsx`;
}

/** 「제 11기 2026년 08월 31일 현재」·「제 15기 당기: 2026년 08월 31일」·「… ~ 2026년 08월 31일」 → 2026-08-31 */
function dateOf(sh: SheetData): string | null {
  for (const v of [...sh.cells.values()].slice(0, 80)) {
    // 「2026년 6월 30일 현재」 또는 「제 2(당)기[2026/01/01 ~ 2026/06/30]」(인코어 — 빗금·점·붙임표 날짜) — 마지막 날짜가 기준일.
    const all = [...(v.text ?? '').matchAll(/(\d{4})\s*(?:년\s*|[./-])(\d{1,2})\s*(?:월\s*|[./-])(\d{1,2})\s*일?/g)];
    if (all.length && /현재|까지|당기|~/.test(v.text ?? '')) { const m = all[all.length - 1]; return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`; }
  }
  return null;
}
// 제목 칸만 본다 — 긴 문장(에스씨티 「감사보고서」 시트 본문 「…손익계산서, 재산목록…」)은 제목이 아니다.
const has = (sh: SheetData, re: RegExp) => re.test(sh.name.replace(/\s/g, ''))
  || [...sh.cells.values()].slice(0, 60).some((v) => { const t = (v.text ?? '').replace(/\s/g, ''); return t.length <= 30 && re.test(t); });
/** 시트 종류 — 제목(앞쪽 칸 글자)·시트 이름으로. */
function kindOf(sh: SheetData, file = ''): SrcKind {
  if (has(sh, /합계잔액시산표|^시산표$/)) return 'TB';
  if (has(sh, /원가명세서|^WMS/i)) return 'MC';   // 제조원가 · 도급원가(에스씨티 공사원가) · 공사원가 명세서
  if (has(sh, /재무상태표|대차대조표/)) return 'BS';
  if (has(sh, /손익계산서|포괄손익/)) return 'PL';
  // 시트에 제목이 없는 더존 내려받기(명진 「제조원가명세서(과목별)_20261207.xlsx」의 Sheet1) — 파일 이름으로.
  const f = file.replace(/\s/g, '');
  if (/원가명세서/.test(f)) return 'MC';
  if (/재무상태표|대차대조표/.test(f)) return 'BS';
  if (/손익계산서/.test(f)) return 'PL';
  return 'skip';
}
const nameKey = (s: string) => s.replace(/[\s_\-.()]/g, '').toUpperCase();

const fmt = (n: number) => Math.round(n).toLocaleString('ko-KR');

export default function WtbRollCard({ eng, canWrite, mode = '중간' }: { eng: Engagement; canWrite: boolean; mode?: '중간' | '기말' }) {
  const end = mode === '기말';
  // 같은 해 반기 정산표에서 시작(인코어 FY26 — 전기 감사보고서가 없고 반기 보고서가 나감, 사용자 2026-11-28).
  //   열을 밀지 않고 기말 갱신처럼 회사제시만 바꾸되, 반기 A500 수정분개는 비운다(clearAdj). 파일 이름은 _중간_.
  const [half, setHalf] = useState(false);
  const run = end || half ? refreshWtb : rollWtb;
  const [prior, setPrior] = useState<Src | null>(null);
  const [loadingPrior, setLoadingPrior] = useState(true);
  const [srcs, setSrcs] = useState<SrcSheet[]>([]);
  const [pair, setPair] = useState<Record<string, string>>({});
  const [closing, setClosing] = useState(end ? `${eng.fy}-12-31` : `${eng.fy}-08-31`);
  const [preview, setPreview] = useState<WtbRollReport | null>(null);
  const [checks, setChecks] = useState<WtbCheckResult | null>(null);
  const [outline, setOutline] = useState<{ rows: WtbRow[]; tables: { sheet: string; kind: TableKind; hidden: boolean }[] }>({ rows: [], tables: [] });
  const [choice, setChoice] = useState<Record<string, Choice>>({});
  const [made, setMade] = useState<WtbRollReport | null>(null);
  const [saved, setSaved] = useState<EngFile[]>([]);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  // A500 작성자·검토자 = **회사 담당**(사용자 2026-10-03). 작년 값을 보여 주고, 만들 때 한 번 묻는다.
  const [lastPeople, setLastPeople] = useState<{ author: string | null; reviewer: string | null }>({ author: null, reviewer: null });
  const [companyAuthor, setCompanyAuthor] = useState('');
  const [companyReviewer, setCompanyReviewer] = useState('');
  // 회사별로 고른 짝(사용자 2026-10-05) — 맞춰 볼 때 먼저 쓰고, 만들 때 이번에 고른 것을 저장한다.
  const [maps, setMaps] = useState<WtbMap[]>([]);
  useEffect(() => { void listWtbMaps(eng.entityId).then(setMaps).catch(() => setMaps([])); }, [eng.entityId]);

  // 작년 확정 정산표 — 작년 작업 건 자료함에서. 만든 이월 정산표 목록.
  useEffect(() => {
    let off = false;
    setPrior(null); setSrcs([]); setPreview(null); setMade(null); setChoice({}); setLoadingPrior(true);
    void (async () => {
      const mine = await listFiles(eng.id);
      const outs = mine.filter((f) => f.kind === '이월정산표' && !f.meta.void);
      if (!off) setSaved(outs);
      if (end) {
        // 기말 — 이 건 자료함의 중간 정산표(주석 시트를 붙인 파일은 PC 에 있으니 직접 고르면 된다).
        const f = outs.find((x) => /_중간_/.test(x.fileName)) ?? outs[0];
        if (!f || off) return;
        const bytes = await fileBytes(f.storagePath);
        if (!off) setPrior({ name: f.fileName, bytes, from: '이 건 자료함의 중간 정산표' });
        return;
      }
      const prev = await findEngagement(eng.entityId, eng.fy - 1, eng.scope);
      if (!prev) return;
      const f = latestFile(await listFiles(prev.id), '정산표', prev.fy);
      if (!f || off) return;
      const bytes = await fileBytes(f.storagePath);
      if (!off) setPrior({ name: f.fileName, bytes, from: `작년(FY${prev.fy}) 자료함의 확정 정산표` });
    })().catch(() => undefined).finally(() => { if (!off) setLoadingPrior(false); });
    return () => { off = true; };
  }, [eng.id, eng.entityId, eng.fy, eng.scope, end]);

  useEffect(() => { setPreview(null); setMade(null); }, [prior, srcs, closing, pair, maps, half]);
  useEffect(() => {
    if (!prior) { setOutline({ rows: [], tables: [] }); return; }
    try {
      const o = wtbOutline(prior.bytes); setOutline({ rows: o.rows, tables: o.tables });
      // 고른 정산표의 기수가 올해 기수와 같으면 같은 해 반기 정산표다 — 저절로 켠다(사람이 끌 수 있음).
      if (!end) setHalf(o.term != null && eng.termNo != null && o.term === eng.termNo);
    } catch { setOutline({ rows: [], tables: [] }); }
    try { const p = wtbA500People(prior.bytes); setLastPeople(p); setCompanyAuthor(p.author ?? ''); setCompanyReviewer(p.reviewer ?? ''); } catch { /* 없으면 빈칸 */ }
  }, [prior]); // eslint-disable-line react-hooks/exhaustive-deps

  const mcTables = outline.tables.filter((t) => t.kind === 'MC');
  // 제조원가 표 ↔ 회사 자료 시트 — 이름이 같으면 저절로, 하나씩뿐이면 그것끼리. 사람이 고친 것은 그대로.
  //   이름이 다르면(더그림 「유튜브원가」 ↔ 「영상원가명세서」) 작년 금액이 맞는 시트로(suggestMcPairs) — 짝이 비어 원가표가 통째로 0 이 되던 것(2026-11-19).
  useEffect(() => {
    const mcSrc = srcs.filter((s) => s.kind === 'MC');
    let byAmount: Record<string, string> = {};
    if (prior && mcSrc.length) {
      try {
        const lines = mcSrc.flatMap((s) => { try { return fsFromSheet(s.sheet, 'MC', `MC:${s.key}`); } catch { return []; } });
        byAmount = suggestMcPairs(prior.bytes, lines);
      } catch { byAmount = {}; }
    }
    setPair((old) => {
      const next: Record<string, string> = {};
      for (const t of mcTables) {
        if (old[t.sheet] !== undefined && (old[t.sheet] === '' || mcSrc.some((s) => s.key === old[t.sheet]))) { next[t.sheet] = old[t.sheet]; continue; }
        const same = mcSrc.find((s) => nameKey(s.sheet.name) === nameKey(t.sheet));
        const amt = byAmount[t.sheet]?.replace(/^MC:/, '');
        if (same) next[t.sheet] = same.key;
        else if (amt && mcSrc.some((s) => s.key === amt)) next[t.sheet] = amt;
        else if (mcSrc.length === 1 && mcTables.filter((x) => !x.hidden).length === 1 && !t.hidden) next[t.sheet] = mcSrc[0].key;
      }
      return next;
    });
  }, [srcs, outline]); // eslint-disable-line react-hooks/exhaustive-deps

  // 회사 자료 → 시산표 줄. 시산표가 있으면 재무상태표·손익계산서는 쓰지 않는다(겹친다). 제조원가명세서는 늘 따로.
  const built = useMemo(() => {
    const out: TbLine[] = [];
    const errs: string[] = [];
    const hasTb = srcs.some((s) => s.kind === 'TB');
    for (const s of srcs) {
      try {
        if (s.kind === 'TB') out.push(...tbFromSheet(s.sheet).map((t) => ({ ...t, src: 'TB' })));
        else if ((s.kind === 'BS' || s.kind === 'PL') && !hasTb) out.push(...fsFromSheet(s.sheet, s.kind, s.kind));
        else if (s.kind === 'MC') out.push(...fsFromSheet(s.sheet, 'MC', `MC:${s.key}`));
      } catch (e) { errs.push(`${s.file} · ${s.sheet.name}: ${e instanceof Error ? e.message : '읽지 못함'}`); }
    }
    return { tb: out, errs, hasTb };
  }, [srcs]);
  const bsCheck = useMemo(() => {
    // 시산표면 시산표 줄 전체(차대 합 0), 재무제표면 재무상태표 줄(자산 = 부채 + 자본).
    const xs = built.tb.filter((t) => !t.subtotal && (built.hasTb ? t.src === 'TB' : t.src === 'BS'));
    return Math.round(xs.reduce((a, t) => a + t.bal, 0));
  }, [built]);

  const opts = useMemo(() => ({
    closing, yearEnd: `${eng.fy}-12-31`, prevEnd: `${eng.fy - 1}-12-31`, term: eng.termNo ?? undefined,
    companyAuthor: companyAuthor.trim() && companyAuthor.trim() !== lastPeople.author ? companyAuthor.trim() : undefined,
    companyReviewer: companyReviewer.trim() && companyReviewer.trim() !== lastPeople.reviewer ? companyReviewer.trim() : undefined,
    tb: built.tb,
    pair: Object.fromEntries(Object.entries(pair).map(([t, k]) => [t, `MC:${k}`])),
    clearAdj: !end && half,
  }), [closing, eng.fy, eng.termNo, companyAuthor, companyReviewer, lastPeople, built, pair, end, half]);

  async function pickPrior(f: File | undefined) {
    if (!f) return;
    setErr(null);
    setPrior({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), from: '직접 고른 파일' });
  }
  /** 회사 자료 — 여러 파일을 한꺼번에, 또는 나눠서 더한다. */
  async function addFiles(list: FileList | null) {
    if (!list?.length) return;
    setErr(null);
    const add: SrcSheet[] = [];
    for (const f of [...list]) {
      if (/\.xls$/i.test(f.name)) { setErr(`「${f.name}」 — 옛 엑셀(.xls)은 읽지 못합니다. 엑셀에서 열어 .xlsx 로 저장한 뒤 올리세요.`); continue; }
      try {
        const mine: SrcSheet[] = [];
        for (const sh of readWorkbook(new Uint8Array(await f.arrayBuffer()))) {
          if (!sh.cells.size) continue;
          mine.push({ key: `${f.name}::${sh.name}`, file: f.name, sheet: sh, kind: kindOf(sh, f.name) });
        }
        // 한 파일에 손익계산서가 여럿(알엑스씨 결산명세서 「PL」 요약 + 「월별PL」 세목, 2026-12-16) — 둘 다 넣으면 손익이 두 배가 된다.
        //   계정 줄이 가장 많은(세목까지 나눈) 시트 하나만 쓰고 나머지는 「쓰지 않음」(고칠 수 있음). 정산표 WPL 이 세목으로 되어 있다.
        const pls = mine.filter((x) => x.kind === 'PL');
        if (pls.length > 1) {
          const n = (x: SrcSheet) => { try { return fsFromSheet(x.sheet, 'PL').filter((t) => !t.subtotal).length; } catch { return -1; } };
          const best = pls.reduce((a, b) => (n(b) > n(a) ? b : a));
          for (const x of pls) if (x !== best) x.kind = 'skip';
        }
        add.push(...mine);
      } catch (e) { setErr(`「${f.name}」: ${e instanceof Error ? e.message : '읽지 못했습니다.'}`); }
    }
    setSrcs((old) => {
      const next = [...old.filter((o) => !add.some((a) => a.key === o.key)), ...add];
      const d = next.filter((s) => s.kind === 'BS' || s.kind === 'TB').map((s) => dateOf(s.sheet)).find(Boolean);
      if (d) setClosing(d);
      return next;
    });
  }

  function check() {
    if (!prior || !built.tb.length) return;
    setBusy('preview'); setErr(null); setMsg(null);
    setTimeout(() => {
      try {
        const out = run(prior.bytes, { ...opts, place: mapsToPlaces(maps) }, unzip, zip);
        const r = out.report;
        setPreview(r);
        // 검증표 — 만들 정산표의 WBS·WPL 합계를 수식대로 계산해 회사 재무제표와 맞춰 본다.
        try { setChecks(wtbChecks(readWorkbook(out.bytes), built.tb, eng.fy - 1)); } catch { setChecks(null); }
        // 저장된 「넣지 않기」는 미리 골라 둔다.
        const pre: Record<string, Choice> = {};
        for (const u of r.unmatched) {
          const m = maps.find((x) => x.sheet === u.sheet && x.sourceKey === pairKey(u.name, u.group));
          if (m?.action === 'skip') pre[ckey(u)] = { to: 'skip' };
        }
        setChoice(pre);
      } catch (e) { setErr(e instanceof Error ? e.message : '읽지 못했습니다.'); } finally { setBusy(''); }
    }, 10);
  }

  function ckey(t: { sheet: string; name: string; group?: string }) { return `${t.sheet}|${pairKey(t.name, t.group)}`; }
  const places = (): WtbPlace[] => (preview?.unmatched ?? []).flatMap((t) => {
    const c = choice[ckey(t)];
    if (!c || c.to === 'skip') return [];
    return [c.to === 'row' ? { name: t.name, sheet: t.sheet, to: 'row' as const, label: c.label, row: c.row, group: t.group } : { name: t.name, sheet: t.sheet, to: 'new' as const, fsli: c.fsli }];
  });

  async function make() {
    if (!prior || !preview) return;
    // A500 작성자·검토자 = 회사 담당 — 만들 때 한 번 묻는다(사용자 2026-10-03 「당기 회사담당을 질문하는 절차」).
    const a = companyAuthor.trim() || '(비움)', rv = companyReviewer.trim() || '(비움)';
    const changed = a !== (lastPeople.author ?? '(비움)') || rv !== (lastPeople.reviewer ?? '(비움)');
    if (!end && !confirm(`A500(수정사항집계표)의 회사 담당을 확인해 주세요.\n\n  작성자: ${a}\n  검토자: ${rv}\n\n${changed ? `작년(${lastPeople.author ?? '—'} · ${lastPeople.reviewer ?? '—'})과 다르게 고쳐 넣습니다.` : '작년과 같습니다.'}\n올해 회사 담당이 맞으면 [확인], 아니면 [취소]를 누르고 ④ 칸을 고치세요.`)) return;
    setBusy('make'); setErr(null); setMsg(null);
    try {
      // 저장된 짝 + 이번에 고른 것(같은 계정이면 이번 것이 이긴다 — 이번 것이 뒤라 Map 에서 덮어쓴다).
      const r = run(prior.bytes, { ...opts, place: [...mapsToPlaces(maps), ...places()] }, unzip, zip);
      const name = wtbFileName(eng, mode);
      download(r.bytes, name, XLSX);
      if (canWrite) {
        await uploadFile(eng.id, '이월정산표', { name, bytes: r.bytes }, {
          fy: eng.fy, periodEnd: closing, inspected: true, source: `${prior.name} + ${[...new Set(srcs.filter((s) => s.kind !== 'skip').map((s) => s.file))].join(', ')}`,
          unmatched: r.report.unmatched.length, notes: r.report.notes,
        });
        setSaved((await listFiles(eng.id)).filter((f) => f.kind === '이월정산표' && !f.meta.void));
      }
      // 이번에 고른 「이 줄에 더하기」·「넣지 않기」를 회사별로 저장(새 줄은 다음 해 정산표에 그 이름이 생기니 저장하지 않는다).
      if (canWrite) {
        const items: WtbMapInput[] = preview.unmatched.flatMap((t): WtbMapInput[] => {
          const c = choice[ckey(t)];
          if (c?.to === 'row') return [{ sheet: t.sheet, name: t.name, group: t.group, action: 'row' as const, label: c.label, fsli: c.fsli, row: c.row }];
          if (c?.to === 'skip') return [{ sheet: t.sheet, name: t.name, group: t.group, action: 'skip' as const }];
          return [];
        });
        try { await saveWtbMaps(eng.entityId, items); setMaps(await listWtbMaps(eng.entityId)); } catch (e) { setErr(`짝을 저장하지 못했습니다: ${e instanceof Error ? e.message : ''}`); }
      }
      setMade(r.report);
      setMsg(`「${name}」을 만들어 내려받았습니다${canWrite ? ' — 자료함에도 남겼습니다' : ''}. `
        + (half ? '올해 정산표의 회사제시를 새 숫자로 바꾸고 올해 수정분개(A500)를 비웠습니다 — 열은 밀지 않았습니다. WBS 차대·이익잉여금·제조원가 검증을 한 번 보세요.'
          : end ? '회사제시 열만 기말 숫자로 바꿨습니다 — 주석 시트를 붙인 파일이면 파란 칸이 새 숫자를 따라옵니다. WBS 차대·이익잉여금·SCE·WCF 검증을 한 번 보세요.'
          : '엑셀에서 WBS 차대·이익잉여금 검증·SCE·WCF 검증을 한 번 보세요.'));
    } catch (e) { setErr(e instanceof Error ? e.message : '만들지 못했습니다.'); } finally { setBusy(''); }
  }

  async function open(f: EngFile) {
    await downloadFile(f.storagePath, f.fileName);
  }

  /**
   * 고친 파일 올리기(세원특수금속 2026-12-14) — 엑셀에서 손본 최종본(주석 시트·Dart 갱신 등)을 이 건 자료함에 「이월정산표」로 남긴다.
   * 그러면 정산표 관리 목록·기말 갱신이 이 파일을 쓴다. 정산표 표가 없거나 해가 다르면 묻고, 보고서 시트 검사 결과를 알려 준다.
   */
  async function uploadFixed(file: File | undefined) {
    if (!file) return;
    setErr(null); setMsg(null);
    const bytes = new Uint8Array(await file.arrayBuffer());
    let gaps: string[] = [];
    try {
      const book = readWorkbook(bytes);
      const lays = book.map((sh) => readLayout(sh)).filter((x) => x != null);
      if (!lays.length) { setErr(`「${file.name}」에서 정산표 표(WBS·WPL — 머리 「과목」, 「DR | CR」 묶음)를 찾지 못했습니다. 정산표 파일인지 보세요.`); return; }
      const yr = lays.find((x) => x.kind === 'BS')?.curYear ?? lays[0]?.curYear ?? null;
      if (yr != null && yr !== eng.fy && !confirm(`이 파일은 회사제시 열이 ${yr}년입니다 — 이 건은 FY${eng.fy} 입니다. 그래도 올릴까요?`)) return;
      // 엑셀이 저장한 파일은 공유 수식이라 풀고 검사한다(파일 자체는 그대로 올린다).
      const files = unzip(bytes);
      for (const e of sheetEntries(files)) files[e.part] = new TextEncoder().encode(unshareFormulas(new TextDecoder().decode(files[e.part])));
      gaps = reportKeyGaps(readWorkbook(zip(files)));
    } catch { setErr('파일을 읽지 못했습니다(엑셀 .xlsx 인지 보세요).'); return; }
    const tag = `_${mode}_`;
    const name = file.name.includes(tag) ? file.name : wtbFileName(eng, mode).replace(/\.xlsx$/i, '_수정본.xlsx');
    if (!confirm(`「${name}」을 이 건의 ${mode} 정산표로 올릴까요?\n\n올리면 📒 정산표 관리 목록${end ? '' : '·기말 갱신'}이 이 파일을 씁니다. 지금까지 만든 파일은 그대로 남습니다.`
      + (gaps.length ? `\n\n⚠ 보고서 시트 검사:\n${gaps.map((g) => `· ${g.slice(0, 160)}${g.length > 160 ? '…' : ''}`).join('\n')}` : ''))) return;
    setBusy('upload');
    try {
      const periodEnd = saved.find((f) => f.fileName.includes(tag))?.meta.periodEnd ?? closing;
      await uploadFile(eng.id, '이월정산표', { name, bytes }, {
        fy: eng.fy, periodEnd, inspected: true, uploaded: true, source: `고친 파일 올림 — ${file.name}`, notes: gaps,
      });
      setSaved((await listFiles(eng.id)).filter((f) => f.kind === '이월정산표' && !f.meta.void));
      setMsg(`「${name}」을 올렸습니다 — 이제 정산표 관리에서 이 파일이 ${mode} 정산표로 나옵니다.` + (gaps.length ? ` 보고서 시트 검사에서 ${gaps.length}건이 걸렸습니다(위 확인 창 내용).` : ' 보고서 시트 검사도 깨끗합니다.'));
    } catch (e) { setErr(`올리지 못했습니다: ${e instanceof Error ? e.message : ''}`); } finally { setBusy(''); }
  }

  const rowsOf = (t: TbLine & { sheet: string }) => outline.rows.filter((r) => r.sheet === t.sheet && (r.kind !== 'BS' || r.section === t.section || t.section === '원가'));
  const fslis = (t: TbLine & { sheet: string }) => [...new Set(rowsOf(t).map((r) => r.fsli).filter(Boolean))];
  const unresolved = (preview?.unmatched ?? []).filter((t) => !choice[ckey(t)]).length;
  const files = [...new Set(srcs.map((s) => s.file))];

  const box = { padding: '8px 10px', borderRadius: 8, background: 'var(--surface-2)', marginTop: 8 } as const;
  // 말풍선 단계 안내 — 같은 해 반기 정산표 흐름(인코어). 한 번에 하나만, 마치면 다음 것(사용자 2026-11-28).
  //   작년 정산표가 자료함에 없을 때(반기 정산표를 골라야 할 수 있음)부터 띄우고, 반기 갈래가 꺼지면 걷는다.
  //   이미 이 건의 중간 정산표를 만든 회사(이월 마침)는 띄우지 않는다(2026-12-06 — 인코어 「중간 이월 ✓」인데 1/5 가 다시 떴다).
  const midDone = saved.some((f) => /_중간_/.test(f.fileName));
  const tourOn = !end && !midDone && (half || (!prior && !loadingPrior));
  const coach = useCoach('wtb-half', [
    { id: 'pick', done: !!prior },
    { id: 'fs', done: srcs.length > 0 },
    { id: 'check', done: !!preview },
    { id: 'pairs', done: unresolved === 0, skip: !preview?.unmatched.length },
    { id: 'make', done: !!made },
  ]);
  const at = (id: string) => tourOn && coach.step === id;
  const off = () => coach.setOff(true);
  return (
    <div className="card">
      <div className="chdr">{end ? '기말 갱신' : '중간 이월'}
        <span style={{ fontSize: 'var(--fs-1)', fontWeight: 400, color: 'var(--ink-3)' }}>
          {end ? '중간 정산표 + 기말 회사 재무제표 → 회사제시 열만 기말 숫자로(열 밀기·A500·SCE 는 그대로)'
            : half ? '올해 반기 정산표 + 회사 제시 재무제표 → 올해 중간감사 정산표(열은 밀지 않고 회사제시만 새 숫자로, 반기 수정분개는 비움)'
            : '작년 확정 정산표 + 회사 제시 재무제표 → 올해 중간감사 정산표(WBS·WPL·제조원가·A500·SCE·보고서·WCF를 한 해 밀어 둠)'}
        </span>
      </div>
      {tourOn && coach.off && <div style={{ fontSize: 'var(--fs-1)', marginBottom: 6 }}><button type="button" className="btn-sm" onClick={() => coach.setOff(false)}>💬 단계 안내 다시 켜기</button></div>}
      {err && <div style={{ color: 'var(--bad)', fontSize: 'var(--fs-2)', marginBottom: 6 }}>{err}</div>}
      {msg && <div style={{ color: 'var(--good)', fontSize: 'var(--fs-2)', marginBottom: 6 }}>{msg}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: '8px 12px', alignItems: 'start', fontSize: 'var(--fs-2)' }}>
        <b>{end ? '① 중간 정산표' : half ? '① 올해 정산표(반기·초도)' : '① 작년 확정 정산표'}</b>
        <CoachSpot style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <CoachBubble show={at('pick')} n={1} of={5} onOff={off}>
            작년 정산표가 없습니다. 전기 감사보고서가 없고 올해 반기 보고서가 나간 회사면 <b>올해 반기 정산표</b>(예: WTB_인코어_FY2026Q2_v6)를 「파일 고르기」로 고르세요 — 기수가 올해와 같으면 반기 갈래가 저절로 켜집니다.
          </CoachBubble>
          {prior ? <span>{prior.name} <span style={{ color: 'var(--ink-3)' }}>({prior.from}{outline.tables.length ? ` · 표 ${outline.tables.map((t) => t.sheet + (t.hidden ? '(숨김)' : '')).join('·')}` : ''})</span></span>
            : loadingPrior ? <span style={{ color: 'var(--ink-3)' }}>자료함에서 불러오는 중…</span>
            : <span style={{ color: 'var(--ink-3)' }}>{end ? '이 건 자료함에 중간 정산표가 없습니다 — 파일을 고르세요' : '작년 작업 건 자료함에 없습니다 — 파일을 고르세요'}</span>}
          <label className="btn-sm" style={{ cursor: 'pointer' }}>{prior ? '다른 파일' : '파일 고르기'}
            <input type="file" accept=".xlsx,.xlsm" style={{ display: 'none' }} onChange={(e) => { void pickPrior(e.target.files?.[0]); e.target.value = ''; }} />
          </label>
          {end && <span style={{ color: 'var(--info)', fontSize: 'var(--fs-1)' }}>주석 시트를 붙인 파일(…_주석시트.xlsx)을 고르면 주석의 파란 칸이 기말 숫자를 따라옵니다.</span>}
          {!end && (
            <label style={{ display: 'flex', gap: 6, alignItems: 'center', width: '100%', fontSize: 'var(--fs-1)', color: half ? 'var(--info)' : 'var(--ink-3)' }}>
              <input type="checkbox" checked={half} onChange={(e) => setHalf(e.target.checked)} />
              같은 해 정산표에서 시작 — 올해 반기 정산표(인코어)나 올해 틀로 미리 짠 초도 정산표(태양빛). 열을 밀지 않고 당기 회사제시를 새 숫자로 바꾸며, 올해 수정분개(A500)는 비웁니다.
              {prior && half && eng.termNo != null && <span>(고른 정산표 제{eng.termNo}기 = 올해 기수)</span>}
            </label>
          )}
        </CoachSpot>

        <b>② 회사 재무제표</b>
        <CoachSpot>
          <CoachBubble show={at('fs')} n={2} of={5} onOff={off}>
            회사가 준 중간 재무제표(반기 때와 같은 양식 — 재무상태표·손익계산서·제조원가명세서)를 넣으세요. 기준일은 제목에서 읽어 ③에 채웁니다.
          </CoachBubble>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <label className="btn-sm" style={{ cursor: 'pointer' }}>{srcs.length ? '파일 더하기' : '파일 고르기(여러 개 가능)'}
              <input type="file" multiple accept=".xlsx,.xlsm,.xls" style={{ display: 'none' }} onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
            </label>
            {srcs.length > 0 && <button className="btn-sm" onClick={() => setSrcs([])}>모두 빼기</button>}
            <span style={{ color: 'var(--ink-3)' }}>
              {srcs.length ? `${files.length}개 파일 · 시트 ${srcs.length}장 · 계정 ${built.tb.filter((t) => !t.subtotal).length}줄 · ${built.hasTb ? '시산표' : '재무상태표'} 차대 ${bsCheck === 0 ? '일치' : `차이 ${fmt(bsCheck)}`}`
                : '합계잔액시산표, 또는 재무상태표·손익계산서(+ 제조원가명세서) — ERP 에서 내려받은 엑셀 그대로. 파일이 나뉘어 있으면 여러 개를 함께 고르세요.'}
            </span>
          </div>
          {srcs.length > 0 && (
            <table className="tbl" style={{ marginTop: 6, fontSize: 'var(--fs-1)' }}>
              <thead><tr style={{ background: 'var(--surface-2)' }}><th>파일</th><th>시트</th><th style={{ width: 170 }}>종류(고칠 수 있음)</th><th>기준일</th></tr></thead>
              <tbody>
                {srcs.map((s) => (
                  <tr key={s.key} style={{ opacity: s.kind === 'skip' ? 0.5 : 1 }}>
                    <td>{s.file}</td><td>{s.sheet.name}</td>
                    <td>
                      <select className="btn-sm" value={s.kind} onChange={(e) => setSrcs(srcs.map((x) => (x.key === s.key ? { ...x, kind: e.target.value as SrcKind } : x)))}>
                        {(Object.keys(KIND_LABEL) as SrcKind[]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                      </select>
                    </td>
                    <td>{dateOf(s.sheet) ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {built.hasTb && srcs.some((s) => s.kind === 'BS' || s.kind === 'PL') && <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)' }}>합계잔액시산표가 있어 재무상태표·손익계산서 시트는 쓰지 않습니다(겹침).</div>}
          {built.errs.map((x) => <div key={x} style={{ color: 'var(--bad)', fontSize: 'var(--fs-1)' }}>{x}</div>)}
          {mcTables.length > 0 && (
            <div style={{ marginTop: 6 }}>
              <div style={{ color: 'var(--ink-3)', fontSize: 'var(--fs-1)' }}>제조원가명세서 짝 — 정산표의 제조원가 표마다 회사 자료 시트를 고르세요(이름이 같으면 저절로):</div>
              {mcTables.map((t) => (
                <div key={t.sheet} style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 4 }}>
                  <span style={{ minWidth: 150 }}><b>{t.sheet}</b>{t.hidden ? <span style={{ color: 'var(--ink-3)' }}> (숨김)</span> : null}</span>
                  <select className="btn-sm" value={pair[t.sheet] ?? ''} onChange={(e) => setPair({ ...pair, [t.sheet]: e.target.value })}>
                    <option value="">— 짝 없음(회사제시 0) —</option>
                    {srcs.filter((s) => s.kind === 'MC').map((s) => <option key={s.key} value={s.key}>{s.file} · {s.sheet.name}</option>)}
                  </select>
                  {!pair[t.sheet] && !t.hidden && srcs.some((s) => s.kind === 'MC') && (
                    <span style={{ color: 'var(--bad)', fontSize: 'var(--fs-1)' }}>⚠ 짝이 없어 이 표의 올해 회사제시가 모두 0 이 됩니다</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </CoachSpot>

        <b>③ 기준일</b>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <input type="date" className="btn-sm" value={closing} onChange={(e) => setClosing(e.target.value)} />
          <span style={{ color: 'var(--ink-3)' }}>{end ? '기말 결산일 — 재무제표 제목에서 읽습니다. 회사제시 열의 날짜 칸이 이 날로 바뀝니다.'
            : `중간감사 기준월 말 — 재무제표·시산표 제목에서 읽습니다. A500 의 FS일은 ${eng.fy}-12-31 로 미리 둡니다.${eng.termNo ? ` 올해 제${eng.termNo}기.` : ''}`}</span>
        </div>
        {!end && <b>④ 회사 담당</b>}
        {!end && <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ color: 'var(--ink-3)' }}>A500 작성자</span>
          <input className="btn-sm" style={{ width: 120 }} value={companyAuthor} onChange={(e) => setCompanyAuthor(e.target.value)} placeholder="회사 작성자" />
          <span style={{ color: 'var(--ink-3)' }}>검토자</span>
          <input className="btn-sm" style={{ width: 120 }} value={companyReviewer} onChange={(e) => setCompanyReviewer(e.target.value)} placeholder="회사 검토자" />
          <span style={{ color: 'var(--ink-3)' }}>{prior ? '작년 A500 값입니다 — 올해 회사 담당이 바뀌었으면 고치세요. 만들 때 한 번 더 묻습니다.' : ''}</span>
        </div>}
      </div>

      <CoachSpot style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <CoachBubble show={at('check')} n={3} of={5} onOff={off}>
          ③ 기준일(중간감사 기준월 말)이 맞는지 보고 「회사 자료 맞춰 보기」를 누르세요 — 회사제시만 새 숫자로 바꾸고 반기 수정분개는 비운 모습을 미리 보여 줍니다.
        </CoachBubble>
        <button className="btn-p" disabled={!prior || !built.tb.length || !!busy} onClick={check}>{busy === 'preview' ? '맞춰 보는 중…' : '회사 자료 맞춰 보기'}</button>
      </CoachSpot>

      {preview && (
        <div style={box}>
          {checks && checks.checks.length > 0 && (() => {
            const bad = checks.checks.filter((c) => c.ok === false).length;
            return (
              <div style={{ marginBottom: 8 }}>
                <div style={{ fontSize: 'var(--fs-2)', fontWeight: 700, color: bad ? 'var(--bad)' : 'var(--good)' }}>
                  검증표 — {bad ? `${bad}개 어긋남. 만들기 전에 아래를 보세요` : '모두 맞습니다'}
                  <span style={{ fontWeight: 400, color: 'var(--ink-3)', fontSize: 'var(--fs-1)' }}> · 만들 정산표의 회사제시 열을 수식대로 계산한 값{preview.unmatched.length ? ' · 받을 줄을 고르기 전 기준(고른 뒤 다시 「맞춰 보기」)' : ''}</span>
                </div>
                <table className="tbl" style={{ marginTop: 4, fontSize: 'var(--fs-1)' }}>
                  <thead><tr style={{ background: 'var(--surface-2)' }}><th>검증</th><th>항목</th><th style={{ textAlign: 'right' }}>정산표</th><th style={{ textAlign: 'right' }}>맞춰 볼 값</th><th style={{ textAlign: 'right' }}>차이</th><th></th></tr></thead>
                  <tbody>
                    {checks.checks.map((c) => (
                      <tr key={c.group + c.label}>
                        <td style={{ color: 'var(--ink-3)' }}>{c.group}</td>
                        <td>{c.label}{c.note && c.ok === false ? <div style={{ color: 'var(--ink-3)' }}>{c.note}</div> : null}</td>
                        <td style={{ textAlign: 'right' }}>{c.ours == null ? '계산 못 함' : fmt(c.ours)}</td>
                        <td style={{ textAlign: 'right' }}>{c.theirs == null ? '—' : fmt(c.theirs)}<div style={{ color: 'var(--ink-3)' }}>{c.basis}</div></td>
                        <td style={{ textAlign: 'right', color: c.ok === false ? 'var(--bad)' : undefined }}>{c.ours != null && c.theirs != null ? fmt(c.ours - c.theirs) : ''}</td>
                        <td style={{ color: c.ok ? 'var(--good)' : c.ok === false ? 'var(--bad)' : 'var(--ink-3)' }}>{c.ok ? '일치' : c.ok === false ? '어긋남' : '확인 못 함'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {checks.flipped.length > 0 && (
                  <details open={bad > 0} style={{ fontSize: 'var(--fs-1)', marginTop: 4 }}>
                    <summary style={{ cursor: 'pointer', color: bad ? 'var(--warn)' : 'var(--ink-3)' }}>전기와 부호가 반대인 줄 {checks.flipped.length}개 — 차감 계정을 거꾸로 읽었으면 여기 뜹니다</summary>
                    {checks.flipped.map((x) => <div key={x}>{x}</div>)}
                  </details>
                )}
              </div>
            );
          })()}
          <div style={{ fontSize: 'var(--fs-2)' }}>
            {preview.term ? <b>제{preview.term}기 · </b> : null}회사 자료 {preview.filled.length}줄을 정산표 줄에 맞췄습니다
            {(() => { const n = preview.filled.filter((f) => f.how?.startsWith('전기 금액')).length; return n ? <span style={{ color: 'var(--ink-3)' }}> (그 가운데 {n}줄은 이름이 달라 <b>전기 금액</b>으로 찾음)</span> : null; })()}
          </div>
          <div style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>
            {preview.tables.map((t) => <span key={t.sheet}>{end ? `${t.sheet} 회사제시 ${t.company}` : `${t.sheet} ${t.insertedAt}열에 작년 수정후 끼움${t.hidden ? ` · ${t.hidden} 숨김` : ''}`}; </span>)}
            {preview.renamed.length > 0 && <span>시트 이름 {preview.renamed.map(([a, b]) => `${a}→${b}`).join(', ')}</span>}
          </div>
          {preview.notes.filter((n) => !/새 계정/.test(n)).map((n) => <div key={n} style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>{n}</div>)}
          {preview.filled.some((f) => f.how === '고른 짝') && (
            <div style={{ fontSize: 'var(--fs-1)', color: 'var(--good)' }}>
              저장된 짝 {preview.filled.filter((f) => f.how === '고른 짝').length}줄을 썼습니다 — {preview.filled.filter((f) => f.how === '고른 짝').map((f) => `${f.from.join('+')} → ${f.sheet} ${f.label}`).join(' · ')}
            </div>
          )}
          {preview.filled.some((f) => f.how?.startsWith('전기 금액')) && (
            <details style={{ fontSize: 'var(--fs-1)', marginTop: 4 }}>
              <summary style={{ cursor: 'pointer', color: 'var(--ink-3)' }}>전기 금액으로 찾은 짝 보기 — 회사 자료의 이름이 정산표와 다른 줄</summary>
              {preview.filled.filter((f) => f.how?.startsWith('전기 금액')).map((f) => <div key={`${f.sheet}${f.row}`}>{f.sheet} {f.row}행 「{f.label}」 ← {f.from.join(' + ')} · {fmt(f.value)}</div>)}
            </details>
          )}
          {preview.unmatched.length > 0 ? (
            <CoachSpot style={{ marginTop: 8, fontSize: 'var(--fs-2)' }}>
              <CoachBubble show={at('pairs')} n={4} of={5} onOff={off}>
                회사 자료 이름이 정산표와 달라 못 찾은 계정입니다. 줄마다 「이미 있는 줄에 더하기」로 받을 줄을 고르세요 — 한 번 고르면 이 회사는 다음부터 저절로 맞습니다.
              </CoachBubble>
              <div style={{ color: 'var(--warn)', fontWeight: 700 }}>정산표에 받을 줄이 없는 계정 {preview.unmatched.length}개 — 이대로면 합계가 이만큼 어긋납니다. 어디에 넣을지 고르세요:</div>
              {preview.unmatched.map((t) => {
                const k = ckey(t);
                const c = choice[k];
                const v = c?.to === 'row' ? `row:${c.row}` : c?.to === 'new' ? `new:${c.fsli}` : c?.to === 'skip' ? 'skip' : '';
                const rows = rowsOf(t);
                const mc = rows[0]?.kind === 'MC' || t.section === '원가';
                return (
                  <div key={k} style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 6 }}>
                    <span style={{ minWidth: 300 }}>
                      <span style={{ color: 'var(--ink-3)' }}>{t.sheet} · </span><b>{t.name}</b> {fmt(t.section === '원가' ? t.bal : Math.abs(t.bal))}
                      <span style={{ color: 'var(--ink-3)' }}> ({t.group ? `${t.group} · ` : ''}전기 {t.prior != null ? fmt(t.prior) : '—'})</span>
                    </span>
                    <select className="btn-sm" style={{ maxWidth: 460 }} value={v} onChange={(e) => {
                      const x = e.target.value;
                      if (x.startsWith('row:')) { const r = rows.find((y) => String(y.row) === x.slice(4))!; setChoice({ ...choice, [k]: { to: 'row', label: r.label, row: r.row, fsli: r.fsli } }); }
                      else setChoice({ ...choice, [k]: x.startsWith('new:') ? { to: 'new', fsli: x.slice(4) } : { to: 'skip' } });
                    }}>
                      <option value="">— 고르세요 —</option>
                      <optgroup label={mc ? '이 줄 아래에 새 줄로(새 계정)' : '과목 끝에 새 줄로(새 계정)'}>
                        {(mc ? rows.map((r) => r.label) : fslis(t)).map((f) => <option key={`n${f}`} value={`new:${f}`}>＋ 새 줄 — {mc ? `「${f}」 아래` : `과목 「${f}」`}</option>)}
                      </optgroup>
                      <optgroup label="이미 있는 줄에 더하기">
                        {rows.map((r) => <option key={`r${r.row}`} value={`row:${r.row}`}>{r.row}행 {r.label}{r.fsli && r.fsli !== r.label ? ` (${r.fsli})` : ''}</option>)}
                      </optgroup>
                      <option value="skip">넣지 않기(차이 남김)</option>
                    </select>
                  </div>
                );
              })}
            </CoachSpot>
          ) : <div style={{ marginTop: 6, color: 'var(--good)', fontSize: 'var(--fs-2)' }}>회사 자료 계정이 모두 정산표 줄에 맞았습니다.</div>}
          <CoachSpot style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center' }}>
            <CoachBubble show={at('make')} n={5} of={5} onOff={off}>
              검증표를 보고 「만들기」를 누르세요 — A500 회사 담당을 한 번 묻고, 중간 정산표를 내려받으며 자료함에도 남깁니다.
            </CoachBubble>
            <button className="btn-p" disabled={!!busy || unresolved > 0} onClick={() => void make()}>
              {busy === 'make' ? '만드는 중…' : `${end ? '기말 정산표' : '이월 정산표'} 만들기 — ${wtbFileName(eng, mode)}`}
            </button>
            {unresolved > 0 && <span style={{ color: 'var(--warn)', fontSize: 'var(--fs-1)' }}>받을 줄이 없는 계정 {unresolved}개를 먼저 고르세요</span>}
          </CoachSpot>
        </div>
      )}

      {made && (made.notes.length > 0 || made.unmatched.length > 0) && (
        <div style={{ ...box, fontSize: 'var(--fs-1)' }}>
          {made.notes.map((n) => <div key={n}>{n}</div>)}
          {made.unmatched.length > 0 && <div style={{ color: 'var(--warn)' }}>넣지 않은 계정: {made.unmatched.map((t) => `${t.sheet} ${t.name} ${fmt(Math.abs(t.bal))}`).join(', ')}</div>}
        </div>
      )}

      {maps.length > 0 && (
        <details style={{ marginTop: 10, fontSize: 'var(--fs-1)' }}>
          <summary style={{ cursor: 'pointer', color: 'var(--ink-3)' }}>이 회사에 저장된 짝 {maps.length}개 — 다음 이월에도 그대로 씁니다(틀렸으면 지우세요)</summary>
          <table className="tbl" style={{ marginTop: 4 }}>
            <thead><tr style={{ background: 'var(--surface-2)' }}><th>표</th><th>회사 자료 계정</th><th>정산표</th><th>고른 사람</th><th /></tr></thead>
            <tbody>
              {maps.map((m) => (
                <tr key={m.id}>
                  <td>{m.sheet}</td>
                  <td>{m.sourceName}{m.sourceGroup ? <span style={{ color: 'var(--ink-3)' }}> ({m.sourceGroup})</span> : null}</td>
                  <td>{m.action === 'skip' ? <span style={{ color: 'var(--ink-3)' }}>넣지 않기</span> : `${m.targetRow ? `${m.targetRow}행 ` : ''}${m.targetLabel}${m.targetFsli && m.targetFsli !== m.targetLabel ? ` (${m.targetFsli})` : ''}`}</td>
                  <td style={{ color: 'var(--ink-3)' }}>{m.updatedEmail ?? ''} · {new Date(m.updatedAt).toLocaleDateString('sv-SE')}</td>
                  <td>{canWrite && <button className="btn-sm" onClick={() => { if (confirm(`「${m.sourceName}」 짝을 지울까요? 다음 이월에서 다시 고르게 됩니다.`)) void deleteWtbMap(m.id).then(() => listWtbMaps(eng.entityId)).then(setMaps).catch((e) => setErr(e instanceof Error ? e.message : '지우지 못했습니다.')); }}>지우기</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}

      {(saved.length > 0 || canWrite) && (
        <div style={{ marginTop: 10, fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>
          {saved.length > 0 && <>만든 정산표: {saved.slice(0, 5).map((f) => (
            <button key={f.id} className="btn-sm" style={{ marginLeft: 6 }} onClick={() => void open(f)}>{f.fileName} · {new Date(f.createdAt).toLocaleString('sv-SE').slice(0, 16)}</button>
          ))}</>}
          {canWrite && (
            <label className="btn-sm" style={{ marginLeft: 6, cursor: busy ? 'wait' : 'pointer', opacity: busy ? 0.6 : 1 }}
              title="엑셀에서 손본 최종본(주석 시트·Dart 갱신 등)을 이 건의 정산표로 올립니다 — 정산표 관리 목록·기말 갱신이 이 파일을 씁니다">
              {busy === 'upload' ? '올리는 중…' : '⬆ 고친 파일 올리기'}
              <input type="file" accept=".xlsx" disabled={!!busy} style={{ display: 'none' }} onChange={(e) => { void uploadFixed(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          )}
        </div>
      )}
    </div>
  );
}
