import { useState } from 'react';
import { isFFA, modeFr, perfVal, resultWord, scoreText } from '../core/match.js';
import { matchSquadMates } from '../core/sessions.js';
import { squadIndex, getState } from '../data.js';
import { Ago, Agent, RR, Score, cx, mapBg } from './bits.jsx';
import { MatchModal } from './MatchModal.jsx';

export function MatchRow({ M, self, onOpen }) {
  const pv = perfVal(M.me), mates = getState().squad ? matchSquadMates(M, squadIndex(), self) : [];
  return (
    <button type="button" className={cx('match', M.result)} style={mapBg(M.map)} onClick={() => onOpen(M)}>
      <Agent name={M.me.agent} size={44} />
      <span className="what"><b>{M.map}</b><small>{modeFr(M.mode)} · <Ago ms={M.startedMs} />{mates.length > 0 && <> · avec {mates.map((x) => x.name).join(', ')}</>}</small></span>
      <span className="kda">{M.me.k}<i>/</i>{M.me.d}<i>/</i>{M.me.a}</span>
      <span className="perf">{pv.v}<small>{pv.ps ? 'perf' : 'ACS'}</small></span>
      <span className="res">{isFFA(M) ? resultWord(M) : scoreText(M)}</span>
      <RR rr={M.rr} />
      <Score v={M.me.score100} />
    </button>
  );
}
export function MatchList({ p, list, step = 20 }) {
  const [n, setN] = useState(step), [open, setOpen] = useState(null);
  return (
    <>
      <div className="matches">{list.slice(0, n).map((M) => <MatchRow key={M.id} M={M} self={p.key} onOpen={setOpen} />)}</div>
      {list.length > n && <button type="button" className="btn wide" onClick={() => setN(n + step * 2)}>Plus de parties</button>}
      {open && <MatchModal p={p} M={open} onClose={() => setOpen(null)} />}
    </>
  );
}
