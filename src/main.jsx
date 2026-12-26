import { Component, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/saira/wdth.css';
import './app.css';
import { parseShareTarget } from './core/sessions.js';
import { start, useStore } from './data.js';
import { link, mark, parseProfile, profilePath, usePath } from './router.js';
import { Home } from './Home.jsx';
import { Profile } from './Profile.jsx';
import { Hub, TOOLS } from './tools/Hub.jsx';
import { Empty, Loading, cx } from './ui/bits.jsx';

const Settings = lazy(() => import('./Settings.jsx'));

/* Les anciens liens de session (?s=Pseudo%23tag&t=…) restent valables. */
const shared = parseShareTarget(window.location.search);
if (shared) mark(profilePath(shared) + '?vue=sessions');

function Fresh() {
  const at = useStore((s) => s.at), error = useStore((s) => s.error), [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 5000); return () => clearInterval(t); }, []);
  if (!at && !error) return null;
  const s = Math.max(0, Math.round((Date.now() - at) / 1000)), late = error || s > 240;
  const text = error ? 'hors ligne' : s < 90 ? 'à jour' : s < 5400 ? `il y a ${Math.round(s / 60)} min` : `il y a ${Math.round(s / 3600)} h`;
  return <span className={cx('fresh', late && 'late')} title={error || new Date(at).toLocaleTimeString('fr-FR')}>{text}</span>;
}

function Search() {
  const [v, setV] = useState('');
  const go = (e) => { e.preventDefault(); const i = v.lastIndexOf('#'); if (i < 1) return; link(profilePath({ name: v.slice(0, i).trim(), tag: v.slice(i + 1).trim() })).onClick(e); setV(''); };
  return <form className="search" onSubmit={go} role="search"><input value={v} onChange={(e) => setV(e.target.value)} placeholder="Pseudo#TAG" aria-label="Chercher un joueur" pattern=".+#.+" spellCheck="false" /></form>;
}

class Guard extends Component {
  state = { e: null };
  static getDerivedStateFromError(e) { return { e }; }
  componentDidUpdate(prev) { if (prev.at !== this.props.at && this.state.e) this.setState({ e: null }); }
  render() { return this.state.e ? <main><Empty>Cette page a planté. <button type="button" className="btn small" onClick={() => window.location.reload()}>Recharger</button></Empty></main> : this.props.children; }
}

function App() {
  const path = usePath(), [page, sub] = path.split('?')[0].split('/').slice(1), squad = useStore((s) => s.squad), error = useStore((s) => s.error);
  const tool = page === 'outils' && TOOLS[sub], id = page === 'joueur' && parseProfile(path.split('?')[0]);
  const Tool = tool && tool[1];
  return <>
    <header className="top">
      <a className="brand" {...link('/')} aria-label="Cosmo Tracker, accueil"><img src="/emblem.webp" alt="" width="50" height="40" /><img className="word" src="/wordmark.webp" alt="Cosmo" width="114" height="20" /></a>
      <Fresh />
      <Search />
      <nav><a {...link('/outils')} aria-current={page === 'outils' ? 'page' : undefined}>Outils</a><a {...link('/reglages')} aria-current={page === 'reglages' ? 'page' : undefined}>Réglages</a></nav>
    </header>
    <Guard at={path}>
      <Suspense fallback={<main><Loading /></main>}>
        {!squad && error ? <main><Empty>{error}</Empty></main>
          : id ? <Profile key={path.split('?')[0]} id={id} session={shared && shared.name === id.name ? shared : null} />
            : tool ? <main className={'tool ' + sub}><h1><a {...link('/outils')}>Outils</a>{tool[0]}</h1>{squad ? <Tool /> : <Loading />}</main>
              : page === 'outils' ? <Hub /> : page === 'reglages' ? <Settings /> : <Home />}
      </Suspense>
    </Guard>
    <footer>Cosmo Tracker n'est pas affilié à Riot Games.</footer>
  </>;
}
start();
createRoot(document.getElementById('root')).render(<App />);
