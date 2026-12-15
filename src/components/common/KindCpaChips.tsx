// 회사 목록 위 「구분」·「담당」 거르기 두 줄 — 주석·DSD 관리와 일반조서 관리가 같이 쓴다(사용자 2026-12-14).
// 칩 숫자는 부르는 쪽이 「나머지 거르기를 건 상태」로 세어서 넘긴다.
import { KIND_GROUPS, AUDIT_CPAS, type KindGroup } from '../../lib/auditKind';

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
