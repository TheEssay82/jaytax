// 결산지원 방 한 칸 — ① 요청자료 · ② 진행 현황을 고른다. 인덕 화면과 회사 화면이 같이 쓴다.
import { useState } from 'react';
import type { PaRoom } from '../../lib/paApi';
import PaRequestBoard from './PaRequestBoard';
import PaProgress from './PaProgress';

type View = 'req' | 'prog';
const LS = 'pa.view';

export default function PaRoomViews({ room, staff, reloadSignal = 0 }: { room: PaRoom; staff: boolean; reloadSignal?: number }) {
  const [view, setView] = useState<View>(() => (localStorage.getItem(LS) === 'prog' ? 'prog' : 'req'));
  const pick = (v: View) => { setView(v); localStorage.setItem(LS, v); };
  return (
    <div style={{ display: 'grid', gap: 12 }}>
      <div style={{ display: 'flex', gap: 6 }}>
        <button className={view === 'req' ? 'btn-p' : 'btn-sm'} onClick={() => pick('req')}>① 요청자료</button>
        <button className={view === 'prog' ? 'btn-p' : 'btn-sm'} onClick={() => pick('prog')}>② 진행 현황</button>
      </div>
      {view === 'req'
        ? <PaRequestBoard key={room.key} room={room} staff={staff} reloadSignal={reloadSignal} />
        : <PaProgress key={room.key} room={room} staff={staff} reloadSignal={reloadSignal} />}
    </div>
  );
}
