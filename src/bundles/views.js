import { createSelector } from 'redux-bundler';

const grameneViews = {
  name: 'grameneViews',
  getReducer: () => {
    const initialState = {
      options: [
        // The host's own pages (portals, news, guides...), shown in the results
        // column. Only a host that sets `homeView` in its configuration has it,
        // in place of 'help': see selectGrameneViews. `show: 'on'` here means
        // the user or the host asked for it; it is also shown, whatever this
        // says, while no other view is on.
        {
          id: 'home',
          name: 'Home page',
          show: 'off',
          shouldScroll: false
        },
        {
          id: 'help',
          name: 'Help / Demo',
          show: 'off',
          shouldScroll: false
        },
        {
          id: 'taxonomy',
          name: 'Taxonomic distribution',
          show: 'on',
          shouldScroll: false
        },
        {
          id: 'taxTree',
          name: 'Taxonomic distribution',
          show: 'off',
          shouldScroll: false
        },
        {
          id: 'list',
          name: 'Gene list',
          show: 'on',
          shouldScroll: false
        },
        {
          id: 'exprViz',
          name: 'Expression visualization',
          show: 'off',
          shouldScroll: false
        },
        {
          id: 'attrTable',
          name: 'Gene attributes',
          show: 'off',
          shouldScroll: false
        },
        {
          id: 'ontologyEnrichment',
          name: 'Ontology Enrichment',
          show: 'off',
          shouldScroll: false
        },
        {
          id: 'userLists',
          name: 'User Gene Lists',
          show: 'off',
          shouldScroll: false
        },
        {
          id: 'export',
          name: 'Data exporter',
          show: 'off',
          shouldScroll: false
        },
        {
          id: 'expression',
          name: 'Gene expression',
          show: 'disabled',
          shouldScroll: false,
          desiredSamples: {}
        },
        {
          id: 'attribs',
          name: 'Gene attributes',
          show: 'disabled',
          shouldScroll: false
        }
        // {
        //   id: 'domains',
        //   name: 'Domains',
        //   show: 'disabled'
        // },
        // {
        //   id: 'go',
        //   name: 'GO terms',
        //   show: 'disabled'
        // }
      ],
      touched: {},
      // Whether the filter tree had filters when last looked at; see
      // reactGrameneHomeView.
      hadFilters: false
    };
    const homeIsOn = state => state.options.some(v => v.id === 'home' && v.show === 'on');
    // A new state with the home view's own switch set. The other views keep
    // theirs: while the home view is on they are only hidden.
    const withHome = (state, show) => Object.assign({}, state, {
      options: state.options.map(v => v.id === 'home' ? {...v, show, shouldScroll: false} : v)
    });
    return (state = initialState, {type, payload}) => {
      let newState;
      switch (type) {
        case 'GRAMENE_VIEW_TOGGLED': {
          // While the home view is on, every other view reads as off. Switching
          // one of them takes the home view away and leaves that view on,
          // whatever its own switch said underneath.
          const leavesHome = payload !== 'home' && homeIsOn(state);
          newState = Object.assign({},state);
          newState.touched = { ...(state.touched || {}), [payload]: true };
          newState.options.forEach(view => {
            view.shouldScroll = false;
            if (leavesHome && view.id === 'home') view.show = 'off';
            if (view.id === payload) {
              view.show = (leavesHome || view.show !== 'on') ? 'on' : 'off';
              view.shouldScroll = view.show === 'on';
            }
          });
          return newState;
        }
        case 'GRAMENE_VIEW_CLICKED':
          newState = Object.assign({}, state);
          newState.touched = { ...(state.touched || {}), [payload]: true };
          newState.options.forEach(view => {
            view.shouldScroll = false;
            if (payload !== 'home' && view.id === 'home' && view.show === 'on') view.show = 'off';
            if (view.id === payload) {
              view.show = view.show === 'on' ? 'on' : 'on';
              view.shouldScroll = view.show === 'on';
            }
          });
          return newState;
        // The host asks for its pages: a link to one of them was followed.
        case 'GRAMENE_HOME_VIEW_SHOWN':
          return homeIsOn(state) ? state : withHome(state, 'on');
        // A change to the filters is a request for results, so the home view
        // gives way to them.
        case 'GRAMENE_FILTER_ADDED':
        case 'GRAMENE_FILTER_SET_ADDED':
        case 'GRAMENE_FILTER_TREE_ADDED':
        case 'GRAMENE_FILTER_INTERVAL_ADDED':
        case 'GRAMENE_FILTERS_REPLACED':
        case 'GRAMENE_FILTER_EDITED':
        case 'GRAMENE_FILTER_NEGATED':
        case 'GRAMENE_FILTER_DELETED':
        case 'GRAMENE_FILTER_MOVED':
        case 'GRAMENE_FILTER_COPIED':
        case 'GRAMENE_FILTER_OPERATION_CHANGED':
        case 'GRAMENE_FILTER_EXPANSION_SET':
          return homeIsOn(state) ? withHome(state, 'off') : state;
        case 'GRAMENE_VIEWS_FILTERS_PRESENT':
          return Object.assign({}, state, {hadFilters: true});
        // The last filter is gone. Back to the start: the views that do not
        // depend on results go off too (the ones that do are off already
        // without filters), which leaves the home view alone on screen.
        case 'GRAMENE_VIEWS_FILTERS_EMPTIED':
          return Object.assign({}, state, {
            hadFilters: false,
            options: state.options.map(v =>
              (v.id === 'userLists' && v.show === 'on') ? {...v, show: 'off', shouldScroll: false} : v)
          });
        case 'GRAMENE_VIEW_SCROLLED':
          newState = Object.assign({}, state);
          newState.options.forEach(v => v.shouldScroll = false)
          return newState;
        case 'GRAMENE_VIEWS_REPLACED': {
          // Snapshot restore. payload: { on: Set|Array<id>, touched: {id: true} }
          // Sets options[].show directly to 'on' or 'off' based on membership in
          // `on`. Leaves 'disabled' entries untouched (site config wins).
          const onSet = payload.on instanceof Set
            ? payload.on
            : new Set(payload.on || []);
          newState = Object.assign({}, state);
          newState.touched = { ...(payload.touched || {}) };
          newState.options = state.options.map(v => {
            if (v.show === 'disabled') return v;
            return { ...v, show: onSet.has(v.id) ? 'on' : 'off', shouldScroll: false };
          });
          return newState;
        }
        default:
          return state;
      }
    }
  },
  doToggleGrameneView: idx => ({dispatch, getState}) => {
    dispatch({type: 'GRAMENE_VIEW_TOGGLED', payload: idx})
  },
  dontToggleGrameneView: idx => ({dispatch, getState}) => {
    dispatch({type: 'GRAMENE_VIEW_CLICKED', payload: idx})
  },
  doCancelShouldScroll: () => ({dispatch, getState}) => {
    dispatch({type: 'GRAMENE_VIEW_SCROLLED', payload: null})
  },
  // Snapshot restore. `on` is an array of view ids to switch on; everything
  // else (except disabled views) goes off. `touched` is the same map the
  // user-toggled view bundle maintains, so the auto-default logic in
  // selectGrameneViews respects what the user has explicitly set.
  // For a host with a home view: show it, hiding the other views until one of
  // them is switched on or the filters change.
  doShowGrameneHomeView: () => ({dispatch}) => {
    dispatch({type: 'GRAMENE_HOME_VIEW_SHOWN'});
  },
  doReplaceGrameneViews: ({on, touched}) => ({dispatch}) => {
    dispatch({type: 'GRAMENE_VIEWS_REPLACED', payload: {on, touched}});
  },
  selectRawGrameneViews: state => state.grameneViews,
  selectGrameneViews: createSelector(
    'selectRawGrameneViews',
    'selectConfiguration',
    'selectGrameneSearch',
    'selectGrameneFilters',
    (raw, config, search, filters) => {
      const overrides = (config && config.views) || null;
      const touched = raw.touched || {};
      const numFound = (search && search.response && search.response.numFound) || 0;
      const hasFilters = !!(filters && filters.rightIdx > 1);
      // Views whose content depends on a current search: auto-off when no
      // filters are set or no results came back. userLists is deliberately
      // NOT here — it's user-owned and meaningful regardless of search state.
      const resultDependentIds = new Set(['taxonomy', 'taxTree', 'list', 'export', 'exprViz', 'attrTable', 'ontologyEnrichment']);
      const autoDisable = (numFound === 0) || !hasFilters;
      const hasFirebase = !!(config && config.firebaseConfig);

      // A host with a home view has it in place of the help view; any other
      // host never sees it.
      const homeView = !!(config && config.homeView);
      const fallbackId = homeView ? 'home' : 'help';
      let options = raw.options.filter(v => v.id !== (homeView ? 'help' : 'home'));
      if (!hasFirebase) {
        options = options.filter(v => v.id !== 'userLists');
      }
      if (overrides) {
        options = options.filter(v => overrides[v.id] !== 'hidden');
      }
      options = options.map(v => {
        if (resultDependentIds.has(v.id) && autoDisable) {
          return { ...v, show: 'off' };
        }
        if (!overrides) return v;
        const o = overrides[v.id];
        if (!o) return v;
        if (o === 'disabled') return { ...v, show: 'disabled' };
        if (touched[v.id]) return v;
        return { ...v, show: o };
      });
      // The home view, when asked for, is shown alone.
      if (homeView && options.some(v => v.id === 'home' && v.show === 'on')) {
        options = options.map(v => (v.id === 'home' || v.show !== 'on') ? v : { ...v, show: 'off' });
      }
      const anyOtherOn = options.some(v => v.id !== fallbackId && v.show === 'on');
      if (!anyOtherOn) {
        options = options.map(v => v.id === fallbackId ? { ...v, show: 'on' } : v);
      }
      return { ...raw, options };
    }
  ),
  // Set of view ids whose `show` is currently 'on'. Used by data bundles to
  // gate their auto-fetch reactors so we don't pay the cost of loading data
  // for views the user has turned off.
  selectGrameneViewsOn: createSelector(
    'selectGrameneViews',
    (views) => {
      const ids = new Set();
      const opts = (views && views.options) || [];
      for (const v of opts) if (v && v.show === 'on') ids.add(v.id);
      return ids;
    }
  )
};

// Keeps `hadFilters` in step with the filter tree, so that the moment the last
// filter goes is seen and the views return to the start (see the reducer).
grameneViews.reactGrameneHomeView = createSelector(
  'selectRawGrameneViews',
  'selectGrameneFilters',
  'selectConfiguration',
  (raw, filters, config) => {
    if (!(config && config.homeView)) return;
    const hasFilters = !!(filters && filters.rightIdx > 1);
    if (hasFilters && !raw.hadFilters) return {type: 'GRAMENE_VIEWS_FILTERS_PRESENT'};
    if (!hasFilters && raw.hadFilters) return {type: 'GRAMENE_VIEWS_FILTERS_EMPTIED'};
  }
);

export default grameneViews;
