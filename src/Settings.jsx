import { useEffect, useRef, useState } from 'react';
import { api, local, pull, useStore } from './data.js';
import { mark } from './router.js';
import { Roster } from './Roster.jsx';
import { CodeForm } from './ui/AskCode.jsx';
import { Ago, Empty, Loading, Section, Tabs, plural } from './ui/bits.jsx';

export default function Settings() {
  const [tab, setTab] = useState(() => new URLSearchParams(window.location.search).get('vue') || 'squad'), squad = useStore((s) => s.squad), [role, setRole] = useState(local.role());
  const go = (t) => { setTab(t); mark('/reglages?vue=' + t); };
  if (!squad) return <main><Loading /></main>;
  return <main className="settings">
    <Tabs value={tab} onChange={go} items={[['squad', 'Squad'], ['cle', 'Ma clé'], ['donnees', 'Données']]} />
    {tab === 'cle' ? <OwnKey /> : role !== 'admin' ? <Section title="Réservé à l'admin"><CodeForm admin onDone={(d) => setRole(d.role)} /></Section> : tab === 'squad' ? <Roster /> : <Data onOut={() => { local.setCode(''); setRole(''); }} />}
  </main>;
}

function OwnKey() {
  const [has, setHas] = useState(!!local.ownKey()), [err, setErr] = useState(null), [busy, setBusy] = useState(false);
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setErr(null);
    local.setOwnKey(new FormData(e.currentTarget).get('key').trim());
    try { await api('key', { own: true }); setHas(true); } catch (x) { local.setOwnKey(''); setErr(x.message); }
    setBusy(false);
  };
  return <Section title="Clé HenrikDev">
    {has ? <div className="row"><p>Ta clé est active sur cet appareil. Elle sert à tes recherches, sans toucher à la limite de la squad.</p><button type="button" className="btn danger" onClick={() => { local.setOwnKey(''); setHas(false); }}>Retirer</button></div>
      : <form className="codeform" onSubmit={save}><input className="field" name="key" type="password" placeholder="HDEV-…" aria-label="Clé HenrikDev" autoComplete="off" required /><button className="btn main" disabled={busy}>Activer</button>{err && <p className="err">{err}</p>}
        <p className="hint">Elle reste dans ton navigateur. <a href="https://api.henrikdev.xyz/dashboard/" target="_blank" rel="noreferrer">Obtenir une clé</a></p></form>}
  </Section>;
}

function Data({ onOut }) {
  const [st, setSt] = useState(null), [err, setErr] = useState(null), [msg, setMsg] = useState(null), [busy, setBusy] = useState(null), file = useRef(null), at = useStore((s) => s.at);
  const load = () => api('auth').then((d) => setSt(d.status), (e) => setErr(e.message));
  useEffect(() => { load(); }, [at]);
  const run = (name, fn) => async () => { setBusy(name); setMsg(null); setErr(null); try { setMsg(await fn()); load(); } catch (e) { setErr(e.message); } setBusy(null); };
  const bring = (body) => run('import', async () => { const d = await api('import', { method: 'POST', body }); await pull(); return `${plural(d.parties, 'partie')} pour ${plural(d.joueurs, 'joueur')}`; })();
  const save = run('export', async () => { const r = await api('export', { raw: true }), a = document.createElement('a'); a.href = URL.createObjectURL(await r.blob()); a.download = `cosmo-${new Date().toISOString().slice(0, 10)}.json.gz`; a.click(); return null; });
  if (!st) return err ? <Empty>{err}</Empty> : <Loading />;
  const row = (label, ok, text) => <li className={ok ? 'ok' : 'no'}><span>{label}</span><b>{text}</b></li>;
  return <>
    <Section title="État" right={<button type="button" className="btn small" disabled={!!busy} onClick={run('tick', async () => { const d = await api('tick?force=1', { method: 'POST' }); return d.skipped ? d.skipped : plural(d.added, 'nouvelle partie').replace('nouvelle parties', 'nouvelles parties'); })}>Actualiser</button>}>
      <ul className="status">
        {row('Stockage', st.storage !== 'none', { redis: 'Redis', files: 'Fichiers locaux', none: 'Absent' }[st.storage] || st.storage)}
        {row('Clé HenrikDev', st.henrik, st.henrik ? 'Active' : 'HENRIK_KEY manquante')}
        {row('Dernière mise à jour', Date.now() - st.at < 180000, st.at ? <Ago ms={st.at} /> : 'Jamais')}
        {row('Minuteur', st.cron, st.cron ? 'Protégé' : 'CRON_SECRET manquant')}
        {row('Récaps Discord', st.discord, st.discord ? 'Actifs' : 'Coupés')}
        {st.last && st.last.errors.slice(0, 4).map((e) => <li key={e} className="no"><span>{e}</span></li>)}
      </ul></Section>
    <Section title="Données">
      <div className="row">
        <button type="button" className="btn main" disabled={!!busy} onClick={() => bring()}>{busy === 'import' ? 'Import en cours' : 'Reprendre l\'ancien site'}</button>
        <button type="button" className="btn" disabled={!!busy} onClick={save}>Télécharger une sauvegarde</button>
        <button type="button" className="btn" disabled={!!busy} onClick={() => file.current.click()}>Restaurer</button>
        <input ref={file} type="file" accept=".gz,.json,application/gzip,application/json" hidden onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) bring(f); }} />
      </div>
      {msg && <p className="up" role="status">{msg}</p>}{err && <p className="err" role="alert">{err}</p>}
    </Section>
    <button type="button" className="btn" onClick={onOut}>Se déconnecter</button>
  </>;
}
