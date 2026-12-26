import { useState } from 'react';
import { api, local } from '../data.js';
import { Modal } from './bits.jsx';

/* Le code n'est demandé qu'une fois, puis gardé sur l'appareil. */
export function CodeForm({ onDone, admin = false }) {
  const [err, setErr] = useState(null), [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr(null);
    local.setCode(new FormData(e.currentTarget).get('code').trim(), '');
    try {
      const d = await api('auth');
      if (admin && d.role !== 'admin') throw new Error('Ce code ne permet que de fixer des objectifs');
      local.setCode(local.code(), d.role); onDone(d);
    } catch (x) { local.setCode(''); setErr(x.message); setBusy(false); }
  };
  return <form className="codeform" onSubmit={submit}>
    <input className="field" name="code" type="password" autoComplete="current-password" placeholder={admin ? 'Code admin' : 'Code de la squad'} aria-label="Code" autoFocus required />
    <button className="btn main" disabled={busy}>Valider</button>{err && <p className="err">{err}</p>}
  </form>;
}
export const AskCode = ({ onClose, onDone, admin }) => <Modal onClose={onClose} label="Code" className="small"><h2>Code de la squad</h2><CodeForm onDone={onDone} admin={admin} /></Modal>;
