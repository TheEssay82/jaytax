// 회사 목록 위 「구분」·「담당」 거르기 두 줄 — 주석·DSD 관리와 일반조서 관리가 같이 쓴다(사용자 2026-12-14).
// 칩 숫자는 부르는 쪽이 「나머지 거르기를 건 상태」로 세어서 넘긴다.
import { useEffect, useState } from 'react';
import { KIND_GROUPS, AUDIT_CPAS, kindGroupOf, cpaGroupOf, type KindGroup } from '../../lib/auditKind';
import { listDsdFacets, type DsdFacetOf } from '../../lib/dsdApi';

const chip = (on: boolean, n: number) => ({
  display: 'inline-flex', alignItems: 'center', gap: 5, cursor: n ? 'pointer' : 'default', fontFamily: 'inherit', fontSize: 'var(--fs-1)',
  border: `1px solid ${on ? 'var(--navy)' : 'var(--rule)'}`, background: on ? 'var(--navy-bg)' : '#fff', color: 'var(--ink-2)',
  fontWeight: on ? 700 : 400, borderRadius: 999, padding: '2px 10px', opacity: n ? 1 : 0.45,
} as const);

export default function KindCpaChips({ kind, cpa, kindCounts, cpaCounts, onKind, onCpa }: {
  kind: KindGroup | null; cpa: string | null;
  kindCounts: Map<KindGroup, number>; cpaCounts: Map<string, number>;
  onKind: (k: KindGroup | null) => void; onCpa: (c: string | null) => void;
}) {
  const cpaKeys = [...AUDIT_CPAS, ...(cpaCounts.get('기타') ? ['기타'] : [])];
  const row = { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center', marginBottom: 6 } as const;
  const head = { fontSize: 'var(--fs-1)', color: 'var(--ink-3)', width: 34 } as const;
  return (
    <>
      <div style={row}>
        <span style={head}>구분</span>
        <button style={chip(!kind, 1)} onClick={() => onKind(null)}>전체</button>
        {KIND_GROUPS.map(({ key, label }) => {
          const n = kindCounts.get(key) ?? 0;
          return (
            <button key={key} style={chip(kind === key, n)} disabled={!n && kind !== key} title={`${label}만 보기 — 다시 누르면 전체`}
              onClick={() => onKind(kind === key ? null : key)}>{label} {n}</button>
          );
        })}
      </div>
      <div style={row}>
        <span style={head}>담당</span>
        <button style={chip(!cpa, 1)} onClick={() => onCpa(null)}>전체</button>
        {cpaKeys.map((c) => {
          const n = cpaCounts.get(c) ?? 0;
          return (
            <button key={c} style={chip(cpa === c, n)} disabled={!n && cpa !== c}
              title={c === '지정' ? '지정감사(담당 「법인(지정)」)만 보기' : c === '기타' ? '계약 담당이 없거나 넷 밖인 건' : `${c} 회계사 담당만 보기`}
              onClick={() => onCpa(cpa === c ? null : c)}>{c} {n}</button>
          );
        })}
      </div>
    </>
  );
}

/**
 * 거르기 상태 · 구분/담당 읽기 · 칩까지 한 벌로 — 목록이 이미 있는 화면에 붙일 때(조회서 네 탭, 사용자 2026-12-16).
 * keyOf 가 entityId 를 못 주는(거래처 마스터에 안 이어진) 줄은 구분이 없다 → 구분을 고르면 빠지고, 담당은 「기타」.
 */
export function useKindCpaFilter<T>(rows: T[], keyOf: (r: T) => { fy: number; entityId: string | null }) {
  const [kind, setKind] = useState<KindGroup | null>(null);
  const [cpa, setCpa] = useState<string | null>(null);
  const [facetOf, setFacetOf] = useState<DsdFacetOf | null>(null);
  const fys = [...new Set(rows.map((r) => keyOf(r).fy))].sort().join(',');
  useEffect(() => {
    if (!fys) return;
    let live = true;
    void listDsdFacets(fys.split(',').map(Number)).then((f) => { if (live) setFacetOf(() => f); }).catch(() => undefined);
    return () => { live = false; };
  }, [fys]);
  const facet = (r: T) => {
    const k = keyOf(r);
    const f = k.entityId && facetOf ? facetOf(k.fy, k.entityId) : { kind: null, cpa: null };
    return { kind: f.kind, cpa: f.cpa, kg: k.entityId ? kindGroupOf(f.kind) : null, cg: cpaGroupOf(f.cpa) };
  };
  const passK = (r: T) => !kind || facet(r).kg === kind;
  const passC = (r: T) => !cpa || facet(r).cg === cpa;
  const kindCounts = new Map<KindGroup, number>();
  const cpaCounts = new Map<string, number>();
  for (const r of rows) {
    const f = facet(r);
    if (f.kg && passC(r)) kindCounts.set(f.kg, (kindCounts.get(f.kg) ?? 0) + 1);
    if (passK(r)) cpaCounts.set(f.cg, (cpaCounts.get(f.cg) ?? 0) + 1);
  }
  const chips = facetOf
    ? <KindCpaChips kind={kind} cpa={cpa} kindCounts={kindCounts} cpaCounts={cpaCounts} onKind={setKind} onCpa={setCpa} />
    : null;
  // sig — useMemo 의존값으로(거르기·읽은 값이 바뀔 때만 다시 센다)
  return { pass: (r: T) => passK(r) && passC(r), chips, facet, active: !!(kind || cpa), sig: `${kind}|${cpa}|${facetOf ? 1 : 0}` };
}
