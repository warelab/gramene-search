import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import './reactome-diagram.css';
import { useDiagram, buildIndex, fetchJSON, ROLES } from './reactome/data';
import {
  SVG_CSS, NodeLabel, nodeShape, EndShape, pts, segmentsPath, baseClass,
  FLAG_COLOR, SELECT_COLOR, HOVER_COLOR, GENE_REACTION_COLOR, INTERACTOR_COLOR, FOUND_COLOR,
  expressionScale, expressionGradient,
} from './reactome/draw';
import { useInteractorCounts, fetchInteractors, runAnalysis, useAnalysisFound } from './reactome/services';
import { downloadSVG, downloadPNG } from './reactome/exportDiagram';
import Overview from './reactome/Overview';
import DetailsPanel from './reactome/DetailsPanel';
import OverlayPanel from './reactome/OverlayPanel';

// Locally rendered Reactome pathway diagram.
//
// Replaces Reactome's GWT DiagramJs widget (diagram.nocache.js), which had to
// be loaded at runtime from the Plant Reactome host. It draws the static
// diagram layout files every Reactome instance publishes
// (download/current/diagram/<stId>.json and .graph.json) as SVG, and uses the
// instance's ContentService (flag search, interactors) and AnalysisService
// (overlays) when they are available.
//
// Features, after DiagramJs: pan/zoom, overview thumbnail, search, hover
// highlighting, details panel, context menu, PNG/SVG export, subpathway
// drill-down, gene flagging, interactors and analysis overlays.
//
// Layout format: https://reactome.org/dev/diagram and
// https://github.com/reactome/pwp-diagram (data/layout, data/graph).

const PATHWAY_NODE = new Set(['EncapsulatedNode', 'ProcessNode']);
const GENE_PRODUCT = new Set(['Protein', 'Complex', 'EntitySet', 'Gene', 'RNA', 'Entity']);

function fitTransform(b, w, h, maxK = 2) {
  const pad = 10;
  const dw = Math.max(1, b.maxX - b.minX), dh = Math.max(1, b.maxY - b.minY);
  const k = Math.min((w - 2 * pad) / dw, (h - 2 * pad) / dh, maxK);
  return { k, x: (w - dw * k) / 2 - b.minX * k, y: (h - dh * k) / 2 - b.minY * k };
}

function boundsOf(items) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  items.forEach(i => {
    minX = Math.min(minX, i.minX); minY = Math.min(minY, i.minY);
    maxX = Math.max(maxX, i.maxX); maxY = Math.max(maxY, i.maxY);
  });
  return isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

// Positions for expanded interactors, in a ring around the node.
function interactorLayout(node, list) {
  const cx = node.prop.x + node.prop.width / 2, cy = node.prop.y + node.prop.height / 2;
  const r = Math.max(node.prop.width, node.prop.height) / 2 + 48;
  return list.map((it, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / list.length;
    return { it, x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), cx, cy };
  });
}

/**
 * Props
 *  baseURL         Reactome instance root, e.g. https://plantreactome.gramene.org
 *  siteName        name of the instance, for links and messages
 *  diagramIds      stable ids to try in order (the event, then its ancestors)
 *  selectedId      stable id of a reaction or subpathway to select
 *  flagTerms       identifiers to flag (e.g. the gene id)
 *  geneReactions   stable ids of reactions the gene takes part in
 *  overlayPresets  [{label, load: async () => [[id, value?], ...]}] for the analysis panel
 *  fallback        node rendered when no diagram can be loaded
 */
export default function ReactomeDiagram({
  baseURL, diagramIds = [], selectedId, flagTerms, geneReactions = [], fallback,
  siteName = 'Plant Reactome', overlayPresets = [],
}) {
  const [attempt, setAttempt] = useState(0);
  const [stack, setStack] = useState([]); // drill-down into subpathway diagrams
  const idsKey = diagramIds.join(',');
  useEffect(() => { setStack([]); }, [idsKey]);
  const candidates = stack.length ? [stack[stack.length - 1]] : diagramIds;
  const diagram = useDiagram(baseURL, candidates, attempt);
  const layout = diagram.status === 'ready' ? diagram.layout : null;
  const index = useMemo(() => (layout ? buildIndex(layout, diagram.graph) : null), [layout, diagram.graph]);

  const containerRef = useRef(null);
  const svgRef = useRef(null);
  const layerRef = useRef(null);
  const searchRef = useRef(null);
  const [size, setSize] = useState({ w: 600, h: 400 });
  const [view, setView] = useState(null);
  const [picked, setPicked] = useState(null);
  const [hover, setHover] = useState(null);
  const [menu, setMenu] = useState(null);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchIdx, setSearchIdx] = useState(0);
  const [showOverview, setShowOverview] = useState(true);
  const [overlayOpen, setOverlayOpen] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [analysisError, setAnalysisError] = useState(null);
  const [expanded, setExpanded] = useState(new Map()); // layout node id -> {status, list}
  const [exportError, setExportError] = useState(null);

  useEffect(() => { setPicked(null); setHover(null); setMenu(null); setExpanded(new Map()); }, [diagram.stId]);
  useEffect(() => { setPicked(null); }, [selectedId]);

  // ---- container size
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

  // ---- gene flags: graph.json identifiers / gene names, plus the flag search
  const [flagged, setFlagged] = useState(new Set());
  const termsKey = (flagTerms || []).join('|');
  useEffect(() => {
    setFlagged(new Set());
    if (!index || !flagTerms || !flagTerms.length) return;
    let cancelled = false;
    const wanted = new Set(flagTerms.map(t => String(t).toLowerCase()));
    const out = new Set();
    const stack0 = [];
    index.graphByDb.forEach(n => {
      if ((n.identifier && wanted.has(String(n.identifier).toLowerCase())) ||
          (n.geneNames || []).some(g => wanted.has(String(g).toLowerCase()))) stack0.push(n.dbId);
    });
    const addUp = ids => {
      const st = [...ids];
      while (st.length) {
        const id = st.pop();
        if (out.has(id)) continue;
        out.add(id);
        const n = index.graphByDb.get(id);
        if (n && n.parents) st.push(...n.parents);
      }
    };
    addUp(stack0);
    setFlagged(new Set(out));
    Promise.all(flagTerms.map(t =>
      fetchJSON(`${baseURL}/ContentService/search/diagram/${diagram.stId}/flag?query=${encodeURIComponent(t)}`)
        .catch(() => null)))
      .then(results => {
        if (cancelled) return;
        const occ = results.filter(Boolean).flatMap(r => r.occurrences || []);
        if (!occ.length) return;
        addUp(occ.map(o => index.resolveDbId(o)).filter(Boolean));
        setFlagged(new Set(out));
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseURL, index, termsKey]);

  const flaggedNodeIds = useMemo(() => {
    const s = new Set();
    if (layout) layout.nodes.forEach(n => { if (flagged.has(n.reactomeId)) s.add(n.id); });
    return s;
  }, [layout, flagged]);

  const geneReactionsKey = geneReactions.join(',');
  const geneEdgeIds = useMemo(() => {
    const s = new Set();
    if (!index) return s;
    geneReactions.forEach(st => (index.edgesByReactome.get(index.resolveDbId(st)) || []).forEach(e => s.add(e.id)));
    return s;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, geneReactionsKey]);

  // ---- interactors and analysis
  const interactorCounts = useInteractorCounts(baseURL, layout, index);
  const accOf = useCallback(n => {
    const g = index && index.graphByDb.get(n.reactomeId);
    return g && g.identifier;
  }, [index]);
  const countOf = useCallback(n => (n.interactorsSummary && interactorCounts.get(accOf(n))) || 0, [interactorCounts, accOf]);

  const toggleInteractors = useCallback(node => {
    setExpanded(prev => {
      const next = new Map(prev);
      if (next.has(node.id)) { next.delete(node.id); return next; }
      next.set(node.id, { status: 'loading', list: [] });
      fetchInteractors(baseURL, accOf(node))
        .then(list => setExpanded(p => (p.has(node.id) ? new Map(p).set(node.id, { status: 'ready', list }) : p)))
        .catch(() => setExpanded(p => (p.has(node.id) ? new Map(p).set(node.id, { status: 'error', list: [] }) : p)));
      return next;
    });
  }, [baseURL, accOf]);

  const found = useAnalysisFound(baseURL, analysis, diagram.stId);
  const scale = useMemo(() => (analysis && analysis.type === 'EXPRESSION'
    ? expressionScale(analysis.min, analysis.max) : () => FOUND_COLOR), [analysis]);
  const analysisFor = useCallback(n => {
    if (!found || !index) return null;
    const leaves = index.leaves(n.reactomeId);
    if (!leaves.length) return null;
    const hits = leaves.filter(id => found.byId.has(id));
    const vals = hits.map(id => found.byId.get(id)).filter(v => v !== null && v !== undefined);
    return {
      found: hits.length,
      total: leaves.length,
      value: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null,
    };
  }, [found, index]);
  const analysisColors = useMemo(() => {
    const m = new Map();
    if (!found || !layout) return m;
    layout.nodes.forEach(n => {
      const a = analysisFor(n);
      if (!a) {
        if (GENE_PRODUCT.has(baseClass(n.renderableClass))) m.set(n.id, { fill: '#eeeeee' });
        return;
      }
      if (!a.found) { m.set(n.id, { fill: '#eeeeee' }); return; }
      const fill = a.value !== null ? scale(a.value) : FOUND_COLOR;
      const cls = baseClass(n.renderableClass);
      m.set(n.id, (cls === 'Complex' || cls === 'EntitySet') && a.total > 1
        ? { fill, fraction: a.found / a.total } : { fill });
    });
    return m;
  }, [found, layout, analysisFor, scale]);

  const onRunAnalysis = rows => {
    setAnalysisBusy(true);
    setAnalysisError(null);
    runAnalysis(baseURL, rows)
      .then(a => { setAnalysis(a); setAnalysisBusy(false); })
      .catch(e => { setAnalysisError(e.message); setAnalysisBusy(false); });
  };

  // ---- selection
  const requestedSelection = useMemo(() => {
    if (!index) return null;
    const want = selectedId ? index.resolveDbId(selectedId)
      : (diagram.requested !== diagram.stId ? index.resolveDbId(diagram.requested) : null);
    if (!want) return null;
    if (index.edgesByReactome.has(want)) return { kind: 'reaction', dbId: want };
    if (index.subpathways.has(want) || (layout.shadows || []).some(s => s.reactomeId === want)) {
      return { kind: 'subpathway', dbId: want };
    }
    const n = (index.nodesByReactome.get(want) || [])[0];
    if (n) return { kind: 'node', node: n };
    return null;
  }, [index, selectedId, diagram.requested, diagram.stId, layout]);

  const selection = picked || requestedSelection;

  const highlight = useMemo(() => {
    const edges = new Set(), nodes = new Set();
    if (!index || !selection) return { edges, nodes };
    const addEdge = e => {
      edges.add(e.id);
      ROLES.forEach(k => (e[k] || []).forEach(p => nodes.add(p.id)));
    };
    if (selection.kind === 'reaction') (index.edgesByReactome.get(selection.dbId) || []).forEach(addEdge);
    else if (selection.kind === 'subpathway') {
      const sp = index.subpathways.get(selection.dbId);
      (sp ? sp.events : []).forEach(ev => (index.edgesByReactome.get(ev) || []).forEach(addEdge));
    } else if (selection.kind === 'edge') addEdge(selection.edge);
    else if (selection.kind === 'node') nodes.add(selection.node.id);
    else if (selection.kind === 'interactor') nodes.add(selection.parent.id);
    return { edges, nodes };
  }, [index, selection]);

  // ---- view
  const fitKey = `${diagram.stId}|${size.w}x${size.h}`;
  useEffect(() => {
    if (layout) setView(fitTransform(layout, size.w, size.h));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitKey]);

  const itemsOf = useCallback(sel => {
    if (!index || !sel) return [];
    const items = [];
    if (sel.kind === 'node') items.push(sel.node);
    if (sel.kind === 'edge') items.push(sel.edge);
    if (sel.kind === 'reaction') items.push(...(index.edgesByReactome.get(sel.dbId) || []));
    if (sel.kind === 'subpathway') {
      const sh = (layout.shadows || []).find(s => s.reactomeId === sel.dbId);
      if (sh) items.push(sh);
    }
    return items;
  }, [index, layout]);

  const zoomTo = useCallback((items, maxK = 1.5) => {
    const b = boundsOf(items);
    if (!b || !layout) return;
    const full = fitTransform(layout, size.w, size.h);
    const t = fitTransform({ minX: b.minX - 60, maxX: b.maxX + 60, minY: b.minY - 60, maxY: b.maxY + 60 }, size.w, size.h);
    const k = Math.max(full.k, Math.min(t.k, maxK));
    const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
    setView({ k, x: size.w / 2 - cx * k, y: size.h / 2 - cy * k });
  }, [layout, size.w, size.h]);

  // Zoom to a selection made outside (pathway tree).
  useEffect(() => {
    if (!layout || !requestedSelection || picked) return;
    const items = itemsOf(requestedSelection);
    highlight.nodes.forEach(id => { const n = index.nodesById.get(id); if (n) items.push(n); });
    zoomTo(items);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedSelection, fitKey]);

  const centerOn = useCallback((x, y) => {
    setView(v => (v ? { ...v, x: size.w / 2 - x * v.k, y: size.h / 2 - y * v.k } : v));
  }, [size.w, size.h]);

  const zoomAt = useCallback((factor, cx, cy) => {
    setView(v => {
      if (!v) return v;
      const k = Math.max(0.05, Math.min(8, v.k * factor));
      const f = k / v.k;
      return { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
    });
  }, []);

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

  // ---- picking (event delegation via data-kind / data-id)
  const resolveTarget = useCallback(el => {
    const t = el && el.closest && el.closest('[data-kind]');
    if (!t || !index) return null;
    const kind = t.getAttribute('data-kind');
    const id = +t.getAttribute('data-id');
    if (kind === 'node') { const node = index.nodesById.get(id); return node && { kind: 'node', node }; }
    if (kind === 'edge') { const edge = index.edgesById.get(id); return edge && { kind: 'edge', edge }; }
    if (kind === 'shadow') {
      const sh = (layout.shadows || []).find(s => s.id === id);
      return sh && { kind: 'subpathway', dbId: sh.reactomeId, name: sh.displayName };
    }
    if (kind === 'bubble') { const node = index.nodesById.get(id); return node && { kind: 'bubble', node }; }
    if (kind === 'interactor') {
      const node = index.nodesById.get(id);
      const ex = node && expanded.get(node.id);
      const it = ex && ex.list[+t.getAttribute('data-idx')];
      return it && { kind: 'interactor', interactor: it, parent: node };
    }
    return null;
  }, [index, layout, expanded]);

  const pick = useCallback((target, zoom = false) => {
    if (!target) { setPicked({ kind: 'none' }); return; }
    if (target.kind === 'bubble') { toggleInteractors(target.node); return; }
    setPicked(target);
    if (zoom) zoomTo(itemsOf(target), 1.2);
  }, [toggleInteractors, zoomTo, itemsOf]);

  const drag = useRef(null);
  const justPanned = useRef(false);
  const onPointerDown = e => {
    if (e.button !== 0) return;
    setMenu(null);
    drag.current = { x: e.clientX, y: e.clientY, view, moved: false };
  };
  const onPointerMove = e => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved) {
      d.moved = true;
      setHover(null);
      try { svgRef.current.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    }
    setView({ ...d.view, x: d.view.x + dx, y: d.view.y + dy });
  };
  const endDrag = e => {
    const d = drag.current;
    drag.current = null;
    justPanned.current = !!(d && d.moved);
    if (d && d.moved) {
      try { svgRef.current.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    }
  };
  const onClick = e => {
    if (justPanned.current) { justPanned.current = false; return; }
    pick(resolveTarget(e.target));
  };
  const onDoubleClick = e => {
    const t = resolveTarget(e.target);
    if (t && t.kind === 'node' && PATHWAY_NODE.has(t.node.renderableClass)) {
      const st = index.stIdOf(t.node.reactomeId);
      if (st) setStack(s => [...s, st]);
    } else if (!t) {
      const r = svgRef.current.getBoundingClientRect();
      zoomAt(1.6, e.clientX - r.left, e.clientY - r.top);
    }
  };
  const onMouseOver = e => {
    if (drag.current && drag.current.moved) return;
    const t = resolveTarget(e.target);
    const key = t ? `${t.kind}:${t.node ? t.node.id : t.edge ? t.edge.id : t.dbId || ''}` : null;
    setHover(h => ((h && h.key) === key ? h : (t ? { ...t, key } : null)));
  };
  const onContextMenu = e => {
    e.preventDefault();
    const r = containerRef.current.getBoundingClientRect();
    const sr = svgRef.current.getBoundingClientRect();
    const v = view;
    setMenu({
      x: e.clientX - r.left, y: e.clientY - r.top,
      at: v ? { x: (e.clientX - sr.left - v.x) / v.k, y: (e.clientY - sr.top - v.y) / v.k } : null,
      target: resolveTarget(e.target),
    });
  };

  // Close the context menu on any click or key elsewhere.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = e => { if (e.key === 'Escape') setMenu(null); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const hoverSet = useMemo(() => {
    const edges = new Set(), nodes = new Set();
    if (!hover || !index) return { edges, nodes };
    const addEdge = e => { edges.add(e.id); ROLES.forEach(k => (e[k] || []).forEach(p => nodes.add(p.id))); };
    if (hover.kind === 'node' || hover.kind === 'bubble') {
      nodes.add(hover.node.id);
      (index.edgesOfNode.get(hover.node.id) || []).forEach(id => { const e = index.edgesById.get(id); if (e) addEdge(e); });
    } else if (hover.kind === 'edge') addEdge(hover.edge);
    else if (hover.kind === 'subpathway') {
      const sp = index.subpathways.get(hover.dbId);
      (sp ? sp.events : []).forEach(ev => (index.edgesByReactome.get(ev) || []).forEach(addEdge));
    }
    return { edges, nodes };
  }, [hover, index]);

  // ---- search
  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!index || q.length < 2) return [];
    return index.searchEntries.filter(s => s.text.includes(q))
      .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'node' ? -1 : 1))
      .slice(0, 30);
  }, [index, query]);
  useEffect(() => { setSearchIdx(0); }, [query]);
  const chooseResult = r => {
    if (!r) return;
    pick(r.kind === 'node' ? { kind: 'node', node: r.item } : { kind: 'edge', edge: r.item }, true);
  };
  const onSearchKey = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSearchIdx(i => Math.min(results.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSearchIdx(i => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      chooseResult(results[searchIdx]);
      if (results.length) setSearchIdx(i => (i + 1) % results.length);
    } else if (e.key === 'Escape') { setQuery(''); setSearchOpen(false); }
  };

  const onKeyDown = e => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
    if (e.key === 'Escape') { setMenu(null); setPicked({ kind: 'none' }); }
    else if (e.key === '+' || e.key === '=') zoomAt(1.4, size.w / 2, size.h / 2);
    else if (e.key === '-') zoomAt(1 / 1.4, size.w / 2, size.h / 2);
    else if (e.key === '0') setView(fitTransform(layout, size.w, size.h));
    else if (e.key === '/' || (e.key === 'f' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      setSearchOpen(true);
      setTimeout(() => searchRef.current && searchRef.current.focus(), 0);
    }
  };

  const exportAs = kind => {
    setMenu(null);
    setExportError(null);
    if (!layerRef.current || !layout) return;
    const name = diagram.stId;
    if (kind === 'svg') downloadSVG(layerRef.current, layout, name);
    else downloadPNG(layerRef.current, layout, name).catch(e => setExportError(e.message));
  };

  // ---- drawing layer (memoized: hover and pan don't re-render it)
  const anySelection = highlight.edges.size > 0 || highlight.nodes.size > 0;
  const drawing = useMemo(() => {
    if (!layout) return null;
    return <>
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
          <g key={`s${s.id}`} className="rd-shadow" data-kind="shadow" data-id={s.id}>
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
      {layout.nodes.map(n => (n.connectors || []).map((c, i) => {
        const on = highlight.edges.has(c.edgeId);
        const gene = geneEdgeIds.has(c.edgeId);
        const color = on ? SELECT_COLOR : '#444';
        return (
          <g key={`k${n.id}-${i}`} opacity={anySelection && !on ? 0.45 : 1}>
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
          <g key={`e${e.id}`} className="rd-edge" data-kind="edge" data-id={e.id} opacity={anySelection && !on ? 0.45 : 1}>
            <title>{e.displayName}</title>
            <path className="rd-hit" d={segmentsPath(e.segments)} />
            {gene && !on && <path d={segmentsPath(e.segments)} stroke={GENE_REACTION_COLOR} strokeWidth={6} strokeOpacity={0.5} fill="none" />}
            <path d={segmentsPath(e.segments)} stroke={color} strokeWidth={on ? 2.2 : 1} fill="none" />
            <EndShape shape={e.endShape} color={color} />
            <EndShape shape={e.reactionShape} color={color} />
          </g>
        );
      })}
      {/* lines to expanded interactors sit under the nodes */}
      {[...expanded.entries()].map(([nid, ex]) => {
        const node = index.nodesById.get(nid);
        if (!node || ex.status !== 'ready') return null;
        return interactorLayout(node, ex.list).map((p, i) => (
          <line key={`il${nid}-${i}`} x1={p.cx} y1={p.cy} x2={p.x} y2={p.y} stroke={INTERACTOR_COLOR}
                strokeWidth={0.5 + 2 * (p.it.score || 0)} strokeDasharray="3 2" />
        ));
      })}
      {layout.nodes.map(n => {
        if (!n.prop) return null;
        const on = highlight.nodes.has(n.id);
        const flag = flaggedNodeIds.has(n.id);
        const fade = n.isFadeOut || (anySelection && !on);
        const { x, y, width, height } = n.prop;
        const colors = analysisColors.get(n.id) || {};
        const count = countOf(n);
        const bubble = count > 0 && n.interactorsSummary.shape;
        return (
          <g key={`n${n.id}`} className="rd-node" data-kind="node" data-id={n.id} opacity={fade ? 0.5 : 1}>
            <title>{n.displayName}</title>
            {flag && <rect x={x - 4} y={y - 4} width={width + 8} height={height + 8} rx={7}
                           fill="none" stroke={FLAG_COLOR} strokeWidth={3.5} />}
            {nodeShape(n, { ...colors, ...(on ? { stroke: SELECT_COLOR, strokeWidth: 2.5 } : {}) })}
            <NodeLabel node={n} />
            {(n.nodeAttachments || []).map(a => (
              <g key={`${a.reactomeId}-${a.label}`}><title>{a.description}</title>
                <EndShape shape={a.shape} color="#555" />
              </g>
            ))}
            {n.isCrossed && <path d={`M${x},${y}L${x + width},${y + height}M${x + width},${y}L${x},${y + height}`} stroke="#c62828" strokeWidth={1.5} />}
            {bubble && <g className="rd-bubble" data-kind="bubble" data-id={n.id}>
              <title>{count} interactors: click to {expanded.has(n.id) ? 'hide' : 'show'}</title>
              <circle cx={bubble.c.x} cy={bubble.c.y} r={Math.max(6, bubble.r)} fill={expanded.has(n.id) ? INTERACTOR_COLOR : '#fff'}
                      stroke={INTERACTOR_COLOR} strokeWidth={1} />
              <text x={bubble.c.x} y={bubble.c.y} fontSize={6} textAnchor="middle" dominantBaseline="central"
                    fill={expanded.has(n.id) ? '#fff' : INTERACTOR_COLOR}>{count > 99 ? '99+' : count}</text>
            </g>}
          </g>
        );
      })}
      {[...expanded.entries()].map(([nid, ex]) => {
        const node = index.nodesById.get(nid);
        if (!node || ex.status !== 'ready') return null;
        return interactorLayout(node, ex.list).map((p, i) => {
          const label = p.it.alias || p.it.acc;
          const w = Math.max(36, label.length * 5.2 + 8);
          return (
            <g key={`ib${nid}-${i}`} className="rd-node" data-kind="interactor" data-id={nid} data-idx={i}>
              <title>{label} ({p.it.acc}), score {p.it.score}</title>
              <rect x={p.x - w / 2} y={p.y - 8} width={w} height={16} rx={8} fill="#ede7f6" stroke={INTERACTOR_COLOR} />
              <text x={p.x} y={p.y} fontSize={8} textAnchor="middle" dominantBaseline="central" fill="#311b92">{label}</text>
            </g>
          );
        });
      })}
      {(layout.notes || []).map(t => t.textPosition && (
        <text key={`t${t.id}`} x={t.textPosition.x} y={t.textPosition.y} fontSize={10} fill="#555">{t.displayName}</text>
      ))}
    </>;
  }, [layout, index, selection, highlight, anySelection, geneEdgeIds, flaggedNodeIds, analysisColors, countOf, expanded]);

  const hoverLayer = useMemo(() => {
    if (!layout || (!hoverSet.edges.size && !hoverSet.nodes.size)) return null;
    return <g className="rd-hover" pointerEvents="none">
      {layout.nodes.map(n => (n.connectors || []).filter(c => hoverSet.edges.has(c.edgeId)).map((c, i) => (
        <path key={`hk${n.id}-${i}`} d={segmentsPath(c.segments)} stroke={HOVER_COLOR} strokeWidth={2.5} fill="none" />
      )))}
      {[...hoverSet.edges].map(id => {
        const e = index.edgesById.get(id);
        return e && <path key={`he${id}`} d={segmentsPath(e.segments)} stroke={HOVER_COLOR} strokeWidth={2.5} fill="none" />;
      })}
      {[...hoverSet.nodes].map(id => {
        const n = index.nodesById.get(id);
        return n && n.prop && <g key={`hn${id}`}>{nodeShape(n, { outlineOnly: true, stroke: HOVER_COLOR, strokeWidth: 2.5 })}</g>;
      })}
    </g>;
  }, [layout, index, hoverSet]);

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
  const pathwayLinkStId = diagram.stId;

  const menuItems = (() => {
    if (!menu) return [];
    const t = menu.target;
    const items = [];
    if (t && t.kind !== 'bubble') {
      items.push({ label: 'Show details', run: () => pick(t) });
      const st = t.kind === 'node' ? index.stIdOf(t.node.reactomeId)
        : t.kind === 'edge' ? index.stIdOf(t.edge.reactomeId)
          : t.kind === 'subpathway' ? index.stIdOf(t.dbId) : null;
      if (st) items.push({ label: `Open in ${siteName}`, href: `${baseURL}/content/detail/${st}` });
      if (t.kind === 'node' && PATHWAY_NODE.has(t.node.renderableClass) && st) {
        items.push({ label: 'Open diagram', run: () => setStack(s => [...s, st]) });
      }
      if (t.kind === 'node' && countOf(t.node) > 0) {
        items.push({ label: `${expanded.has(t.node.id) ? 'Hide' : 'Show'} interactors (${countOf(t.node)})`, run: () => toggleInteractors(t.node) });
      }
      if (t.kind === 'interactor' && t.interactor.accURL) items.push({ label: 'Open in UniProt', href: t.interactor.accURL });
      items.push({ sep: true });
    }
    if (menu.at) items.push({ label: 'Centre here', run: () => centerOn(menu.at.x, menu.at.y) });
    items.push({ label: 'Fit diagram', run: () => setView(fitTransform(layout, size.w, size.h)) });
    if (expanded.size) items.push({ label: 'Hide all interactors', run: () => setExpanded(new Map()) });
    items.push({ sep: true });
    items.push({ label: 'Download diagram as PNG', run: () => exportAs('png') });
    items.push({ label: 'Download diagram as SVG', run: () => exportAs('svg') });
    items.push({ label: `Open pathway in ${siteName}`, href: `${baseURL}/content/detail/${pathwayLinkStId}` });
    return items;
  })();

  const legend = [];
  if (flagTerms && flagTerms.length) {
    legend.push(<span key="f"><i style={{ borderColor: FLAG_COLOR }} /> {flaggedNodeIds.size ? 'gene product' : 'gene product (not in this diagram)'}</span>);
  }
  if (geneEdgeIds.size) legend.push(<span key="g"><i className="rd-legend-line" style={{ background: GENE_REACTION_COLOR }} /> gene's reaction</span>);
  if (analysis && found) {
    legend.push(analysis.type === 'EXPRESSION' && isFinite(analysis.min)
      ? <span key="a" className="rd-legend-scale">{Number(analysis.min.toPrecision(3))}
          <i style={{ background: expressionGradient(analysis.min, analysis.max) }} />
          {Number(analysis.max.toPrecision(3))} · {found.count} found here</span>
      : <span key="a"><i style={{ background: FOUND_COLOR, borderColor: '#c9a227' }} /> found by analysis ({found.count})</span>);
  }
  if (diagram.stId !== diagram.requested && !stack.length) {
    legend.push(<span key="p" className="rd-note">shown within the parent pathway {layout.displayName}</span>);
  }

  return (
    <div className="rd-container" ref={containerRef} tabIndex={0} onKeyDown={onKeyDown}>
      <svg
        ref={svgRef}
        className="rd-svg"
        width={size.w}
        height={size.h}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onMouseOver={onMouseOver}
        onMouseLeave={() => setHover(null)}
        onContextMenu={onContextMenu}
      >
        <style>{SVG_CSS}</style>
        <g transform={`translate(${v.x},${v.y}) scale(${v.k})`}>
          <g ref={layerRef}>{drawing}</g>
          {hoverLayer}
        </g>
      </svg>

      <div className="rd-topleft" onPointerDown={e => e.stopPropagation()}>
        <div className="rd-search">
          <input ref={searchRef} type="search" placeholder="Search this diagram…" value={query}
                 onChange={e => { setQuery(e.target.value); setSearchOpen(true); }}
                 onFocus={() => setSearchOpen(true)} onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
                 onKeyDown={onSearchKey} />
          {searchOpen && query.trim().length >= 2 && (
            <ul className="rd-search-results">
              {results.length === 0 && <li className="rd-muted">No matches</li>}
              {results.map((r, i) => (
                <li key={`${r.kind}${r.item.id}`} className={i === searchIdx ? 'active' : ''}
                    onMouseDown={e => { e.preventDefault(); setSearchIdx(i); chooseResult(r); }}>
                  <span className="rd-search-kind">{r.kind === 'node' ? baseClass(r.item.renderableClass) : 'Reaction'}</span>
                  {r.name}
                  {r.extra.length > 0 && <span className="rd-muted"> {r.extra.slice(0, 3).join(', ')}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        {overlayOpen && <OverlayPanel presets={overlayPresets} analysis={analysis} busy={analysisBusy}
                                      error={analysisError} onRun={onRunAnalysis}
                                      onClear={() => { setAnalysis(null); setAnalysisError(null); }}
                                      onClose={() => setOverlayOpen(false)} />}
      </div>

      <div className="rd-toolbar" onPointerDown={e => e.stopPropagation()}>
        <button title="Zoom in (+)" onClick={() => zoomAt(1.4, size.w / 2, size.h / 2)}>+</button>
        <button title="Zoom out (−)" onClick={() => zoomAt(1 / 1.4, size.w / 2, size.h / 2)}>−</button>
        <button title="Fit diagram (0)" onClick={() => setView(fitTransform(layout, size.w, size.h))}>⤢</button>
        <button title={showOverview ? 'Hide overview' : 'Show overview'} className={showOverview ? 'on' : ''}
                onClick={() => setShowOverview(s => !s)}>▣</button>
        <button title="Analysis overlay" className={overlayOpen || analysis ? 'on' : ''}
                onClick={() => setOverlayOpen(o => !o)}>◐</button>
        <button title="Download diagram as PNG" onClick={() => exportAs('png')}>⤓</button>
        {stack.length > 0 && <button title="Back to the previous diagram" onClick={() => setStack(s => s.slice(0, -1))}>↩</button>}
      </div>

      <DetailsPanel
        selection={selection}
        index={index}
        baseURL={baseURL}
        siteName={siteName}
        onPick={pick}
        onOpenDiagram={st => setStack(s => [...s, st])}
        onClose={() => setPicked({ kind: 'none' })}
        analysisInfo={found ? analysisFor : null}
        interactorCount={selection && selection.kind === 'node' ? countOf(selection.node) : 0}
        interactorsShown={selection && selection.kind === 'node' && expanded.has(selection.node.id)}
        onToggleInteractors={toggleInteractors}
      />

      {showOverview && size.w > 360 && size.h > 220 &&
        <Overview layout={layout} compartments={index.compartments} view={v} size={size} onCenter={centerOn} />}

      {legend.length > 0 && <div className="rd-legend">{legend}</div>}
      {exportError && <div className="rd-error rd-export-error">{exportError}</div>}

      {menu && menuItems.length > 0 && (
        <ul className="rd-menu" style={{ left: Math.min(menu.x, size.w - 230), top: Math.min(menu.y, size.h - 24 * menuItems.length - 10) }}
            onPointerDown={e => e.stopPropagation()} onContextMenu={e => e.preventDefault()}>
          {menuItems.map((it, i) => it.sep
            ? (i > 0 && i < menuItems.length - 1 ? <li key={i} className="rd-menu-sep" /> : null)
            : <li key={i}>
                {it.href
                  ? <a href={it.href} target="_blank" rel="noopener noreferrer" onClick={() => setMenu(null)}>{it.label}</a>
                  : <button onClick={() => { setMenu(null); it.run(); }}>{it.label}</button>}
              </li>)}
        </ul>
      )}
    </div>
  );
}
