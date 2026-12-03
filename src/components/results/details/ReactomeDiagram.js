import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import './reactome-diagram.css';
import { useDiagram, buildIndex, fetchJSON, ROLES } from './reactome/data';
import {
  SVG_CSS, NodeBody, NodeLabel, ShadowLabel, EndShape, pts, segmentsPath, baseClass, outlineOf,
  classColours, diagramProfile, analysisProfile, expressionScale, expressionGradientCSS,
  lodOf, trivialAlpha, fontSizeFor, LINE, BUBBLE, DASH, FONT_SIZE, NODE_LINE_WIDTH,
  roundedRect, paddedRoundedRect, ROUND_RECT_ARC,
} from './reactome/draw';
import { DIAGRAM_PROFILES, ANALYSIS_PROFILES } from './reactome/profiles';
import { useInteractorCounts, fetchInteractors, runAnalysis, useAnalysisFound } from './reactome/services';
import { downloadSVG, downloadPNG } from './reactome/exportDiagram';
import Overview from './reactome/Overview';
import DetailsPanel from './reactome/DetailsPanel';
import OverlayPanel from './reactome/OverlayPanel';
import * as ICON from './reactome/icons';

// Locally rendered Reactome pathway diagram.
//
// Replaces Reactome's GWT DiagramJs widget (diagram.nocache.js), which had to
// be loaded at runtime from the Plant Reactome host, and is made to look and
// behave like it (https://github.com/reactome/pwp-diagram, Apache-2.0): the
// same colour profiles, shapes, labels, highlight layers (flag, halo, hover,
// selection), zoom levels of detail and on-screen controls.
//
// It draws the static diagram layout files every Reactome instance publishes
// (download/current/diagram/<stId>.json and .graph.json) as SVG, and uses the
// instance's ContentService (flag search, interactors) and AnalysisService
// (overlays) when they are available.

const PATHWAY_NODE = new Set(['EncapsulatedNode', 'ProcessNode']);
const GENE_PRODUCT = new Set(['Protein', 'Complex', 'EntitySet', 'Gene', 'RNA', 'Entity']);
// DiagramJs zooms in additive steps (UserActionsManager.ZOOM_DELTA, ZOOM_FACTOR
// per wheel line) between factors 0.1 and 15, frames content with 40 units of
// space at most at factor 1.25 (DisplayManager), and pans 10px per button press.
const ZOOM_DELTA = 0.25;
const WHEEL_ZOOM = 0.025;
const MIN_K = 0.1, MAX_K = 15, MAX_DISPLAY_K = 1.25;
const FRAME_SPACE = 40;
const PAN_STEP = 10;
const SIDE_TABS = [
  { key: 'profiles', title: 'Colour profiles', icon: ICON.profiles },
  { key: 'interactors', title: 'Interactors', icon: ICON.interactors },
  { key: 'analysis', title: 'Analysis overlay', glyph: true },
  { key: 'about', title: 'About', icon: ICON.about },
];

// The view showing a box centred, as DisplayManager.display does.
function fitTransform(b, w, h) {
  const minX = b.minX - FRAME_SPACE, minY = b.minY - FRAME_SPACE;
  const dw = Math.max(1, b.maxX + FRAME_SPACE - minX), dh = Math.max(1, b.maxY + FRAME_SPACE - minY);
  const k = Math.max(MIN_K, Math.min(w / dw, h / dh, MAX_DISPLAY_K));
  const cx = minX + dw / 2, cy = minY + dh / 2;
  return { k, x: w / 2 - cx * k, y: h / 2 - cy * k };
}

// Bounds of layout items: a node's box (its minX..maxY also cover its
// connectors), an edge's or shadow's extent.
function boundsOf(items) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  items.forEach(i => {
    const p = i.prop && i.connectors ? { minX: i.prop.x, minY: i.prop.y, maxX: i.prop.x + i.prop.width, maxY: i.prop.y + i.prop.height } : i;
    minX = Math.min(minX, p.minX); minY = Math.min(minY, p.minY);
    maxX = Math.max(maxX, p.maxX); maxY = Math.max(maxY, p.maxY);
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

// The zoom factor, rounded to the steps at which the drawing changes: level
// of detail and fading below 1, the capped label font above 19/9.
function detailFactor(k) {
  if (k < 1) return Math.round(k * 20) / 20;
  if (k <= 19 / 9) return 1;
  return Math.round(k * 10) / 10;
}

function IconButton({ className, icon, title, onClick, children }) {
  return (
    <button className={className} title={title} aria-label={title} onClick={onClick}>
      {icon ? <img src={icon} alt="" draggable={false} /> : children}
    </button>
  );
}

/**
 * Props
 *  baseURL         Reactome instance root, e.g. https://plantreactome.gramene.org
 *  siteName        name of the instance, for links and messages
 *  diagramIds      stable ids to try in order (the event, then its ancestors)
 *  selectedId      stable id of a reaction or subpathway to select
 *  flagTerms       identifiers to flag (e.g. the gene id)
 *  geneReactions   stable ids of reactions the gene takes part in (unused in
 *                  the drawing, which follows DiagramJs; kept for callers)
 *  overlayPresets  [{label, load: async () => [[id, value?], ...]}] for the analysis panel
 *  fallback        node rendered when no diagram can be loaded
 */
export default function ReactomeDiagram({
  baseURL, diagramIds = [], selectedId, flagTerms, fallback,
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
  const [details, setDetails] = useState(null);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchIdx, setSearchIdx] = useState(0);
  const [sideTab, setSideTab] = useState(null);
  const [sideOpen, setSideOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [keyOpen, setKeyOpen] = useState(false);
  const [profileName, setProfileName] = useState(DIAGRAM_PROFILES[0].name);
  const [analysisProfileName, setAnalysisProfileName] = useState(ANALYSIS_PROFILES[0].name);
  const [analysis, setAnalysis] = useState(null);
  const [analysisBusy, setAnalysisBusy] = useState(false);
  const [analysisError, setAnalysisError] = useState(null);
  const [expanded, setExpanded] = useState(new Map()); // layout node id -> {status, list}
  const [notice, setNotice] = useState(null);
  const profile = diagramProfile(profileName);
  const aProfile = analysisProfile(analysisProfileName);
  const props = profile.properties;

  useEffect(() => { setPicked(null); setHover(null); setMenu(null); setDetails(null); setExpanded(new Map()); }, [diagram.stId]);
  useEffect(() => { setPicked(null); }, [selectedId]);
  useEffect(() => {
    if (!notice) return undefined;
    const t = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  // ---- container size
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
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

  // ---- flags: graph.json identifiers / gene names, plus the flag search
  const [flagged, setFlagged] = useState(new Set());
  const [flagState, setFlagState] = useState('idle');
  const [flagCleared, setFlagCleared] = useState(false);
  const termsKey = (flagTerms || []).join('|');
  useEffect(() => { setFlagCleared(false); }, [termsKey]);
  useEffect(() => {
    setFlagged(new Set());
    if (!index || !flagTerms || !flagTerms.length) { setFlagState('idle'); return undefined; }
    let cancelled = false;
    setFlagState('loading');
    const wanted = new Set(flagTerms.map(t => String(t).toLowerCase()));
    const out = new Set();
    const start = [];
    index.graphByDb.forEach(n => {
      if ((n.identifier && wanted.has(String(n.identifier).toLowerCase())) ||
          (n.geneNames || []).some(g => wanted.has(String(g).toLowerCase()))) start.push(n.dbId);
    });
    // a flagged entity flags the complexes and sets that contain it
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
    addUp(start);
    setFlagged(new Set(out));
    Promise.all(flagTerms.map(t =>
      fetchJSON(`${baseURL}/ContentService/search/diagram/${diagram.stId}/flag?query=${encodeURIComponent(t)}`)
        .catch(() => null)))
      .then(results => {
        if (cancelled) return;
        const occ = results.filter(Boolean).flatMap(r => r.occurrences || []);
        if (occ.length) {
          addUp(occ.map(o => index.resolveDbId(o)).filter(Boolean));
          setFlagged(new Set(out));
        }
        setFlagState('ready');
      });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseURL, index, termsKey]);

  const flaggedNodeIds = useMemo(() => {
    const s = new Set();
    if (layout && !flagCleared) layout.nodes.forEach(n => { if (flagged.has(n.reactomeId)) s.add(n.id); });
    return s;
  }, [layout, flagged, flagCleared]);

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
        .catch(() => {
          setNotice('The interactors could not be loaded.');
          setExpanded(p => (p.has(node.id) ? new Map(p).set(node.id, { status: 'error', list: [] }) : p));
        });
      return next;
    });
  }, [baseURL, accOf]);

  const found = useAnalysisFound(baseURL, analysis, diagram.stId);
  const scale = useMemo(() => (analysis && analysis.type === 'EXPRESSION'
    ? expressionScale(aProfile, analysis.min, analysis.max) : () => aProfile.enrichment.gradient.max), [analysis, aProfile]);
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
  // Per node: {hitFill, fraction} when hit; absent means not hit (drawn with
  // the profile's lighter colours, as DiagramJs does in analysis mode).
  const analysisFills = useMemo(() => {
    const m = new Map();
    if (!found || !layout) return m;
    layout.nodes.forEach(n => {
      const a = analysisFor(n);
      if (!a || !a.found) return;
      const fill = a.value !== null && analysis.type === 'EXPRESSION' ? scale(a.value) : aProfile.enrichment.gradient.max;
      const cls = baseClass(n.renderableClass);
      m.set(n.id, (cls === 'Complex' || cls === 'EntitySet') && a.total > 1
        ? { hitFill: fill, fraction: a.found / a.total } : { hitFill: fill });
    });
    return m;
  }, [found, layout, analysisFor, scale, analysis, aProfile]);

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

  // The graph object's diagram objects (all copies of an entity, all edges of
  // a reaction), as DiagramJs highlights and selects them.
  const objectsOf = useCallback(t => {
    const nodes = new Set(), edges = new Set();
    if (!index || !t) return { nodes, edges };
    if (t.kind === 'node' || t.kind === 'bubble') {
      (index.nodesByReactome.get(t.node.reactomeId) || [t.node]).forEach(n => nodes.add(n.id));
    } else if (t.kind === 'edge') {
      (index.edgesByReactome.get(t.edge.reactomeId) || [t.edge]).forEach(e => edges.add(e.id));
    } else if (t.kind === 'reaction') {
      (index.edgesByReactome.get(t.dbId) || []).forEach(e => edges.add(e.id));
    } else if (t.kind === 'interactor') {
      nodes.add(t.parent.id);
    }
    return { nodes, edges };
  }, [index]);

  // Selected objects (blue) and their halo (orange): for a reaction its
  // participants, for an entity every reaction it takes part in with their
  // participants plus the complexes and sets containing it, for a subpathway
  // its reactions and their participants (GraphObject.getRelatedDiagramObjects).
  const selected = useMemo(() => objectsOf(selection), [objectsOf, selection]);
  const halo = useMemo(() => {
    const nodes = new Set(), edges = new Set();
    if (!index || !selection) return { nodes, edges };
    const addEdge = e => {
      edges.add(e.id);
      ROLES.forEach(r => (e[r] || []).forEach(p => nodes.add(p.id)));
    };
    const addReaction = dbId => (index.edgesByReactome.get(dbId) || []).forEach(addEdge);
    if (selection.kind === 'reaction') addReaction(selection.dbId);
    else if (selection.kind === 'edge') addReaction(selection.edge.reactomeId);
    else if (selection.kind === 'subpathway') {
      const sp = index.subpathways.get(selection.dbId);
      (sp ? sp.events : []).forEach(addReaction);
    } else if (selection.kind === 'node' || selection.kind === 'interactor') {
      const node = selection.node || selection.parent;
      const copies = index.nodesByReactome.get(node.reactomeId) || [node];
      copies.forEach(n => (index.edgesOfNode.get(n.id) || []).forEach(id => {
        const e = index.edgesById.get(id);
        if (e) addReaction(e.reactomeId);
      }));
      const g = index.graphByDb.get(node.reactomeId);
      const seen = new Set();
      const up = [...((g && g.parents) || [])];
      while (up.length) {
        const p = up.pop();
        if (seen.has(p)) continue;
        seen.add(p);
        (index.nodesByReactome.get(p) || []).forEach(n => nodes.add(n.id));
        const pg = index.graphByDb.get(p);
        if (pg && pg.parents) up.push(...pg.parents);
      }
    }
    return { nodes, edges };
  }, [index, selection]);

  const hovered = useMemo(() => objectsOf(hover), [objectsOf, hover]);

  // ---- view
  const fitKey = `${diagram.stId}|${size.w}x${size.h}`;
  const fit = useCallback(() => layout && setView(fitTransform(layout, size.w, size.h)), [layout, size.w, size.h]);
  useEffect(() => { fit(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [fitKey]);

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

  const zoomTo = useCallback(items => {
    const b = boundsOf(items);
    if (b) setView(fitTransform(b, size.w, size.h));
  }, [size.w, size.h]);

  // Show a selection made outside (pathway tree) or from the search with the
  // objects related to it (DiagramJs displays the halo).
  const zoomOnSelect = useRef(false);
  useEffect(() => {
    if (!layout || !selection) return;
    if (picked && !zoomOnSelect.current) return;
    zoomOnSelect.current = false;
    const items = itemsOf(selection);
    halo.nodes.forEach(id => { const n = index.nodesById.get(id); if (n) items.push(n); });
    halo.edges.forEach(id => { const e = index.edgesById.get(id); if (e) items.push(e); });
    zoomTo(items);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection, fitKey]);

  const centerOn = useCallback((x, y) => {
    setView(v => (v ? { ...v, x: size.w / 2 - x * v.k, y: size.h / 2 - y * v.k } : v));
  }, [size.w, size.h]);

  const zoomAt = useCallback((delta, cx, cy) => {
    setView(v => {
      if (!v) return v;
      const k = Math.max(MIN_K, Math.min(MAX_K, v.k + delta));
      const fk = k / v.k;
      return { k, x: cx - (cx - v.x) * fk, y: cy - (cy - v.y) * fk };
    });
  }, []);
  const pan = useCallback((dx, dy) => setView(v => (v ? { ...v, x: v.x + dx, y: v.y + dy } : v)), []);

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return undefined;
    const onWheel = e => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const lines = e.deltaMode === 1 ? e.deltaY : e.deltaMode === 2 ? e.deltaY * 20 : e.deltaY / 33;
      zoomAt(-lines * WHEEL_ZOOM * 3, e.clientX - r.left, e.clientY - r.top);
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
    zoomOnSelect.current = zoom;
    setPicked(target);
  }, [toggleInteractors]);

  const closePopups = () => { setMenu(null); setExportOpen(false); setKeyOpen(false); };

  const drag = useRef(null);
  const justPanned = useRef(false);
  const onPointerDown = e => {
    if (e.button !== 0) return;
    closePopups();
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
      zoomAt(ZOOM_DELTA, e.clientX - r.left, e.clientY - r.top);
    }
  };
  const onMouseOver = e => {
    if (drag.current && drag.current.moved) return;
    const t = resolveTarget(e.target);
    const key = t ? `${t.kind}:${t.node ? t.node.id : t.edge ? t.edge.id : t.dbId || ''}` : null;
    setHover(h => ((h && h.key) === key ? h : (t ? { ...t, key } : null)));
  };
  // Right-click: details of the item under the pointer (DiagramJs' context
  // dialog), or a menu of view actions on the background.
  const onContextMenu = e => {
    e.preventDefault();
    const r = containerRef.current.getBoundingClientRect();
    const sr = svgRef.current.getBoundingClientRect();
    const target = resolveTarget(e.target);
    const x = e.clientX - r.left, y = e.clientY - r.top;
    closePopups();
    if (target && target.kind !== 'bubble') {
      pick(target);
      setDetails({ target, x, y });
      return;
    }
    const v = view;
    setMenu({ x, y, at: v ? { x: (e.clientX - sr.left - v.x) / v.k, y: (e.clientY - sr.top - v.y) / v.k } : null });
  };

  // Close the menus on any click or key elsewhere.
  useEffect(() => {
    if (!menu && !exportOpen && !keyOpen) return undefined;
    const close = () => closePopups();
    const onKey = e => { if (e.key === 'Escape') closePopups(); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu, exportOpen, keyOpen]);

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
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (e.key === 'Escape') { closePopups(); setDetails(null); setPicked({ kind: 'none' }); }
    else if (e.key === '+' || e.key === '=') zoomAt(ZOOM_DELTA, size.w / 2, size.h / 2);
    else if (e.key === '-') zoomAt(-ZOOM_DELTA, size.w / 2, size.h / 2);
    else if (e.key === '0') fit();
    else if (e.key === 'ArrowLeft') pan(PAN_STEP, 0);
    else if (e.key === 'ArrowRight') pan(-PAN_STEP, 0);
    else if (e.key === 'ArrowUp') pan(0, PAN_STEP);
    else if (e.key === 'ArrowDown') pan(0, -PAN_STEP);
    else if (e.key === '/' || (e.key === 'f' && (e.metaKey || e.ctrlKey))) {
      e.preventDefault();
      setTimeout(() => searchRef.current && searchRef.current.focus(), 0);
    }
  };

  const exportAs = kind => {
    closePopups();
    if (!layerRef.current || !layout) return;
    const name = diagram.stId;
    if (kind === 'svg') downloadSVG(layerRef.current, layout, name);
    else downloadPNG(layerRef.current, layout, name).catch(e => setNotice(`Export failed: ${e.message}`));
  };

  // ---- drawing
  const v = view || (layout ? fitTransform(layout, size.w, size.h) : { k: 1, x: 0, y: 0 });
  const dk = detailFactor(v.k);
  const lod = lodOf(dk);
  const fs = fontSizeFor(dk);
  const tAlpha = trivialAlpha(dk);
  const analysing = !!(analysis && found);

  // connectors by edge id, for drawing a reaction with its participants' lines
  const connectorsByEdge = useMemo(() => {
    const m = new Map();
    if (!layout) return m;
    layout.nodes.forEach(n => (n.connectors || []).forEach(c => {
      if (!m.has(c.edgeId)) m.set(c.edgeId, []);
      m.get(c.edgeId).push({ c, node: n });
    }));
    return m;
  }, [layout]);

  const nodeAlpha = useCallback(n => (n.trivial ? tAlpha : 1), [tAlpha]);

  // A reaction and its connectors stroked as one highlight (ReactionAbstractRenderer.highlight).
  const edgeHighlight = useCallback((id, color, width, key) => {
    const e = index.edgesById.get(id);
    if (!e) return null;
    return <g key={key}>
      {(connectorsByEdge.get(id) || []).map(({ c, node }, i) => nodeAlpha(node) > 0 && (
        <g key={i}>
          <path d={segmentsPath(c.segments)} stroke={color} strokeWidth={width} fill="none" />
          <EndShape shape={c.endShape} color={color} width={width} />
        </g>
      ))}
      <path d={segmentsPath(e.segments)} stroke={color} strokeWidth={width} fill="none" />
      <EndShape shape={e.endShape} color={color} width={width} />
      <EndShape shape={e.reactionShape} color={color} width={width} fs={fs} />
    </g>;
  }, [index, connectorsByEdge, nodeAlpha, fs]);

  const nodeHighlight = useCallback((id, color, width, key) => {
    const n = index.nodesById.get(id);
    if (!n || !n.prop || n.isFadeOut || nodeAlpha(n) <= 0) return null;
    const o = outlineOf(n);
    return <path key={key} d={o.d} fill="none" stroke={color} strokeWidth={o.width || width}
                 strokeDasharray={n.needDashedBorder ? DASH : undefined} opacity={nodeAlpha(n)} />;
  }, [index, nodeAlpha]);

  const compartmentLayer = useMemo(() => {
    if (!layout) return null;
    const c = profile.compartment;
    return index.compartments.map(cp => {
      const p = cp.prop;
      const insets = cp.insets && !/membrane$/.test(cp.displayName || '') && cp.displayName !== 'Unidentified Compartment';
      const arc = 3 * ROUND_RECT_ARC;
      return <g key={`c${cp.id}`}>
        <path d={paddedRoundedRect(p, 0, arc)} fill={c.fill} stroke={c.stroke} strokeWidth={NODE_LINE_WIDTH} />
        {insets && <path d={roundedRect(cp.insets.x, cp.insets.y, cp.insets.width, cp.insets.height,
          Math.max(1, Math.min(arc - (cp.insets.x - p.x), cp.insets.height / 2)))}
                         fill={c.fill} stroke={c.stroke} strokeWidth={NODE_LINE_WIDTH} />}
      </g>;
    });
  }, [layout, index, profile]);

  const shadowLayer = useMemo(() => {
    if (!layout || dk >= 1) return null;
    const alpha = dk < 0.5 ? 0.15 : Math.max(0, 0.4 - dk * 0.5);
    return (layout.shadows || []).map(s => (
      <g key={`s${s.id}`} className="rd-shadow" data-kind="shadow" data-id={s.id}>
        <polygon points={pts(s.points)} fill={s.colour} fillOpacity={alpha} stroke={s.colour}
                 strokeOpacity={dk < 0.5 ? 1 : alpha} strokeWidth={1 / dk} />
      </g>
    ));
  }, [layout, dk]);

  const linkLayer = useMemo(() => {
    if (!layout) return null;
    return (layout.links || []).map(l => {
      const solid = l.renderableClass === 'FlowLine' || l.renderableClass === 'Interaction';
      const color = solid ? profile.flowline.stroke : profile.link.stroke;
      return <g key={`l${l.id}`}>
        <path d={segmentsPath(l.segments)} stroke={color} strokeWidth={LINE.edge} fill="none"
              strokeDasharray={solid ? undefined : DASH} />
        <EndShape shape={l.endShape} color={color} />
        {l.reactionShape && <EndShape shape={l.reactionShape} color={color} fs={fs} />}
      </g>;
    });
  }, [layout, profile, fs]);

  const reactionLayer = useMemo(() => {
    if (!layout) return null;
    const normal = profile.reaction.stroke, faded = profile.reaction.fadeOutStroke || '#6E6E6E';
    const disease = props.disease;
    return <>
      {layout.nodes.map(n => {
        const a = nodeAlpha(n);
        if (a <= 0) return null;
        return (n.connectors || []).map((c, i) => {
          const color = c.isFadeOut ? faded : c.isDisease ? disease : normal;
          return <g key={`k${n.id}-${i}`} opacity={a}>
            <path d={segmentsPath(c.segments)} stroke={color} strokeWidth={LINE.edge} fill="none" />
            <EndShape shape={c.endShape} color={color} />
          </g>;
        });
      })}
      {layout.edges.map(e => {
        const color = e.isFadeOut ? faded : e.isDisease ? disease : normal;
        return (
          <g key={`e${e.id}`} className="rd-edge" data-kind="edge" data-id={e.id}>
            <title>{e.displayName}</title>
            <path className="rd-hit" d={segmentsPath(e.segments)} />
            <path d={segmentsPath(e.segments)} stroke={color} strokeWidth={LINE.edge} fill="none" />
            <EndShape shape={e.endShape} color={color} />
            <EndShape shape={e.reactionShape} color={color} fs={fs} />
          </g>
        );
      })}
    </>;
  }, [layout, profile, props, nodeAlpha, fs]);

  const entityLayer = useMemo(() => {
    if (!layout) return null;
    return <>
      {/* lines to expanded interactors sit under the nodes */}
      {[...expanded.entries()].map(([nid, ex]) => {
        const node = index.nodesById.get(nid);
        if (!node || ex.status !== 'ready') return null;
        return interactorLayout(node, ex.list).map((p, i) => (
          <line key={`il${nid}-${i}`} x1={p.cx} y1={p.cy} x2={p.x} y2={p.y} stroke="#616161"
                strokeWidth={0.5 + 2 * (p.it.score || 0)} />
        ));
      })}
      {layout.nodes.map(n => {
        if (!n.prop) return null;
        const a = nodeAlpha(n);
        if (a <= 0) return null;
        const cls = baseClass(n.renderableClass);
        const hit = analysing ? analysisFills.get(n.id) : null;
        const mode = n.isFadeOut ? 'fadeOut' : analysing ? 'lighter' : 'normal';
        const colours = classColours(profile, cls, mode);
        if (cls === 'Cell') colours.nucleusFill = profile.cellNucleus && profile.cellNucleus.fill;
        const count = lod >= 50 ? countOf(n) : 0;
        const bubble = count > 0 && n.interactorsSummary.shape;
        const pressed = expanded.has(n.id);
        return (
          <g key={`n${n.id}`} className="rd-node" data-kind="node" data-id={n.id} opacity={a < 1 ? a : undefined}
             pointerEvents={n.isFadeOut ? 'none' : undefined}>
            <title>{n.displayName}</title>
            <NodeBody node={n} colours={colours} disease={n.isDisease ? props.disease : null}
                      hitFill={hit && hit.hitFill} fraction={hit && hit.fraction} />
            {bubble && <g className="rd-bubble" data-kind="bubble" data-id={n.id}>
              <title>{count} interactors: click to {pressed ? 'hide' : 'show'}</title>
              <circle cx={bubble.c.x} cy={bubble.c.y} r={bubble.r} fill={pressed ? BUBBLE.pressed : BUBBLE.fill}
                      stroke={colours.stroke} strokeWidth={NODE_LINE_WIDTH} />
              <text x={bubble.c.x} y={bubble.c.y} fontSize={Math.min(FONT_SIZE, bubble.r * 1.25)} fontWeight="bold"
                    textAnchor="middle" dominantBaseline="central" fill={BUBBLE.text}>{count}</text>
            </g>}
          </g>
        );
      })}
      {[...expanded.entries()].map(([nid, ex]) => {
        const node = index.nodesById.get(nid);
        if (!node || ex.status !== 'ready') return null;
        return interactorLayout(node, ex.list).map((p, i) => {
          const label = p.it.alias || p.it.acc;
          const w = Math.max(36, label.length * 5 + 10);
          return (
            <g key={`ib${nid}-${i}`} className="rd-node" data-kind="interactor" data-id={nid} data-idx={i}>
              <title>{label} ({p.it.acc}), score {p.it.score}</title>
              <path d={roundedRect(p.x - w / 2, p.y - 9, w, 18, ROUND_RECT_ARC)} fill="#26C6DA" stroke="#616161" strokeWidth={1} />
              <text x={p.x} y={p.y} fontSize={6.33 * 1.2} fontWeight="bold" textAnchor="middle" dominantBaseline="central"
                    fill="#000000">{label}</text>
            </g>
          );
        });
      })}
    </>;
  }, [layout, index, profile, props, analysing, analysisFills, countOf, expanded, lod, nodeAlpha]);

  const labelLayer = useMemo(() => {
    if (!layout) return null;
    return <>
      {index.compartments.map(cp => cp.textPosition && (
        <text key={`ct${cp.id}`} x={cp.textPosition.x + 14} y={cp.textPosition.y + 18} fontSize={fs} fontWeight="bold"
              fill={profile.compartment.text} dominantBaseline="hanging" className="rd-label">{cp.displayName}</text>
      ))}
      {lod > 0 && layout.nodes.map(n => {
        if (!n.prop) return null;
        const a = nodeAlpha(n);
        if (a <= 0) return null;
        const cls = baseClass(n.renderableClass);
        const hit = analysing && analysisFills.get(n.id);
        const mode = n.isFadeOut ? 'fadeOut' : analysing && !hit ? 'lighter' : 'normal';
        return <NodeLabel key={`t${n.id}`} node={n} fs={fs} fill={classColours(profile, cls, mode).text} opacity={a < 1 ? a : undefined} />;
      })}
      {(layout.notes || []).map(t => t.displayName && (
        <text key={`nt${t.id}`} x={(t.textPosition || t.position || t.prop).x} y={(t.textPosition || t.position || t.prop).y}
              fontSize={Math.min(10, 1.1 * fs)} fontWeight="bold" fill={profile.note.text} className="rd-label">{t.displayName}</text>
      ))}
    </>;
  }, [layout, index, profile, fs, lod, nodeAlpha, analysing, analysisFills]);

  const shadowTextLayer = useMemo(() => {
    if (!layout || dk >= 1) return null;
    const alpha = dk < 0.5 ? 1 : Math.max(0, 1 - dk * 1.5);
    return (layout.shadows || []).map(s => <ShadowLabel key={`st${s.id}`} shadow={s} fs={fs} opacity={alpha} />);
  }, [layout, dk, fs]);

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

  const pathwayLinkStId = diagram.stId;
  const menuItems = !menu ? [] : [
    menu.at && { label: 'Centre here', run: () => centerOn(menu.at.x, menu.at.y) },
    { label: 'Fit diagram', run: fit },
    expanded.size > 0 && { label: 'Hide all interactors', run: () => setExpanded(new Map()) },
    { sep: true },
    { label: 'Download diagram as PNG', run: () => exportAs('png') },
    { label: 'Download diagram as SVG', run: () => exportAs('svg') },
    { label: `Open pathway in ${siteName}`, href: `${baseURL}/content/detail/${pathwayLinkStId}` },
  ].filter(Boolean);

  const showFlag = flagTerms && flagTerms.length > 0 && !flagCleared;
  const flagTerm = (flagTerms || []).join(', ');
  const sideTabInfo = SIDE_TABS.find(t => t.key === sideTab);
  const openTab = key => {
    if (sideOpen && sideTab === key) { setSideOpen(false); return; }
    setSideTab(key);
    setSideOpen(true);
  };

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
          <g ref={layerRef}>
            {compartmentLayer}
            {shadowLayer}
            {linkLayer}
            <g className="rd-flag" pointerEvents="none">
              {[...flaggedNodeIds].map(id => nodeHighlight(id, props.flag, LINE.flag, `f${id}`))}
            </g>
            <g className="rd-halo" pointerEvents="none">
              {[...halo.edges].filter(id => !selected.edges.has(id)).map(id => edgeHighlight(id, props.halo, LINE.halo, `he${id}`))}
              {[...halo.nodes].map(id => nodeHighlight(id, props.halo, LINE.halo, `hn${id}`))}
            </g>
            <g className="rd-hover" pointerEvents="none">
              {[...hovered.edges].map(id => edgeHighlight(id, props.highlight, LINE.hoverEdge, `ve${id}`))}
              {[...hovered.nodes].map(id => nodeHighlight(id, props.highlight, LINE.hoverNode, `vn${id}`))}
            </g>
            {reactionLayer}
            <g className="rd-selected-edges" pointerEvents="none">
              {[...selected.edges].map(id => edgeHighlight(id, props.selection, LINE.select, `se${id}`))}
            </g>
            {entityLayer}
            {labelLayer}
            <g className="rd-selected-nodes" pointerEvents="none">
              {[...selected.nodes].map(id => nodeHighlight(id, props.selection, LINE.select, `sn${id}`))}
            </g>
            {shadowTextLayer}
          </g>
        </g>
      </svg>

      {/* top left: search launcher and fit (controls/top/LeftTopLauncherPanel) */}
      <div className="rd-left-top" onPointerDown={e => e.stopPropagation()}>
        <div className={`rd-search-launcher${searchOpen && query.trim().length >= 2 ? ' rd-expanded-v' : ''}`}>
          <div className="rd-search-row">
            <IconButton className="rd-launch" icon={ICON.search} title="Search this diagram"
                        onClick={() => searchRef.current && searchRef.current.focus()} />
            <span className="rd-search-input">
              <input ref={searchRef} type="text" placeholder="Search for a term, e.g. pten ..." value={query}
                     onChange={e => { setQuery(e.target.value); setSearchOpen(true); }}
                     onFocus={() => setSearchOpen(true)} onBlur={() => setTimeout(() => setSearchOpen(false), 150)}
                     onKeyDown={onSearchKey} />
              {query && <IconButton className="rd-search-clear" icon={ICON.cancel} title="Clear search"
                                    onClick={() => { setQuery(''); searchRef.current && searchRef.current.focus(); }} />}
            </span>
            <IconButton className="rd-search-go" icon={ICON.searchGo} title="Search"
                        onClick={() => { setSearchOpen(true); chooseResult(results[searchIdx]); }} />
          </div>
          {searchOpen && query.trim().length >= 2 && (
            <ul className="rd-search-results">
              {results.length === 0 && <li className="rd-search-none">No matches in this diagram</li>}
              {results.map((r, i) => (
                <li key={`${r.kind}${r.item.id}`} className={i === searchIdx ? 'active' : ''}
                    onMouseDown={e => { e.preventDefault(); setSearchIdx(i); chooseResult(r); }}>
                  <span className="rd-search-kind">{r.kind === 'node' ? baseClass(r.item.renderableClass) : 'Reaction'}</span>
                  {r.name}
                  {r.extra.length > 0 && <span className="rd-search-extra"> {r.extra.slice(0, 3).join(', ')}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <IconButton className="rd-round rd-fitall" icon={ICON.fitAll} title="Show whole diagram" onClick={fit} />
        {stack.length > 0 && <IconButton className="rd-round rd-back" title="Back to the previous diagram"
                                         onClick={() => setStack(s => s.slice(0, -1))}>
          <span>&#x21A9;</span>
        </IconButton>}
      </div>

      {/* top right: export and diagram key (controls/top/RightTopLauncherPanel) */}
      <div className="rd-right-top" onPointerDown={e => e.stopPropagation()}>
        <IconButton className="rd-round rd-export" icon={ICON.exportImg} title="Export diagram"
                    onClick={() => { setKeyOpen(false); setExportOpen(o => !o); }} />
        <IconButton className="rd-round" icon={ICON.key} title="Diagram key"
                    onClick={() => { setExportOpen(false); setKeyOpen(o => !o); }} />
        {exportOpen && <div className="rd-dialog rd-export-dialog">
          <div className="rd-dialog-title">Export</div>
          <button onClick={() => exportAs('png')}>Image (PNG)</button>
          <button onClick={() => exportAs('svg')}>Image (SVG)</button>
          <a href={`${baseURL}/content/detail/${pathwayLinkStId}`} target="_blank" rel="noopener noreferrer"
             onClick={closePopups}>Open in {siteName}</a>
        </div>}
        {keyOpen && <DiagramKey profile={profile} />}
      </div>
      {notice && <div className="rd-notifications"><div className="rd-notification">{notice}</div></div>}

      {/* right: settings container (controls/settings/RightContainerPanel) */}
      <div className={`rd-side${sideOpen ? ' rd-side-open' : ''}`} onPointerDown={e => e.stopPropagation()}
           onWheel={e => e.stopPropagation()}>
        <div className="rd-side-buttons">
          <button className="rd-side-showhide" title={sideOpen ? 'Hide' : 'Show'} onClick={() => {
            if (!sideTab) setSideTab(SIDE_TABS[0].key);
            setSideOpen(o => !o);
          }}>
            <img src={ICON.showHide} alt="" className={sideOpen ? 'rd-flip' : ''} />
          </button>
          {SIDE_TABS.map(t => (
            <button key={t.key} title={t.title} className={sideOpen && sideTab === t.key ? 'rd-tab-selected' : ''}
                    onClick={() => openTab(t.key)}>
              {t.icon ? <img src={t.icon} alt={t.title} /> : <AnalysisGlyph />}
            </button>
          ))}
        </div>
        <div className="rd-side-body">
          {sideTabInfo && <div className="rd-side-header">{sideTabInfo.title}</div>}
          {sideTab === 'profiles' && <div className="rd-side-content">
            <label>Diagram:
              <select value={profileName} onChange={e => setProfileName(e.target.value)}>
                {DIAGRAM_PROFILES.map(p => <option key={p.name}>{p.name}</option>)}
              </select>
            </label>
            <label>Analysis:
              <select value={analysisProfileName} onChange={e => setAnalysisProfileName(e.target.value)}>
                {ANALYSIS_PROFILES.map(p => <option key={p.name}>{p.name}</option>)}
              </select>
            </label>
          </div>}
          {sideTab === 'interactors' && <div className="rd-side-content">
            <p>Resource: Static (IntAct)</p>
            {interactorCounts.size === 0
              ? <p>No interactors are available for the molecules in this diagram.</p>
              : <>
                  <p>{interactorCounts.size} molecules in this diagram have interactors. Click a red bubble to show or hide them.</p>
                  {expanded.size > 0 && <button className="rd-side-btn" onClick={() => setExpanded(new Map())}>Hide all interactors</button>}
                </>}
          </div>}
          {sideTab === 'analysis' && <div className="rd-side-content">
            <OverlayPanel presets={overlayPresets} analysis={analysis} busy={analysisBusy}
                          error={analysisError} onRun={onRunAnalysis}
                          onClear={() => { setAnalysis(null); setAnalysisError(null); }} />
          </div>}
          {sideTab === 'about' && <div className="rd-side-content">
            <p>{layout.displayName} ({diagram.stId})</p>
            <p>Pathway diagram from <a href={`${baseURL}/content/detail/${pathwayLinkStId}`} target="_blank"
                                       rel="noopener noreferrer">{siteName}</a>, drawn after the Reactome diagram viewer.</p>
            <p>Drag to move, scroll to zoom, double-click a pathway box to open its diagram, right-click an item for details.</p>
          </div>}
        </div>
      </div>

      {/* bottom left: thumbnail */}
      {size.w > 360 && size.h > 220 &&
        <Overview layout={layout} compartments={index.compartments} view={v} size={size} onCenter={centerOn} profile={profile} />}

      {/* bottom right: navigation (controls/navigation/NavigationControlPanel) */}
      <div className="rd-nav" onPointerDown={e => e.stopPropagation()}>
        <IconButton className="rd-nav-up" icon={ICON.up} title="Move up" onClick={() => pan(0, PAN_STEP)} />
        <IconButton className="rd-nav-left" icon={ICON.left} title="Move left" onClick={() => pan(PAN_STEP, 0)} />
        <IconButton className="rd-nav-right" icon={ICON.right} title="Move right" onClick={() => pan(-PAN_STEP, 0)} />
        <IconButton className="rd-nav-down" icon={ICON.down} title="Move down" onClick={() => pan(0, -PAN_STEP)} />
        <IconButton className="rd-nav-zoomin" icon={ICON.zoomIn} title="Zoom in" onClick={() => zoomAt(ZOOM_DELTA, size.w / 2, size.h / 2)} />
        <IconButton className="rd-nav-zoomout" icon={ICON.zoomOut} title="Zoom out" onClick={() => zoomAt(-ZOOM_DELTA, size.w / 2, size.h / 2)} />
      </div>

      {/* bottom centre: analysis and flagged items (legends/BottomContainerPanel) */}
      <div className="rd-bottom">
        {analysing && <div className="rd-legend-panel rd-analysis-control" onPointerDown={e => e.stopPropagation()}>
          <span className="rd-control-label">
            {analysis.type === 'EXPRESSION' ? 'Expression' : 'Overrepresentation'} analysis · {found.count} found in this diagram
          </span>
          <CloseButton title="Clear the analysis overlay" onClick={() => { setAnalysis(null); setAnalysisError(null); }} />
        </div>}
        {showFlag && <div className="rd-legend-panel rd-flag-control" onPointerDown={e => e.stopPropagation()}>
          <span className="rd-control-label" title={flagTerm}>
            {flagState === 'loading' && !flaggedNodeIds.size
              ? `Flagging entities for ${flagTerm}...`
              : `${flagTerm} - ${flaggedNodeIds.size} ${flaggedNodeIds.size === 1 ? 'entity' : 'entities'} flagged`}
          </span>
          <CloseButton title="Clear the flag" onClick={() => setFlagCleared(true)} />
        </div>}
      </div>

      {/* left: expression legend (legends/ExpressionLegend) */}
      {analysing && analysis.type === 'EXPRESSION' && isFinite(analysis.min) &&
        <div className="rd-legend-panel rd-expression-legend">
          <span>{Number(analysis.max.toPrecision(3))}</span>
          <i style={{ background: expressionGradientCSS(aProfile) }} />
          <span>{Number(analysis.min.toPrecision(3))}</span>
        </div>}

      {details && <div className="rd-dialog rd-context-dialog"
                       style={{ left: Math.max(4, Math.min(details.x + 8, size.w - 340)), top: Math.max(4, Math.min(details.y + 8, size.h - 260)) }}
                       onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
        <DetailsPanel
          selection={details.target}
          index={index}
          baseURL={baseURL}
          siteName={siteName}
          onPick={t => { pick(t, true); setDetails(d => d && { ...d, target: t }); }}
          onOpenDiagram={st => { setDetails(null); setStack(s => [...s, st]); }}
          onClose={() => setDetails(null)}
          analysisInfo={found ? analysisFor : null}
          interactorCount={details.target.kind === 'node' ? countOf(details.target.node) : 0}
          interactorsShown={details.target.kind === 'node' && expanded.has(details.target.node.id)}
          onToggleInteractors={toggleInteractors}
        />
      </div>}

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

function CloseButton({ title, onClick }) {
  return (
    <button className="rd-close" title={title} aria-label={title} onClick={onClick}>
      <img src={ICON.closeNormal} alt="" className="rd-close-normal" />
      <img src={ICON.closeHovered} alt="" className="rd-close-hovered" />
    </button>
  );
}

// White bar-chart glyph for the analysis tab, sized like the other tab icons.
function AnalysisGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1" y="9" width="3" height="6" fill="#fff" />
      <rect x="6.5" y="4" width="3" height="11" fill="#fff" />
      <rect x="12" y="1" width="3" height="14" fill="#fff" />
    </svg>
  );
}

// The diagram key (controls/top/key/DiagramKey): one sample of each kind of
// node, plus the highlight colours.
const KEY_ITEMS = [
  ['Protein', 'Protein'], ['Complex', 'Complex'], ['EntitySet', 'Set'], ['Chemical', 'Small molecule'],
  ['Gene', 'Gene'], ['RNA', 'RNA'], ['Entity', 'Other entity'], ['EncapsulatedNode', 'Pathway'],
];
function DiagramKey({ profile }) {
  const w = 86, h = 30;
  const p = profile.properties;
  return (
    <div className="rd-dialog rd-key-dialog" onPointerDown={e => e.stopPropagation()}>
      <div className="rd-dialog-title">Diagram key</div>
      <div className="rd-key-grid">
        {KEY_ITEMS.map(([cls, label]) => {
          // genes draw their symbol 25 units down, so they need a taller box
          const prop = cls === 'Gene' ? { x: 2, y: -18, width: w, height: 50 } : { x: 2, y: 2, width: w, height: h };
          const node = { id: `key-${cls}`, renderableClass: cls, displayName: label, prop };
          const c = classColours(profile, cls);
          return <svg key={cls} width={w + 4} height={h + 4} className="rd-svg">
            <NodeBody node={node} colours={c} />
            <NodeLabel node={node} fs={FONT_SIZE} fill={c.text} />
          </svg>;
        })}
      </div>
      <div className="rd-key-props">
        <span><i style={{ borderColor: p.selection }} /> selected</span>
        <span><i style={{ borderColor: p.halo }} /> related to selection</span>
        <span><i style={{ borderColor: p.flag }} /> flagged</span>
        <span><i style={{ borderColor: p.highlight }} /> under the pointer</span>
      </div>
    </div>
  );
}
