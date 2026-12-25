// 주석·DSD 관리 › ④ DSD 만들기 — **완성본**
//
// 채워 넣은 엑셀의 글자를 **작년 DSD 제자리에 도로 넣어** 새 .dsd 를 만든다. 원본을 틀로 두고
// 글자만 갈아끼우므로 표 너비·정렬·글꼴이 하나도 상하지 않는다 — 아무것도 안 고치면 원본과
// 바이트 단위로 같다(명진·알티스트·넵튠 실측 2026-09-13).
//
// **기준선은 언제나 작년 DSD 다.** ② 가 만든 사전작성 DSD 를 여기에 넣지 않는다 — 그것은
// 나갈 때 들고 가는 곁가지 산출물이지 중간물이 아니다(사용자와 정리 2026-09-13).
//
// ⚠️ **안 채운 칸이 남아 있으면 만들지 않는다.** 작년 숫자가 올해 보고서로 나가는 것이
//    이 일에서 가장 큰 사고다.
//
// 만들고 나면 그 엑셀을 **표준주석엑셀로 등록**할 수 있다 — 완성본을 낸 파일이 곧 최종본이다.
import { useState } from 'react';
import { pickAll, pickNotes, planNotes, fitSpare, RULES_LABEL, isNoteSheet, LAYOUT_LABEL, spareRows, spareParas, type SheetLayout, type Spare } from '../../lib/notePick';
import { readWorkbook } from '../../lib/xlsxRead';
import { writeNotes, isBlockLog, buildDsd, contentsOf } from '../../lib/dsdWrite';
import { rollStatements, rollStatementAmounts, fixMeetingDates, rollSceTables } from '../../lib/dsdRoll';
import { halfStatements } from '../../lib/dsdHalf';
import { borrowStatements, markPlaceholders, alignUnitHeads, type BorrowOpts } from '../../lib/dsdBorrow';
import type { XmlEdit } from '../../lib/dsdBlocks';
import type { Engagement, NoteRow } from '../../lib/dsdApi';
import { registerNoteBook, type NoteBook } from '../../lib/dsdBookApi';
import { StepHead, Opt, type LoadedDsd, type NoteFrom } from './DsdShell';
import type { Filled } from './NoteVerifyCard';
import { safeName, download } from './dsdUi';
import { docFilePrefix } from '../../lib/dsdParse';
import { fsBookFrom, fillStatementCurrent, isFsSheet } from '../../lib/dsdFsFill';

export default function NoteDsdCard(
  { eng, notes, dsd, xl, setXl, from, spare, layout, book, onBook, readOnly, roll, half, borrow, keep: keepThis }:
  {
    eng: Engagement; notes: NoteRow[]; dsd: LoadedDsd;
    xl: Filled | null; setXl: (v: Filled | null) => void; from: NoteFrom; spare: Spare;
    layout: SheetLayout; book: NoteBook | null; onBook: (b: NoteBook) => void; readOnly: boolean;
    /** 다음 해로 이월 — ②③④ 공통(DsdShell.WorkSettings) */ roll: boolean;
    /** 같은 해 반기 보고서를 틀로 — 그 해(dsdHalf). ② 와 같아야 자리가 맞는다. */ half: number | null;
    /** 다른 회사 보고서를 틀로(dsdBorrow). ② 와 같아야 자리가 맞는다. */ borrow: BorrowOpts | null;
    /** 올해 사전작성본을 틀로 — 재무제표·표지는 그대로. ② 와 같아야 자리가 맞는다. */ keep: boolean;
  },
) {
  const [rollFs, setRollFs] = useState(true);
  // 자본변동표 당기 묶음에서 엑셀에 없는 줄(올해 거래 없음) — 기본은 남기고 「-」, 켜면 뺀다(넵튠 13번 2026-12-26).
  const [dropSce, setDropSce] = useState(false);
  const [force, setForce] = useState(false);
  const [say, setSay] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  /** 지은·없앤 줄, 넣은·뺀 문단·표 — 완료 문구 아래에 다 보여 준다(2026-12-22: 5개만 보이고 숨던 것). */
  const [log, setLog] = useState<{ added: string[]; removed: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [madeWith, setMadeWith] = useState<Filled | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  async function takeXl(f: File | undefined) {
    if (!f) return;
    setSay(null); setDone(null); setLog(null); setMadeWith(null); setSaved(null);
    setXl({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
  }

  function make() {
    if (!xl) return setSay('채워 넣은 엑셀(.xlsx)을 고르세요.');
    setBusy(true); setSay(null); setDone(null); setLog(null); setMadeWith(null); setSaved(null);
    try {
      // ② 와 **같은 규칙으로** 골라야 시트 이름이 맞는다(DsdShell.NoteFrom · 작업 건의 시트 구성).
      const picked = from === 'file' ? pickAll(dsd.blocks) : pickNotes(dsd.blocks, notes, { byNo: !borrow && !keepThis });
      if (!picked.length) throw new Error('켜 둔 주석이 없습니다. ① 대상에서 골라 주세요.');
      const sheets = readWorkbook(xl.bytes, (n) => isNoteSheet(n, layout));
      if (!sheets.length) {
        throw new Error(layout === 'long'
          ? '이 엑셀에 「주석(생성)」 시트가 없습니다. 이 건은 한 시트 종단형입니다 — ② 준비에서 만든 파일인지 보십시오.'
          : '이 엑셀에 주석 시트(N01 … 꼴)가 없습니다. ② 준비에서 만든 파일인지 보십시오.');
      }
      // 여분 행 수는 엑셀에서 알아낸다 — 화면 값과 다르면 행이 밀려 표가 깨진다(notePick.fitSpare).
      const fit = fitSpare((n, rules) => planNotes(picked, roll, n, layout, half, borrow, keepThis, rules), sheets, spare);
      const plans = fit.plans;
      const spareTold = (fit.changed
        ? ` 이 엑셀은 ${RULES_LABEL[fit.rules]}여분 행 ${fit.spare}·여분 문단 ${fit.paras}로 만들어져 그 배치로 읽었습니다(화면 값 ${spareRows(spare)}·${spareParas(spare)}).`
        : '')
        + (fit.rowsOk ? '' : ' ⚠ 엑셀의 줄 자리(A열 번호)가 DSD 와 다른 곳이 있습니다 — ② 에서 뜬 뒤 행을 끼우거나 지웠으면 그 아래 표가 깨집니다. ③ 검증으로 먼저 보십시오.');

      // 재무제표·표지를 먼저 민다 — **④ 가 갈아끼울 자리는 뺀다.** 거기는 ② 가 이미 밀었다.
      let xml = contentsOf(dsd.bytes);
      let fsTold = '';
      // 재무제표 금액은 주석을 다 쓴 뒤에 민다(plain 이월만) — 먼저 옮기면 글자 길이가 바뀌어 줄 넣기·없애기 자리가 어긋난다(2026-12-22).
      const deferAmounts = roll && rollFs && !keepThis && !borrow && half == null;
      let rolled: { terms: number; amounts: number; leftovers: { text: string; why: string }[]; priorFilled?: number } | null = null;
      // 재무제표·표지에 먼저 적용한 고침 — writeNotes 가 줄 넣기·없애기 자리를 그만큼 옮긴다(2026-12-22).
      let before: XmlEdit[] = [];
      if (roll && rollFs && !keepThis) {
        const skip = new Set<number>();
        for (const p of plans) for (const b of p.back ?? []) skip.add(b.slot);
        // 반기 틀은 한 해 밀지 않고 같은 해 반기 → 기말로 바꾼다(기수 그대로 · 6월 30일 → 12월 31일 · 당기·전반기 금액 비움).
        const rr = borrow ? borrowStatements(xml, borrow, skip, false, dsd.borrow.prior, new Map(dsd.fs.map((l) => [l.at, l.statement])))
          : half != null ? halfStatements(xml, half, skip) : rollStatements(xml, 1, skip, false, { amounts: false });
        xml = rr.xml;
        before = rr.edits;
        rolled = { terms: rr.terms, amounts: rr.amounts, leftovers: [...rr.leftovers], priorFilled: 'priorFilled' in rr ? Number(rr.priorFilled) || 0 : 0 };
      }
      const r = writeNotes(xml, plans, sheets, before);

      if (r.blank.length && !force) {
        setSay(
          `아직 채우지 않은 칸이 ${r.blank.length}개 있습니다 — 그대로 만들면 작년 숫자가 올해 보고서로 나갑니다.${spareTold} `
          + '먼저 ③ 검증으로 어디인지 보십시오. 그래도 만들려면 아래를 켜 주세요.'
          + ` (${r.blank.slice(0, 3).map((b) => b.at).join(' · ')}${r.blank.length > 3 ? ' …' : ''})`,
        );
        return;
      }

      if (deferAmounts && rolled) {
        const am = rollStatementAmounts(r.xml);
        r.xml = am.xml;
        rolled.amounts = am.amounts;
        rolled.leftovers.push(...am.leftovers);
      }
      if (rolled) {
        const why = new Map<string, number>();
        for (const l of rolled.leftovers) why.set(l.why, (why.get(l.why) ?? 0) + 1);
        fsTold = (borrow
          ? ` 재무제표·표지는 다른 회사 틀에서 이름·기수·날짜 ${rolled.terms}칸을 이 회사로 바꾸고 금액 ${rolled.amounts}칸을 비웠습니다`
            + (rolled.priorFilled ? `(전기 ${rolled.priorFilled}칸은 회사 제시 전기 재무제표로)` : '') + ' — 재무제표 금액은 편집기에서 넣으십시오.'
          : half != null
          ? ` 재무제표·표지는 반기 말·날짜 ${rolled.terms}칸을 기말로 바꾸고 당기·전반기 금액 ${rolled.amounts}칸을 비웠습니다(전기말은 그대로) — 재무제표 금액은 편집기에서 넣으십시오.`
          : ` 재무제표·표지는 기수·연도 ${rolled.terms}칸을 올리고 금액 ${rolled.amounts}칸을 전기로 내렸습니다.`)
          + (why.size ? ` 다만 ${[...why].map(([k, v]) => `${v}곳은 ${k}`).join(', ')} — 편집기에서 보십시오.` : '');
      }

      // 처분·처리계산서 머리(당기 예정 · 전기 확정)와 「…총회에서 확정될 예정」 날짜를 새 해로.
      if (roll && !keepThis) {
        // 자본변동표는 주석을 다 쓴 뒤에 민다(줄이 늘어 칸 번호가 밀리므로). 반기·다른 회사 틀은 그쪽 규칙대로.
        // 「재무제표·표지」를 끈 때는 자본변동표도 그대로 — 다른 재무제표와 해가 어긋난다(넵튠 13번, 2026-12-26).
        if (!borrow && half == null && rollFs) r.xml = rollSceTables(r.xml, false).xml;
        r.xml = fixMeetingDates(r.xml, true, r.keepHeads).xml;
      }
      // 재무제표 본문 당기 금액 — 엑셀에 재무제표 시트(BS·IS·CF·CE)가 있으면 그 당기 금액을 넣는다(넵튠 13번 (b)).
      if (deferAmounts && rolled) {
        const book = fsBookFrom(readWorkbook(xl.bytes, isFsSheet));
        if (book) {
          const f = fillStatementCurrent(r.xml, book, { dropSceRows: dropSce });
          r.xml = f.xml;
          fsTold += ` 재무제표 당기 금액 ${f.filled}줄을 엑셀 ${book.sheets.join('·')} 시트에서 넣었습니다.`
            + (f.added.length ? ` 자본변동표 당기에 엑셀에만 있는 줄 ${f.added.length}개(${f.added.join(' · ')})를 지었습니다.` : '')
            + (f.dropped.length ? ` 자본변동표 당기에서 엑셀에 없는 줄 ${f.dropped.length}개(${f.dropped.join(' · ')})를 뺐습니다.` : '')
            + (f.leftovers.length ? ` 다만 ${f.leftovers.map((l) => `${l.why}: ${l.text}`).join(' / ')} — 편집기에서 보십시오.` : '');
        }
      }
      if (roll && !rollFs && !keepThis) fsTold += ' ⚠ 재무제표·표지는 이월하지 않았습니다(「재무제표·표지」 체크가 꺼져 있음) — 기수·연도·금액이 작년 그대로입니다.';
      download(buildDsd(dsd.bytes, borrow ? markPlaceholders(alignUnitHeads(r.xml)) : r.xml),
        `${docFilePrefix(xml)}_${safeName(eng.entityName)}_FY${eng.fy}.DSD`, 'application/octet-stream');
      // **행을 짓거나 없앴으면 반드시 말해 준다.** 사람이 첫 열을 잘못 지워 줄이 사라지는
      // 일을 막을 유일한 방법이다 — 무엇이 없어졌는지 눈으로 보고 알아채야 한다.
      // 목록은 아래 상자에 다 보여 준다(log) — 여기서는 개수만.
      const rowsAdded = r.added.filter((x) => !isBlockLog(x)).length;
      const rowsGone = r.removed.filter((x) => !isBlockLog(x)).length;
      const rowTold = (rowsAdded || rowsGone)
        ? ` 행을 ${rowsAdded ? `${rowsAdded}줄 지었고` : ''}${rowsAdded && rowsGone ? ',' : ''}${rowsGone ? ` ${rowsGone}줄 없앴습니다` : ''} — 아래 목록을 보십시오.`
        : '';
      setLog(r.added.length || r.removed.length ? { added: r.added, removed: r.removed } : null);
      setDone(
        `주석 ${r.changed}칸을 갈아끼워 새 DSD 를 만들었습니다.` + spareTold + fsTold + rowTold
        + (r.blank.length ? ` 안 채운 칸 ${r.blank.length}개는 작년 글자가 그대로 남았습니다.` : '')
        + (r.skipped.length ? ` 손대지 못한 칸이 ${r.skipped.length}개 있습니다 — ${r.skipped[0].why}` : ''),
      );
      setMadeWith(xl);
    } catch (e) {
      setSay(e instanceof Error ? e.message : '만들지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  /** 완성본을 낸 그 엑셀을 표준주석엑셀로 — 내년 ② 가 수식을 이어받는다. */
  async function keep() {
    if (!madeWith) return;
    setSaving(true); setSaved(null);
    try {
      const b = await registerNoteBook(eng, madeWith);
      onBook(b);
      setSaved(`표준주석엑셀로 등록했습니다 — ${b.fileName}. FY${eng.fy + 1} 의 ② 가 이 파일의 수식을 이어받습니다.`);
    } catch (e) {
      setSay(e instanceof Error ? e.message : '등록하지 못했습니다.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card">
      <StepHead no="④" title="DSD 완성" when="보고서"
        line={<>검증이 끝난 주석 엑셀의 글자를 <b>작년 DSD 제자리에</b> 갈아끼워 올해 감사보고서(.dsd)를 냅니다 — 표 너비·정렬·글꼴은 그대로.</>}
        more={<>
          틀은 언제나 ① 에 올린 <b>작년 감사보고서</b>입니다 — ② 의 사전작성 DSD 는 넣지 않습니다(나갈 때 들고 가는 껍데기).
          시트 구성은 <b>{LAYOUT_LABEL[layout]}</b>으로 읽습니다. 안 채운 노란 칸이 남아 있으면 만들지 않습니다 — 작년 숫자가 올해 보고서로 나가는 것을 막으려고.
          감사보고서 본문(의견·기간)은 손대지 않으니 DART 편집기에서 고치십시오.
        </>}
      />

      <Opt label="채워 넣은 엑셀">
        <label className="btn-sm btn-sm-navy" style={{ cursor: 'pointer' }}>
          {xl ? '다른 파일' : '파일 고르기'}
          <input type="file" accept=".xlsx" style={{ display: 'none' }} onChange={(e) => { void takeXl(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
        {xl
          ? <span style={{ marginLeft: 8, color: 'var(--good)' }}>✓ <b>{xl.name}</b> · {Math.round(xl.bytes.length / 1024)}KB</span>
          : <span style={{ marginLeft: 8, color: 'var(--ink-3)', fontSize: 'var(--fs-1)' }}>③ 에서 고른 파일이 있으면 여기에도 그대로 잡힙니다</span>}
        {!roll && <div style={{ color: 'var(--warn)', fontSize: 'var(--fs-1)', marginTop: 4 }}>「다음 해로 이월」이 꺼져 있습니다 — ② 와 같게 두어야 자리가 맞습니다(위 작업 설정).</div>}
      </Opt>

      <Opt label="재무제표·표지" hint="「제 18(당) 기 2025년 12월 31일」 → 「제 19(당) 기 2026년 12월 31일」. 본문 서술 속의 연도는 건드리지 않습니다. 자본변동표는 작년 당기 묶음을 전기로 내리고 새 당기 묶음(당기초 = 전기말)을 붙입니다. 감사보고서 본문은 손대지 않고 몇 곳인지 알려 드립니다.">
        <label style={{ opacity: roll ? 1 : 0.5 }}>
          <input type="checkbox" checked={rollFs} disabled={!roll} onChange={(e) => setRollFs(e.target.checked)} />{' '}
          {borrow ? '다른 회사 틀 → 이 회사(이름·기수·연도 바꿈, 금액 비움, 전기는 회사 제시 전기 재무제표가 있으면 채움)' : half != null ? '같은 해 반기 → 기말로 바꿉니다(기수 그대로 · 6월 30일 → 12월 31일 · 당기·전반기 금액 비움, 전기말 그대로)' : '기수·연도를 올리고 재무제표 금액을 전기로 내립니다 — 엑셀에 BS·IS·CF·CE 시트가 있으면 당기 금액을 거기서 넣습니다'}
        </label>
        {roll && rollFs && !borrow && half == null && (
          <label style={{ display: 'block', marginTop: 4, fontSize: 'var(--fs-1)' }}>
            <input type="checkbox" checked={dropSce} onChange={(e) => setDropSce(e.target.checked)} />{' '}
            자본변동표 당기에서 엑셀 CE 시트에 금액이 없는 줄(없거나 모두 0)은 뺍니다(끄면 남기고 「-」)
          </label>
        )}
        {roll && !rollFs && <div style={{ color: 'var(--warn)', fontSize: 'var(--fs-1)', marginTop: 4 }}>꺼 두면 표지·재무제표·감사보고서 날짜가 작년 그대로 나갑니다(주석만 새 해).</div>}
      </Opt>

      {say && (
        <div style={{
          marginTop: 10, padding: '8px 11px', borderRadius: 'var(--r-sm)',
          background: 'var(--bad-bg)', color: 'var(--bad)', fontSize: 'var(--fs-2)', lineHeight: 1.6,
        }}>{say}</div>
      )}
      {done && (
        <div style={{
          marginTop: 10, padding: '9px 11px', borderRadius: 'var(--r-sm)',
          background: 'var(--good-bg)', color: 'var(--good)', fontSize: 'var(--fs-2)', lineHeight: 1.7,
        }}>
          {done}
          {log && <ChangeLog log={log} />}
          <div style={{ marginTop: 7, paddingTop: 7, borderTop: '1px solid currentColor', opacity: 0.85 }}>
            <b>다음에 할 일</b> — 내려받은 .dsd 를 <b>DART 편집기에서 열어</b> 확인하십시오.
            감사보고서 본문(의견·기간)은 손대지 않았으니 거기서 고치시면 됩니다.
          </div>
          {madeWith && !readOnly && (
            <div style={{ marginTop: 7, paddingTop: 7, borderTop: '1px solid currentColor', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <span>
                이 엑셀(<b>{madeWith.name}</b>)을 <b>표준주석엑셀</b>로 등록해 두면 FY{eng.fy + 1} 의 ② 가 수식을 이어받습니다.
                {book && <span style={{ opacity: 0.8 }}> 지금 등록된 것({book.fileName})을 바꿉니다.</span>}
              </span>
              <button className="btn-sm btn-sm-navy" style={{ marginLeft: 'auto' }} disabled={saving}
                onClick={() => void keep()}>
                {saving ? '올리는 중…' : book ? '표준주석엑셀 바꾸기' : '표준주석엑셀로 등록'}
              </button>
            </div>
          )}
          {saved && <div style={{ marginTop: 6 }}>{saved}</div>}
        </div>
      )}

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'flex-end', marginTop: 12 }}>
        <label style={{ fontSize: 'var(--fs-1)', color: force ? 'var(--bad)' : 'var(--ink-3)' }}>
          <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />{' '}
          안 채운 칸이 있어도 만들기
        </label>
        <button className="btn-p" disabled={busy} onClick={make}>
          {busy ? '만드는 중…' : 'DSD 내려받기'}
        </button>
      </div>
    </div>
  );
}

/**
 * ④ 가 지은·없앤 것의 목록 — **문단·표는 하나도 줄이지 않고**, 줄(행)은 5개씩 보이고 「전체 보기」로 다.
 *
 * 사람이 첫 열·문단 칸을 잘못 지워 무엇이 사라졌는지 알아챌 유일한 자리다. 예전엔 완료 문구에
 * 5개씩만 적어 넵튠 v24 의 각주·2.15 가 「…」 안에 숨었다(2026-12-22).
 */
function ChangeLog({ log }: { log: { added: string[]; removed: string[] } }) {
  const [all, setAll] = useState(false);
  const blocksIn = log.added.filter(isBlockLog);
  const blocksOut = log.removed.filter(isBlockLog);
  const rowsIn = log.added.filter((x) => !isBlockLog(x));
  const rowsOut = log.removed.filter((x) => !isBlockLog(x));
  const more = rowsIn.length > 5 || rowsOut.length > 5;
  const cut = (xs: string[]) => (all ? xs : xs.slice(0, 5));
  const line = (label: string, xs: string[], full = false) => xs.length > 0 && (
    <div style={{ marginTop: 4 }}>
      <b>{label} {xs.length}</b> — {(full ? xs : cut(xs)).join(' · ')}{!full && !all && xs.length > 5 ? ' …' : ''}
    </div>
  );
  return (
    <div style={{ marginTop: 7, paddingTop: 7, borderTop: '1px solid currentColor' }}>
      <b>줄 추가·삭제 기록</b>
      {(blocksIn.length > 0 || blocksOut.length > 0) && (
        <div style={{ marginTop: 4, padding: '5px 8px', background: '#fff', borderRadius: 'var(--r-sm)', color: 'var(--ink-1)' }}>
          {blocksOut.map((x) => <div key={`o${x}`}>➖ 뺀 {x}</div>)}
          {blocksIn.map((x) => <div key={`i${x}`}>➕ 넣은 {x}</div>)}
        </div>
      )}
      {line('지은 줄', rowsIn)}
      {line('없앤 줄', rowsOut)}
      {more && (
        <button className="btn-sm" style={{ marginTop: 5 }} onClick={() => setAll(!all)}>
          {all ? '접기 ▲' : '전체 보기 ▼'}
        </button>
      )}
      {rowsOut.length > 0 && <div style={{ marginTop: 4, opacity: 0.85 }}>없앤 줄이 뜻밖이면 엑셀에서 첫 열이 지워졌는지 보십시오.</div>}
    </div>
  );
}
