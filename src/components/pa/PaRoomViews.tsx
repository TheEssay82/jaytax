// 결산지원 방 한 칸 — ① 요청자료 · ② 진행 현황 (연결 방은 ③ 종속회사 패키지까지)을 고른다. 인덕 화면과 회사 화면이 같이 쓴다.
import { useState } from 'react';
import type { PaRoom } from '../../lib/paApi';
import PaRequestBoard from './PaRequestBoard';
import PaProgress from './PaProgress';
import PaPackages from './PaPackages';

type View = 'req' | 'prog' | 'pkg';
const LS = 'pa.view';

export default function PaRoomViews({ room, staff, reloadSignal = 0 }: { room: PaRoom; staff: boolean; reloadSignal?: number }) {
  const consol = room.scope === '연결';
  const [stored, setView] = useState<View>(() => { const v = localStorage.getItem(LS); return v === 'prog' || v === 'pkg' ? v : 'req'; });
  const view: View = stored === 'pkg' && !consol ? 'req' : stored;
  const pick = (v: View) => { setView(v); localStorage.setItem(LS, v); };
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 6 }}>
        <button className={view === 'req' ? 'btn-p' : 'btn-sm'} onClick={() => pick('req')}>① 요청자료</button>
        <button className={view === 'prog' ? 'btn-p' : 'btn-sm'} onClick={() => pick('prog')}>② 진행 현황</button>
        {consol && <button className={view === 'pkg' ? 'btn-p' : 'btn-sm'} onClick={() => pick('pkg')}>③ 종속회사 패키지</button>}
      </div>
      {view === 'req' ? <PaRequestBoard key={room.key} room={room} staff={staff} reloadSignal={reloadSignal} />
        : view === 'prog' ? <PaProgress key={room.key} room={room} staff={staff} reloadSignal={reloadSignal} />
          : <PaPackages key={room.key} room={room} staff={staff} reloadSignal={reloadSignal} />}
    </div>
  );
}
