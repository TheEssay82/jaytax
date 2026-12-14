// ① 작년 보고서 칸 — PEF·유한회사 × 계속·초도감사 **표준 보고서 틀**(0235·0236 · dsdTemplate).
//   고르기: 서버의 비운 틀을 내려 「다른 회사 보고서를 틀로」 켠 채로 연다(초도감사 — NH이니어스현대 FY2026).
//   만들기: 지금 고른 작년 보고서에서 이름·주소·금액을 **브라우저에서** 지우고 그 결과만 올린다.
import { useState } from 'react';
import { contentsOf } from '../../lib/dsdWrite';
import { borrowSource } from '../../lib/dsdBorrow';
import { auditeeName, companyName } from '../../lib/dsdParse';
import { PLACEHOLDER, guessKind, partyCandidates, sanitizeDsd, repairTemplate, type TemplateKind, type AuditType } from '../../lib/dsdTemplate';
import { listTemplates, saveTemplate, deleteTemplate, templateBytes, type DsdTemplate } from '../../lib/dsdTemplateApi';
import { download } from './dsdUi';
import type { LoadedDsd, BorrowState } from './DsdShell';

/** 「표준 틀에서 고르기」 — 파일이 없을 때 파일 고르기 옆에 */
export function TemplatePick(
  { take, setBorrow, first }: {
    take: (f: File | undefined) => Promise<void>; setBorrow: (p: Partial<BorrowState>) => void;
    /** 작업 건이 제1기(신설)면 초도감사 틀을 앞에 */ first?: boolean;
  },
) {
  const [list, setList] = useState<DsdTemplate[] | null>(null);
  const [msg, setMsg] = useState('');
  async function open() {
    setMsg('');
    try {
      const all = await listTemplates();
      const want: AuditType = first ? '초도' : '계속';
      setList([...all.filter((t) => t.auditType === want), ...all.filter((t) => t.auditType !== want)]);
    } catch (e) { setMsg(e instanceof Error ? e.message : '틀 목록을 읽지 못했습니다.'); }
  }
  async function pick(t: DsdTemplate) {
    setMsg('');
    try {
      const bytes = repairTemplate(await templateBytes(t));   // 예전 틀의 머리 숫자(서식 버전 0.0 등) 되살리기 — 편집기 읽기 전용 막기
      await take(new File([bytes as BlobPart], t.fileName || `${t.title}.dsd`));
      setBorrow({ on: true, names: t.placeholder });
      setList(null);
    } catch (e) { setMsg(e instanceof Error ? e.message : '틀을 열지 못했습니다.'); }
  }
  return (
    <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
      {list == null
        ? <button className="btn-sm" onClick={() => void open()} title="작년 보고서가 없는 PEF·유한회사 — 계속감사·초도감사 틀">표준 틀에서 고르기</button>
        : list.length === 0
          ? <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>저장된 표준 틀이 없습니다. <button className="btn-sm" onClick={() => setList(null)}>닫기</button></span>
          : (
            <>
              {list.map((t) => (
                <button key={t.id} className="btn-sm btn-sm-navy" onClick={() => void pick(t)} title={`${t.baseNote} · 주석 ${t.noteCount}개`}>
                  {t.kind} · {t.auditType}감사 · {t.title}
                </button>
              ))}
              <button className="btn-sm" onClick={() => setList(null)}>닫기</button>
            </>
          )}
      {msg && <span style={{ fontSize: 'var(--fs-1)', color: 'var(--bad)' }}>{msg}</span>}
    </span>
  );
}

/** 「이 파일로 표준 틀 만들기」 — 작년 보고서를 고른 뒤, 다른 회사 틀이 꺼져 있을 때 */
export function TemplateMake({ dsd }: { dsd: LoadedDsd }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<TemplateKind>('PEF');
  const [audit, setAudit] = useState<AuditType>('계속');
  const [title, setTitle] = useState('');
  const [names, setNames] = useState('');
  const [parties, setParties] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState<DsdTemplate[]>([]);

  async function start() {
    setMsg(null);
    try {
      const xml = contentsOf(dsd.bytes);
      const ns = [...new Set([...borrowSource(xml).names, companyName(xml)].filter(Boolean))];
      const k = guessKind(auditeeName(xml));
      setKind(k);
      setTitle(`${k} 계속감사 표준 틀`);
      setNames(ns.join(', '));
      setParties(partyCandidates(xml, ns).join(', '));
      setSaved(await listTemplates().catch(() => []));
      setOpen(true);
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : '파일을 읽지 못했습니다.' }); }
  }
  const split = (s: string) => s.split(/[,，\n]/).map((x) => x.trim()).filter(Boolean);
  function make() {
    return sanitizeDsd(dsd.bytes, { names: split(names), parties: split(parties) });
  }
  function preview() {
    try {
      const r = make();
      download(r.bytes, `${title || kind}_미리보기.dsd`, 'application/octet-stream');
      setMsg({ ok: true, text: `미리보기를 내려받았습니다 — 이름 ${r.named}곳·금액 ${r.zeroed}곳을 지웠습니다. DART 편집기로 열어 남은 이름이 없는지 보십시오.` });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : '지우지 못했습니다.' }); }
  }
  async function save() {
    if (!title.trim()) { setMsg({ ok: false, text: '틀 이름을 적어 주십시오.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = make();
      const t = await saveTemplate({
        kind, auditType: audit, title: title.trim(), placeholder: PLACEHOLDER, noteCount: dsd.blocks.length, bytes: r.bytes,
        baseNote: `${dsd.company || dsd.name}${dsd.docFy ? ` FY${dsd.docFy}` : ''} 바탕`,
      });
      setSaved((s) => [t, ...s]);
      setMsg({ ok: true, text: `「${t.title}」을 저장했습니다 — 이름 ${r.named}곳·금액 ${r.zeroed}곳을 지운 파일만 올렸습니다(${r.partyMap.map(([a, b]) => `${a}→${b}`).join(' · ') || '상대방 없음'}).` });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : '저장하지 못했습니다.' }); }
    finally { setBusy(false); }
  }
  async function remove(t: DsdTemplate) {
    if (!window.confirm(`표준 틀 「${t.title}」을 지울까요? 되살릴 수 없습니다.`)) return;
    try { await deleteTemplate(t); setSaved((s) => s.filter((x) => x.id !== t.id)); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : '지우지 못했습니다.' }); }
  }

  if (!open) {
    return (
      <div style={{ marginTop: 6 }}>
        <button className="btn-sm" onClick={() => void start()} title="PEF·유한회사 — 이름·금액을 지운 틀을 서버에 둡니다">이 파일로 표준 틀 만들기</button>
        {msg && <span style={{ marginLeft: 8, fontSize: 'var(--fs-1)', color: msg.ok ? 'var(--good)' : 'var(--bad)' }}>{msg.text}</span>}
      </div>
    );
  }
  const row = { display: 'grid', gridTemplateColumns: '120px minmax(0, 1fr)', gap: 8, alignItems: 'start' } as const;
  return (
    <div style={{ marginTop: 8, padding: '9px 11px', borderRadius: 'var(--r-sm)', background: '#fff', border: '1px solid var(--rule)', fontSize: 'var(--fs-2)', display: 'grid', gap: 7 }}>
      <b style={{ color: 'var(--navy)' }}>표준 틀 만들기 — 이 파일에서 이름·주소·금액을 지우고, 지운 것만 서버에 둡니다</b>
      <div style={row}>
        <span>종류 · 감사 · 이름</span>
        <span style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <select className="btn-sm" value={kind} onChange={(e) => { const k = e.target.value as TemplateKind; setKind(k); setTitle((t) => t.replace(/^(PEF|유한회사)/, k)); }}>
            <option value="PEF">PEF</option><option value="유한회사">유한회사</option>
          </select>
          <select className="btn-sm" value={audit} onChange={(e) => { const a = e.target.value as AuditType; setAudit(a); setTitle((t) => t.replace(/(계속|초도)감사/, `${a}감사`)); }}>
            <option value="계속">계속감사</option><option value="초도">초도감사</option>
          </select>
          <input className="btn-sm" style={{ width: 240 }} value={title} onChange={(e) => setTitle(e.target.value)} />
        </span>
      </div>
      <div style={row}>
        <span>회사 이름 → {PLACEHOLDER}</span>
        <textarea rows={2} value={names} onChange={(e) => setNames(e.target.value)} style={{ width: '100%', fontSize: 'var(--fs-1)' }} />
      </div>
      <div style={row}>
        <span>상대방 → A사·B사…</span>
        <span>
          <textarea rows={3} value={parties} onChange={(e) => setParties(e.target.value)} style={{ width: '100%', fontSize: 'var(--fs-1)' }} />
          <span style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>사원·투자회사·특수관계자 — 찾은 것을 넣었습니다. 대표자 이름처럼 빠진 것은 쉼표로 더 적으십시오.</span>
        </span>
      </div>
      <div style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-3)' }}>
        금액·비율은 자릿수 모양만 두고 0 으로, 본점 주소·전화는 「○○」로 바꿉니다. 연도·기수·날짜는 두고(쓸 때 이 건에 맞춰 바뀝니다), 서술은 그대로라 쓸 때 고쳐 씁니다.
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
        <button className="btn-sm" onClick={preview} disabled={busy}>지운 파일 미리 내려받기</button>
        <button className="btn-sm btn-sm-navy" onClick={() => void save()} disabled={busy}>{busy ? '올리는 중…' : '지우고 서버에 저장'}</button>
        <button className="btn-sm" onClick={() => setOpen(false)}>닫기</button>
      </div>
      {msg && <div style={{ fontSize: 'var(--fs-1)', color: msg.ok ? 'var(--good)' : 'var(--bad)' }}>{msg.text}</div>}
      {saved.length > 0 && (
        <div style={{ fontSize: 'var(--fs-1)', color: 'var(--ink-2)' }}>
          저장된 틀:{' '}
          {saved.map((t) => (
            <span key={t.id} style={{ marginRight: 10 }}>
              {t.kind} · {t.auditType}감사 · {t.title} <span style={{ color: 'var(--ink-3)' }}>({t.baseNote})</span>{' '}
              <button className="btn-sm btn-sm-del" onClick={() => void remove(t)}>지우기</button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
