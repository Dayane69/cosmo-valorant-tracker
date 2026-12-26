// L'éditeur de la squad : on clique une carte, on la modifie, c'est enregistré.
import { useEffect, useRef, useState } from 'react';
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { AGENT_LIST, giphyVariants } from './core/assets.js';
import { keyOf } from './core/pack.js';
import { api, getState, player, pull, useStore } from './data.js';
import { Card, Face } from './ui/Card.jsx';
import { Icon, cx } from './ui/bits.jsx';

const COLORS = ['#74e0dd', '#5b9df0', '#9085e9', '#d55181', '#e0707a', '#e07b2c', '#e3b341', '#6fcf9b', '#9aa7b2', '#e6edf3'];
let seq = 0;
const tagIds = (list) => list.map((m) => ({ ...m, _id: ++seq }));
const clean = ({ _id, _was, _new, ...m }) => m;
const full = (m) => (m.tag ? `${m.name}#${m.tag}` : m.name);

/* Un lien Giphy de page ou de partage devient l'adresse du GIF lui-même. */
export function gifUrl(raw) {
  const s = String(raw || '').trim(), page = s.match(/giphy\.com\/(?:gifs|clips|stickers|embed)\/(?:[^/?#]*-)?([A-Za-z0-9]{6,})(?:[/?#]|$)/);
  return page ? `https://media.giphy.com/media/${page[1]}/giphy.gif` : s;
}
export const splitId = (s) => { const i = s.lastIndexOf('#'); return i > 0 && i < s.length - 1 ? { name: s.slice(0, i).trim(), tag: s.slice(i + 1).trim() } : null; };

export function Roster() {
  const [draft, setDraft] = useState(() => { const { squad } = getState(); return { members: tagIds(squad.members), guests: tagIds(squad.guests) }; });
  const [sel, setSel] = useState(null), [saving, setSaving] = useState('ok'), [undo, setUndo] = useState(null), timer = useRef(0), latest = useRef(draft), chain = useRef(Promise.resolve());
  useStore((s) => s.meta);
  latest.current = draft;

  const push = () => {
    clearTimeout(timer.current); timer.current = 0;
    chain.current = chain.current.then(async () => {
      const d = latest.current;
      setSaving('…');
      try {
        const r = await api('roster', { method: 'PUT', body: { region: getState().squad.region, members: d.members.filter((m) => m.tag).map(clean), guests: d.guests.filter((m) => m.tag).map(clean) } });
        await pull(r.v); setSaving(timer.current ? '…' : 'ok');
      } catch (e) { setSaving(e.message); }
    });
  };
  const change = (next, now) => { setDraft(next); latest.current = next; setSaving('…'); clearTimeout(timer.current); timer.current = setTimeout(push, now ? 0 : 700); };
  useEffect(() => () => { if (timer.current) push(); }, []);

  const list = (id) => (draft.members.some((m) => m._id === id) ? 'members' : 'guests');
  const cur = [...draft.members, ...draft.guests].find((m) => m._id === sel) || null;
  const edit = (patch, now) => { const L = list(sel); change({ ...draft, [L]: draft[L].map((m) => (m._id === sel ? { ...m, ...patch } : m)) }, now); };
  const back = (text) => { setUndo({ text, draft }); };
  const remove = () => { const L = list(sel); back(`${cur.name || 'Carte'} retiré`); change({ ...draft, [L]: draft[L].filter((m) => m._id !== sel) }, true); setSel(null); };
  /* Un membre qui passe invité garde sa carte de côté, pour revenir tel quel. */
  const move = () => {
    const L = list(sel), T = L === 'members' ? 'guests' : 'members';
    const { agent, role, uuid, customImg, was, mono, ...rest } = cur;
    const next = T === 'guests' ? { ...rest, was: { agent, role, uuid, customImg } } : { ...rest, ...(was || {}) };
    back(T === 'guests' ? `${cur.name} est invité` : `${cur.name} rejoint la squad`);
    change({ ...draft, [L]: draft[L].filter((m) => m._id !== sel), [T]: [...draft[T], next] }, true);
  };
  const add = () => { const m = { _id: ++seq, _new: true, name: '', tag: '', color: COLORS[draft.members.length % COLORS.length] }; setDraft({ ...draft, members: [...draft.members, m] }); setSel(m._id); };
  const close = () => { if (cur && !cur.tag) setDraft({ members: draft.members.filter((m) => m.tag), guests: draft.guests.filter((m) => m.tag) }); setSel(null); };

  const sensors = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
  const drop = ({ active, over }) => { if (!over || active.id === over.id) return; const at = (id) => draft.members.findIndex((m) => m._id === id); change({ ...draft, members: arrayMove(draft.members, at(active.id), at(over.id)) }, true); };

  return <div className={cx('roster', cur && 'editing')}>
    <div className="pool">
      <p className={cx('save', saving !== 'ok' && saving !== '…' && 'err')} role="status">{saving === 'ok' ? 'Tout est enregistré' : saving === '…' ? 'Enregistrement' : <>{saving} <button type="button" className="btn small" onClick={push}>Réessayer</button></>}</p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={drop}>
        <SortableContext items={draft.members.map((m) => m._id)} strategy={rectSortingStrategy}>
          <div className="minis">{draft.members.map((m) => <Mini key={m._id} m={m} on={m._id === sel} onPick={() => (sel === m._id ? close() : setSel(m._id))} />)}
            <button type="button" className="add" onClick={add}><Icon d="M12 4v16M4 12h16" size={26} />Ajouter</button></div>
        </SortableContext>
      </DndContext>
      {draft.guests.length > 0 && <><h3>Invités</h3><div className="guests">{draft.guests.map((g) => <button key={g._id} type="button" className={cx(g._id === sel && 'on')} onClick={() => setSel(g._id === sel ? null : g._id)}>{g.name}</button>)}</div></>}
    </div>
    {cur && <Editor key={cur._id} m={cur} guest={list(sel) === 'guests'} onEdit={edit} onMove={move} onRemove={remove} onClose={close} taken={[...draft.members, ...draft.guests].filter((x) => x._id !== sel).map(keyOf)} />}
    {undo && <Undo {...undo} onUndo={() => { change(undo.draft, true); setUndo(null); }} onGone={() => setUndo(null)} />}
  </div>;
}

function Undo({ text, draft, onUndo, onGone }) {
  useEffect(() => { const t = setTimeout(onGone, 8000); return () => clearTimeout(t); }, [draft]);
  return <div className="toast" role="status">{text}<button type="button" onClick={onUndo}>Annuler</button></div>;
}

function Mini({ m, on, onPick }) {
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({ id: m._id });
  return <button ref={setNodeRef} type="button" {...attributes} {...listeners} aria-pressed={on} className={cx('mini', on && 'on', isDragging && 'drag')} style={{ transform: CSS.Transform.toString(transform), transition }} onClick={onPick}><Face member={{ ...m, name: m.name || '?' }} size="100%" /><span>{m.name || 'Nouveau'}</span></button>;
}

function Editor({ m, guest, onEdit, onMove, onRemove, onClose, taken }) {
  const [id, setId] = useState(full(m)), [check, setCheck] = useState(null), [look, setLook] = useState(m.customImg ? 'gif' : 'agent'), [gif, setGif] = useState(m.customImg || ''), [bad, setBad] = useState(false), [old, setOld] = useState('');
  const ask = useRef(0);
  /* On vérifie le pseudo chez Riot, et on garde l'ancien : c'est lui qui retrouve les parties passées. */
  const confirm = async () => {
    const p = splitId(id);
    if (!id.trim() || id.trim() === full(m)) return;
    if (!p) return setCheck({ err: 'Il manque le #TAG' });
    if (taken.includes(keyOf(p))) return setCheck({ err: 'Déjà dans la squad' });
    const n = ++ask.current, had = m.tag ? [full(m)] : [];
    const put = (x) => { const alias = [...new Set([...had, ...(m.alias || [])])].filter((a) => a.toLowerCase() !== keyOf(x)); onEdit({ name: x.name, tag: x.tag, alias }, true); setId(`${x.name}#${x.tag}`); };
    setCheck({ wait: true });
    try { const d = await api('lookup?id=' + encodeURIComponent(id), { own: true }); if (n !== ask.current) return; put(d); setCheck({ ok: `Niveau ${d.level}` }); }
    catch (e) { if (n !== ask.current) return; if (e.status === 404) return setCheck({ err: 'Joueur introuvable' }); put(p); setCheck({ err: 'Non vérifié : ' + e.message }); }
  };
  const setImg = (raw) => { setGif(raw); setBad(false); const u = gifUrl(raw); if (!u) onEdit({ customImg: undefined }); else if (/^https:\/\/\S+$/.test(u)) onEdit({ customImg: u }); };
  const addOld = () => { const p = splitId(old); if (!p) return; onEdit({ alias: [...new Set([...(m.alias || []), `${p.name}#${p.tag}`])].slice(0, 5) }, true); setOld(''); };
  const known = m.tag && player(keyOf(m)), preview = known ? { ...known, member: m, series: known.series } : { key: 'x', member: { ...m, name: m.name || 'Pseudo' }, series: [] };
  const v = giphyVariants(m.customImg);
  return <aside className="editor">
    <button className="close" type="button" onClick={onClose} aria-label="Fermer"><Icon d="M5 5l14 14M19 5L5 19" /></button>
    {!guest && <div className="show"><Card p={preview} /></div>}
    <div className="fields">
      <label>Pseudo Riot<input className="field" value={id} placeholder="Pseudo#TAG" autoFocus={!m.tag} spellCheck="false" autoComplete="off" onChange={(e) => { setId(e.target.value); setCheck(null); }} onBlur={confirm} onKeyDown={(e) => e.key === 'Enter' && confirm()} />
        {check && <small className={check.err ? 'dn' : check.ok ? 'up' : ''}>{check.err || check.ok || 'Vérification'}</small>}</label>
      {!guest && <>
        <div className="pair"><label>Surnom<input className="field" value={m.agent || ''} maxLength="40" onChange={(e) => onEdit({ agent: e.target.value })} /></label>
          <label>Devise<input className="field" value={m.role || ''} maxLength="40" onChange={(e) => onEdit({ role: e.target.value })} /></label></div>
        <div className="looks"><div className="tabs small" role="tablist">{[['gif', 'GIF ou image'], ['agent', 'Agent']].map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={look === k} className={look === k ? 'on' : ''} onClick={() => setLook(k)}>{l}</button>)}</div>
          {look === 'gif' ? <><input className="field" type="url" value={gif} placeholder="Colle un lien Giphy ou une image" aria-label="Lien du GIF" onChange={(e) => setImg(e.target.value)} onPaste={(e) => { e.preventDefault(); setImg(e.clipboardData.getData('text')); }} />
            {m.customImg && !v && <img src={m.customImg} alt="" hidden onError={() => setBad(true)} />}{bad && <small className="dn">Cette image ne s'ouvre pas</small>}</>
            : <div className="agents">{AGENT_LIST.map((a) => <button key={a.uuid} type="button" title={a.name} aria-pressed={!m.customImg && m.uuid === a.uuid} className={cx(!m.customImg && m.uuid === a.uuid && 'on')} onClick={() => { setGif(''); onEdit({ uuid: a.uuid, customImg: undefined, ...(m.agent ? {} : { agent: a.name, role: a.role }) }); }}><img src={a.icon} alt={a.name} loading="lazy" /></button>)}</div>}</div>
      </>}
      <div className="colors" role="radiogroup" aria-label="Couleur">{COLORS.map((c) => <button key={c} type="button" role="radio" aria-checked={m.color === c} aria-label={c} className={cx(m.color === c && 'on')} style={{ background: c }} onClick={() => onEdit({ color: c })} />)}<input type="color" value={/^#[0-9a-f]{6}$/i.test(m.color) ? m.color : '#9aa7b2'} aria-label="Autre couleur" onChange={(e) => onEdit({ color: e.target.value })} /></div>
      <div className="olds"><span>Anciens pseudos</span>{(m.alias || []).map((a) => <button key={a} type="button" onClick={() => onEdit({ alias: m.alias.filter((x) => x !== a) }, true)} aria-label={`Retirer ${a}`}>{a}<Icon d="M6 6l12 12M18 6L6 18" size={11} /></button>)}
        {(m.alias || []).length < 5 && <input className="field" value={old} placeholder="Pseudo#TAG" aria-label="Ajouter un ancien pseudo" onChange={(e) => setOld(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addOld()} onBlur={addOld} />}</div>
      {m.tag && <div className="row"><button type="button" className="btn" onClick={onMove}>{guest ? 'Mettre dans la squad' : 'Passer en invité'}</button><button type="button" className="btn danger" onClick={onRemove}>Supprimer</button></div>}
    </div>
  </aside>;
}
