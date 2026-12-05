// 일반조서 용어 — 점선 밑줄, 마우스를 올리면 풀이(gwpTerms). 「?」 도움말의 용어 풀이 표도 여기.
import type { ReactNode } from 'react';
import { GWP_TERMS, termDesc } from '../../lib/gwpTerms';

/** <Term k="판">판 기록</Term> — 글자는 children(없으면 k), 풀이는 용어집의 k. */
export function Term({ k, children }: { k: string; children?: ReactNode }) {
  const d = termDesc(k);
  if (!d) return <>{children ?? k}</>;
  return (
    <span title={`${k} — ${d}`} style={{ textDecoration: 'underline dotted', textUnderlineOffset: 3, cursor: 'help' }}>
      {children ?? k}
    </span>
  );
}

export function TermTable() {
  return (
    <table className="tbl" style={{ fontSize: 'var(--fs-1)', marginTop: 6 }}>
      <tbody>
        {GWP_TERMS.map((t) => (
          <tr key={t.term}>
            <td style={{ width: 150, fontWeight: 700, whiteSpace: 'nowrap', verticalAlign: 'top' }}>{t.term}</td>
            <td style={{ color: 'var(--ink-2)', lineHeight: 1.6 }}>{t.desc}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
