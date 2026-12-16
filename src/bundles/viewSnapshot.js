import { stripPrunesForSnapshot } from 'tbrowse-core';
// Serializer/deserializer for shareable gene-search views.
//
// `selectViewSnapshot` produces a versioned JSON-safe blob from the current
// store state. `doApplyViewSnapshot` validates a blob and restores it via
// existing action creators. Persistence + UI live in later phases — this
// bundle is the pure state-shape layer they build on.
//
// Snapshot schema, v1:
// {
//   v: 1,
//   capturedAt: <ISO 8601 string>,
//   site: <subsite id>,
//   filters: <grameneFilters tree, stripped of ephemeral UI flags>,
//   views: { on: [id,...], touched: {id: true, ...} },
//   genomeSubset: { taxonId: true, ... } | null,
//   searchPage: { offset: number, rows: number } | null,
//   exprViz: {                                    // Expression-visualization view
//     activeTaxon: <taxon_id|null>,
//     byTaxon: { [taxon_id]: { selectedFields: [field,...], vizMode, scale, brushes } }
//   } | undefined,                                // loaded rows re-fetch on apply
//   ontologyEnrichment: {                         // Ontology Enrichment view
//     activeTaxon: <taxon_id|null>,
//     ui: { pAdjCutoff, minGSSize, maxGSSize, mostSpecific, ontology, search, sort }
//   } | undefined,                                // facets re-fetch on apply
//   taxTree: {                                    // Taxonomic distribution (tree) view
//     collapseEmpties: bool, comparaOnly: bool,
//     viewState: <tbrowse ViewState, prunedNodeIds stripped>
//   } | undefined,                                // prune recomputed on apply
//   expandedDetails: [
//     { geneId,
//       expandedDetail: string|null,
//       fullscreen: boolean,
//       homology: { viewer, tree, height, tbrowse: <ViewState> } | undefined,
//       sequences: { tab, tid, upstream, downstream } | undefined,
//       expression: { activeTab, atlasExperiment, jgiExperiment,
//                     jgiAxes: { [jgiExperiment]: { rowFactor, columnFactor } },
//                     barStudy } | undefined,
//       primers: <gramene-primers PrimerDesignerState, {v: 1, ...}, without
//                 the pasted `sequence`> | undefined
//     }, ...
//   ]
// }
//
// Anything not in this schema is intentionally NOT persisted — async fetch
// caches, search-results, pagination cursors mid-flight, etc. all rehydrate
// from the API once the snapshot is applied.

const SCHEMA_VERSION = 1;

// Keys on a filter node we want to keep. Everything else (showMenu, marked,
// status flags from the root, etc.) is ephemeral UI and not meaningful in a
// shared view.
const FILTER_NODE_KEEP = [
  'leftIdx', 'rightIdx', 'operation', 'negate', 'expand',
  'fq_field', 'fq_value', 'name', 'category',
  'warning'
];
const FILTER_ROOT_KEEP = [
  'operation', 'negate', 'expand', 'leftIdx', 'rightIdx',
  'children', 'searchOffset', 'rows'
];

const cleanFilterNode = (node) => {
  const out = {};
  for (const k of FILTER_NODE_KEEP) {
    if (node[k] !== undefined) out[k] = node[k];
  }
  if (Array.isArray(node.children)) {
    out.children = node.children.map(cleanFilterNode);
  }
  return out;
};

const cleanFilters = (filters) => {
  const out = {};
  for (const k of FILTER_ROOT_KEEP) {
    if (filters[k] !== undefined) out[k] = filters[k];
  }
  if (Array.isArray(filters.children)) {
    out.children = filters.children.map(cleanFilterNode);
  }
  return out;
};

// Drop bundle entries that hold no meaningful state (e.g. a row the user
// scrolled past but never opened). Otherwise snapshots bloat with empties.
const isMeaningfulGene = (entry) => {
  if (!entry) return false;
  if (entry.expandedDetail) return true;
  if (entry.fullscreen) return true;
  if (entry.homology && (
    entry.homology.viewer !== undefined ||
    entry.homology.tree !== undefined ||
    entry.homology.height !== undefined ||
    entry.homology.tbrowse !== undefined
  )) return true;
  if (entry.sequences && Object.keys(entry.sequences).length) return true;
  if (entry.expression && Object.keys(entry.expression).length) return true;
  if (entry.primers && Object.keys(entry.primers).length) return true;
  return false;
};

// The Primers slice keeps a pasted sequence in memory (so it survives a detail
// tab switch), but a saved view must not carry it: it can be long and is the
// user's own data. A restored sequence-mode design then waits for a new paste
// (gramene-primers does not re-run a design whose inputs are incomplete).
const snapshotPrimers = (primers) => {
  if (!primers || !Object.keys(primers).length) return undefined;
  const {sequence, ...rest} = primers;
  return rest;
};

const viewSnapshot = {
  name: 'viewSnapshot',
  // No reducer — this bundle is pure derivation + dispatch orchestration.
  getReducer: () => (state = {}) => state,

  selectViewSnapshot: createSnapshotSelector(),

  // Apply a snapshot to the store. Returns an array of unresolved-id warnings
  // so the caller can surface a non-blocking notice. The action creators we
  // delegate to are existing ones; nothing here knows about API/UI/share-link
  // — that's later phases.
  doApplyViewSnapshot: (snapshot) => ({dispatch, store}) => {
    const warnings = validateSnapshot(snapshot);
    if (warnings.fatal) {
      console.warn('viewSnapshot: refusing to apply', warnings.fatal);
      return { applied: false, warnings };
    }

    // 1. Filters (also clears search; replays a fresh fetch).
    if (snapshot.filters) {
      dispatch({
        type: 'BATCH_ACTIONS', actions: [
          {type: 'GRAMENE_SEARCH_CLEARED'},
          {type: 'GRAMENE_FILTERS_REPLACED', payload: cloneForDispatch(snapshot.filters)}
        ]
      });
    }

    // 2. Views.
    if (snapshot.views) {
      dispatch({
        type: 'GRAMENE_VIEWS_REPLACED',
        payload: {
          on: snapshot.views.on || [],
          touched: snapshot.views.touched || {}
        }
      });
    }

    // 3. Genome subset, if present.
    if (snapshot.genomeSubset && Object.keys(snapshot.genomeSubset).length) {
      dispatch({type: 'GRAMENE_GENOMES_UPDATED', payload: {...snapshot.genomeSubset}});
    }

    // 4. Per-gene UI state (expandedDetail, fullscreen, homology viewer/
    //    height, tbrowse view state). Replace wholesale via the uiViewState
    //    bundle's bulk action.
    const byGene = {};
    if (Array.isArray(snapshot.expandedDetails)) {
      for (const e of snapshot.expandedDetails) {
        if (!e || !e.geneId) continue;
        byGene[e.geneId] = {
          expandedDetail: e.expandedDetail || null,
          fullscreen: !!e.fullscreen,
          homology: e.homology ? {...e.homology} : {},
          sequences: e.sequences ? {...e.sequences} : {},
          expression: e.expression ? {...e.expression} : {},
          primers: e.primers ? {...e.primers} : {}
        };
      }
    }
    dispatch({type: 'UI_VIEW_STATE_REPLACED', payload: {byGene}});

    // 5. Expression-visualization view config. Delegate to the exprViz bundle,
    //    which flags each taxon for a re-fetch now that the restored filters/
    //    genomes are in place. Done last so the re-fetch sees the live query.
    if (snapshot.exprViz && store.doApplyExprVizSnapshot) {
      store.doApplyExprVizSnapshot(snapshot.exprViz);
    }

    // 6. Ontology Enrichment view config. Setting the active taxon lets that
    //    bundle's fetch reactor re-derive the enrichment for the restored
    //    filters/genomes.
    if (snapshot.ontologyEnrichment && store.doApplyOntologyEnrichmentSnapshot) {
      store.doApplyOntologyEnrichmentSnapshot(snapshot.ontologyEnrichment);
    }

    // 7. Taxonomic-distribution (tree) view state.
    if (snapshot.taxTree && store.doApplyTaxTreeSnapshot) {
      store.doApplyTaxTreeSnapshot(snapshot.taxTree);
    }

    return { applied: true, warnings };
  },

  // Helper exposed for the bootstrap path that wants to read warnings without
  // dispatching. Returns { fatal: <string|null>, unresolved: { ids/taxa/views/genes lists } }.
  doValidateViewSnapshot: (snapshot) => () => validateSnapshot(snapshot)
};

function createSnapshotSelector() {
  // We deliberately don't memoize with createSelector — snapshots are taken
  // on demand (Save button click, link generation) rather than on every
  // store tick, so a fresh build is fine and avoids stale-dep bugs.
  return (state) => buildSnapshot(state);
}

function buildSnapshot(state) {
  const snap = {
    v: SCHEMA_VERSION,
    capturedAt: new Date().toISOString(),
    site: (state.config && state.config.id) || null,
  };

  if (state.grameneFilters) {
    snap.filters = cleanFilters(state.grameneFilters);
    snap.searchPage = {
      offset: state.grameneFilters.searchOffset || 0,
      rows: state.grameneFilters.rows || 20
    };
  }

  if (state.grameneViews && Array.isArray(state.grameneViews.options)) {
    snap.views = {
      on: state.grameneViews.options
        // not the host's home view: a shared view is a search and its views
        .filter(v => v && v.show === 'on' && v.id !== 'home')
        .map(v => v.id),
      touched: {...(state.grameneViews.touched || {})}
    };
  }

  if (state.grameneGenomes && state.grameneGenomes.active) {
    const keys = Object.keys(state.grameneGenomes.active);
    if (keys.length) {
      snap.genomeSubset = {};
      for (const k of keys) snap.genomeSubset[k] = true;
    } else {
      snap.genomeSubset = null;
    }
  }

  if (state.uiViewState && state.uiViewState.byGene) {
    snap.expandedDetails = Object.entries(state.uiViewState.byGene)
      .filter(([, e]) => isMeaningfulGene(e))
      .map(([geneId, e]) => ({
        geneId,
        expandedDetail: e.expandedDetail || null,
        fullscreen: !!e.fullscreen,
        homology: e.homology && Object.keys(e.homology).length ? {...e.homology} : undefined,
        sequences: e.sequences && Object.keys(e.sequences).length ? {...e.sequences} : undefined,
        expression: e.expression && Object.keys(e.expression).length ? {...e.expression} : undefined,
        primers: snapshotPrimers(e.primers)
      }));
  } else {
    snap.expandedDetails = [];
  }

  // Expression-visualization view config. Capture only the selection/config
  // (active genome tab, per-taxon selected fields + column order, viz mode,
  // scale, brush ranges) — never the bulk fetched rows, which rehydrate via
  // the view's re-fetch on apply.
  if (state.exprViz) {
    const ev = state.exprViz;
    const byTaxon = {};
    for (const tid of Object.keys(ev.byTaxon || {})) {
      const t = ev.byTaxon[tid];
      if (!t) continue;
      const selectedFields = Array.isArray(t.selectedFields) ? t.selectedFields : [];
      const brushes = t.brushes && Object.keys(t.brushes).length ? {...t.brushes} : undefined;
      const nonDefaultMode = t.vizMode && t.vizMode !== 'heatmap';
      const nonDefaultScale = t.scale && t.scale !== 'linear';
      if (selectedFields.length || brushes || nonDefaultMode || nonDefaultScale) {
        byTaxon[tid] = {
          selectedFields,
          vizMode: t.vizMode || 'heatmap',
          scale: t.scale || 'linear',
          ...(brushes ? { brushes } : {})
        };
      }
    }
    if (ev.activeTaxon || Object.keys(byTaxon).length) {
      snap.exprViz = { activeTaxon: ev.activeTaxon || null, byTaxon };
    }
  }

  // Ontology Enrichment view config: active genome + the analysis knobs
  // (significance cutoff, gene-set-size bounds, most-specific, ontology
  // section, term search, per-section sort). The enrichment facets re-fetch
  // on apply, so no bulk term data is carried.
  if (state.ontologyEnrichment) {
    const oe = state.ontologyEnrichment;
    const ui = oe.ui || {};
    const DEF = { pAdjCutoff: 0.05, minGSSize: 10, maxGSSize: 500, mostSpecific: false, ontology: 'all', search: '' };
    const hasSort = ui.sort && Object.keys(ui.sort).length;
    const uiChanged = Object.keys(DEF).some(k => ui[k] !== DEF[k]) || hasSort;
    if (oe.activeTaxon || uiChanged) {
      snap.ontologyEnrichment = {
        activeTaxon: oe.activeTaxon || null,
        ui: {
          pAdjCutoff: ui.pAdjCutoff != null ? ui.pAdjCutoff : DEF.pAdjCutoff,
          minGSSize: ui.minGSSize != null ? ui.minGSSize : DEF.minGSSize,
          maxGSSize: ui.maxGSSize != null ? ui.maxGSSize : DEF.maxGSSize,
          mostSpecific: !!ui.mostSpecific,
          ontology: ui.ontology || DEF.ontology,
          search: ui.search || DEF.search,
          ...(hasSort ? { sort: {...ui.sort} } : {})
        }
      };
    }
  }

  // Taxonomic-distribution (tree) view: the controlled tbrowse ViewState
  // (zones arrangement/sizes/names, tree layout mode, collapses, search) plus
  // the two host controls. prunedNodeIds is control-derived (recomputed on
  // apply from collapse-empties/compara + facet data), so it's stripped to
  // keep the snapshot small.
  if (state.taxTreeView) {
    const tv = state.taxTreeView;
    const hasVS = tv.viewState && typeof tv.viewState === 'object';
    if (hasVS || tv.collapseEmpties !== true || tv.comparaOnly !== true) {
      snap.taxTree = {
        collapseEmpties: tv.collapseEmpties !== false,
        comparaOnly: tv.comparaOnly !== false,
        ...(hasVS ? { viewState: stripPrunesForSnapshot(tv.viewState) } : {}),
      };
    }
  }

  return snap;
}

function validateSnapshot(snapshot) {
  const warnings = { fatal: null, unresolved: { views: [], genes: [], taxa: [] } };
  if (!snapshot || typeof snapshot !== 'object') {
    warnings.fatal = 'snapshot is not an object';
    return warnings;
  }
  if (snapshot.v !== SCHEMA_VERSION) {
    warnings.fatal = `unsupported snapshot version ${snapshot.v} (expected ${SCHEMA_VERSION})`;
    return warnings;
  }
  // Strict-id checks happen later — they need the store's grameneMaps,
  // grameneTaxonomy, etc. which are async-loaded. The boot path will call
  // doValidateViewSnapshot again after those land. For now we just
  // structurally validate.
  return warnings;
}

// JSON.parse(JSON.stringify(x)) — bundles see a wholly fresh object so
// reducers can't accidentally mutate the snapshot we're holding for retry.
function cloneForDispatch(x) {
  return JSON.parse(JSON.stringify(x));
}

export default viewSnapshot;
