import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import './reactome-diagram.css';

// Locally rendered Reactome pathway diagram.
//
// Replaces Reactome's GWT DiagramJs widget (diagram.nocache.js), which had to
// be loaded at runtime from the Plant Reactome host. This component only needs
// the static diagram layout files that every Reactome instance publishes:
//
//   <base>/download/current/diagram/<stId>.json        layout (nodes, edges, compartments, ...)
//   <base>/download/current/diagram/<stId>.graph.json  entity graph (identifiers, gene names, subpathways)
//
// and, optionally, the ContentService flag search
//
//   <base>/ContentService/search/diagram/<stId>/flag?query=<term>
//
// which DiagramJs used to flag a gene's entities. When the flag service is
// unavailable the gene's entities are matched locally against graph.json.
//
// Layout format reference: https://reactome.org/dev/diagram (DiagramJs) and the
// Java model in https://github.com/reactome-pwp/diagram-core (diagram-exporter).

const FETCH_TIMEOUT_MS = 15000;
const cache = new Map(); // url -> Promise<json|null>

class ServiceError extends Error {}

function fetchJSON(url, { allow404 = true } = {}) {
  if (cache.has(url)) return cache.get(url);
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS) : null;
  const p = fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
    .then(res => {
      if (res.status === 404 && allow404) return null; // no diagram for this event
      if (!res.ok) throw new ServiceError(`returned HTTP ${res.status}`);
      return res.json();
    })
    .catch(err => {
      cache.delete(url); // let a retry hit the network again
      if (err instanceof ServiceError) throw err;
      throw new ServiceError(err && err.name === 'AbortError' ? 'timed out' : 'is not reachable');
    })
    .finally(() => timer && clearTimeout(timer));
  cache.set(url, p);
  return p;
}

export function dbIdOf(stId) {
  if (stId === undefined || stId === null) return null;
  const m = String(stId).match(/(\d+)$/);
  return m ? +m[1] : null;
}

// ---------------------------------------------------------------------------
// styling

const NODE_STYLE = {
  Protein:          { fill: '#c8e6c9', stroke: '#2e7d32' },
  Chemical:         { fill: '#d6e4f5', stroke: '#3d6f9e' },
  Complex:          { fill: '#b2dfdb', stroke: '#00695c' },
  EntitySet:        { fill: '#e1f5fe', stroke: '#0277bd' },
  Gene:             { fill: '#ffe0b2', stroke: '#e65100' },
  RNA:              { fill: '#e1bee7', stroke: '#6a1b9a' },
  Entity:           { fill: '#eeeeee', stroke: '#616161' },
  Cell:             { fill: '#f8bbd0', stroke: '#ad1457' },
  ProcessNode:      { fill: '#f1f8e9', stroke: '#558b2f' },
  EncapsulatedNode: { fill: '#dcedc8', stroke: '#33691e' },
};
const DRUG = { ChemicalDrug: 'Chemical', ProteinDrug: 'Protein', ComplexDrug: 'Complex', EntitySetDrug: 'EntitySet', RNADrug: 'RNA' };
const FLAG_COLOR = '#d81b60';
const SELECT_COLOR = '#1e88e5';
const GENE_REACTION_COLOR = '#ff8f00';

function styleFor(cls) {
  return NODE_STYLE[DRUG[cls] || cls] || NODE_STYLE.Entity;
}

function pts(points) {
  return points.map(p => `${p.x},${p.y}`).join(' ');
}

function segmentsPath(segments) {
  if (!segments || !segments.length) return '';
  return segments.map(s => `M${s.from.x},${s.from.y}L${s.to.x},${s.to.y}`).join('');
}

// Rough text wrapping: diagram coordinates use ~8.5px text in Reactome.
function wrapText(text, width, fontSize) {
  const maxChars = Math.max(4, Math.floor(width / (fontSize * 0.55)));
  const words = String(text || '').split(/(?<=[\s:,/-])/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + w).length > maxChars && cur) {
      lines.push(cur.trim());
      cur = w;
    } else cur += w;
    while (cur.length > maxChars) {
      lines.push(cur.slice(0, maxChars));
      cur = cur.slice(maxChars);
    }
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines;
}

function NodeLabel({ node, fontSize = 8.5 }) {
  const { x, y, width, height } = node.prop;
  const lines = wrapText(node.displayName, width - 4, fontSize);
  const maxLines = Math.max(1, Math.floor((height - 2) / (fontSize * 1.15)));
  const shown = lines.length > maxLines ? lines.slice(0, maxLines).map((l, i) => i === maxLines - 1 ? l + '…' : l) : lines;
  const lh = fontSize * 1.15;
  const y0 = y + height / 2 - ((shown.length - 1) * lh) / 2;
  return (
    <text className="rd-label" x={x + width / 2} y={y0} fontSize={fontSize} textAnchor="middle" dominantBaseline="central">
      {shown.map((l, i) => <tspan key={i} x={x + width / 2} dy={i === 0 ? 0 : lh}>{l}</tspan>)}
    </text>
  );
}

function nodeShape(node, extra = {}) {
  const { x, y, width: w, height: h } = node.prop;
  const cls = DRUG[node.renderableClass] || node.renderableClass;
  const style = styleFor(node.renderableClass);
  const common = {
    fill: style.fill,
    stroke: extra.stroke || style.stroke,
    strokeWidth: extra.strokeWidth || 1,
    strokeDasharray: node.needDashedBorder ? '4 2' : undefined,
  };
  switch (cls) {
    case 'Chemical':
      return <rect x={x} y={y} width={w} height={h} rx={Math.min(h / 2, w / 2)} {...common} />;
    case 'Complex': {
      const c = Math.min(6, w / 4, h / 4);
      const poly = [
        [x + c, y], [x + w - c, y], [x + w, y + c], [x + w, y + h - c],
        [x + w - c, y + h], [x + c, y + h], [x, y + h - c], [x, y + c],
      ].map(p => p.join(',')).join(' ');
      return <polygon points={poly} {...common} />;
    }
    case 'EntitySet':
    case 'ProcessNode':
      return (
        <g>
          <rect x={x} y={y} width={w} height={h} rx={4} {...common} />
          <rect x={x + 3} y={y + 3} width={Math.max(0, w - 6)} height={Math.max(0, h - 6)} rx={3}
                fill="none" stroke={common.stroke} strokeWidth={0.7} />
        </g>
      );
    case 'EncapsulatedNode': {
      const c = Math.min(10, w / 4);
      const poly = [[x + c, y], [x + w - c, y], [x + w, y + h / 2], [x + w - c, y + h], [x + c, y + h], [x, y + h / 2]]
        .map(p => p.join(',')).join(' ');
      return <polygon points={poly} {...common} />;
    }
    case 'Gene':
      return (
        <g>
          <rect x={x} y={y + h / 2} width={w} height={h / 2} {...common} />
          <path d={`M${x},${y + h / 2}L${x + w},${y + h / 2}M${x + w - 8},${y + h / 2}L${x + w - 8},${y + 3}L${x + w},${y + 3}`}
                fill="none" stroke={common.stroke} strokeWidth={1} />
        </g>
      );
    case 'RNA':
      return <path d={`M${x},${y + h}L${x},${y + 4}Q${x},${y} ${x + 4},${y}L${x + w - 4},${y}Q${x + w},${y} ${x + w},${y + 4}L${x + w},${y + h}Z`} {...common} />;
    case 'Protein':
    default:
      return <rect x={x} y={y} width={w} height={h} rx={5} {...common} />;
  }
}

function EndShape({ shape, color }) {
  if (!shape) return null;
  switch (shape.type) {
    case 'ARROW':
      return <polygon points={pts([shape.a, shape.b, shape.c])} fill={shape.empty ? '#fff' : color} stroke={color} strokeWidth={1} />;
    case 'CIRCLE':
      return <circle cx={shape.c.x} cy={shape.c.y} r={shape.r} fill={shape.empty ? '#fff' : color} stroke={color} strokeWidth={1} />;
    case 'DOUBLE_CIRCLE':
      return (
        <g>
          <circle cx={shape.c.x} cy={shape.c.y} r={shape.r} fill="#fff" stroke={color} strokeWidth={1} />
          <circle cx={shape.c.x} cy={shape.c.y} r={shape.r1} fill={color} stroke={color} strokeWidth={1} />
        </g>
      );
    case 'STOP':
      return <line x1={shape.a.x} y1={shape.a.y} x2={shape.b.x} y2={shape.b.y} stroke={color} strokeWidth={2} />;
    case 'BOX': {
      const x = Math.min(shape.a.x, shape.b.x), y = Math.min(shape.a.y, shape.b.y);
      const w = Math.abs(shape.b.x - shape.a.x), h = Math.abs(shape.b.y - shape.a.y);
      return (
        <g>
          <rect x={x} y={y} width={w} height={h} fill={shape.empty === false ? color : '#fff'} stroke={color} strokeWidth={1} />
          {shape.s && <text x={x + w / 2} y={y + h / 2} fontSize={Math.max(5, h - 3)} textAnchor="middle" dominantBaseline="central" fill={color}>{shape.s}</text>}
        </g>
      );
    }
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// data loading

function useDiagram(baseURL, candidates, attempt) {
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
          if (!layout) continue; // this event has no diagram of its own: try its parent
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

// Ask the ContentService which entities in the diagram match the query; fall
// back to matching identifiers / gene names in graph.json.
function useFlags(baseURL, diagram, flagTerms) {
  const [flagged, setFlagged] = useState(new Set());
  const termsKey = (flagTerms || []).join('|');
  useEffect(() => {
    if (diagram.status !== 'ready' || !flagTerms || !flagTerms.length) {
      setFlagged(new Set());
      return;
    }
    let cancelled = false;
    const { stId, graph } = diagram;
    const local = () => {
      const out = new Set();
      if (!graph || !graph.nodes) return out;
      const wanted = new Set(flagTerms.map(t => String(t).toLowerCase()));
      const byDb = new Map(graph.nodes.map(n => [n.dbId, n]));
      const hit = graph.nodes.filter(n =>
        (n.identifier && wanted.has(String(n.identifier).toLowerCase())) ||
        (n.geneNames || []).some(g => wanted.has(String(g).toLowerCase())));
      // Flag the hits and every container (complex / set) above them.
      const stack = hit.map(n => n.dbId);
      while (stack.length) {
        const id = stack.pop();
        if (out.has(id)) continue;
        out.add(id);
        const n = byDb.get(id);
        if (n && n.parents) stack.push(...n.parents);
      }
      return out;
    };
    Promise.all(flagTerms.map(t =>
      fetchJSON(`${baseURL}/ContentService/search/diagram/${stId}/flag?query=${encodeURIComponent(t)}`)
        .catch(() => null)))
      .then(results => {
        if (cancelled) return;
        const occ = results.filter(Boolean).flatMap(r => r.occurrences || []);
        const out = local();
        occ.forEach(o => { const id = dbIdOf(o); if (id) out.add(id); });
        setFlagged(out);
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseURL, diagram.status, diagram.stId, termsKey]);
  return flagged;
}

// ---------------------------------------------------------------------------
// pan / zoom

function fitTransform(layout, w, h) {
  const pad = 10;
  const dw = Math.max(1, layout.maxX - layout.minX), dh = Math.max(1, layout.maxY - layout.minY);
  const k = Math.min((w - 2 * pad) / dw, (h - 2 * pad) / dh, 2);
  return {
    k,
    x: (w - dw * k) / 2 - layout.minX * k,
    y: (h - dh * k) / 2 - layout.minY * k,
  };
}

function boundsOf(items) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  items.forEach(i => {
    minX = Math.min(minX, i.minX); minY = Math.min(minY, i.minY);
    maxX = Math.max(maxX, i.maxX); maxY = Math.max(maxY, i.maxY);
  });
  return isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

// ---------------------------------------------------------------------------

/**
 * Props
 *  baseURL         Reactome instance root, e.g. https://plantreactome.gramene.org
 *  diagramIds      stable ids to try in order (the event, then its ancestors);
 *                  the first one with a diagram is drawn
 *  selectedId      stable id of a reaction or subpathway to select
 *  flagTerms       identifiers to flag (e.g. the gene id and name)
 *  geneReactions   stable ids of reactions the gene takes part in
 *  fallback        node rendered when no diagram can be loaded
 *  siteName        name of the Reactome instance, for links and messages
 */
export default function ReactomeDiagram({
  baseURL, diagramIds = [], selectedId, flagTerms, geneReactions = [], fallback, siteName = 'Plant Reactome',
}) {
  const [attempt, setAttempt] = useState(0);
  const [stack, setStack] = useState([]); // drill-down into subpathway diagrams
  const idsKey = diagramIds.join(',');
  useEffect(() => { setStack([]); }, [idsKey]);
  const candidates = stack.length ? [stack[stack.length - 1]] : diagramIds;
  const diagram = useDiagram(baseURL, candidates, attempt);
  const flagged = useFlags(baseURL, diagram, flagTerms);

  const containerRef = useRef(null);
  const [size, setSize] = useState({ w: 600, h: 400 });
  const [view, setView] = useState(null);
  const [picked, setPicked] = useState(null); // {kind:'node'|'edge', item}

  // container size
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        setSize(s => (Math.abs(s.w - r.width) > 1 || Math.abs(s.h - r.height) > 1) ? { w: r.width, h: r.height } : s);
      }
    };
    measure();
    let ro;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    }
    window.addEventListener('resize', measure);
    return () => { ro && ro.disconnect(); window.removeEventListener('resize', measure); };
  }, [diagram.status]);

  const layout = diagram.status === 'ready' ? diagram.layout : null;

  const index = useMemo(() => {
    if (!layout) return null;
    const nodesById = new Map(layout.nodes.map(n => [n.id, n]));
    const edgesByReactome = new Map();
    layout.edges.forEach(e => {
      if (!edgesByReactome.has(e.reactomeId)) edgesByReactome.set(e.reactomeId, []);
      edgesByReactome.get(e.reactomeId).push(e);
    });
    const graphByDb = new Map(((diagram.graph && diagram.graph.nodes) || []).map(n => [n.dbId, n]));
    const subpathways = new Map(((diagram.graph && diagram.graph.subpathways) || []).map(s => [s.dbId, s]));
    // Draw big compartments first so nested ones sit on top.
    const compartments = [...(layout.compartments || [])].sort((a, b) =>
      (b.prop.width * b.prop.height) - (a.prop.width * a.prop.height));
    return { nodesById, edgesByReactome, graphByDb, subpathways, compartments };
  }, [layout, diagram.graph]);

  // What the outside world asked us to select, resolved against this diagram.
  const requestedSelection = useMemo(() => {
    if (!index) return null;
    const want = dbIdOf(selectedId) || (diagram.requested !== diagram.stId ? dbIdOf(diagram.requested) : null);
    if (!want) return null;
    if (index.edgesByReactome.has(want)) return { kind: 'reaction', dbId: want };
    if (index.subpathways.has(want)) return { kind: 'subpathway', dbId: want };
    const shadow = (layout.shadows || []).find(s => s.reactomeId === want);
    if (shadow) return { kind: 'subpathway', dbId: want };
    const enc = layout.nodes.find(n => n.reactomeId === want);
    if (enc) return { kind: 'node', node: enc };
    return null;
  }, [index, selectedId, diagram.requested, diagram.stId, layout]);

  useEffect(() => { setPicked(null); }, [selectedId, diagram.stId]);

  const selection = picked || requestedSelection;

  // Fit whenever a new diagram arrives, or zoom to the selection.
  const fitKey = `${diagram.stId}|${size.w}x${size.h}`;
  useEffect(() => {
    if (!layout) return;
    setView(fitTransform(layout, size.w, size.h));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  const highlight = useMemo(() => {
    const edges = new Set(), nodes = new Set();
    if (!index || !selection) return { edges, nodes };
    const addEdge = e => {
      edges.add(e.id);
      ['inputs', 'outputs', 'catalysts', 'activators', 'inhibitors'].forEach(k =>
        (e[k] || []).forEach(p => nodes.add(p.id)));
    };
    if (selection.kind === 'reaction') {
      (index.edgesByReactome.get(selection.dbId) || []).forEach(addEdge);
    } else if (selection.kind === 'subpathway') {
      const sp = index.subpathways.get(selection.dbId);
      (sp ? sp.events : []).forEach(ev => (index.edgesByReactome.get(ev) || []).forEach(addEdge));
    } else if (selection.kind === 'edge') {
      addEdge(selection.edge);
    } else if (selection.kind === 'node') {
      nodes.add(selection.node.id);
    }
    return { edges, nodes };
  }, [index, selection]);

  const geneEdgeIds = useMemo(() => {
    const s = new Set();
    if (!index) return s;
    geneReactions.forEach(st => (index.edgesByReactome.get(dbIdOf(st)) || []).forEach(e => s.add(e.id)));
    return s;
  }, [index, geneReactions.join(',')]);

  const flaggedNodeIds = useMemo(() => {
    const s = new Set();
    if (!layout) return s;
    layout.nodes.forEach(n => { if (flagged.has(n.reactomeId)) s.add(n.id); });
    return s;
  }, [layout, flagged]);

  // Zoom to the selection when it comes from outside (tree click).
  useEffect(() => {
    if (!layout || !requestedSelection || picked) return;
    const items = [];
    if (requestedSelection.kind === 'node') items.push(requestedSelection.node);
    highlight.edges.forEach(id => {
      const e = layout.edges.find(x => x.id === id);
      if (e) items.push(e);
    });
    highlight.nodes.forEach(id => { const n = index.nodesById.get(id); if (n) items.push(n); });
    const b = boundsOf(items);
    if (!b) return;
    const full = fitTransform(layout, size.w, size.h);
    const t = fitTransform({ minX: b.minX - 60, maxX: b.maxX + 60, minY: b.minY - 60, maxY: b.maxY + 60 }, size.w, size.h);
    // Don't zoom in further than 1.5x or out further than the full diagram.
    const k = Math.max(full.k, Math.min(t.k, 1.5));
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    setView({ k, x: size.w / 2 - cx * k, y: size.h / 2 - cy * k });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedSelection, fitKey]);

  // --- pan & zoom handlers
  const drag = useRef(null);
  const zoomAt = useCallback((factor, cx, cy) => {
    setView(v => {
      if (!v) return v;
      const k = Math.max(0.05, Math.min(8, v.k * factor));
      const f = k / v.k;
      return { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
    });
  }, []);

  const svgRef = useRef(null);
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = e => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt, diagram.status]);

  const onPointerDown = e => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, y: e.clientY, view, moved: false };
  };
  const onPointerMove = e => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      try { svgRef.current.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    }
    setView({ ...d.view, x: d.view.x + dx, y: d.view.y + dy });
  };
  const justPanned = useRef(false);
  const endDrag = e => {
    const d = drag.current;
    drag.current = null;
    justPanned.current = !!(d && d.moved);
    if (d && d.moved) {
      try { svgRef.current.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    }
    return d;
  };
  const clickHandler = (e, pick) => {
    e.stopPropagation();
    if (justPanned.current) return; // the click that ends a pan
    setPicked(pick);
  };
  const onBackgroundUp = e => {
    const d = endDrag(e);
    if (d && !d.moved && !(e.target.closest && e.target.closest('.rd-node,.rd-edge,.rd-shadow'))) {
      setPicked({ kind: 'none' });
    }
  };

  // ---------------------------------------------------------------------
  if (diagram.status === 'loading' || diagram.status === 'idle') {
    return <div className="rd-container rd-message" ref={containerRef}>
      {diagram.status === 'loading' ? 'Loading pathway diagram…' : 'Select a pathway to see its diagram.'}
    </div>;
  }
  if (diagram.status === 'error' || diagram.status === 'nodiagram') {
    return (
      <div className="rd-container rd-unavailable" ref={containerRef}>
        <div className="rd-unavailable-head">
          {diagram.status === 'error'
            ? <>The {siteName} diagram service ({baseURL.replace(/^https?:\/\//, '')}) {diagram.message}, so the diagram can't be drawn right now.{' '}
                <button className="btn btn-sm btn-outline-secondary" onClick={() => setAttempt(a => a + 1)}>Retry</button></>
            : <>No diagram is available for this pathway.</>}
          {stack.length > 0 && <> <button className="btn btn-sm btn-link" onClick={() => setStack(s => s.slice(0, -1))}>Back</button></>}
        </div>
        {fallback}
      </div>
    );
  }

  const v = view || fitTransform(layout, size.w, size.h);
  const pickedGraph = (() => {
    if (!selection || !index) return null;
    if (selection.kind === 'node') return { item: selection.node, graph: index.graphByDb.get(selection.node.reactomeId) };
    if (selection.kind === 'edge') return { item: selection.edge, graph: null };
    if (selection.kind === 'reaction') {
      const e = (index.edgesByReactome.get(selection.dbId) || [])[0];
      return e ? { item: e, graph: null } : null;
    }
    if (selection.kind === 'subpathway') {
      const sp = index.subpathways.get(selection.dbId);
      const sh = (layout.shadows || []).find(s => s.reactomeId === selection.dbId);
      return { item: { displayName: (sp && sp.displayName) || (sh && sh.displayName), schemaClass: 'Pathway', reactomeId: selection.dbId }, graph: sp };
    }
    return null;
  })();
  const prefix = (diagram.stId.match(/^(R-[A-Z]+-)/) || [])[1] || 'R-';
  const stIdOf = it => (it.graph && it.graph.stId) || (it.item.reactomeId ? `${prefix}${it.item.reactomeId}` : null);

  const anySelection = highlight.edges.size > 0 || highlight.nodes.size > 0;

  return (
    <div className="rd-container" ref={containerRef}>
      <svg
        ref={svgRef}
        className="rd-svg"
        width={size.w}
        height={size.h}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onBackgroundUp}
        onPointerCancel={endDrag}
      >
        <g transform={`translate(${v.x},${v.y}) scale(${v.k})`}>
          {index.compartments.map(c => (
            <g key={`c${c.id}`} className="rd-compartment">
              <rect x={c.prop.x} y={c.prop.y} width={c.prop.width} height={c.prop.height} rx={14} />
              {c.insets && <rect className="rd-compartment-inner" x={c.insets.x} y={c.insets.y} width={c.insets.width} height={c.insets.height} rx={10} />}
              {c.textPosition && <text x={c.textPosition.x} y={c.textPosition.y} fontSize={12}>{c.displayName}</text>}
            </g>
          ))}
          {(layout.shadows || []).map(s => {
            const sel = selection && selection.kind === 'subpathway' && selection.dbId === s.reactomeId;
            return (
              <g key={`s${s.id}`} className="rd-shadow" onClick={e => clickHandler(e, { kind: 'subpathway', dbId: s.reactomeId })}>
                <polygon points={pts(s.points)} fill={s.colour} fillOpacity={sel ? 0.28 : 0.12} />
                <text x={s.prop.x + s.prop.width / 2} y={s.prop.y + s.prop.height / 2} fill={s.colour}
                      fillOpacity={0.45} fontSize={36} textAnchor="middle" fontWeight="bold">{s.displayName}</text>
              </g>
            );
          })}
          {(layout.links || []).map(l => (
            <g key={`l${l.id}`} className="rd-link">
              <path d={segmentsPath(l.segments)} />
              <EndShape shape={l.endShape} color="#777" />
            </g>
          ))}
          {/* connectors (participant -> reaction), stored on the nodes */}
          {layout.nodes.map(n => (n.connectors || []).map((c, i) => {
            const on = highlight.edges.has(c.edgeId);
            const gene = geneEdgeIds.has(c.edgeId);
            const color = on ? SELECT_COLOR : '#444';
            return (
              <g key={`k${n.id}-${i}`} className="rd-connector" opacity={anySelection && !on ? 0.45 : 1}>
                {gene && !on && <path d={segmentsPath(c.segments)} stroke={GENE_REACTION_COLOR} strokeWidth={5} strokeOpacity={0.45} fill="none" />}
                <path d={segmentsPath(c.segments)} stroke={color} strokeWidth={on ? 2.2 : 1} fill="none" />
                <EndShape shape={c.endShape} color={color} />
              </g>
            );
          }))}
          {layout.edges.map(e => {
            const on = highlight.edges.has(e.id);
            const gene = geneEdgeIds.has(e.id);
            const color = on ? SELECT_COLOR : '#444';
            return (
              <g key={`e${e.id}`} className="rd-edge" opacity={anySelection && !on ? 0.45 : 1}
                 onClick={ev => clickHandler(ev, { kind: 'edge', edge: e })}>
                <title>{e.displayName}</title>
                <path className="rd-hit" d={segmentsPath(e.segments)} />
                {gene && !on && <path d={segmentsPath(e.segments)} stroke={GENE_REACTION_COLOR} strokeWidth={6} strokeOpacity={0.5} fill="none" />}
                <path d={segmentsPath(e.segments)} stroke={color} strokeWidth={on ? 2.2 : 1} fill="none" />
                <EndShape shape={e.endShape} color={color} />
                <EndShape shape={e.reactionShape} color={color} />
              </g>
            );
          })}
          {layout.nodes.map(n => {
            if (!n.prop) return null;
            const on = highlight.nodes.has(n.id);
            const flag = flaggedNodeIds.has(n.id);
            const fade = n.isFadeOut || (anySelection && !on);
            const { x, y, width, height } = n.prop;
            return (
              <g key={`n${n.id}`} className={`rd-node rd-${n.renderableClass}`} opacity={fade ? 0.5 : 1}
                 onClick={ev => clickHandler(ev, { kind: 'node', node: n })}>
                <title>{n.displayName}</title>
                {flag && <rect x={x - 4} y={y - 4} width={width + 8} height={height + 8} rx={7}
                               fill="none" stroke={FLAG_COLOR} strokeWidth={3.5} />}
                {nodeShape(n, on ? { stroke: SELECT_COLOR, strokeWidth: 2.5 } : {})}
                <NodeLabel node={n} />
                {(n.nodeAttachments || []).map(a => (
                  <EndShape key={a.reactomeId + a.label} shape={a.shape} color="#555" />
                ))}
                {n.isCrossed && <path d={`M${x},${y}L${x + width},${y + height}M${x + width},${y}L${x},${y + height}`} stroke="#c62828" strokeWidth={1.5} />}
              </g>
            );
          })}
          {(layout.notes || []).map(t => t.textPosition && (
            <text key={`t${t.id}`} x={t.textPosition.x} y={t.textPosition.y} fontSize={10} fill="#555">{t.displayName}</text>
          ))}
        </g>
      </svg>

      <div className="rd-toolbar">
        <button title="Zoom in" onClick={() => zoomAt(1.4, size.w / 2, size.h / 2)}>+</button>
        <button title="Zoom out" onClick={() => zoomAt(1 / 1.4, size.w / 2, size.h / 2)}>−</button>
        <button title="Fit diagram" onClick={() => setView(fitTransform(layout, size.w, size.h))}>⤢</button>
        {stack.length > 0 && <button title="Back to the previous diagram" onClick={() => setStack(s => s.slice(0, -1))}>↩</button>}
      </div>

      <div className="rd-legend">
        {flagTerms && flagTerms.length > 0 && <span><i style={{ borderColor: FLAG_COLOR }} /> {flaggedNodeIds.size ? 'gene product' : 'gene product (not found in this diagram)'}</span>}
        {geneEdgeIds.size > 0 && <span><i className="rd-legend-line" style={{ background: GENE_REACTION_COLOR }} /> gene's reaction</span>}
        {diagram.stId !== diagram.requested && !stack.length && <span className="rd-note">shown within the parent pathway {layout.displayName}</span>}
      </div>

      {pickedGraph && pickedGraph.item && (
        <div className="rd-info">
          <button className="rd-info-close" title="Clear selection" onClick={() => setPicked({ kind: 'none' })}>×</button>
          <div className="rd-info-title">{pickedGraph.item.displayName}</div>
          <div className="rd-info-meta">
            {pickedGraph.item.schemaClass}
            {pickedGraph.graph && pickedGraph.graph.identifier && <> · {pickedGraph.graph.identifier}</>}
            {pickedGraph.graph && pickedGraph.graph.geneNames && pickedGraph.graph.geneNames.length > 0 &&
              <> · {pickedGraph.graph.geneNames.slice(0, 5).join(', ')}</>}
          </div>
          <div className="rd-info-links">
            {stIdOf(pickedGraph) && <a href={`${baseURL}/content/detail/${stIdOf(pickedGraph)}`} target="_blank" rel="noopener noreferrer">{siteName}</a>}
            {pickedGraph.item.renderableClass === 'EncapsulatedNode' || pickedGraph.item.renderableClass === 'ProcessNode'
              ? <button className="btn btn-sm btn-link" onClick={() => setStack(s => [...s, stIdOf(pickedGraph)])}>Open diagram</button>
              : null}
          </div>
        </div>
      )}
    </div>
  );
}
