import { useEffect, useState } from 'react';

// Data access for a Reactome instance (Reactome or Plant Reactome):
//
//   <base>/download/current/diagram/<stId>.json         layout
//   <base>/download/current/diagram/<stId>.graph.json   entity/event graph
//   <base>/ContentService/search/diagram/<stId>/flag     flag search (optional)
//   <base>/ContentService/interactors/static/molecules/{summary,details}
//   <base>/AnalysisService/identifiers/ and token/<t>/found/all/<stId>

const FETCH_TIMEOUT_MS = 15000;
const cache = new Map(); // url -> Promise<json|null>

export class ServiceError extends Error {}

function withTimeout(init = {}) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS) : null;
  return { init: ctrl ? { ...init, signal: ctrl.signal } : init, done: () => timer && clearTimeout(timer) };
}

function request(url, init, allow404) {
  const t = withTimeout(init);
  return fetch(url, t.init)
    .then(res => {
      if (res.status === 404 && allow404) return null;
      if (!res.ok) throw new ServiceError(`returned HTTP ${res.status}`);
      return res.json();
    })
    .catch(err => {
      if (err instanceof ServiceError) throw err;
      throw new ServiceError(err && err.name === 'AbortError' ? 'timed out' : 'is not reachable');
    })
    .finally(t.done);
}

// GET, cached per URL; a 404 resolves to null.
export function fetchJSON(url, { allow404 = true } = {}) {
  if (cache.has(url)) return cache.get(url);
  const p = request(url, undefined, allow404).catch(err => {
    cache.delete(url); // let a retry hit the network again
    throw err;
  });
  cache.set(url, p);
  return p;
}

// POST a text/plain body, cached per URL+body.
export function postText(url, body, { allow404 = true } = {}) {
  const key = `${url}\n${body}`;
  if (cache.has(key)) return cache.get(key);
  const p = request(url, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body }, allow404)
    .catch(err => { cache.delete(key); throw err; });
  cache.set(key, p);
  return p;
}

export function dbIdOf(stId) {
  if (stId === undefined || stId === null) return null;
  const m = String(stId).match(/(\d+)$/);
  return m ? +m[1] : null;
}

// Loads the first of `candidates` that has a diagram (a subpathway without one
// is drawn in its parent's diagram).
export function useDiagram(baseURL, candidates, attempt) {
  const [state, setState] = useState({ status: 'idle' });
  const key = candidates.join(',');
  useEffect(() => {
    if (!candidates.length) {
      setState({ status: 'idle' });
      return;
    }
    let cancelled = false;
    setState({ status: 'loading' });
    (async () => {
      try {
        for (const stId of candidates) {
          const layout = await fetchJSON(`${baseURL}/download/current/diagram/${stId}.json`);
          if (cancelled) return;
          if (!layout) continue;
          let graph = null;
          try {
            graph = await fetchJSON(`${baseURL}/download/current/diagram/${stId}.graph.json`);
          } catch (e) { /* graph is optional */ }
          if (cancelled) return;
          setState({ status: 'ready', stId, layout, graph, requested: candidates[0] });
          return;
        }
        setState({ status: 'nodiagram' });
      } catch (err) {
        if (!cancelled) setState({ status: 'error', message: err.message });
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseURL, key, attempt]);
  return state;
}

const ROLES = ['inputs', 'outputs', 'catalysts', 'activators', 'inhibitors'];
export const ROLE_LABEL = {
  inputs: 'Inputs', outputs: 'Outputs', catalysts: 'Catalysts', activators: 'Activators', inhibitors: 'Inhibitors',
};

// Lookup tables over one diagram. Stable ids map to database ids through
// graph.json: in Plant Reactome the number in a stable id is not the dbId.
export function buildIndex(layout, graph) {
  const nodesById = new Map(layout.nodes.map(n => [n.id, n]));
  const nodesByReactome = new Map();
  layout.nodes.forEach(n => {
    if (!nodesByReactome.has(n.reactomeId)) nodesByReactome.set(n.reactomeId, []);
    nodesByReactome.get(n.reactomeId).push(n);
  });
  const edgesById = new Map(layout.edges.map(e => [e.id, e]));
  const edgesByReactome = new Map();
  layout.edges.forEach(e => {
    if (!edgesByReactome.has(e.reactomeId)) edgesByReactome.set(e.reactomeId, []);
    edgesByReactome.get(e.reactomeId).push(e);
  });
  const g = graph || {};
  const graphByDb = new Map();
  const dbByStId = new Map();
  const stIdByDb = new Map();
  const note = (o) => {
    if (o && o.dbId !== undefined) {
      graphByDb.set(o.dbId, o);
      if (o.stId) { dbByStId.set(o.stId, o.dbId); stIdByDb.set(o.dbId, o.stId); }
    }
  };
  (g.nodes || []).forEach(note);
  (g.edges || []).forEach(note);
  (g.subpathways || []).forEach(note);
  if (g.stId) { dbByStId.set(g.stId, g.dbId); stIdByDb.set(g.dbId, g.stId); }
  if (layout.stableId) { dbByStId.set(layout.stableId, layout.dbId); stIdByDb.set(layout.dbId, layout.stableId); }
  (layout.shadows || []).forEach(s => {
    const sp = graphByDb.get(s.reactomeId);
    if (sp && sp.stId) dbByStId.set(sp.stId, s.reactomeId);
  });
  const subpathways = new Map((g.subpathways || []).map(s => [s.dbId, s]));
  const compartments = [...(layout.compartments || [])].sort((a, b) =>
    (b.prop.width * b.prop.height) - (a.prop.width * a.prop.height));

  // edge ids each node takes part in
  const edgesOfNode = new Map();
  layout.nodes.forEach(n => {
    edgesOfNode.set(n.id, [...new Set((n.connectors || []).map(c => c.edgeId))]);
  });

  // leaf identifiers under each graph entity (complex / set members)
  const leafMemo = new Map();
  const leaves = (dbId, seen = new Set()) => {
    if (leafMemo.has(dbId)) return leafMemo.get(dbId);
    if (seen.has(dbId)) return [];
    seen.add(dbId);
    const n = graphByDb.get(dbId);
    let out = [];
    if (n) {
      if (n.children && n.children.length) out = n.children.flatMap(c => leaves(c, seen));
      else if (n.identifier) out = [n.identifier];
    }
    out = [...new Set(out)];
    leafMemo.set(dbId, out);
    return out;
  };

  const searchEntries = [];
  layout.nodes.forEach(n => {
    const gn = graphByDb.get(n.reactomeId) || {};
    const extra = [gn.identifier, ...(gn.geneNames || [])].filter(Boolean);
    searchEntries.push({ kind: 'node', item: n, name: n.displayName, extra, text: [n.displayName, ...extra].join(' ').toLowerCase() });
  });
  layout.edges.forEach(e => {
    searchEntries.push({ kind: 'edge', item: e, name: e.displayName, extra: [], text: String(e.displayName || '').toLowerCase() });
  });

  const resolveDbId = stId => {
    if (stId === undefined || stId === null) return null;
    if (dbByStId.has(stId)) return dbByStId.get(stId);
    return dbIdOf(stId);
  };
  const stIdOf = (dbId) => stIdByDb.get(dbId) || null;

  const participants = edge => {
    const out = {};
    ROLES.forEach(r => {
      const list = (edge[r] || []).map(p => nodesById.get(p.id)).filter(Boolean);
      if (list.length) out[r] = list;
    });
    return out;
  };

  return {
    nodesById, nodesByReactome, edgesById, edgesByReactome, graphByDb, subpathways, compartments,
    edgesOfNode, leaves, searchEntries, resolveDbId, stIdOf, participants,
  };
}

export { ROLES };
