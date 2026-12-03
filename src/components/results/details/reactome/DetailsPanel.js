import React from 'react';
import { ROLES, ROLE_LABEL } from './data';

const UNIPROT = /^([OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9]([A-Z][A-Z0-9]{2}[0-9]){1,2})(-\d+)?$/;

function identifierLink(gnode) {
  const id = gnode && gnode.identifier;
  if (!id) return null;
  let url = null;
  if (UNIPROT.test(id)) url = `https://www.uniprot.org/uniprotkb/${id}`;
  else if (gnode.schemaClass === 'SimpleEntity' && /^\d+$/.test(String(id))) url = `https://www.ebi.ac.uk/chebi/searchId.do?chebiId=CHEBI:${id}`;
  const label = gnode.schemaClass === 'SimpleEntity' && /^\d+$/.test(String(id)) ? `ChEBI:${id}` : id;
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">{label}</a> : <span>{label}</span>;
}

function compartmentOf(name) {
  const m = String(name || '').match(/\[([^\]]+)\]\s*$/);
  return m ? m[1] : null;
}

function ItemButton({ children, onClick, title }) {
  return <button className="rd-item" onClick={onClick} title={title}>{children}</button>;
}

export default function DetailsPanel({
  selection, index, baseURL, siteName, onPick, onOpenDiagram, onClose,
  analysisInfo, interactorCount, interactorsShown, onToggleInteractors,
}) {
  if (!selection || selection.kind === 'none') return null;
  const detailLink = stId => stId && (
    <a href={`${baseURL}/content/detail/${stId}`} target="_blank" rel="noopener noreferrer">{siteName}</a>
  );

  let body = null;
  if (selection.kind === 'node') {
    const n = selection.node;
    const g = index.graphByDb.get(n.reactomeId) || {};
    const stId = index.stIdOf(n.reactomeId);
    const children = (g.children || []).map(c => index.graphByDb.get(c)).filter(Boolean);
    const edges = (index.edgesOfNode.get(n.id) || []).map(id => index.edgesById.get(id)).filter(Boolean);
    const comp = compartmentOf(g.displayName);
    const ai = analysisInfo && analysisInfo(n);
    const isPathway = n.renderableClass === 'EncapsulatedNode' || n.renderableClass === 'ProcessNode';
    body = <>
      <div className="rd-info-title">{n.displayName}</div>
      <div className="rd-info-meta">
        {n.schemaClass}{comp && <> · {comp}</>}
      </div>
      {(g.identifier || (g.geneNames && g.geneNames.length > 0)) && <div className="rd-info-row">
        {identifierLink(g)}
        {g.geneNames && g.geneNames.length > 0 && <span className="rd-muted"> {g.geneNames.slice(0, 6).join(', ')}</span>}
      </div>}
      {ai && <div className="rd-info-row rd-analysis-row">
        Analysis: {ai.found} of {ai.total} identifier{ai.total === 1 ? '' : 's'} found
        {ai.value !== null && ai.value !== undefined && <> · value {Number(ai.value.toPrecision(3))}</>}
      </div>}
      {children.length > 0 && <div className="rd-info-section">
        <div className="rd-info-head">{g.schemaClass === 'Complex' ? 'Components' : 'Members'} ({children.length})</div>
        <ul>
          {children.slice(0, 40).map(c => <li key={c.dbId}>
            {c.displayName} {c.identifier && <span className="rd-muted">{c.identifier}</span>}
          </li>)}
          {children.length > 40 && <li className="rd-muted">… {children.length - 40} more</li>}
        </ul>
      </div>}
      {edges.length > 0 && <div className="rd-info-section">
        <div className="rd-info-head">Takes part in</div>
        <ul>
          {edges.map(e => <li key={e.id}>
            <ItemButton onClick={() => onPick({ kind: 'edge', edge: e }, true)}>{e.displayName}</ItemButton>
          </li>)}
        </ul>
      </div>}
      <div className="rd-info-links">
        {detailLink(stId)}
        {isPathway && stId && <button className="btn btn-sm btn-link" onClick={() => onOpenDiagram(stId)}>Open diagram</button>}
        {interactorCount > 0 && <button className="btn btn-sm btn-link" onClick={() => onToggleInteractors(n)}>
          {interactorsShown ? 'Hide' : 'Show'} interactors ({interactorCount})
        </button>}
      </div>
    </>;
  } else if (selection.kind === 'edge' || selection.kind === 'reaction') {
    const e = selection.kind === 'edge' ? selection.edge : (index.edgesByReactome.get(selection.dbId) || [])[0];
    if (!e) return null;
    const g = index.graphByDb.get(e.reactomeId) || {};
    const parts = index.participants(e);
    body = <>
      <div className="rd-info-title">{e.displayName}</div>
      <div className="rd-info-meta">{e.schemaClass || 'Reaction'}{e.reactionType && <> · {e.reactionType}</>}</div>
      {ROLES.filter(r => parts[r]).map(r => <div key={r} className="rd-info-section">
        <div className="rd-info-head">{ROLE_LABEL[r]}</div>
        <ul>
          {parts[r].map(n => <li key={n.id}>
            <ItemButton onClick={() => onPick({ kind: 'node', node: n }, true)}>{n.displayName}</ItemButton>
          </li>)}
        </ul>
      </div>)}
      <div className="rd-info-links">{detailLink(g.stId || index.stIdOf(e.reactomeId))}</div>
    </>;
  } else if (selection.kind === 'subpathway') {
    const sp = index.subpathways.get(selection.dbId);
    const g = index.graphByDb.get(selection.dbId) || {};
    const name = (sp && sp.displayName) || g.displayName || selection.name;
    const events = sp ? sp.events.flatMap(ev => (index.edgesByReactome.get(ev) || []).slice(0, 1)) : [];
    body = <>
      <div className="rd-info-title">{name}</div>
      <div className="rd-info-meta">Pathway</div>
      {events.length > 0 && <div className="rd-info-section">
        <div className="rd-info-head">Reactions ({events.length})</div>
        <ul>
          {events.map(e => <li key={e.id}>
            <ItemButton onClick={() => onPick({ kind: 'edge', edge: e }, true)}>{e.displayName}</ItemButton>
          </li>)}
        </ul>
      </div>}
      <div className="rd-info-links">{detailLink((sp && sp.stId) || index.stIdOf(selection.dbId))}</div>
    </>;
  } else if (selection.kind === 'interactor') {
    const it = selection.interactor;
    body = <>
      <div className="rd-info-title">{it.alias || it.acc}</div>
      <div className="rd-info-meta">Interactor of {selection.parent.displayName}</div>
      <div className="rd-info-row">
        {it.accURL ? <a href={it.accURL} target="_blank" rel="noopener noreferrer">{it.acc}</a> : it.acc}
        {it.score !== undefined && <span className="rd-muted"> · score {it.score}</span>}
      </div>
      <div className="rd-info-links">
        {it.evidencesURL && <a href={it.evidencesURL} target="_blank" rel="noopener noreferrer">
          {it.evidences} evidence{it.evidences === 1 ? '' : 's'} (IntAct)</a>}
      </div>
    </>;
  }
  if (!body) return null;
  return (
    <div className="rd-details" onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
      <button className="rd-info-close" title="Clear selection" onClick={onClose}>×</button>
      {body}
    </div>
  );
}
