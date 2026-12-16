import {createSelector} from "redux-bundler";
import _ from 'lodash';
import ReactGA from 'react-ga4'
// The tree operations live in their own import-free module so that the Filters
// panel and the Node check script (scripts/check-filters.mjs) use the same ones.
// The extension is spelled out because Node needs it; Parcel accepts either.
import {
  isGroup, findNode, reindexTree, markSubtree, toggleMenu, normalizeTree, linkText,
  resolveSource, dropKind, moveOrCopy, removeNode, stripUiFlags
} from '../utils/filterTreeOps.js';
const MAX_IDLIST_LENGTH = 20;

// Marks the OR group that collects genomic intervals, so a second interval joins
// the existing group instead of starting a new one. `category` is used because it
// is one of the node keys viewSnapshot preserves, so the grouping survives a saved
// view; losing it would only mean a new group, never a corrupt tree.
export const INTERVAL_GROUP = 'Genomic intervals';

// A genomic interval rides in ONE leaf: getQuery has a raw-passthrough branch for a
// `location` value beginning "(map:", and every other branch would escape the colons.
// Building and reading that value lives here so the reducer and the edit form can
// never drift apart.
export function formatIntervalValue({map, region, start, end}) {
  return `(map:${map} AND region:${region}`
    + ` AND start:[* TO ${end}] AND end:[${start} TO *])`;
}

export function intervalName({mapLabel, map, region, start, end}) {
  return `${mapLabel || map} ${region}:${Number(start).toLocaleString()}-${Number(end).toLocaleString()}`;
}

// Note the field order is inverted relative to the interval: `start` carries the
// interval's END and `end` carries its START, because the pair is an overlap test.
const INTERVAL_RE =
  /^\(map:(\S+) AND region:(\S+) AND start:\[\* TO (\d+)\] AND end:\[(\d+) TO \*\]\)$/;

export function parseIntervalValue(fqValue) {
  const m = INTERVAL_RE.exec(String(fqValue || ''));
  if (!m) return null;
  return { map: m[1], region: m[2], end: Number(m[3]), start: Number(m[4]) };
}

/** `[lo TO hi]`, as produced by the expression brush and the Location tab. */
const RANGE_RE = /^\[\s*(\S+)\s+TO\s+(\S+)\s*\]$/;

export function parseRangeValue(fqValue) {
  const m = RANGE_RE.exec(String(fqValue || ''));
  return m ? { lo: m[1], hi: m[2] } : null;
}

export function formatRangeValue(lo, hi) {
  return `[${lo} TO ${hi}]`;
}

/** Which editor a leaf needs. Groups have no parameters, so they get none. */
export function editorKindFor(node) {
  if (!node || node.hasOwnProperty('children')) return null;
  if (parseIntervalValue(node.fq_value)) return 'interval';
  if (parseRangeValue(node.fq_value)) return 'range';
  return 'value';
}

// "Expansions" grow the result set along a biological relationship instead of
// combining filters: the node's own result is the seed, and it resolves to that seed
// plus everything reachable from it (returnRoot=true).
//
// `expand` is added to the allowlists in bundles/viewSnapshot.js so it survives a
// saved view. That does not disturb existing share hashes — cleanFilterNode copies
// only keys that are present, and canonicalize skips undefined, so a node without an
// expansion serialises exactly as it did before.
export const EXPANSIONS = {
  orthologs: {
    label: 'orthologs',
    // Edge fields: a seed gene's homology__all_orthologs values are the ids of its
    // orthologs. Same field already queried directly in bundles/api.js.
    from: 'homology__all_orthologs',
    to: 'id'
  },
  paralogs: {
    label: 'paralogs',
    // Within-species, so this stays inside the seed's own genome — a much smaller
    // expansion than orthologs (11 vs 70 for msd2).
    from: 'homology__within_species_paralog',
    to: 'id'
  },
  neighborhood: {
    label: 'neighborhood (±10)',
    // Same edge pair TBrowse walks for its neighborhood zone (see
    // components/results/details/Homology.js). Unlike the homology fields these are
    // numeric: a gene's compara_neighbors_10 lists the compara_idx values of the 10
    // genes either side, matched against compara_idx_multi on the target. TBrowse
    // omits returnRoot, which Solr defaults to true — the same as every expansion
    // here — so a seed gene expands to 21: itself plus 20 neighbours.
    from: 'compara_neighbors_10',
    to: 'compara_idx_multi'
  }
};

// An expansion is a *property* of a node — `node.expand = 'orthologs'` — in exactly
// the way `node.negate` is, not a node of its own. The node combines its children
// with its own AND/OR as usual and the expansion then applies to that result, so the
// tree shape never changes. That keeps the insert actions, move/copy and delete
// working untouched, makes "remove the expansion" a field delete, and means where
// you attach it is what determines its scope.
export function expansionType(node) {
  const type = node && node.expand;
  return (typeof type === 'string' && type) ? type : null;
}

// Node tokens are rendered into CSS class names, and a hand-edited ?filters= payload
// can put anything there.
export function safeClassName(token) {
  return String(token).replace(/[^A-Za-z0-9_-]/g, '-');
}

// Escape an already-emitted subquery for embedding in a quoted `_query_` value.
// Backslash FIRST, then quote — the order matters, or the backslashes added for the
// quotes get doubled again.
//
// Apply exactly ONCE per level of nesting. Because getQuery is recursive and each
// expansion node escapes its child's already-emitted string, nesting composes on its
// own: a phrase quote is \" one level down and \\\" two levels down. Do not try to
// pre-escape leaves or track depth explicitly — that breaks the composition.
//
// Escaping the backslash is not cosmetic. getQuery emits `\:` for colon-bearing
// values (see the idWithColon/isQuery branches below); leaving those single-escaped
// inside the quoted value lets Solr's inner parser un-escape the colon, and the query
// silently degenerates to the entire index (verified: 5,407,132 rows instead of
// 789,630, HTTP 200, no error).
export function escapeForQuery(subquery) {
  return String(subquery).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function expansionLabel(node) {
  const type = expansionType(node);
  if (!type) return null;
  const spec = EXPANSIONS[type];
  return `EXPAND: ${spec ? spec.label : type}`;
}

// redux-bundler cannot come back to a history entry whose address ends in a
// bare '#' or '?' (a link or a bookmark can leave one): it drops them, sees an
// address that differs and adds an entry, each time, so Back never leaves.
// Such an address is rewritten in place: as the store starts, before a search
// or a router link (gramene main) can leave the entry behind, and again by the
// link writer before it adds an entry, for one that gained a bare end later.
const tidyAddressBar = () => {
  if (typeof window === 'undefined' || !window.location || !window.history
      || typeof window.history.replaceState !== 'function') return;
  const left = new URL(window.location.href);
  left.hash = left.hash;
  left.search = left.search;
  if (left.href !== window.location.href) window.history.replaceState(window.history.state, '', left.href);
};

// The path of the page the browser is on, or null outside a browser. Asked of
// the browser, not the store: on gramene main React Router changes the page
// with history.pushState, which redux-bundler never hears of, so the store's
// address can still name the page the site was loaded on.
const pagePath = () => ((typeof window !== 'undefined' && window.location
  && typeof window.location.pathname === 'string') ? window.location.pathname : null);

const grameneFilters = {
  name: 'grameneFilters',
  // The address bar only, not the store: the filters' reaction has already
  // recorded the store's address, and the link writer replaces the entry only
  // while the two still match.
  init: () => tidyAddressBar(),
  getReducer: () => {
    const initialState = {
      status: 'init', // others include 'search', 'waiting' and 'ready'
      operation: 'AND',
      negate: false,
      marked: false,
      leftIdx: 0,
      rightIdx: 1,
      children: [],
      showMarked: false,
      showMenu: false,
      moveCopyMode: '',
      moveCopySource: null,
      // Set while the search is still the one the address bar supplied:
      // {text, href} (see GRAMENE_FILTERS_URL_APPLIED).
      fromUrl: null,
      // The path of the page the search was asked for on (see the end of
      // getReducer).
      searchPath: null,
      searchOffset: 0,
      rows: 20
    };
    // Every tree action arrives in a batch that first clears the results. When
    // the node it names is no longer there the tree stays as it is, but the
    // search has to run again or the results stay blank.
    const rerun = state => Object.assign({}, state, {status: 'search', searchOffset: 0});
    // A pending move or copy names its source by index, so it must not outlive a
    // change to the tree's shape or numbering. Takes a state object that the
    // caller has just created.
    const endPendingMove = state => Object.assign(state, {moveCopyMode: '', moveCopySource: null});
    // A state with no filters. The reducer adds to `children` in place, so
    // initialState's own array must never become part of a state: every empty
    // state gets a new one.
    const emptyState = overrides => Object.assign({}, initialState, {children: []}, overrides);
    const reducer = (state = emptyState(), {type, payload}) => {
      let newState;
      switch (type) {
        case 'GRAMENE_FILTERS_CLEARED':
          // The link the search came from still counts: clearing a plain /genes
          // visit (all genes) during its first search leaves the same search,
          // and its link then replaces the entry instead of adding another.
          return emptyState({status: 'search', fromUrl: state.fromUrl});
        case 'GRAMENE_FILTER_ADDED': {
          const idx = state.rightIdx;
          newState = Object.assign({}, state, {
            status: 'search',
            showMarked: true,
            rightIdx: idx + 2,
            searchOffset: 0
          });
          // A suggestion can come from a link (?sugg=): what cannot be shown as
          // text is dropped, as for a tree (stripUiFlags).
          let child = stripUiFlags(_.pick(payload, ['fq_field', 'fq_value', 'name', 'category']));
          child.leftIdx = idx;
          child.rightIdx = idx + 1;
          child.negate = false;
          child.showMenu = false;
          newState.children.push(child);
          markSubtree(newState, child, false);
          return newState;
        }
        case 'GRAMENE_FILTER_TREE_ADDED': {
          newState = Object.assign({}, state, {
            status: 'search',
            showMarked: true,
            rightIdx: payload.rightIdx + 1,
            searchOffset: 0
          });
          newState.children.push(payload);
          markSubtree(newState, payload, false);
          return newState;
        }
        case 'GRAMENE_FILTER_SET_ADDED': {
          // create a filter with the payload.operation and children payload.filters
          let filter = {
            leftIdx: state.rightIdx,
            rightIdx: state.rightIdx + (payload.filters.length) * 2 + 1,
            operation: payload.operation,
            negate: false,
            showMenu: false,
            children: payload.filters
          };
          if (payload.warning) {
            filter.warning = payload.warning
          }
          let nextIdx = filter.leftIdx+1;
          payload.filters.forEach(f => {
            f.leftIdx = nextIdx++;
            f.rightIdx = nextIdx++;
            f.negate = false;
            f.showMenu = false;
          });
          newState = Object.assign({}, state, {
            status: 'search',
            showMarked: true,
            searchOffset: 0,
            rightIdx: filter.rightIdx + 1
          });
          newState.children.push(filter);
          markSubtree(newState, filter, false);
          return newState;
        }
        case 'GRAMENE_FILTER_NEGATED': {
          newState = Object.assign({}, state, {
            status: 'search',
            showMarked: true,
            searchOffset: 0
          });
          let node = findNode(newState, payload.leftIdx);
          if (!node) return rerun(state);
          node.negate = !node.negate;
          markSubtree(newState, node, false);
          return newState;
        }
        case 'GRAMENE_FILTER_DELETED': {
          newState = endPendingMove(Object.assign({}, state, {
            status: 'search',
            showMarked: true,
            searchOffset: 0
          }));
          // removeNode also removes any group this leaves empty (an empty group
          // reaches Solr as "()" and matches nothing), and returns the nearest
          // group that is still there, which is what gets highlighted.
          const changed = removeNode(newState, payload.leftIdx);
          if (!changed) return rerun(state);
          markSubtree(newState, changed, false);
          return newState;
        }
        case 'GRAMENE_FILTER_OPERATION_CHANGED': {
          newState = Object.assign({}, state, {
            status: 'search',
            showMarked: true,
            searchOffset: 0
          });
          let node = findNode(newState, payload.leftIdx);
          // Only a group has an operator. The test used to be whether the payload
          // carried an `operation` key, which says nothing about the node it names.
          if (!isGroup(node)) return rerun(state);
          // Set an explicit operation when one is supplied; otherwise keep the
          // historical AND<->OR flip for callers that just pass the node.
          node.operation = (payload.newOperation === 'AND' || payload.newOperation === 'OR')
            ? payload.newOperation
            : (node.operation === 'AND' ? 'OR' : 'AND');
          markSubtree(newState, node, false);
          return newState;
        }
        case 'GRAMENE_FILTER_INTERVAL_ADDED': {
          // Intervals accumulate into a single OR group, because ANDing two
          // disjoint intervals matches nothing — no gene sits in both. The group
          // is tagged with `category`, one of the keys viewSnapshot keeps, so a
          // restored view merges into it instead of starting a second group; were
          // that tag ever lost the worst case is an extra group, never a corrupt
          // tree.
          newState = endPendingMove(Object.assign({}, state, {
            status: 'search',
            showMarked: true,
            searchOffset: 0
          }));
          const {map, mapLabel, region, start, end} = payload;
          // One leaf per interval, not four. getQuery has a raw-passthrough branch
          // for a `location` leaf whose value starts with "(map:" — every other
          // branch would escape the colons — so the whole clause rides in one node
          // and the Filters panel shows one readable row per interval.
          //
          // Overlap, not containment: start <= interval end AND end >= interval
          // start, so a gene that merely crosses the boundary still matches.
          const intervalNode = {
            fq_field: 'location',
            fq_value: formatIntervalValue({map, region, start, end}),
            name: intervalName({mapLabel, map, region, start, end}),
            category: 'Genomic interval',
            negate: false,
            showMenu: false
          };
          let group = (newState.children || []).find(
            c => c && c.category === INTERVAL_GROUP && Array.isArray(c.children)
          );
          if (group) {
            group.children.push(intervalNode);
          } else {
            newState.children.push({
              operation: 'OR',
              category: INTERVAL_GROUP,
              negate: false,
              showMenu: false,
              children: [intervalNode]
            });
          }
          // Inserting a nested subtree invalidates the hand-computed indices the
          // append actions rely on, so renumber the whole tree.
          reindexTree(newState, 0);
          markSubtree(newState, newState, false);
          return newState;
        }
        case 'GRAMENE_FILTER_EDITED': {
          // Edits only rewrite a leaf's value and label. The node keeps its place,
          // its negate flag and any expansion, and the tree shape is untouched — so
          // unlike an insert there is nothing to reindex.
          newState = Object.assign({}, state, {
            status: 'search',
            showMarked: true,
            searchOffset: 0
          });
          const node = findNode(newState, payload.leftIdx);
          if (!node || isGroup(node)) return rerun(state);
          node.fq_value = payload.fq_value;
          if (payload.name !== undefined) node.name = payload.name;
          node.showMenu = false;
          markSubtree(newState, node, false);
          return newState;
        }
        case 'GRAMENE_FILTER_EXPANSION_SET': {
          // Setting or clearing an expansion is just a field on the node — the tree
          // shape is untouched, so there is nothing to reindex and no special case
          // for the root. `payload.expand` of null/undefined removes it.
          newState = Object.assign({}, state, {
            status: 'search',
            showMarked: true,
            searchOffset: 0
          });
          let node = findNode(newState, payload.leftIdx);
          if (!node) return rerun(state);
          // Leave showMenu alone, as GRAMENE_FILTER_NEGATED does. The radios are a
          // setting rather than a command, so the menu stays open and the selection
          // updates in place — you can switch type or clear without reopening it.
          if (payload.expand) node.expand = payload.expand;
          else delete node.expand;
          markSubtree(newState, node, false);
          return newState;
        }
        case 'GRAMENE_FILTER_MOVED':
        case 'GRAMENE_FILTER_COPIED': {
          // One operation for both (utils/filterTreeOps): detach or copy the
          // source, place it, remove any group left empty, renumber, close menus.
          // Copy used to share the source's child nodes with the original and
          // keep its open menu; move left an emptied group behind.
          newState = endPendingMove(Object.assign({}, state, {
            status: 'search',
            showMarked: true,
            searchOffset: 0
          }));
          const placed = (payload && payload.source && payload.target)
            ? moveOrCopy(newState, payload.source.leftIdx, payload.target.leftIdx,
                type === 'GRAMENE_FILTER_MOVED' ? 'move' : 'copy')
            : null;
          // Refused: the tree is untouched, but the batch this arrived in has
          // already cleared the results, so the search still has to run.
          if (!placed) return endPendingMove(rerun(state));
          markSubtree(newState, placed, false);
          return newState;
        }
        case 'GRAMENE_FILTER_TARGETS_MARKED': {
          // A pending move or copy is the mode plus a reference to its source. The
          // reference holds both indices, so it stops matching once the tree is
          // renumbered (see resolveSource). Nothing is highlighted here: the panel
          // works out the possible destinations itself, and `marked` is left to
          // mean "just changed". Sharing that flag is how a cancelled move used to
          // fire on a later click. The source keeps its open panel, so cancelling
          // shows it again.
          const mode = payload && payload.mode;
          const source = (payload && payload.source) ? findNode(state, payload.source.leftIdx) : null;
          if (!source || source.leftIdx === 0 || (mode !== 'move' && mode !== 'copy')) return state;
          return Object.assign({}, state, {
            moveCopyMode: mode,
            moveCopySource: {leftIdx: source.leftIdx, rightIdx: source.rightIdx}
          });
        }
        case 'GRAMENE_FILTER_TARGETS_UNMARKED':
          return endPendingMove(Object.assign({}, state));
        case 'GRAMENE_FILTERS_REPLACED':
          // The payload belongs to the caller: a parsed link, a saved view, or one
          // of the example searches, which are module-level constants. It used to
          // become the state itself, so every later change was written into the
          // caller's object. normalizeTree returns a copy with panel state and
          // empty groups dropped and the indices renumbered: nodes are addressed
          // by leftIdx from here on, and the caller's numbering cannot be trusted.
          // Starting from initialState gives every root the same key order, so the
          // link written for a search does not depend on how the search arrived.
          return Object.assign(emptyState(), normalizeTree(payload), {
            status: 'search',
            searchOffset: 0
          });
        case 'GRAMENE_FILTERS_URL_APPLIED':
          // The last action of a batch that applied the search found in the
          // address bar. Remember what that search is and which address it was
          // read from. The link then written for it replaces that history entry
          // instead of adding one, provided both still hold when it is written
          // (see doWriteGrameneFiltersLink).
          return Object.assign({}, state, {fromUrl: {
            text: linkText(state),
            href: (payload && typeof payload.href === 'string') ? payload.href : null
          }});
        case 'GRAMENE_FILTERS_STATUS_CHANGED':
          if (payload === 'ready') {
            // Sent only by the link writer, from an idle callback. A change made
            // in the meantime has already moved the status on and must still be
            // searched, so 'ready' is accepted from 'finished' and nowhere else.
            if (state.status !== 'finished') break;
            return Object.assign({}, state, {status: 'ready', fromUrl: null});
          }
          if (!(state.status === 'ready' && payload === 'waiting')) {
            return Object.assign({}, state, {status: payload})
          }
          break;
        case 'GRAMENE_FILTERS_SET_SHOW_MARKED':
          return Object.assign({}, state, {showMarked: payload});
        case 'GRAMENE_FILTER_MENU_TOGGLED':
          // By index, not by flipping a flag on the payload, which may be a stale
          // or foreign object. One panel is open at a time. A new root is still
          // returned: that is what makes the connected panel render again.
          newState = Object.assign({}, state);
          toggleMenu(newState, payload ? payload.leftIdx : undefined);
          return newState;
        case 'GRAMENE_SEARCH_PAGE_REQUESTED':
          return Object.assign({}, state, {status: 'search', searchOffset: payload * state.rows});
        case 'GRAMENE_SEARCH_FETCH_STARTED':
          return Object.assign({}, state, {status: 'loading'});
        case 'GRAMENE_SEARCH_FETCH_FINISHED':
          return Object.assign({}, state, {status: 'finished'});
        case 'GRAMENE_GENOMES_UPDATED':
          if (state.status === 'ready') {
            return Object.assign({}, state, {status: 'search'});
          }
        case 'URL_UPDATED':
          if (state.status === 'ready') {
            return emptyState();
          }
          break;
        case 'APP_IDLE':
          if (state.showMarked) {
            return Object.assign({}, state, {showMarked: false})
          }
      }
      return state;
    };
    // Every state that asks for a search records the page it was asked for on.
    // The link writer compares it with the page the browser is on when the
    // search finishes (see doWriteGrameneFiltersLink).
    return (state, action) => {
      const next = reducer(state, action);
      if (next === state || next.status !== 'search') return next;
      return Object.assign({}, next, {searchPath: pagePath()});
    };
  },
  doNegateGrameneFilter: filter => ({dispatch, getState}) => {
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type: 'GRAMENE_FILTER_NEGATED', payload: filter}
      ]
    })
  },
  doDeleteGrameneFilter: filter => ({dispatch}) => {
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type: 'GRAMENE_TAXONOMY_CLEARED'},
        {type: 'GRAMENE_FILTER_DELETED', payload: filter}
      ]
    })
  },
  // `newOperation` is optional: without it the group's operator is flipped, as
  // before. Nothing is dispatched for a node that is not a group, or when the
  // operator would not change, because the batch starts by clearing the results.
  doChangeGrameneFilterOperation: (filter, newOperation) => ({dispatch, getState}) => {
    const node = filter ? findNode(getState().grameneFilters, filter.leftIdx) : null;
    if (!isGroup(node)) return;
    const next = newOperation || filter.newOperation;
    if (next && next === node.operation) return;
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type: 'GRAMENE_FILTER_OPERATION_CHANGED',
          payload: {leftIdx: node.leftIdx, operation: node.operation, newOperation: next}}
      ]
    })
  },
  // Expand a node (leaf or group) along a relationship, e.g. "orthologs of this".
  doExpandGrameneFilter: (filter, type) => ({dispatch}) => {
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type: 'GRAMENE_TAXONOMY_CLEARED'},
        {type: 'GRAMENE_FILTER_EXPANSION_SET', payload: {leftIdx: filter.leftIdx, expand: type}}
      ]
    })
  },
  // Clear a node's expansion, leaving the node and its filters in place.
  doRemoveGrameneExpansion: filter => ({dispatch}) => {
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type: 'GRAMENE_TAXONOMY_CLEARED'},
        {type: 'GRAMENE_FILTER_EXPANSION_SET', payload: {leftIdx: filter.leftIdx, expand: null}}
      ]
    })
  },
  doMoveOrCopyGrameneFilter: (target) => ({dispatch, getState}) => {
    const filters = getState().grameneFilters;
    const mode = filters.moveCopyMode;
    if (!mode) return;
    const type = mode === 'move' ? 'GRAMENE_FILTER_MOVED'
      : mode === 'copy' ? 'GRAMENE_FILTER_COPIED' : null;
    const source = resolveSource(filters, filters.moveCopySource);
    const destination = target ? findNode(filters, target.leftIdx) : null;
    // Checked here rather than left to the reducer: the batch below begins by
    // clearing the results, so a move the reducer then refused would leave them
    // blank. (Copy used to fail exactly that way. The action name was built as
    // `GRAMENE_FILTER_${mode.toUpperCase()}D`, which gives COPYD, and no reducer
    // handles that.)
    if (!type || !dropKind(filters, source, destination, mode)) {
      dispatch({type: 'GRAMENE_FILTER_TARGETS_UNMARKED'});
      return;
    }
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type, payload: {
          source: {leftIdx: source.leftIdx, rightIdx: source.rightIdx},
          target: {leftIdx: destination.leftIdx}
        }}
      ]
    })
  },
  // Write the link for the search that has just finished, then mark the filters
  // 'ready'. Dispatched by reactGrameneFilters. The link is built here, when the
  // reaction is dispatched, and not when it is computed: redux-bundler holds a
  // reaction for an idle callback (up to half a second), and both the filters
  // and the address can change in that time.
  doWriteGrameneFiltersLink: () => ({dispatch, store}) => {
    const filters = store.selectGrameneFilters();
    if (filters.status !== 'finished') {
      // A change made in the meantime has moved the status on, and its own
      // search will write the link. Something still has to be dispatched:
      // redux-bundler looks for its next reaction (here, that search) only after
      // a dispatch. The reducer refuses 'ready' from any status but 'finished'.
      dispatch({type: 'GRAMENE_FILTERS_STATUS_CHANGED', payload: 'ready'});
      return;
    }
    const myUrl = store.selectUrlObject();
    const genomes = store.selectActiveGenomes();
    // Built on the address the browser is on. The store's can name a page that
    // a router link has left since (see pagePath).
    const here = pagePath();
    const url = new URL(here === null ? myUrl.href : window.location.href);
    // An address that ends in a bare '#' keeps it in the link. redux-bundler
    // drops it when the entry is come back to, sees an address that differs and
    // adds an entry, so Back would never leave. Setting the fragment to what it
    // reads ('' for a bare '#') removes a bare '#' and keeps a real one.
    url.hash = url.hash;
    const text = linkText(filters);
    // The first page of a search with no filters over every genome is what a
    // page shows without any parameters, so its link is the bare address. A
    // host that keeps its landing page up while there are no filters then
    // stays at "/" instead of getting a long ?filters= address.
    const maps = store.selectGrameneMaps ? store.selectGrameneMaps() : null;
    const everyGenome = genomes.length === 0
      || (!!maps && genomes.length === Object.keys(maps).length);
    const unfiltered = filters.rightIdx === 1 && !filters.searchOffset && everyGenome
      && !filters.negate && !filters.expand;
    if (!unfiltered) {
      url.search = `filters=${text}&genomes=${genomes.join(',')}`;
    }
    else if (SEARCH_PARAMS.some(k => url.searchParams.has(k))) {
      // Only the search goes. Anything else in the address belongs to the page
      // (a guide's ?doc=, say) and stays, untouched when there is no search to
      // take out: rewriting it could change how it is escaped, and an address
      // that differs at all becomes a new history entry.
      SEARCH_PARAMS.forEach(k => url.searchParams.delete(k));
    }
    ReactGA.event({
      category: "Gene Search",
      action: "filter finished",
      label: url.search
    });
    // The browser has moved to another page while the search ran: a router
    // link, or Back or Forward to an entry of another page. The address is
    // that page's, so nothing is written. Something still has to be
    // dispatched, as above.
    if (here !== null && here !== filters.searchPath) {
      dispatch({type: 'GRAMENE_FILTERS_STATUS_CHANGED', payload: 'ready'});
      return;
    }
    // redux-bundler adds a history entry whenever `replace` is false and the
    // address differs at all from the current one. The address bar hardly ever
    // holds a search in exactly the form written here (?idList=, ?sugg=, an
    // older ?filters= link, a different genome list), so a search that arrived
    // by a link got a second entry, and Back returned to the first, which added
    // the second again. Hence: the search the address bar supplied replaces its
    // own entry, and only a change made since adds one.
    //
    // "Its own entry" is checked, not assumed. The filters ignore an address
    // change while a search is out, so after Back, Back (or Back, Forward) in
    // quick succession the browser is on another entry than the one this search
    // was read from, and replacing would overwrite that entry. A host's router
    // can also move the browser to another page without the store hearing of
    // it; the path tells.
    const came = filters.fromUrl;
    const elsewhere = here !== null && here !== myUrl.pathname;
    const replace = !!came && came.text === text && came.href === myUrl.href && !elsewhere;
    // A push leaves the entry it came from as it is: tidy its address first.
    if (!replace) tidyAddressBar();
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        // URL_UPDATED has to stay ahead of 'ready': the reducer resets the tree
        // on a URL_UPDATED that arrives while the status is 'ready'.
        {type: 'URL_UPDATED', payload: {url: url.href, replace}},
        {type: 'GRAMENE_FILTERS_STATUS_CHANGED', payload: 'ready'}
      ]
    });
  },
  doCopyGrameneFilter: (source, target) => ({dispatch, getState}) => {
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type: 'GRAMENE_FILTER_COPIED', payload: {source, target}}
      ]
    })
  },
  doMarkGrameneFilterTargets: (source, mode) => ({dispatch}) => {
    dispatch({type: 'GRAMENE_FILTER_TARGETS_MARKED', payload: {source:source, mode:mode}})
  },
  doUnmarkGrameneFilterTargets: () => ({dispatch}) => {
    dispatch({type: 'GRAMENE_FILTER_TARGETS_UNMARKED'})
  },
  // The highlight on a filter that has just changed is a one-shot flash. The
  // panel calls this when it has played, so that the next change to the same
  // filter flashes again. (APP_IDLE clears it too, but only after 30 seconds
  // without any action.)
  doHideGrameneFilterMarks: () => ({dispatch, store}) => {
    if (store.selectGrameneFilters().showMarked) {
      dispatch({type: 'GRAMENE_FILTERS_SET_SHOW_MARKED', payload: false})
    }
  },
  doAcceptGrameneSuggestion: suggestion => ({dispatch, getState}) => {
    if (!suggestion.name) {
      suggestion.name = suggestion.display_name;
    }
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type: 'GRAMENE_FILTER_ADDED', payload: suggestion}
      ]
    })
  },
  doAddGrameneRangeQuery: terms => ({dispatch}) => {
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type: 'GRAMENE_FILTER_SET_ADDED', payload: {operation: 'AND', filters: terms}}
      ]
    })
  },
  // Add one genomic interval. Accumulates into a single OR group; see the
  // GRAMENE_FILTER_INTERVAL_ADDED reducer for why they cannot be ANDed.
  doAddGrameneInterval: interval => ({dispatch}) => {
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type: 'GRAMENE_TAXONOMY_CLEARED'},
        {type: 'GRAMENE_FILTER_INTERVAL_ADDED', payload: interval}
      ]
    })
  },
  // Replace one leaf's value in place, keeping its position in the tree.
  doEditGrameneFilter: (filter, fq_value, name) => ({dispatch}) => {
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type: 'GRAMENE_TAXONOMY_CLEARED'},
        {type: 'GRAMENE_FILTER_EDITED', payload: {leftIdx: filter.leftIdx, fq_value, name}}
      ]
    })
  },
  doToggleGrameneFilterMenu: node => ({dispatch}) => {
    dispatch({type: 'GRAMENE_FILTER_MENU_TOGGLED', payload: node})
  },
  doRequestResultsPage: page => ({dispatch}) => {
    dispatch(
      {type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type: 'GRAMENE_SEARCH_PAGE_REQUESTED', payload: page}
      ]
    })
  },
  doReplaceGrameneFilters: filters => ({dispatch}) => {
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type: 'GRAMENE_FILTERS_REPLACED', payload: filters}
      ]
    })
  },
  doClearGrameneFilters: () => ({dispatch}) => {
    dispatch({
      type: 'BATCH_ACTIONS', actions: [
        {type: 'GRAMENE_SEARCH_CLEARED'},
        {type: 'GRAMENE_FILTERS_CLEARED'}
      ]
    })
  },
  selectGrameneFilters: state => state.grameneFilters,
  selectGrameneFiltersStatus: state => state.grameneFilters.status,
  selectGrameneFiltersQueryString: state => {
    const hasSpaces = new RegExp(/^[^\[\(].*\s/);
    const isQuery = new RegExp(/\([a-zA-Z0-9_]+:[a-zA-Z0-9_]+\s/);
    const isRegionQuery = new RegExp(/^\(map:/);
    const idWithColon = new RegExp(/^[a-zA-Z0-9_]+:[a-zA-Z0-9_]+$/);
    // The node's own clause, before negation and before any expansion.
    function ownQuery(node) {
      if (node.hasOwnProperty('children')) {
        // Only AND and OR are valid infix operators. Anything else — a token from a
        // newer client arriving via ?filters= or a saved view — would otherwise be
        // interpolated raw and produce a Solr 400, which surfaces as blank results
        // across every view rather than as an error.
        const op = (node.operation === 'AND' || node.operation === 'OR') ? node.operation : 'OR';
        const kids = Array.isArray(node.children) ? node.children : [];
        return `(${kids.map(c => getQuery(c)).sort().join(` ${op} `)})`;
      }
      // this node is a suggestion
      if (node.fq_field === 'location' && isRegionQuery.test(node.fq_value))
        return `${node.fq_value}`
      if (isQuery.test(node.fq_value))
        return `${node.fq_value.replace(/:/g,'\\:')}`;
      if (hasSpaces.test(node.fq_value))
        return `${node.fq_field}:"${node.fq_value}"`;
      else if (idWithColon.test(node.fq_value))
        return `${node.fq_field}:${node.fq_value.replace(/:/g,'\\:')}`;
      else
        return `${node.fq_field}:${node.fq_value}`
    }
    function getQuery(node) {
      const negate = node.negate ? 'NOT ' : '';
      const clause = ownQuery(node);
      const expType = expansionType(node);
      // No expansion on this node: unchanged from before.
      if (!expType) return `${negate}${clause}`;
      const spec = EXPANSIONS[expType];
      // Unknown expansion type — e.g. a link shared from a newer client. Degrade to
      // the un-expanded clause rather than emitting something broken.
      if (!spec) return `${negate}${clause}`;
      // An expansion of nothing must match nothing; '*:*' here would turn an empty
      // group into "every gene in the index".
      if (!clause || clause === '()') return `${negate}(*:* AND NOT *:*)`;
      // The braces MUST stay inside a quoted `_query_` value. A bare `{!graph ...}`
      // in `q` is unreliable and fails *silently* — observed returning 0 rows in
      // some shapes and millions in others, always HTTP 200, depending on the seed
      // and the endpoint in front of Solr. Don't factor `graph` out to module scope
      // where it could be used somewhere that isn't wrapped this way.
      const graph = `{!graph from=${spec.from} to=${spec.to} maxDepth=1 returnRoot=true}`;
      // Negation applies to the expanded set: "NOT an ortholog of msd2".
      return `${negate}(_query_:"${graph}${escapeForQuery(clause)}")`;
    }
    if (state.grameneFilters.rightIdx === 1) {
      return '*:*';
    }
    return `*:* AND (${getQuery(state.grameneFilters)})`;
  },
  selectGrameneSearchOffset: state => state.grameneFilters.searchOffset,
  selectGrameneSearchRows: state => state.grameneFilters.rows
};

// Every address-bar parameter that names a search (see reactGrameneFilters).
const SEARCH_PARAMS = ['filters', 'genomes', 'idList', 'sugg', 'suggestion', 'fq_field', 'fq_value', 'category', 'name'];

const handleIdList = (queryObject) => {
  let actions = [{type: 'GRAMENE_SEARCH_CLEARED'}];
  let ids = _.uniq(queryObject.idList.split(','));
  let warning = null;
  if (ids.length > MAX_IDLIST_LENGTH) {
    ids = _.slice(ids, 0, MAX_IDLIST_LENGTH);
    warning = `The idList query parameter is limited to ${MAX_IDLIST_LENGTH} genes`
  }
  let filters = ids.map((id,idx) => {
    return {
      category: 'Gene',
      name: id,
      fq_field: 'id',
      fq_value: id
    }
  });
  if (filters.length === 1) {
    actions.push({type: 'GRAMENE_FILTER_ADDED', payload: filters[0]})
  }
  else {
    let action = {type: 'GRAMENE_FILTER_SET_ADDED', payload: {operation: 'OR', filters:filters}};
    if (warning) {
      action.payload.warning = warning
    }
    actions.push(action)
  }
  return actions;
};

// JSON from the address bar, or undefined when it is missing or malformed. A throw
// here would happen inside a reactor, where it repeats on every state change.
const parseJson = text => {
  if (typeof text !== 'string' || text === '') return undefined;
  try {
    return JSON.parse(text);
  } catch (e) {
    return undefined;
  }
};

grameneFilters.reactGrameneFilters = createSelector(
  'selectQueryObject',
  'selectGrameneFilters',
  'selectUrlObject',
  (queryObject, filters, myUrl) => {
    if (filters.status === 'init') {
      // A shared-view link (?view=<hash>) is restored asynchronously by
      // bootViewFromUrl once the snapshot (and, for private views, the auth
      // token) has loaded. Do nothing here: clearing filters + running an
      // unfiltered search would race the restore and leave the restored filter
      // in the tree but never applied to the search (the stale unfiltered
      // result stays put). Staying 'init' means the first — and only — search
      // is the one the snapshot triggers, with the filter in place.
      if (queryObject.hasOwnProperty('view')) {
        return;
      }
      // The search the address bar asks for, if any. A parameter that cannot be
      // read is skipped and the next form is tried.
      let actions = null;
      const tree = parseJson(queryObject.filters);
      const suggestion = queryObject.hasOwnProperty('sugg') ? parseJson(queryObject.sugg) : undefined;
      if (_.isPlainObject(tree) && Array.isArray(tree.children)) {
        actions = [
          {type: 'GRAMENE_SEARCH_CLEARED'},
          {type: 'GRAMENE_FILTERS_REPLACED', payload: tree}
        ];
        if (queryObject.genomes) {
          let active={};
          queryObject.genomes.split(',').forEach(t => {
            active[t]=true
          });
          actions.push({type: 'GRAMENE_GENOMES_UPDATED', payload: active});
        }
      }
      else if (_.isPlainObject(suggestion)) {
        actions = [
          {type: 'GRAMENE_SEARCH_CLEARED'},
          {type: 'GRAMENE_FILTER_ADDED', payload: suggestion}
        ];
      }
      else if (queryObject.hasOwnProperty('suggestion')) {
        // Not a search: the text goes to the suggestion box and the parameter is
        // taken out of the address, in place, so that Back does not land on it
        // and run this again.
        // A bare '#' after it goes too (see tidyAddressBar).
        const url = new URL(myUrl.href);
        url.hash = url.hash;
        url.search = '';
        return {
          type: 'BATCH_ACTIONS', actions: [
            {type: 'URL_UPDATED', payload: {url: url.href, replace:true}},
            {type: 'GRAMENE_SEARCH_CLEARED'},
            {type: 'SUGGESTIONS_QUERY_CHANGED', payload: {query: queryObject.suggestion}}
          ]
        };
      }
      else if (queryObject.hasOwnProperty('idList')) {
        actions = handleIdList(queryObject);
      }
      else if (queryObject.hasOwnProperty('fq_field') && queryObject.hasOwnProperty('fq_value')
        && queryObject.hasOwnProperty('category') && queryObject.hasOwnProperty('name')) {
        actions = [
          {type: 'GRAMENE_SEARCH_CLEARED'},
          {type: 'GRAMENE_FILTER_ADDED', payload: queryObject}
        ];
      }
      else if (new URL(myUrl.href).pathname === '/genes') {
        // The results are cleared as in every other branch. Without that, coming
        // Back to a plain /genes entry from a search left that search's results
        // in place, no new search ran, and the status stayed at 'search'.
        actions = [
          {type: 'GRAMENE_SEARCH_CLEARED'},
          {type: 'GRAMENE_FILTERS_CLEARED'}
        ];
      }
      if (!actions) {
        return;
      }
      // Last, so that it records the tree the actions above produced, together
      // with the address they were read from.
      actions.push({type: 'GRAMENE_FILTERS_URL_APPLIED', payload: {href: myUrl.href}});
      return { type: 'BATCH_ACTIONS', actions: actions };
    }
    if (filters.status === 'finished') {
      return {actionCreator: 'doWriteGrameneFiltersLink'};
    }
  }
);

export default grameneFilters;
