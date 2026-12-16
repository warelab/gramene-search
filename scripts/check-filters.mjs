// Checks for the filter tree: the reducer, the action creators and the link
// reader/writer in src/bundles/filters.js, and the tree operations in
// src/utils/filterTreeOps.js. Run with `npm run check`.
//
// The repo has no test runner, so this is a plain node:assert script. Nothing in
// it is a model of the code under test or of redux-bundler: every check runs the
// real filters and genomes bundles and the real search from src/bundles/api.js
// (its reaction, its request and the latestOnly wrapper round the request) in a
// real redux-bundler store, with the library's own url bundle and reaction loop.
// The stand-ins are for what lives outside them:
//   - the browser: a history stack, the address bar, popstate, and idle
//     callbacks that run when a check says so;
//   - the network: fetch, whose requests stay out until a check answers them,
//     with whatever answer the check gives;
//   - the genome list and the site's configuration;
//   - three modules that api.js imports for its other bundles. The search does
//     not use them, and under Node they cannot be loaded as they are imported.
// The gaps are the point. redux-bundler works out a reaction straight after a
// dispatch but dispatches it from an idle callback, up to half a second later,
// and a search takes time. Back, Forward or another click can land in between,
// and a check has to be able to put one there.

import assert from 'node:assert/strict';
import * as nodeModule from 'node:module';

// ── a stand-in browser ────────────────────────────────────────────────────────

const ELSEWHERE = 'https://example.org/the-page-you-came-from';

const browser = {
  entries: [],            // the history stack: {url, state, doc}. doc 0 is the page you came from
  index: 0,
  waiting: [],            // idle callbacks that have not run yet
  listeners: new Map(),
  page: null,             // the store of the document that is loaded now
  // A new document at this address, reached by a link from another site (or
  // reloaded, with the state its entry was left with).
  load(href, state = null) {
    this.entries = [{url: ELSEWHERE, state: null, doc: 0}, {url: new URL(href).href, state, doc: 1}];
    this.index = 1;
    this.waiting = [];
    this.listeners = new Map();
    this.page = null;
  },
  get href() { return this.entries[this.index].url; },
  write(replace, state, url) {
    const here = this.entries[this.index];
    // history.replaceState(state, '') keeps the address; redux-bundler stores
    // the scroll position that way after every change of address.
    const next = {url: url ? new URL(String(url), here.url).href : here.url, state, doc: here.doc};
    if (replace) {
      this.entries[this.index] = next;
    } else {
      this.entries = this.entries.slice(0, this.index + 1).concat(next);
      this.index++;
    }
  }
};

{
  const location = {};
  for (const key of ['href', 'origin', 'protocol', 'host', 'hostname', 'pathname', 'search', 'hash']) {
    Object.defineProperty(location, key, {get: () => new URL(browser.href)[key], enumerable: true});
  }
  const history = {
    scrollRestoration: 'auto',
    get state() { return browser.entries[browser.index].state; },
    get length() { return browser.entries.length; },
    pushState: (state, title, url) => browser.write(false, state, url),
    replaceState: (state, title, url) => browser.write(true, state, url)
  };
  const later = fn => { browser.waiting.push(fn); return browser.waiting.length; };
  const window = {
    location,
    history,
    document: {body: {offsetHeight: 0, offsetWidth: 0, scrollTop: 0, scrollLeft: 0, setAttribute() {}, removeAttribute() {}}},
    localStorage: {},
    addEventListener(type, fn) {
      if (!browser.listeners.has(type)) browser.listeners.set(type, new Set());
      browser.listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      if (browser.listeners.has(type)) browser.listeners.get(type).delete(fn);
    },
    requestIdleCallback: later,
    requestAnimationFrame: later,
    scrollTo() {}
  };
  window.window = window;
  window.self = window;
  Object.assign(globalThis, {
    window, self: window, location, history, document: window.document,
    requestIdleCallback: later, requestAnimationFrame: later
  });
}

// ── a stand-in network ────────────────────────────────────────────────────────

// src/bundles/api.js imports these for its other bundles, by paths that only a
// bundler resolves (no file extension). The search does not use them.
const STUBS = {
  'gramene-bins-client/src/bins': 'export default () => { throw new Error("not in the checks"); };',
  'gramene-trees-client/src/taxonomy': 'export default {tree() { throw new Error("not in the checks"); }};',
  'gramene-taxonomy-with-genomes': 'export const build = () => { throw new Error("not in the checks"); };'
};
if (typeof nodeModule.registerHooks === 'function') {
  nodeModule.registerHooks({
    resolve: (specifier, context, next) => (Object.hasOwn(STUBS, specifier)
      ? {url: 'data:text/javascript,' + encodeURIComponent(STUBS[specifier]), shortCircuit: true}
      : next(specifier, context))
  });
} else {
  // Node before 22.15: the same hook, run by the module loader's own thread.
  nodeModule.register('data:text/javascript,' + encodeURIComponent(`
    const STUBS = ${JSON.stringify(STUBS)};
    export async function resolve(specifier, context, next) {
      if (Object.hasOwn(STUBS, specifier)) {
        return {url: 'data:text/javascript,' + encodeURIComponent(STUBS[specifier]), shortCircuit: true};
      }
      return next(specifier, context);
    }`));
}

// The address of the API, as a site's configuration gives it.
const API = 'https://api.example.org/v70';

// Every request the search sends stays out, on the page that sent it, until a
// check answers it: request.resolve(body) is the server's answer, and
// request.reject(error) a failure. A request carries its address, and the
// filters' query as it was when it was sent.
let asking = null;       // set while finding out what the search would send now
globalThis.fetch = url => {
  if (asking) {
    asking.url = String(url);
    return new Promise(() => {});
  }
  const s = browser.page;
  assert.ok(s, 'a request was sent with no page loaded');
  return new Promise((resolve, reject) => {
    s.searches++;
    s.requests.push({
      url: String(url),
      query: s.query(),
      resolve: body => resolve({ok: true, status: 200, json: async () => body}),
      reject
    });
  });
};

// redux-bundler decides whether it is in a browser when it is first loaded, so
// the stand-in has to be in place before anything imports it. Hence no static
// imports of the bundles.
const require = nodeModule.createRequire(import.meta.url);
const {
  composeBundlesRaw, createUrlBundle, createReactorBundle,
  appTimeBundle, asyncCountBundle, onlineBundle, debugBundle
} = require('redux-bundler');
const GA = (await import('react-ga4')).default;
const bundle = (await import('../src/bundles/filters.js')).default;
const genomesBundle = (await import('../src/bundles/genomes.js')).default;
const ops = await import('../src/utils/filterTreeOps.js');
const {latestOnly} = await import('../src/utils/latestOnly.js');
const search = (await import('../src/bundles/api.js')).default.find(b => b.name === 'grameneSearch');
// A second copy of the module, used only to find out what the search would ask
// for now, without that counting as a request of the first copy.
const searchAgain = (await import('../src/bundles/api.js?again')).default.find(b => b.name === 'grameneSearch');

// The address the search would ask for if it started now, on this page.
function wantedUrl(s) {
  asking = {url: null};
  try {
    searchAgain.doFetchGrameneSearch()({dispatch: () => {}, getState: s.store.getState, store: s.store});
    return asking.url;
  } finally {
    asking = null;
  }
}

// Under Node the default import of react-ga4 is its module object, which has no
// `event`; the link writer calls it.
if (typeof GA.event !== 'function') GA.event = () => {};

// ── a store on a page ─────────────────────────────────────────────────────────

// A page that has just loaded at this address. Nothing has run yet: the reaction
// to the address is waiting for its idle callback.
function makeStore(href = 'https://example.org/', extra = [], entryState = null) {
  browser.load(href, entryState);
  const s = {
    types: [],            // every action type that reached the reducers, in order
    requests: [],         // search requests that are out
    searches: 0,
    onRequest: null
  };
  // The site's configuration: where the API is.
  const config = {
    name: 'config',
    reducer: (state = {grameneData: API}) => state,
    selectGrameneAPI: state => state.config.grameneData
  };
  // The genome list. The genomes bundle sees it arrive by itself.
  const maps = {
    name: 'grameneMaps',
    reducer: (state = null, {type, payload}) => (type === 'GRAMENE_MAPS_FETCH_FINISHED' ? payload : state),
    selectGrameneMaps: state => state.grameneMaps
  };
  const recorder = {
    name: 'recorder',
    getMiddleware: () => () => next => action => {
      if (action && action.type === 'BATCH_ACTIONS') action.actions.forEach(a => s.types.push(a.type));
      else if (action && action.type) s.types.push(action.type);
      // An answer about to be put on screen, before the store has taken it.
      if (action && action.type === 'GRAMENE_SEARCH_FETCH_FINISHED' && s.onAnswer) s.onAnswer(action.payload);
      return next(action);
    }
  };
  s.store = composeBundlesRaw(
    // What composeBundles puts in front of an app's own bundles, without the
    // 30-second idle timer: a check that wants APP_IDLE dispatches it.
    appTimeBundle, asyncCountBundle, onlineBundle, createUrlBundle(), createReactorBundle({idleTimeout: 0}), debugBundle,
    search, maps, config, bundle, genomesBundle, ...extra, recorder
  )();
  // The browser is shared, so what is read from it belongs to the last page loaded.
  const mine = () => assert.equal(browser.page, s, 'this page has been replaced by a later one');
  Object.defineProperties(s, {
    filters: {get: () => s.store.selectGrameneFilters()},
    url: {get: () => { mine(); return browser.href; }},                          // the address bar
    hist: {get: () => { mine(); return browser.entries.map(e => e.url); }},      // the history stack
    at: {get: () => { mine(); return browser.index; }}                           // and where we are in it
  });
  s.run = (creator, ...args) => s.store[creator](...args);
  s.dispatch = action => s.store.dispatch(action);
  s.query = () => s.store.selectGrameneFiltersQueryString();
  browser.page = s;
  return s;
}

// ── time ──────────────────────────────────────────────────────────────────────

const tick = () => new Promise(resolve => setImmediate(resolve));

// Run the idle callbacks that are waiting now. redux-bundler holds one reaction
// at a time, so this dispatches at most one. Returns how many callbacks ran.
function idle() {
  const run = browser.waiting;
  browser.waiting = [];
  run.forEach(fn => fn());
  return run.length;
}

// Idle callbacks, a round at a time, until something is true of the page.
function idleUntil(test, what) {
  for (let i = 0; i < 20; i++) {
    if (test()) return;
    assert.ok(idle() > 0, `nothing is left to run, and still not: ${what}`);
  }
  assert.fail(`never: ${what}`);
}

// What the server sends back for a request. The search passes it on as it is,
// so the results on screen say which query they are for.
const plainAnswer = request => ({query: request.query});

// The oldest search request that is out gets its answer.
async function answer(s, body = plainAnswer) {
  const request = s.requests.shift();
  assert.ok(request, 'no search request is out');
  request.resolve(body(request));
  await tick();
}

// Let everything run until nothing more happens.
async function settle(s, body = plainAnswer) {
  for (let i = 0; i < 200; i++) {
    if (idle()) continue;
    if (!s.requests.length) return s;
    if (s.onRequest) {
      const hook = s.onRequest;
      s.onRequest = null;
      hook(s);
    }
    await answer(s, body);
  }
  return assert.fail('the store did not settle');
}

// Arrive at an address from another site and let the page come to rest. The
// hooks say when the genome list turns up: before the address has been read,
// while the first search is out, or after the first link has been written.
async function open(href, hooks = {}) {
  const s = makeStore(href, hooks.extra);
  if (hooks.before) hooks.before(s);
  s.onRequest = hooks.duringFirstSearch || null;
  await settle(s);
  if (hooks.after) {
    hooks.after(s);
    await settle(s);
  }
  return s;
}

// Back or Forward in the browser and nothing else: the history moves, and the
// page is told if the entry is one of its own. 'left' if it is another page's.
function press(delta) {
  const here = browser.entries[browser.index];
  const there = browser.entries[browser.index + delta];
  assert.ok(there, 'there is nothing that way in the history');
  browser.index += delta;
  if (there.doc !== here.doc) return 'left';
  (browser.listeners.get('popstate') || []).forEach(fn => fn({type: 'popstate', state: there.state}));
  return 'stayed';
}
// The same, and then whatever it starts runs to the end.
async function go(s, delta) {
  const result = press(delta);
  if (result === 'stayed') await settle(s);
  return result;
}
const back = s => go(s, -1);
const forward = s => go(s, 1);

// ── helpers for building and reading trees ────────────────────────────────────

const leaf = name => ({fq_field: 'f', fq_value: name, name, category: 'Cat'});
const add = (s, name) => s.run('doAcceptGrameneSuggestion', leaf(name));
const all = s => { const out = []; ops.eachNode(s.filters, n => out.push(n)); return out; };
const named = (s, name) => all(s).find(n => n.name === name);
const groupOf = (s, name) => ops.findParent(s.filters, named(s, name).leftIdx);
const move = (s, source, target, mode = 'move') => {
  s.run('doMarkGrameneFilterTargets', source, mode);
  s.run('doMoveOrCopyGrameneFilter', target);
};
// The shape of a tree, e.g. AND[A, OR[B, !C]]
const shape = node => {
  const not = node.negate ? '!' : '';
  const exp = node.expand ? `~${node.expand}` : '';
  if (!ops.isGroup(node)) return `${not}${node.name}${exp}`;
  return `${not}${node.operation}[${node.children.map(shape).join(', ')}]${exp}`;
};
// The search comes back and its link is written.
const finish = s => settle(s);
const openPanels = s => all(s).filter(n => n.showMenu).map(n => n.name || 'a group');
const highlighted = s => (s.filters.showMarked ? all(s).filter(n => n.marked).map(n => n.name || shape(n)) : []);
// What the address bar holds, read the way redux-bundler reads it.
const written = s => {
  assert.equal(s.store.selectUrlRaw().url, s.url, 'the address bar and the store disagree');
  return s.store.selectQueryObject();
};
// The filters text of the link for the search on screen, as it reads once decoded.
// The first page of a search with no filters over every genome has no link
// text: its address is the bare page (undefined here, as the query object
// gives it).
const linkOf = s => {
  const f = s.filters;
  const genomes = s.store.selectActiveGenomes();
  const maps = s.store.selectGrameneMaps();
  const everyGenome = genomes.length === 0 || (!!maps && genomes.length === Object.keys(maps).length);
  if (f.rightIdx === 1 && !f.searchOffset && everyGenome && !f.negate && !f.expand) return undefined;
  return JSON.stringify(Object.assign(ops.stripUiFlags(f), {status: 'init'}));
};

// What must be true of the tree after every action.
function assertSound(s, where) {
  const root = s.filters;
  const fresh = JSON.parse(JSON.stringify(root));
  ops.reindexTree(fresh, 0);
  const indices = tree => { const out = []; ops.eachNode(tree, n => out.push(`${n.leftIdx}-${n.rightIdx}`)); return out.join(' '); };
  assert.equal(indices(root), indices(fresh), `${where}: the indices are not a valid numbering`);
  assert.equal(root.leftIdx, 0, `${where}: the root is not at 0`);
  ops.eachNode(root, (node, parent) => {
    if (parent && ops.isGroup(node)) assert.ok(node.children.length > 0, `${where}: an empty group is left in the tree`);
  });
  assert.ok(!s.query().includes('()'), `${where}: the query has an empty group: ${s.query()}`);
  const openMenus = all(s).filter(n => n.showMenu).length;
  assert.ok(openMenus <= 1, `${where}: ${openMenus} panels are open`);
  if (root.moveCopyMode) {
    assert.ok(ops.resolveSource(root, root.moveCopySource), `${where}: a move is pending but its source is gone`);
  }
}

// What must be true once the page is at rest: nothing is still running, and the
// address bar says what is on screen.
function assertAtRest(s, where) {
  assert.equal(s.filters.status, 'ready', `${where}: the page is not at rest`);
  assert.equal(s.requests.length, 0, `${where}: a search request is still out`);
  assert.equal(written(s).filters, linkOf(s), `${where}: the address bar does not say what is on screen`);
}

// ── the checks ────────────────────────────────────────────────────────────────

const failures = [];
let count = 0;
async function check(name, fn) {
  count++;
  try {
    await fn();
  } catch (e) {
    failures.push(name);
    console.error(`FAIL  ${name}\n      ${String(e && e.message).split('\n').join('\n      ')}`);
  }
}

await check('copy makes a deep copy and leaves the source alone', () => {
  const s = makeStore();
  ['A', 'B', 'C'].forEach(n => add(s, n));
  move(s, named(s, 'B'), named(s, 'C'));
  assert.equal(shape(s.filters), 'AND[A, OR[C, B]]');
  const group = groupOf(s, 'B');
  move(s, group, named(s, 'A'), 'copy');
  assert.equal(shape(s.filters), 'AND[OR[A, OR[C, B]], OR[C, B]]');
  assert.ok(s.types.includes('GRAMENE_FILTER_COPIED'), 'copy did not dispatch GRAMENE_FILTER_COPIED');
  assert.ok(!s.types.some(t => /COPYD/.test(t)), 'copy still dispatches COPYD');
  const copies = all(s).filter(n => n.name === 'B');
  assert.equal(copies.length, 2);
  assert.notEqual(copies[0], copies[1], 'the copy shares a node with the original');
  s.run('doNegateGrameneFilter', copies[0]);
  assert.equal(all(s).filter(n => n.name === 'B' && n.negate).length, 1, 'negating the copy changed the original');
  assert.equal(s.filters.moveCopyMode, '');
  assertSound(s, 'after copy');
});

await check('pairing two filters makes a group with the opposite operator and no inherited settings', () => {
  const s = makeStore();
  ['A', 'B', 'C'].forEach(n => add(s, n));
  s.run('doNegateGrameneFilter', named(s, 'A'));
  s.run('doExpandGrameneFilter', named(s, 'A'), 'orthologs');
  move(s, named(s, 'B'), named(s, 'A'));
  assert.equal(shape(s.filters), 'AND[OR[!A~orthologs, B], C]');
  const pair = groupOf(s, 'A');
  assert.equal(pair.negate, false);
  assert.equal(pair.expand, undefined);
  move(s, named(s, 'C'), pair);                       // onto a group: appended
  assert.equal(shape(s.filters), 'AND[OR[!A~orthologs, B, C]]');
  move(s, named(s, 'C'), named(s, 'B'));              // inside an OR group: AND
  assert.equal(shape(s.filters), 'AND[OR[!A~orthologs, AND[B, C]]]');
  assertSound(s, 'after pairing');
});

await check('a move into the node itself, or to where it already is, is refused without clearing the results', async () => {
  const s = makeStore();
  ['A', 'B', 'C'].forEach(n => add(s, n));
  move(s, named(s, 'B'), named(s, 'C'));
  const before = shape(s.filters);
  await finish(s);
  for (const [source, target] of [
    [groupOf(s, 'B'), named(s, 'B')],     // into its own subtree
    [groupOf(s, 'B'), groupOf(s, 'B')],   // onto itself
    [named(s, 'A'), s.filters],           // into the group it is already in
    [s.filters, named(s, 'A')]            // the root
  ]) {
    const seen = s.types.length;
    move(s, source, target);
    const types = s.types.slice(seen);
    assert.ok(!types.includes('GRAMENE_SEARCH_CLEARED'), `a refused move cleared the results: ${types}`);
    assert.equal(shape(s.filters), before);
    assert.equal(s.filters.moveCopyMode, '', 'a refused move is still pending');
    assert.equal(s.filters.status, 'ready');
  }
});

await check('a move that was called off cannot fire on a later click', () => {
  const s = makeStore();
  ['A', 'B'].forEach(n => add(s, n));
  s.run('doMarkGrameneFilterTargets', named(s, 'A'), 'move');
  s.run('doUnmarkGrameneFilterTargets');
  s.run('doNegateGrameneFilter', named(s, 'B'));
  s.run('doMoveOrCopyGrameneFilter', named(s, 'B'));
  assert.equal(shape(s.filters), 'AND[A, !B]');
});

await check('deleting or moving the last filter out of a group removes the group', () => {
  const s = makeStore();
  ['A', 'B', 'C'].forEach(n => add(s, n));
  move(s, named(s, 'B'), named(s, 'C'));
  s.run('doDeleteGrameneFilter', named(s, 'B'));
  assert.equal(shape(s.filters), 'AND[A, OR[C]]');
  move(s, named(s, 'C'), s.filters);
  assert.equal(shape(s.filters), 'AND[A, C]');
  assert.equal(s.query(), '*:* AND ((f:A AND f:C))');
  move(s, named(s, 'C'), named(s, 'A'));
  s.run('doDeleteGrameneFilter', named(s, 'A'));
  s.run('doDeleteGrameneFilter', named(s, 'C'));
  assert.equal(shape(s.filters), 'AND[]');
  assert.equal(s.query(), '*:*');
  assertSound(s, 'after emptying a group');
});

await check('deleting the only genomic interval searches everything again, not nothing', () => {
  const s = makeStore();
  s.run('doAddGrameneInterval', {map: 'm1', mapLabel: 'Genome', region: '3', start: 100, end: 200});
  assert.ok(s.query().includes('map:m1'));
  const interval = all(s).find(n => n.fq_field === 'location');
  s.run('doDeleteGrameneFilter', interval);
  assert.equal(s.query(), '*:*');
  assert.equal(s.filters.rightIdx, 1);
});

await check('genomic intervals share one group, and only their own', () => {
  const s = makeStore();
  ['A', 'B'].forEach(n => add(s, n));
  move(s, named(s, 'B'), named(s, 'A'));              // a group that is not the intervals': AND[OR[A, B]]
  const interval = region => ({map: 'm1', mapLabel: 'Genome', region, start: 100, end: 200});
  s.run('doAddGrameneInterval', interval('1'));
  s.run('doAddGrameneInterval', interval('2'));
  const groups = s.filters.children.filter(ops.isGroup);
  assert.equal(groups.length, 2, 'the intervals did not get one group of their own');
  assert.equal(shape(groups[0]), 'OR[A, B]');
  assert.equal(groups[1].operation, 'OR');
  assert.deepEqual(groups[1].children.map(n => n.fq_field), ['location', 'location']);
  assertSound(s, 'after two intervals');
});

await check('a root left empty forgets its NOT, its expansion and its OR', () => {
  const s = makeStore();
  add(s, 'A');
  s.run('doNegateGrameneFilter', s.filters);
  s.run('doExpandGrameneFilter', s.filters, 'paralogs');
  s.run('doChangeGrameneFilterOperation', s.filters, 'OR');
  assert.equal(shape(s.filters), '!OR[A]~paralogs');
  s.run('doDeleteGrameneFilter', named(s, 'A'));
  assert.equal(shape(s.filters), 'AND[]');
});

await check('one panel is open at a time', () => {
  const s = makeStore();
  ['A', 'B'].forEach(n => add(s, n));
  const openNames = () => all(s).filter(n => n.showMenu).map(n => n.name || 'root');
  s.run('doToggleGrameneFilterMenu', named(s, 'A'));
  assert.deepEqual(openNames(), ['A']);
  const before = s.filters;
  s.run('doToggleGrameneFilterMenu', named(s, 'B'));
  assert.deepEqual(openNames(), ['B']);
  assert.notEqual(s.filters, before, 'toggling a panel must return a new root, or nothing renders');
  s.run('doToggleGrameneFilterMenu', s.filters);
  assert.deepEqual(openNames(), ['root']);
  s.run('doToggleGrameneFilterMenu', s.filters);
  assert.deepEqual(openNames(), []);
  s.run('doToggleGrameneFilterMenu', {leftIdx: 99});
  assert.deepEqual(openNames(), []);
  // What the tour's clean-up does: toggle every node it finds open. An open node
  // closes and takes nothing else with it.
  const tree = {leftIdx: 0, rightIdx: 5, operation: 'AND', children: [
    {leftIdx: 1, rightIdx: 2, showMenu: true}, {leftIdx: 3, rightIdx: 4, showMenu: true}]};
  ops.toggleMenu(tree, 1);
  assert.deepEqual(tree.children.map(n => n.showMenu), [false, true]);
});

await check('a panel stays open through NOT, AND/OR and an expansion, and closes on Save and on a finished move', () => {
  const s = makeStore();
  ['A', 'B', 'C'].forEach(n => add(s, n));
  s.run('doToggleGrameneFilterMenu', named(s, 'A'));
  assert.deepEqual(openPanels(s), ['A']);
  // the guided tour picks each expansion in turn with the panel open
  for (const type of ['orthologs', 'paralogs', 'neighborhood']) {
    s.run('doExpandGrameneFilter', named(s, 'A'), type);
    assert.deepEqual(openPanels(s), ['A'], `picking ${type} closed the panel`);
  }
  s.run('doRemoveGrameneExpansion', named(s, 'A'));
  assert.deepEqual(openPanels(s), ['A'], 'clearing the expansion closed the panel');
  s.run('doNegateGrameneFilter', named(s, 'A'));
  assert.deepEqual(openPanels(s), ['A'], 'NOT closed the panel');
  s.run('doChangeGrameneFilterOperation', s.filters, 'OR');
  assert.deepEqual(openPanels(s), ['A'], 'the AND/OR switch closed the panel');
  s.run('doEditGrameneFilter', named(s, 'A'), 'A2', 'A2');
  assert.deepEqual(openPanels(s), [], 'Save left the panel open');
  s.run('doToggleGrameneFilterMenu', named(s, 'B'));
  move(s, named(s, 'B'), named(s, 'C'));
  assert.deepEqual(openPanels(s), [], 'a finished move left a panel open');
  s.run('doToggleGrameneFilterMenu', named(s, 'B'));
  move(s, named(s, 'B'), s.filters, 'copy');
  assert.deepEqual(openPanels(s), [], 'a finished copy left a panel open');
});

await check('the highlight is on what was added, placed or changed, and after a delete on the group that is left', () => {
  const s = makeStore();
  ['A', 'B', 'C'].forEach(n => add(s, n));
  assert.deepEqual(highlighted(s), ['C'], 'after adding C');
  move(s, named(s, 'B'), named(s, 'C'));                         // AND[A, OR[C, B]]
  assert.deepEqual(highlighted(s), ['B'], 'after moving B');
  s.run('doNegateGrameneFilter', named(s, 'A'));
  assert.deepEqual(highlighted(s), ['A'], 'after NOT on A');
  s.run('doDeleteGrameneFilter', named(s, 'B'));                 // AND[!A, OR[C]]
  assert.deepEqual(highlighted(s), ['OR[C]', 'C'], 'after deleting B');
  move(s, named(s, 'A'), s.filters, 'copy');                     // AND[!A, OR[C], !A]
  assert.deepEqual(all(s).filter(n => n.name === 'A').map(n => !!n.marked), [false, true], 'after a copy: the copy, not the original');
  s.run('doDeleteGrameneFilter', named(s, 'C'));                 // its group goes with it: the root is what is left
  assert.equal(highlighted(s).length, all(s).length, 'after a delete that removed a group');
});

await check('the highlight goes once it has flashed, and the next change brings it back', () => {
  const s = makeStore();
  add(s, 'A');
  assert.deepEqual(highlighted(s), ['A']);
  s.run('doHideGrameneFilterMarks');
  assert.deepEqual(highlighted(s), []);
  const seen = s.types.length;
  s.run('doHideGrameneFilterMarks');                             // nothing is showing: nothing is dispatched
  assert.equal(s.types.length, seen);
  s.run('doNegateGrameneFilter', named(s, 'A'));
  assert.deepEqual(highlighted(s), ['A']);
});

await check('Move has nowhere to go for the only filter, and for a group that holds everything', () => {
  const s = makeStore();
  add(s, 'A');
  assert.equal(ops.hasDropTarget(s.filters, named(s, 'A'), 'move'), false);
  assert.equal(ops.hasDropTarget(s.filters, named(s, 'A'), 'copy'), true);
  add(s, 'B');
  assert.equal(ops.hasDropTarget(s.filters, named(s, 'A'), 'move'), true);
  move(s, named(s, 'B'), named(s, 'A'));                         // AND[OR[A, B]]
  assert.equal(ops.hasDropTarget(s.filters, groupOf(s, 'A'), 'move'), false);
  assert.equal(ops.hasDropTarget(s.filters, named(s, 'A'), 'move'), true);
  assert.equal(ops.hasDropTarget(s.filters, s.filters, 'copy'), false);
});

await check('a pending move ends when the tree is renumbered, and survives everything else', async () => {
  const fresh = async () => {
    const s = makeStore();
    ['A', 'B', 'C'].forEach(n => add(s, n));
    await finish(s);
    s.run('doMarkGrameneFilterTargets', named(s, 'A'), 'move');
    assert.equal(s.filters.moveCopyMode, 'move');
    return s;
  };
  const ends = {
    'clear all': s => s.run('doClearGrameneFilters'),
    'delete': s => s.run('doDeleteGrameneFilter', named(s, 'C')),
    'add interval': s => s.run('doAddGrameneInterval', {map: 'm', mapLabel: 'M', region: '1', start: 1, end: 2}),
    'replace': s => s.run('doReplaceGrameneFilters', {operation: 'AND', children: [leaf('X')]}),
    'complete': s => s.run('doMoveOrCopyGrameneFilter', named(s, 'B')),
    'refuse': s => s.run('doMoveOrCopyGrameneFilter', named(s, 'A')),
    'refused by the reducer': s => s.dispatch({type: 'GRAMENE_FILTER_MOVED', payload: {source: {leftIdx: 1}, target: {leftIdx: 1}}}),
    'cancel': s => s.run('doUnmarkGrameneFilterTargets'),
    'Back': s => back(s)
  };
  for (const [name, act] of Object.entries(ends)) {
    const s = await fresh();
    await act(s);
    assert.equal(s.filters.moveCopyMode, '', `${name} left the move pending`);
    assert.equal(s.filters.moveCopySource, null, `${name} left the source set`);
  }
  const survives = {
    'add a filter': s => add(s, 'D'),
    'add a set of ids': s => s.dispatch({type: 'BATCH_ACTIONS', actions: [
      {type: 'GRAMENE_SEARCH_CLEARED'},
      {type: 'GRAMENE_FILTER_SET_ADDED', payload: {operation: 'OR', filters: [leaf('X'), leaf('Y')]}}
    ]}),
    'NOT': s => s.run('doNegateGrameneFilter', named(s, 'B')),
    'AND/OR': s => s.run('doChangeGrameneFilterOperation', s.filters, 'OR'),
    'edit': s => s.run('doEditGrameneFilter', named(s, 'B'), 'B2', 'B2'),
    'expansion': s => s.run('doExpandGrameneFilter', named(s, 'B'), 'orthologs'),
    'paging': s => s.run('doRequestResultsPage', 2),
    'a search and its link': async s => { s.run('doRequestResultsPage', 1); await finish(s); },
    'idle': s => s.dispatch({type: 'APP_IDLE'}),
    'the highlight going': s => s.run('doHideGrameneFilterMarks'),
    'genomes': s => s.dispatch({type: 'GRAMENE_GENOMES_UPDATED', payload: {1: true}})
  };
  for (const [name, act] of Object.entries(survives)) {
    const s = await fresh();
    await act(s);
    assert.equal(s.filters.moveCopyMode, 'move', `${name} ended the move`);
    assert.equal(ops.resolveSource(s.filters, s.filters.moveCopySource), named(s, 'A'), `${name}: the source no longer resolves`);
  }
});

await check('an action naming a node that is gone still re-runs the search it cleared', async () => {
  const actions = [
    {type: 'GRAMENE_FILTER_NEGATED', payload: {leftIdx: 99}},
    {type: 'GRAMENE_FILTER_DELETED', payload: {leftIdx: 99}},
    {type: 'GRAMENE_FILTER_DELETED', payload: {leftIdx: 0}},
    {type: 'GRAMENE_FILTER_OPERATION_CHANGED', payload: {leftIdx: 1, operation: 'AND'}},
    {type: 'GRAMENE_FILTER_EDITED', payload: {leftIdx: 0, fq_value: 'x'}},
    {type: 'GRAMENE_FILTER_EXPANSION_SET', payload: {leftIdx: 99, expand: 'orthologs'}},
    {type: 'GRAMENE_FILTER_MOVED', payload: {source: {leftIdx: 1}, target: {leftIdx: 99}}},
    {type: 'GRAMENE_FILTER_COPIED', payload: {source: {leftIdx: 99}, target: {leftIdx: 1}}},
    {type: 'GRAMENE_FILTER_COPYD', payload: {}}
  ];
  for (const action of actions) {
    const s = makeStore();
    ['A', 'B'].forEach(n => add(s, n));
    await finish(s);
    s.run('doRequestResultsPage', 1);
    await finish(s);
    const before = shape(s.filters);
    const searches = s.searches;
    s.dispatch({type: 'BATCH_ACTIONS', actions: [{type: 'GRAMENE_SEARCH_CLEARED'}, action]});
    assert.equal(shape(s.filters), before, `${action.type} changed the tree`);
    if (action.type === 'GRAMENE_FILTER_COPYD') {
      // Nothing handles this name. It is here to show what the old copy did: the
      // results were cleared and no search followed.
      assert.equal(s.filters.status, 'ready');
      await settle(s);
      assert.equal(s.searches, searches);
    } else {
      assert.equal(s.filters.status, 'search', `${action.type} left the cleared results blank`);
      // from the first page, like every other search a filter action starts
      assert.equal(s.filters.searchOffset, 0, `${action.type}: the search runs again from page 2`);
      await settle(s);
      assert.equal(s.searches, searches + 1, `${action.type}: the search did not run again`);
      assert.equal(s.filters.status, 'ready');
    }
  }
});

await check('the reducer refuses what the action creators never send', () => {
  const s = makeStore();
  ['A', 'B', 'C'].forEach(n => add(s, n));
  move(s, named(s, 'B'), named(s, 'C'));                         // AND[A, OR[C, B]]
  const before = shape(s.filters);
  const send = action => s.dispatch({type: 'BATCH_ACTIONS', actions: [{type: 'GRAMENE_SEARCH_CLEARED'}, action]});
  // an operator that is neither AND nor OR is never stored: the group flips instead
  send({type: 'GRAMENE_FILTER_OPERATION_CHANGED', payload: {leftIdx: 0, newOperation: 'XOR'}});
  assert.equal(s.filters.operation, 'OR');
  send({type: 'GRAMENE_FILTER_OPERATION_CHANGED', payload: {leftIdx: 0, newOperation: 'AND'}});
  assert.equal(shape(s.filters), before);
  // a filter has no operator to change
  send({type: 'GRAMENE_FILTER_OPERATION_CHANGED', payload: {leftIdx: named(s, 'A').leftIdx, newOperation: 'OR'}});
  assert.ok(!Object.prototype.hasOwnProperty.call(named(s, 'A'), 'operation'), 'a filter was given an operator');
  assert.equal(shape(s.filters), before);
  // a group has no value to edit
  send({type: 'GRAMENE_FILTER_EDITED', payload: {leftIdx: groupOf(s, 'B').leftIdx, fq_value: 'x', name: 'x'}});
  assert.deepEqual([groupOf(s, 'B').fq_value, groupOf(s, 'B').name], [undefined, undefined], 'a group was given a value');
  // a copy into its own subtree, and a copy or a move of the whole tree
  send({type: 'GRAMENE_FILTER_COPIED', payload: {source: {leftIdx: groupOf(s, 'B').leftIdx}, target: {leftIdx: named(s, 'B').leftIdx}}});
  send({type: 'GRAMENE_FILTER_COPIED', payload: {source: {leftIdx: 0}, target: {leftIdx: named(s, 'A').leftIdx}}});
  send({type: 'GRAMENE_FILTER_MOVED', payload: {source: {leftIdx: 0}, target: {leftIdx: groupOf(s, 'B').leftIdx}}});
  assert.equal(shape(s.filters), before);
  assertSound(s, 'after refused actions');
});

await check('the AND/OR action flips without an argument, sets with one, and skips what would change nothing', () => {
  const s = makeStore();
  ['A', 'B'].forEach(n => add(s, n));
  s.run('doChangeGrameneFilterOperation', s.filters);
  assert.equal(s.filters.operation, 'OR');
  const seen = s.types.length;
  s.run('doChangeGrameneFilterOperation', s.filters, 'OR');
  assert.equal(s.types.length, seen, 'an unchanged operator was dispatched');
  s.run('doChangeGrameneFilterOperation', named(s, 'A'), 'OR');
  assert.equal(s.types.length, seen, 'a filter, not a group, was given an operator');
  s.run('doChangeGrameneFilterOperation', s.filters, 'AND');
  assert.equal(s.filters.operation, 'AND');
  assert.equal(named(s, 'A').operation, undefined);
});

await check('replacing the tree copies it, renumbers it and drops panel state and empty groups', () => {
  const example = {
    status: 'init', operation: 'AND', negate: false, marked: true, leftIdx: 7, rightIdx: 9,
    showMarked: true, showMenu: true, moveCopyMode: 'move', moveCopySource: {leftIdx: 1, rightIdx: 2},
    searchOffset: 40, rows: 20,
    children: [
      {fq_field: 'f', fq_value: 'A', name: 'A', category: 'Cat', leftIdx: 1, rightIdx: 2, negate: false,
        showMenu: true, marked: true, parentIdx: 0, isSource: true},
      {operation: 'OR', negate: false, children: [], leftIdx: 3, rightIdx: 4},
      {operation: 'OR', negate: false, children: [{operation: 'AND', children: []}]},
      null, 'junk'
    ]
  };
  const pristine = JSON.stringify(example);
  const s = makeStore();
  s.run('doReplaceGrameneFilters', example);
  assert.equal(shape(s.filters), 'AND[A]');
  assert.equal(s.filters.status, 'search');
  assert.equal(s.filters.searchOffset, 0);
  assert.deepEqual([s.filters.leftIdx, s.filters.rightIdx], [0, 3]);
  for (const key of ['showMenu', 'marked', 'showMarked']) assert.equal(s.filters[key], false, key);
  assert.equal(s.filters.moveCopyMode, '');
  assert.equal(s.filters.moveCopySource, null);
  const a = named(s, 'A');
  for (const key of ['showMenu', 'marked', 'parentIdx', 'isSource']) assert.ok(!a[key], `${key} survived on a node`);
  s.run('doNegateGrameneFilter', a);
  add(s, 'B');
  assert.equal(JSON.stringify(example), pristine, 'the caller\'s object was changed');
  // same key order however the tree arrived, so the link text is the same too
  const other = makeStore();
  add(other, 'A');
  other.run('doNegateGrameneFilter', named(other, 'A'));
  add(other, 'B');
  assert.equal(ops.linkText(s.filters), ops.linkText(other.filters));
  assertSound(other, 'after replace');
  // a tree that arrives without a list of children gets one of its own each time
  // (and, being empty, no OR)
  other.run('doReplaceGrameneFilters', {operation: 'OR'});
  assert.equal(shape(other.filters), 'AND[]');
  add(other, 'X');
  assert.equal(shape(other.filters), 'AND[X]');
  other.run('doReplaceGrameneFilters', {operation: 'AND'});
  assert.equal(shape(other.filters), 'AND[]', 'a filter from the tree before came back');
});

await check('link text carries no panel state, and awkward characters survive the round trip', async () => {
  const values = ['50%', 'kinase%', 'a&b', '100%25', 'Ca2+', 'x#y', 'a=b?c', 'café', '{"x":[1]}', "it's", 'a b  c', '<b>'];
  const s = makeStore();
  values.forEach(v => s.run('doAcceptGrameneSuggestion', {fq_field: 'text', fq_value: v, name: v, category: 'Text'}));
  s.run('doToggleGrameneFilterMenu', s.filters.children[0]);
  s.run('doMarkGrameneFilterTargets', s.filters.children[1], 'copy');
  await settle(s);
  const text = ops.linkText(s.filters);
  for (const key of ops.UI_KEYS) assert.ok(!text.includes(`"${key}"`), `${key} is in the link`);
  const link = s.url;
  const read = JSON.parse(written(s).filters);
  assert.deepEqual(read.children.map(n => n.fq_value), values);
  assert.equal(read.status, 'init');
  // and the app reading its own link back gets the same search, with nothing added to history
  const again = await open(link);
  assert.deepEqual(again.filters.children.map(n => n.fq_value), values);
  assert.deepEqual(again.hist, [ELSEWHERE, link]);
});

await check("'ready' is accepted only from 'finished'", () => {
  const s = makeStore();
  add(s, 'A');
  s.dispatch({type: 'GRAMENE_FILTERS_STATUS_CHANGED', payload: 'ready'});
  assert.equal(s.filters.status, 'search');
  s.dispatch({type: 'GRAMENE_SEARCH_FETCH_STARTED'});
  s.dispatch({type: 'GRAMENE_FILTERS_STATUS_CHANGED', payload: 'ready'});
  assert.equal(s.filters.status, 'loading');
  s.dispatch({type: 'GRAMENE_SEARCH_FETCH_FINISHED', payload: {}});
  s.dispatch({type: 'GRAMENE_FILTERS_STATUS_CHANGED', payload: 'ready'});
  assert.equal(s.filters.status, 'ready');
});

await check('choosing Move or Copy highlights nothing and leaves the open panel where it is', async () => {
  const s = makeStore();
  ['A', 'B'].forEach(n => add(s, n));
  await finish(s);
  s.dispatch({type: 'APP_IDLE'});                      // the highlight from adding B has faded
  s.run('doToggleGrameneFilterMenu', named(s, 'A'));
  const flags = () => JSON.stringify([s.filters.showMarked, all(s).map(n => [!!n.marked, !!n.showMenu])]);
  const before = flags();
  s.run('doMarkGrameneFilterTargets', named(s, 'A'), 'copy');
  assert.equal(flags(), before, 'choosing Copy changed a highlight or a panel');
  assert.equal(s.filters.moveCopyMode, 'copy');
  assert.deepEqual(s.filters.moveCopySource, {leftIdx: 1, rightIdx: 2});
  s.run('doUnmarkGrameneFilterTargets');
  assert.equal(flags(), before, 'cancelling did not bring the panel back as it was');
  // requests that make no sense change nothing
  for (const [source, mode] of [[s.filters, 'move'], [{leftIdx: 99}, 'copy'], [named(s, 'A'), 'constructor'], [null, 'move']]) {
    const state = s.filters;
    s.run('doMarkGrameneFilterTargets', source, mode);
    assert.equal(s.filters, state, `marking ${mode} on ${source && source.leftIdx} changed the state`);
  }
});

await check('a pending move never follows its number to a different filter', () => {
  const s = makeStore();
  ['A', 'B', 'C'].forEach(n => add(s, n));
  move(s, named(s, 'B'), named(s, 'C'));               // AND[A, OR[C, B]]
  const group = groupOf(s, 'B');
  assert.equal(ops.resolveSource(s.filters, {leftIdx: group.leftIdx, rightIdx: group.rightIdx}), group);
  assert.equal(ops.resolveSource(s.filters, {leftIdx: group.leftIdx, rightIdx: group.rightIdx - 2}), null);
  assert.equal(ops.resolveSource(s.filters, {leftIdx: 99, rightIdx: 100}), null);
  assert.equal(ops.resolveSource(s.filters, null), null);
  // A reference that no longer matches, however it got there, ends the move on
  // the next click instead of moving whatever now has that number.
  const stale = Object.assign({}, s.filters, {moveCopyMode: 'move', moveCopySource: {leftIdx: group.leftIdx, rightIdx: 99}});
  const sent = [];
  bundle.doMoveOrCopyGrameneFilter(named(s, 'A'))({
    dispatch: action => sent.push(action.type),
    getState: () => ({grameneFilters: stale})
  });
  assert.deepEqual(sent, ['GRAMENE_FILTER_TARGETS_UNMARKED']);
});

// ── links and history ─────────────────────────────────────────────────────────

const SB = 'https://www.sorghumbase.org';
const MAPS = {3702: {taxon_id: 3702}, 4558: {taxon_id: 4558}, 4577: {taxon_id: 4577}, 39947: {taxon_id: 39947}};
// The genome list arriving from the server: every genome becomes active.
const loadMaps = s => s.dispatch({type: 'GRAMENE_MAPS_FETCH_FINISHED', payload: MAPS});

// As published. The first is the SorghumBase home page banner (sorghum-webapp
// controllers/index.py), the next two are from the release notes.
const BANNER = SB + '/genes?filters={%22status%22:%22init%22,%22operation%22:%22AND%22,%22negate%22:false,%22marked%22:false,%22leftIdx%22:0,%22rightIdx%22:3,%22children%22:[{%22fq_field%22:%22domains__ancestors%22,%22fq_value%22:%222182%22,%22name%22:%22NB-ARC%22,%22category%22:%22InterPro%20Domain%22,%22leftIdx%22:1,%22rightIdx%22:2,%22negate%22:false,%22showMenu%22:false,%22marked%22:true}],%22showMarked%22:true,%22showMenu%22:false,%22moveCopyMode%22:%22%22,%22searchOffset%22:0,%22rows%22:20}&genomes=';
const MAIZE = 'https://maize-pangenome.gramene.org/?filters={%22status%22:%22init%22,%22operation%22:%22AND%22,%22negate%22:false,%22marked%22:false,%22leftIdx%22:0,%22rightIdx%22:3,%22children%22:[{%22fq_field%22:%22capabilities%22,%22fq_value%22:%22pubs%22,%22name%22:%22publication%22,%22category%22:%22Curated%22,%22leftIdx%22:1,%22rightIdx%22:2,%22negate%22:false,%22showMenu%22:false,%22marked%22:true}],%22showMarked%22:false,%22showMenu%22:false,%22moveCopyMode%22:%22%22,%22searchOffset%22:0,%22rows%22:20}&genomes=4577';
const DROUGHT = 'https://sorghumbase.org/genes?filters={%22status%22:%22init%22,%22operation%22:%22AND%22,%22negate%22:false,%22marked%22:true,%22leftIdx%22:0,%22rightIdx%22:3,%22children%22:[{%22fq_field%22:%22TO__ancestors%22,%22fq_value%22:%22276%22,%22name%22:%22drought%20tolerance%22,%22category%22:%22Trait%20ontology%22,%22leftIdx%22:1,%22rightIdx%22:2,%22negate%22:false,%22showMenu%22:false,%22marked%22:true,%22parentIdx%22:0}],%22showMarked%22:true,%22showMenu%22:false,%22moveCopyMode%22:%22%22,%22searchOffset%22:0,%22rows%22:20}&genomes=';
const OPEN_MENU = SB + '/genes?filters=' + JSON.stringify({status: 'init', operation: 'AND', negate: false, marked: false,
  leftIdx: 0, rightIdx: 5, showMarked: true, showMenu: true, moveCopyMode: 'move', moveCopySource: {leftIdx: 1, rightIdx: 2},
  searchOffset: 0, rows: 20, children: [
    {fq_field: 'f', fq_value: 'A', name: 'A', category: 'Cat', leftIdx: 1, rightIdx: 2, negate: false, showMenu: true, marked: true},
    {fq_field: 'f', fq_value: 'B', name: 'B', category: 'Cat', leftIdx: 3, rightIdx: 4, negate: false, showMenu: false}]}) + '&genomes=';
const PAGE_2 = SB + '/genes?filters=' + JSON.stringify({status: 'init', operation: 'AND', negate: false, leftIdx: 0, rightIdx: 3,
  children: [{fq_field: 'f', fq_value: 'A', name: 'A', category: 'Cat', leftIdx: 1, rightIdx: 2, negate: false}],
  searchOffset: 20, rows: 20}) + '&genomes=';

const LINKS = {
  'the SorghumBase banner link (?filters=, old format)': BANNER,
  'the SorghumBase banner link (?idList=)': SB + '/genes?idList=SORBI_3001G397900',
  'an ?idList= of three genes': SB + '/genes?idList=A,B,C',
  'a release-notes link with genomes=4577': MAIZE,
  'a release-notes link with parentIdx in it': DROUGHT,
  'a link with an open menu and a pending move in it': OPEN_MENU,
  'a navbar search (?sugg=)': SB + '/genes?sugg=' + JSON.stringify({fq_field: 'domains__ancestors', fq_value: '2182', name: 'NB-ARC', category: 'InterPro Domain'}),
  'a Portals tile (?fq_field=)': 'https://www.gramene.org/?fq_field=capabilities&fq_value=pubs&category=Curated&name=publication',
  'a link to page 2': PAGE_2,
  'plain /genes': SB + '/genes',
  "plain /genes ending in a bare '#'": SB + '/genes#',
  "the SorghumBase banner link (?idList=) ending in a bare '#'": SB + '/genes?idList=SORBI_3001G397900#',
  "the SorghumBase banner link (?filters=) ending in a bare '#'": BANNER + '#',
  '/genes?suggestion=': SB + '/genes?suggestion=kinase',
  '/genes?filters=null': SB + '/genes?filters=null',
  '/genes with broken JSON': SB + '/genes?filters={"status"',
  '/genes with a filters value that is not a tree': SB + '/genes?filters=[1,2]'
};

const GENOME_STATES = {
  'no genome list yet': {},
  'the genome list loaded': {before: loadMaps},
  'the genome list arriving during the first search': {duringFirstSearch: loadMaps},
  'the genome list arriving after the first link is written': {after: loadMaps},
  // what both host sites do at start-up when the cached genome list has hidden genomes
  'the host narrowing the genome set before the first search': {before: s => {
    loadMaps(s);
    s.run('doInitializeGrameneGenomes', {4558: true, 4577: true});
  }}
};

for (const [linkName, href] of Object.entries(LINKS)) {
  for (const [stateName, hooks] of Object.entries(GENOME_STATES)) {
    await check(`${linkName}, ${stateName}: one history entry, and Back leaves`, async () => {
      const s = await open(href, hooks);
      assert.equal(s.filters.status, 'ready');
      assert.equal(s.filters.fromUrl, null);
      assert.deepEqual([s.hist.length, s.at], [2, 1], `history is ${s.hist.length} long: the link got a second entry`);
      assert.equal(s.hist[0], ELSEWHERE);
      const link = written(s);
      assert.equal(link.filters, linkOf(s));
      // The genomes in the link are the ones that were searched. (A genome list
      // that arrives later makes every genome active, over a subset the link
      // named. That is older than this file and is left alone, so the two
      // states in which it happens are not held to this.)
      // An unfiltered search of every genome is written as the bare address,
      // with neither parameter (see linkOf).
      const bare = link.filters === undefined;
      if (bare) assert.equal(link.genomes, undefined, 'a bare address kept its genomes parameter');
      else if (!hooks.duringFirstSearch && !hooks.after) {
        assert.equal(link.genomes, s.store.selectActiveGenomes().join(','));
      }
      if (href === MAIZE && !hooks.duringFirstSearch) assert.equal(link.genomes, '4577');
      assert.ok(!all(s).some(n => n.showMenu), 'an open panel came in with the link');
      assert.equal(s.filters.moveCopyMode, '');
      assert.equal(s.filters.moveCopySource, null);
      // A ?filters= link is a whole search, restored as it was: nothing in it is
      // new. The other forms add a filter, and that one is highlighted as added.
      if (new URL(href).searchParams.has('filters') && s.filters.children.length) {
        assert.ok(!all(s).some(n => n.marked) && !s.filters.showMarked, 'a highlight came in with the link');
      }
      assert.ok(bare || !link.filters.includes('"marked"'), 'the highlight was written to the link');
      assert.ok(bare || !link.filters.includes('searchPath'), 'the page the search was asked for on was written to the link');
      assertSound(s, 'after opening the link');

      // a change made afterwards is a new entry, and Back undoes exactly that
      const before = shape(s.filters);
      const target = s.filters.children[0];
      if (target) s.run('doNegateGrameneFilter', target);
      else add(s, 'A');
      await settle(s);
      const after = shape(s.filters);
      assert.notEqual(after, before);
      assert.deepEqual([s.hist.length, s.at], [3, 2], 'a change after the link did not add an entry');
      assert.equal(await back(s), 'stayed');
      assert.equal(shape(s.filters), before);
      assertAtRest(s, 'after Back');
      assert.deepEqual([s.hist.length, s.at], [3, 1], 'Back added or dropped an entry');
      assert.equal(await forward(s), 'stayed');
      assert.equal(shape(s.filters), after);
      assertAtRest(s, 'after Forward');
      assert.deepEqual([s.hist.length, s.at], [3, 2]);
      assert.equal(await back(s), 'stayed');
      assert.equal(await back(s), 'left');
    });
  }
}

await check('a link with a real fragment keeps it', async () => {
  const s = await open(SB + '/genes?idList=SORBI_3001G397900#results', {before: loadMaps});
  assert.deepEqual([s.hist.length, s.at], [2, 1]);
  assert.equal(new URL(s.url).hash, '#results');
  assertAtRest(s, 'after opening the link');
});

// An address can end in a bare '#' or '?' (a link or a bookmark made that way).
// redux-bundler drops them when an entry is come back to, sees an address that
// differs and adds an entry, so the entry a push leaves behind must not end so.
const BARE_ENDS = {
  "the SorghumBase banner link (?idList=) ending in '#'": [SB + '/genes?idList=SORBI_3001G397900#', SB + '/genes?idList=SORBI_3001G397900'],
  "plain /genes ending in '#'": [SB + '/genes#', SB + '/genes'],
  "plain /genes ending in '?'": [SB + '/genes?', SB + '/genes'],
  "plain /genes with a bare '?' before a real fragment": [SB + '/genes?#results', SB + '/genes#results'],
  "/genes?suggestion= ending in '#'": [SB + '/genes?suggestion=kinase#', SB + '/genes']
};
for (const [linkName, [href, tidy]] of Object.entries(BARE_ENDS)) {
  await check(`${linkName}, changed during its first search: Back shows the link's search, Forward the change, and Back then leaves`, async () => {
    const s = await open(href, {before: loadMaps, duringFirstSearch: s => add(s, 'Z')});
    assert.deepEqual([s.hist.length, s.at], [3, 2], 'the change did not get an entry of its own');
    assert.equal(s.hist[1], tidy, 'the entry the change left behind kept its bare end');
    const changed = shape(s.filters);
    assert.equal(await back(s), 'stayed');
    assert.notEqual(shape(s.filters), changed);
    assertAtRest(s, 'after Back');
    assert.deepEqual([s.hist.length, s.at], [3, 1], 'Back added an entry');
    assert.equal(await forward(s), 'stayed');
    assert.equal(shape(s.filters), changed);
    assert.equal(await back(s), 'stayed');
    assert.equal(await back(s), 'left');
  });
}

await check("gramene main's home reached as '/#', '/?' or '/?#': a search made there gets an entry, and Back twice leaves", async () => {
  for (const href of ['https://www.gramene.org/#', 'https://www.gramene.org/?', 'https://www.gramene.org/?#']) {
    const s = await open(href, {before: loadMaps});
    add(s, 'A');
    await settle(s);
    assert.deepEqual([s.hist.length, s.at], [3, 2], href);
    assert.equal(s.hist[1], 'https://www.gramene.org/', `${href}: the entry the search left behind kept its bare end`);
    assert.equal(await back(s), 'stayed');
    assert.deepEqual([s.hist.length, s.at], [3, 1], `${href}: Back added an entry`);
    assert.equal(await forward(s), 'stayed');
    assert.equal(shape(s.filters), 'AND[A]', href);
    assert.equal(await back(s), 'stayed');
    assert.equal(await back(s), 'left', href);
  }
});

// React Router (gramene main) changes the page with history.pushState and does
// not tell redux-bundler.
const routerLink = path => window.history.pushState({key: 'r1', state: undefined}, '', new URL(path, browser.href).href);

await check('gramene main opened at an address with a bare end and left by a router link before any search: Back comes back once, and Back again leaves', async () => {
  for (const [href, tidy] of [
    ['https://www.gramene.org/?', 'https://www.gramene.org/'],
    ['https://www.gramene.org/#', 'https://www.gramene.org/'],
    ['https://www.gramene.org/?#', 'https://www.gramene.org/'],
    ['https://www.gramene.org/news?', 'https://www.gramene.org/news'],
    ['https://www.gramene.org/guides#', 'https://www.gramene.org/guides']
  ]) {
    const s = await open(href, {before: loadMaps});
    assert.deepEqual(s.hist, [ELSEWHERE, tidy], `${href}: the entry the page was opened on kept its bare end`);
    routerLink('/feedback');
    assert.equal(await back(s), 'stayed');
    assert.deepEqual([s.hist.length, s.at], [3, 1], `${href}: Back added an entry`);
    assert.equal(s.url, tidy, href);
    assert.equal(await back(s), 'left', href);
  }
});

await check("gramene main opened at ?suggestion= with a bare '#': the address loses both, and Back after a router link comes back once, then leaves", async () => {
  for (const [href, tidy] of [
    ['https://www.gramene.org/?suggestion=kinase#', 'https://www.gramene.org/'],
    ['https://www.gramene.org/news?suggestion=kinase#', 'https://www.gramene.org/news']
  ]) {
    const s = await open(href, {before: loadMaps});
    assert.deepEqual(s.hist, [ELSEWHERE, tidy], href);
    routerLink('/feedback');
    assert.equal(await back(s), 'stayed');
    assert.deepEqual([s.hist.length, s.at], [3, 1], `${href}: Back added an entry`);
    assert.equal(await back(s), 'left', href);
  }
});

await check('an entry that gains a bare end after the page has loaded is tidied before the next push, and keeps its history state', async () => {
  const s = await open(SB + '/genes?idList=SORBI_3001G397900', {before: loadMaps});
  const link = s.url;
  // A click on an <a href="#"> label puts the '#' there; the store is not told.
  window.history.replaceState({key: 'k1'}, '', link + '#');
  add(s, 'Z');
  await settle(s);
  assert.deepEqual([s.hist.length, s.at], [3, 2], 'the change did not get an entry of its own');
  assert.equal(s.hist[1], link, 'the entry the change left behind kept its bare end');
  assert.deepEqual(browser.entries[1].state, {key: 'k1'}, 'the tidy dropped the entry state');
  assert.equal(await back(s), 'stayed');
  assert.deepEqual([s.hist.length, s.at], [3, 1], 'Back added an entry');
  assert.equal(await back(s), 'left');
});

await check('the entry the page was opened on keeps its history state when its bare end is tidied', async () => {
  // A reload of an entry that redux-bundler had written its scroll position into.
  const saved = {x: 0, y: 900, width: 884, height: 3120};
  const s = makeStore(SB + '/genes?', [], saved);
  assert.equal(s.url, SB + '/genes');
  assert.deepEqual(browser.entries[1].state, saved, 'the tidy dropped the entry state');
  await settle(s);
});

await check('a navbar ?sugg= link carrying the whole suggestion document adds a filter with only the picked fields', async () => {
  const doc = {id: 'IPR002182', fq_field: 'domains__ancestors', fq_value: '2182', name: 'NB-ARC', display_name: 'NB-ARC',
    category: 'InterPro Domain', subcategory: 'Domain', num_genes: 3, relevance: 1.5, taxon_id: [4558, 39947], taxon_freq: [3, 1]};
  const s = await open(SB + '/genes?sugg=' + JSON.stringify(doc), {before: loadMaps});
  assertAtRest(s, 'after the link');
  const node = s.filters.children[0];
  const extra = Object.keys(node).filter(k => !['fq_field', 'fq_value', 'name', 'category', 'leftIdx', 'rightIdx', 'negate', 'showMenu', 'marked'].includes(k));
  assert.deepEqual(extra, [], 'the filter took fields from the suggestion document');
  for (const k of ['taxon_id', 'num_genes', 'display_name', 'relevance', 'subcategory']) {
    assert.ok(!written(s).filters.includes(k), `${k} was written into the link`);
  }
});

await check('plain /genes cleared during its first search, as the SorghumBase tour does, keeps one entry', async () => {
  const s = await open(SB + '/genes?tour=1', {before: loadMaps, duringFirstSearch: s => {
    window.history.replaceState({}, '', '/genes');       // the tour takes ?tour off; the store is not told
    s.run('doClearGrameneFilters');
  }});
  assert.deepEqual([s.hist.length, s.at], [2, 1], 'the clear added an entry for the same search');
  assertAtRest(s, 'after the clear');
  add(s, 'A');
  await settle(s);
  assert.deepEqual([s.hist.length, s.at], [3, 2], 'a change after it did not add an entry');
  assert.equal(await back(s), 'stayed');
  assert.equal(await back(s), 'left');
});

await check('a link with filters, cleared during its first search, gets an entry of its own for the empty search', async () => {
  const s = await open(SB + '/genes?idList=A,B', {before: loadMaps, duringFirstSearch: s => s.run('doClearGrameneFilters')});
  assert.deepEqual([s.hist.length, s.at], [3, 2]);
  assertAtRest(s, 'after the clear');
  assert.equal(await back(s), 'stayed');
  assert.equal(shape(s.filters), 'AND[OR[A, B]]', 'Back did not bring the link back');
});

await check('a link the app cannot read, on a page that is not /genes, is ignored without an error', async () => {
  for (const search of ['?filters=null', '?filters={"status"', '?filters=%7B', '?filters=5', '?sugg=oops', '?sugg=null', '?filters=']) {
    const address = new URL('https://www.gramene.org/' + search).href;
    const s = await open(address);
    assert.equal(s.filters.status, 'init', search);
    assert.deepEqual(s.hist, [ELSEWHERE, address]);
    assert.equal(s.searches, 0);
  }
});

await check('a link whose names, categories, warnings or values are objects gives filters that can be drawn and searched', async () => {
  const text = JSON.stringify({status: 'init', operation: 'AND', negate: false, leftIdx: 0, rightIdx: 9, children: [
    {operation: 'OR', category: {a: 1}, warning: ['w', {x: 1}], negate: false, leftIdx: 1, rightIdx: 4, children: [
      {fq_field: 'f', fq_value: 'A', name: {toString: 1}, category: true, leftIdx: 2, rightIdx: 3, negate: false}]},
    {fq_field: 'f', fq_value: 'B', name: 7, category: 'Cat', warning: 'careful', leftIdx: 5, rightIdx: 6, negate: false},
    {fq_field: {toString: 1}, fq_value: {valueOf: 1}, leftIdx: 7, rightIdx: 8, negate: false}]});
  const s = await open(SB + '/genes?filters=' + text + '&genomes=');
  assert.equal(s.filters.status, 'ready');
  const nodes = all(s);
  assert.equal(nodes.length, 5);
  for (const node of nodes) {
    for (const key of ['name', 'category', 'warning', 'fq_field', 'fq_value']) {
      if (Object.prototype.hasOwnProperty.call(node, key)) {
        assert.ok(['string', 'number', 'boolean'].includes(typeof node[key]), `${key} came in as ${JSON.stringify(node[key])}`);
      }
    }
  }
  const b = nodes.find(n => n.fq_value === 'B');
  assert.deepEqual([b.name, b.category, b.warning], [7, 'Cat', 'careful'], 'text that can be shown was lost');
  assert.equal(nodes.find(n => n.fq_value === 'A').category, true, 'a plain value was lost');
  assert.ok(!written(s).filters.includes('toString'), 'the link kept what cannot be shown');
  assert.doesNotThrow(() => s.query());
  assertAtRest(s, 'after opening the link');
});

await check('a filter added from the page keeps a number or a true/false value', async () => {
  const s = makeStore();
  s.run('doAcceptGrameneSuggestion', {fq_field: 'flag__attr_b', fq_value: true, name: 'yes', category: 'Flag'});
  s.run('doAcceptGrameneSuggestion', {fq_field: 'taxon_id', fq_value: 4558, name: 'Sorghum', category: 'Taxonomy'});
  await settle(s);
  assert.deepEqual(s.filters.children.map(n => n.fq_value), [true, 4558]);
  assert.ok(s.query().includes('flag__attr_b:true'), s.query());
  assert.ok(s.query().includes('taxon_id:4558'), s.query());
});

await check('a ?sugg= link whose name is an object adds a filter that can be drawn', async () => {
  const s = await open(SB + '/genes?sugg=' + JSON.stringify({fq_field: 'f', fq_value: 'A', name: {a: 1}, category: 'Cat'}));
  assert.equal(s.filters.status, 'ready');
  assert.equal(s.filters.children.length, 1);
  const node = s.filters.children[0];
  assert.ok(!Object.prototype.hasOwnProperty.call(node, 'name'), 'the name came in as an object');
  assert.equal(node.category, 'Cat');
  assertAtRest(s, 'after opening the link');
});

await check('a link with __proto__ or hasOwnProperty among its keys gives plain filters', async () => {
  const text = '{"status":"init","operation":"AND","negate":false,"__proto__":{"polluted":true},"hasOwnProperty":1,"leftIdx":0,"rightIdx":3,'
    + '"children":[{"fq_field":"f","fq_value":"A","name":"A","category":"Cat","leftIdx":1,"rightIdx":2,"negate":false,'
    + '"__proto__":{"negate":true},"toString":"x"}]}';
  const s = await open(SB + '/genes?filters=' + text + '&genomes=');
  assert.equal(shape(s.filters), 'AND[A]');
  for (const node of all(s)) {
    assert.equal(Object.getPrototypeOf(node), Object.prototype, 'a filter took its prototype from the link');
    for (const key of ['__proto__', 'hasOwnProperty', 'toString']) {
      assert.ok(!Object.prototype.hasOwnProperty.call(node, key), `${key} came in with the link`);
    }
  }
  assert.equal(({}).polluted, undefined);
  assert.equal(s.query(), '*:* AND ((f:A))');
  assertAtRest(s, 'after the link');
  assert.deepEqual([s.hist.length, s.at], [2, 1]);
});

await check('a ?view= link is left to the shared-view restore', async () => {
  const s = await open(SB + '/genes?view=abc123');
  assert.equal(s.filters.status, 'init');
  assert.deepEqual(s.types, []);
});

await check('paging adds entries, and Back through them never loops', async () => {
  const s = await open(BANNER, {before: loadMaps});
  s.run('doRequestResultsPage', 1);
  await settle(s);
  assert.equal(s.filters.searchOffset, s.filters.rows);
  assert.ok(s.filters.rows > 1);
  s.run('doRequestResultsPage', 2);
  await settle(s);
  assert.equal(s.filters.searchOffset, 2 * s.filters.rows);
  assert.deepEqual([s.hist.length, s.at], [4, 3]);
  let presses = 0;
  while (await back(s) === 'stayed') {
    presses++;
    assert.ok(presses < 10, 'Back never leaves the search');
    assert.equal(s.hist.length, 4, 'Back added an entry');
  }
  assert.equal(presses, 2);
});

await check('changing the genome set adds an entry, and Back restores the set the link named', async () => {
  const s = await open(MAIZE, {before: loadMaps});
  const active = () => s.store.selectActiveGenomes().join(',');
  assert.equal(active(), '4577');
  s.run('doUpdateGrameneGenomes', {4558: true, 4577: true});       // the genome picker
  await settle(s);
  assert.equal(active(), '4558,4577');
  assert.deepEqual([s.hist.length, s.at], [3, 2]);
  assert.equal(await back(s), 'stayed');
  assert.equal(active(), '4577');
  assert.equal(shape(s.filters), 'AND[publication]');
  assert.deepEqual([s.hist.length, s.at], [3, 1]);
  assert.equal(await forward(s), 'stayed');
  assert.equal(active(), '4558,4577');
  assert.equal(await back(s), 'stayed');
  assert.equal(await back(s), 'left');
});

// ── in the gaps ───────────────────────────────────────────────────────────────
// The link for a finished search is written from an idle callback, and a search
// read from the address bar replaces that address's history entry instead of
// adding one. These checks put something between a step and the next.

const WRITE = {actionCreator: 'doWriteGrameneFiltersLink'};
const searchIsOut = s => idleUntil(() => s.requests.length === 1, 'the search is out');
// The search has come back and its link is waiting for an idle moment.
const writeIsWaiting = async s => {
  searchIsOut(s);
  await answer(s);
  assert.equal(s.filters.status, 'finished');
  assert.deepEqual(s.store.nextReaction, WRITE);
};

await check('a filter change made while a link write is waiting is still searched', async () => {
  const s = await open(BANNER, {before: loadMaps});
  const first = shape(s.filters);
  s.run('doNegateGrameneFilter', s.filters.children[0]);
  await writeIsWaiting(s);
  s.run('doExpandGrameneFilter', s.filters.children[0], 'orthologs');   // lands first
  const searches = s.searches;
  assert.equal(idle(), 1);                                              // now the write gets its turn
  assert.equal(s.filters.status, 'search', 'the waiting write marked the new change as done');
  // ...and it wrote nothing: a link is written when the search it names is in
  assert.deepEqual([s.hist.length, s.at], [2, 1], 'a link was written for a search that had not finished');
  await settle(s);
  assert.equal(s.searches, searches + 1);
  assertAtRest(s, 'after both changes');
  // one entry for what stayed on screen, and Back goes to the search before it
  assert.deepEqual([s.hist.length, s.at], [3, 2]);
  assert.equal(await back(s), 'stayed');
  assert.equal(shape(s.filters), first);
});

await check('a change made before the first link is written still gets its own entry', async () => {
  const s = makeStore(BANNER);
  loadMaps(s);
  idleUntil(() => s.filters.status === 'search', 'the link has been read');
  s.run('doNegateGrameneFilter', s.filters.children[0]);       // before its search has come back
  await settle(s);
  assert.deepEqual([s.hist.length, s.at], [3, 2]);
  assert.equal(await back(s), 'stayed');
  assert.equal(shape(s.filters), 'AND[NB-ARC]');
  assert.deepEqual([s.hist.length, s.at], [3, 1]);
  assert.equal(await back(s), 'left');
});

// Three searches one after another, each with its own history entry.
async function threeSearches() {
  const s = await open(SB + '/genes?idList=G1');
  add(s, 'B');
  await settle(s);
  add(s, 'C');
  await settle(s);
  assert.equal(shape(s.filters), 'AND[G1, B, C]');
  assert.deepEqual([s.hist.length, s.at], [4, 3]);
  return s;
}

// A second Back or Forward that arrives before the page has caught up with the
// first is not acted on (so it was in 2.48): the page goes on to show the search
// it had begun on. What must not happen is that search being written over the
// entry the browser has meanwhile moved to.
const SECOND_PRESS = {
  'before the first has been read': () => {},
  "while the first one's search is out": searchIsOut,
  'while the link for the first is waiting to be written': writeIsWaiting
};
for (const [when, wait] of Object.entries(SECOND_PRESS)) {
  await check(`Back pressed twice, the second time ${when}: no history entry is overwritten`, async () => {
    const s = await threeSearches();
    const entries = s.hist;
    assert.equal(press(-1), 'stayed');
    await wait(s);
    assert.equal(press(-1), 'stayed');
    await settle(s);
    assert.equal(shape(s.filters), 'AND[G1, B]');
    assert.deepEqual(s.hist, entries.slice(0, 3), 'the entry Back landed on no longer holds its own search');
    assert.equal(s.at, 2);
    assertAtRest(s, 'after two Backs');
    assert.equal(await back(s), 'stayed');
    assert.equal(shape(s.filters), 'AND[G1]');
    assert.equal(await back(s), 'left');
  });

  await check(`Forward pressed twice, the second time ${when}: no history entry is overwritten`, async () => {
    const s = await threeSearches();
    await back(s);
    await back(s);
    const entries = s.hist;
    assert.deepEqual([entries.length, s.at], [4, 1]);
    assert.equal(press(1), 'stayed');
    await wait(s);
    assert.equal(press(1), 'stayed');
    await settle(s);
    assert.equal(shape(s.filters), 'AND[G1, B]');
    assert.deepEqual(s.hist, entries.concat(entries[2]), 'an entry was overwritten');
    assert.equal(s.at, 4);
    assertAtRest(s, 'after two Forwards');
  });

  await check(`Back and then Forward, the Forward ${when}: no history entry is overwritten`, async () => {
    const s = await threeSearches();
    const entries = s.hist;
    assert.equal(press(-1), 'stayed');
    await wait(s);
    assert.equal(press(1), 'stayed');
    await settle(s);
    assert.equal(shape(s.filters), 'AND[G1, B]');
    assert.deepEqual(s.hist, entries.concat(entries[2]), 'an entry was overwritten');
    assert.equal(s.at, 4);
    assertAtRest(s, 'after Back and Forward');
  });
}

await check('Back, unhurried, walks the searches one at a time and adds nothing', async () => {
  const s = await threeSearches();
  const entries = s.hist;
  for (const expected of ['AND[G1, B]', 'AND[G1]']) {
    assert.equal(await back(s), 'stayed');
    assert.equal(shape(s.filters), expected);
    assert.deepEqual(s.hist, entries);
    assertAtRest(s, `back at ${expected}`);
  }
  assert.equal(await forward(s), 'stayed');
  assert.equal(shape(s.filters), 'AND[G1, B]');
  assert.deepEqual(s.hist, entries);
  assert.equal(await back(s), 'stayed');
  assert.equal(await back(s), 'left');
});

await check('Back to plain /genes, when its own search never got a link, searches everything again', async () => {
  const s = makeStore(SB + '/genes');
  searchIsOut(s);                                      // /genes with no search in it means all genes
  add(s, 'A');                                         // the visitor picks a suggestion straight away
  await settle(s);
  assert.equal(shape(s.filters), 'AND[A]');
  assert.deepEqual(s.hist.slice(0, 2), [ELSEWHERE, SB + '/genes']);
  assert.deepEqual([s.hist.length, s.at], [3, 2]);
  const searches = s.searches;
  assert.equal(await back(s), 'stayed');
  assert.equal(shape(s.filters), 'AND[]');
  assert.equal(s.searches, searches + 1, 'the results of the search before stayed on screen');
  assertAtRest(s, 'back on /genes');
  assert.deepEqual([s.hist.length, s.at], [3, 1]);
  assert.equal(await forward(s), 'stayed');
  assert.equal(shape(s.filters), 'AND[A]');
  assertAtRest(s, 'forward again');
});

await check('Back from a shared view to plain /genes, and Forward again', async () => {
  const s = await open(SB + '/genes?view=abc');
  assert.equal(s.filters.status, 'init');
  // What the shared-view restore does (bundles/viewSnapshot.js, utils/bootView.js):
  // the saved search replaces the tree, and ?view= is taken out of the address
  // behind the store's back.
  s.dispatch({type: 'BATCH_ACTIONS', actions: [
    {type: 'GRAMENE_SEARCH_CLEARED'},
    {type: 'GRAMENE_FILTERS_REPLACED', payload: {operation: 'AND', negate: false, leftIdx: 0, rightIdx: 3, children: [
      Object.assign(leaf('V'), {leftIdx: 1, rightIdx: 2, negate: false})]}}
  ]});
  window.history.replaceState({}, '', SB + '/genes');
  await settle(s);
  assert.equal(shape(s.filters), 'AND[V]');
  assertAtRest(s, 'with the view restored');
  assert.deepEqual(s.hist.slice(0, 2), [ELSEWHERE, SB + '/genes']);
  assert.deepEqual([s.hist.length, s.at], [3, 2]);
  assert.equal(await back(s), 'stayed');
  assert.equal(shape(s.filters), 'AND[]');
  assertAtRest(s, 'back on /genes');
  assert.equal(await forward(s), 'stayed');
  assert.equal(shape(s.filters), 'AND[V]');
  assertAtRest(s, 'forward again');
  add(s, 'W');
  await settle(s);
  assert.equal(shape(s.filters), 'AND[V, W]');
});

await check('Back to an address of the app that has no search in it empties the tree, every time', async () => {
  const s = makeStore('https://www.gramene.org/');
  for (const name of ['Z', 'C']) {
    add(s, name);
    await settle(s);
    assert.equal(s.query(), `*:* AND ((f:${name}))`);
    assert.deepEqual([s.hist.length, s.at], [3, 2]);
    assert.equal(await back(s), 'stayed');
    assert.equal(s.filters.status, 'init');
    assert.deepEqual([s.filters.children.length, s.filters.rightIdx], [0, 1], 'a filter from before came back');
    assert.equal(s.query(), '*:*');
  }
});

await check('an address changed behind the store (a router link) is not written over', async () => {
  const s = makeStore('https://www.gramene.org/?idList=G1');
  searchIsOut(s);
  window.history.pushState({}, '', '/news');           // React Router: the store is not told
  const entries = s.hist;
  await settle(s);
  assert.deepEqual(s.hist.slice(0, 3), entries, 'the page the router went to lost its entry');
  // The search was asked for on the page the router left, so no link is written.
  assert.deepEqual([s.hist.length, s.at], [3, 2]);
  assert.equal(s.filters.status, 'ready');
  assert.equal(s.requests.length, 0);
});

const MAIN = 'https://www.gramene.org';

await check("gramene main: a search made on Home, reached by a navbar link from another page, is written on Home, and Back from a second search shows the first there", async () => {
  for (const page of ['/post/gramene-release-70', '/guides', '/tour']) {
    const opened = MAIN + page;
    const s = await open(opened, {before: loadMaps});
    assert.equal(s.searches, 0, page);
    routerLink('/');                                     // the navbar's Home link
    add(s, 'A');
    await settle(s);
    assert.equal(new URL(s.url).pathname, '/', `${page}: the search was written on ${new URL(s.url).pathname}`);
    assert.deepEqual(s.hist.slice(0, 3), [ELSEWHERE, opened, MAIN + '/'], page);
    assert.deepEqual([s.hist.length, s.at], [4, 3], page);
    assertAtRest(s, `${page}: after the first search`);
    assert.ok(!written(s).filters.includes('searchPath'), `${page}: the page was written into the link`);
    const first = s.url;
    add(s, 'B');
    await settle(s);
    assert.equal(new URL(s.url).pathname, '/', `${page}: the second search was written on ${new URL(s.url).pathname}`);
    assert.deepEqual([s.hist.length, s.at], [5, 4], page);
    assert.equal(await back(s), 'stayed', page);
    assert.equal(s.url, first, `${page}: Back from the second search went to ${s.url}`);
    assert.equal(shape(s.filters), 'AND[A]', page);
    assertAtRest(s, `${page}: after Back`);
    // A reload of that address, or someone it was sent to, gets Home with the search.
    const again = await open(first, {before: loadMaps});
    assert.equal(new URL(again.url).pathname, '/', page);
    assert.equal(shape(again.filters), 'AND[A]', page);
    assertAtRest(again, `${page}: the address opened again`);
  }
});

await check('gramene main: a navbar link followed during the first search from a link keeps its own address, and one Back comes back to the search', async () => {
  for (const href of [MAIN + '/?idList=G1', MAIN + '/?fq_field=capabilities&fq_value=pubs&category=Curated&name=publication']) {
    const s = await open(href, {before: loadMaps, duringFirstSearch: () => routerLink('/news')});
    assert.deepEqual(s.hist, [ELSEWHERE, href, MAIN + '/news'], `${href}: the search wrote an address after the router link`);
    assert.equal(s.at, 2, href);
    assert.equal(s.filters.status, 'ready', href);
    const searched = shape(s.filters);
    assert.equal(await back(s), 'stayed', href);
    assert.equal(new URL(s.url).pathname, '/', `${href}: Back went to ${s.url}`);
    assert.equal(shape(s.filters), searched, href);
    assertAtRest(s, `${href}: after Back`);
    assert.deepEqual([s.hist.length, s.at], [3, 1], `${href}: Back added an entry`);
    assert.equal(await forward(s), 'stayed', href);
    assert.equal(s.url, MAIN + '/news', href);
    assert.equal(await back(s), 'stayed', href);
    assertAtRest(s, `${href}: after Forward and Back`);
    assert.equal(await back(s), 'left', href);
  }
});

// ── answers out of order ──────────────────────────────────────────────────────

// A filter is changed and changed back before the first change's search has
// answered: two searches are out, and a check decides which answers first. (On
// the sites the negated search is the slow one: it matches millions of genes.)
async function twoSearchesOut() {
  const s = await open(BANNER, {before: loadMaps});
  s.run('doNegateGrameneFilter', s.filters.children[0]);
  idleUntil(() => s.requests.length === 1, 'the first search is out');
  s.run('doNegateGrameneFilter', s.filters.children[0]);
  idleUntil(() => s.requests.length === 2, 'the second search is out');
  const [earlier, later] = s.requests.splice(0);
  assert.notEqual(earlier.query, later.query);
  assert.equal(later.query, s.query());
  return {s, earlier, later};
}
const results = s => s.store.selectGrameneSearch();

await check('a slow answer to an earlier search does not replace the results of a later one', async () => {
  const {s, earlier, later} = await twoSearchesOut();
  later.resolve({query: later.query});
  await tick();
  await settle(s);
  assertAtRest(s, 'after the later answer');
  assert.deepEqual(results(s), {query: later.query});
  const types = s.types.length;
  const hist = s.hist.slice();
  earlier.resolve({query: earlier.query});
  await tick();
  await settle(s);
  assert.deepEqual(results(s), {query: s.query()}, 'the results are for filters that are no longer set');
  assert.equal(s.types.length, types, 'the late answer reached the store');
  assert.deepEqual(s.hist, hist);
  assertAtRest(s, 'after the late answer');
});

await check('an earlier answer that arrives first is not shown either, and no link is written on it', async () => {
  const {s, earlier, later} = await twoSearchesOut();
  const hist = s.hist.slice();
  earlier.resolve({query: earlier.query});
  await tick();
  assert.equal(results(s), null, 'results for the earlier filters were put on screen');
  assert.equal(s.filters.status, 'loading');
  assert.equal(idle(), 0, 'something was started by the earlier answer');
  assert.deepEqual(s.hist, hist);
  later.resolve({query: later.query});
  await tick();
  await settle(s);
  assert.deepEqual(results(s), {query: s.query()});
  assertAtRest(s, 'after both answers');
});

// The gap before a change's own search starts. redux-bundler runs one reaction
// at a time, each from its own idle callback, so for a moment after a change the
// earlier search is still the newest one out, and its answer can arrive then.
async function changedBeforeItsSearch(extra) {
  const s = await open(BANNER, {before: loadMaps, extra});
  s.run('doNegateGrameneFilter', s.filters.children[0]);
  idleUntil(() => s.requests.length === 1, 'the first search is out');
  const earlier = s.requests.shift();
  if (extra) {
    s.dispatch({type: 'OTHER_WANTED'});
    assert.deepEqual(s.store.nextReaction, {actionCreator: 'doOther'});
  }
  s.run('doNegateGrameneFilter', s.filters.children[0]);
  assert.equal(s.filters.status, 'search');
  assert.equal(s.requests.length, 0, "the change's own search has started already");
  assert.notEqual(earlier.query, s.query());
  return {s, earlier};
}
// A bundle whose reaction is waiting for its idle callback when the change is
// made, as the Refine section's facet counts can be after a filter change.
const otherReaction = () => ({
  name: 'other',
  reducer: (state = {want: 0, done: 0}, {type}) =>
    type === 'OTHER_WANTED' ? {...state, want: state.want + 1}
      : type === 'OTHER_DONE' ? {...state, done: state.done + 1} : state,
  doOther: () => ({type: 'OTHER_DONE'}),
  reactOther: state => (state.other.want > state.other.done ? {actionCreator: 'doOther'} : undefined)
});

await check("an answer that arrives after a change, before that change's search has started, is not shown", async () => {
  const {s, earlier} = await changedBeforeItsSearch();
  const hist = s.hist.slice();
  const types = s.types.length;
  earlier.resolve({query: earlier.query});
  await tick();
  assert.equal(results(s), null, 'results for the earlier filters were put on screen');
  assert.equal(s.types.length, types, 'the answer reached the store');
  assert.equal(s.filters.status, 'search');
  assert.deepEqual(s.hist, hist);
  await settle(s);
  assert.deepEqual(results(s), {query: s.query()});
  assertAtRest(s, "after the change's own search");
});

await check("the same while another bundle's reaction holds the one slot: the change is still searched", async () => {
  const {s, earlier} = await changedBeforeItsSearch([otherReaction()]);
  earlier.resolve({query: earlier.query});
  await tick();
  await settle(s);
  assert.deepEqual(results(s), {query: s.query()}, 'the results are for filters that are no longer set');
  assert.equal(s.store.getState().other.done, 1);
  assertAtRest(s, "after the change's own search");
});

await check("a search that fails in that gap is dropped too; the change's own search runs", async () => {
  const {s, earlier} = await changedBeforeItsSearch([otherReaction()]);
  const types = s.types.length;
  earlier.reject(new Error('timed out'));
  await tick();
  assert.equal(s.types.length, types, 'the failure reached the store');
  await settle(s);
  assert.deepEqual(results(s), {query: s.query()});
  assertAtRest(s, "after the change's own search");
});

await check('whether an answer is still wanted is asked when it arrives', async () => {
  let wanted = false;
  const wrapped = latestOnly(({answer}) => answer, () => wanted);
  const open1 = {};
  const first = new Promise(resolve => { open1.resolve = resolve; });
  let got = null;
  wrapped({store: {}, answer: first}).then(v => { got = v; });
  wanted = true;                                   // not wanted at the start, wanted at the answer
  open1.resolve('taken');
  await tick();
  assert.equal(got, 'taken');
  const open2 = {};
  const second = new Promise(resolve => { open2.resolve = resolve; });
  got = null;
  wrapped({store: {}, answer: second}).then(v => { got = v; });
  wanted = false;                                  // wanted at the start, not at the answer
  open2.resolve('dropped');
  await tick();
  assert.equal(got, null);
});

await check('an earlier search that fails late is dropped as well; the newest one still reports its failure', async () => {
  const {s, earlier, later} = await twoSearchesOut();
  later.resolve({query: later.query});
  await tick();
  await settle(s);
  const types = s.types.length;
  earlier.reject(new Error('timed out'));
  await tick();
  await settle(s);
  assert.equal(s.types.length, types, 'the late failure reached the store');
  assert.deepEqual(results(s), {query: s.query()});
  assertAtRest(s, 'after the late failure');
  s.run('doNegateGrameneFilter', s.filters.children[0]);
  idleUntil(() => s.requests.length === 1, 'the next search is out');
  s.requests.shift().reject(new Error('down'));
  await tick();
  assert.equal(s.types[s.types.length - 1], 'GRAMENE_SEARCH_FETCH_FAILED');
});

await check('one search at a time is answered as before', async () => {
  const s = await open(BANNER, {before: loadMaps});
  for (let i = 0; i < 3; i++) {
    s.run('doNegateGrameneFilter', s.filters.children[0]);
    await settle(s);
    assert.deepEqual(results(s), {query: s.query()});
    assertAtRest(s, `change ${i + 1}`);
  }
});

// What the request asks for. Pinned here because the checks above take the
// results on screen to be for the request that was answered last.
const withUrl = request => ({query: request.query, url: request.url});

await check('the request asks for the filters and the page on screen', async () => {
  const s = await open(BANNER, {before: loadMaps});
  const rows = s.store.selectGrameneSearchRows();
  assert.ok(rows > 0);
  s.run('doNegateGrameneFilter', s.filters.children[0]);
  idleUntil(() => s.requests.length === 1, 'the search is out');
  const first = s.requests[0].url;
  assert.ok(first.startsWith(`${API}/search?q=${s.query()}&`), `it asked for ${first}`);
  assert.match(first, new RegExp(`&rows=${rows}&start=0(&|$)`));
  await settle(s);
  s.run('doRequestResultsPage', 2);
  idleUntil(() => s.requests.length === 1, 'the third page is asked for');
  const third = s.requests[0].url;
  assert.ok(third.startsWith(`${API}/search?q=${s.query()}&`), `it asked for ${third}`);
  assert.match(third, new RegExp(`&rows=${rows}&start=${2 * rows}(&|$)`));
  await settle(s);
  assertAtRest(s, 'on the third page');
});

await check('a genome subset goes with the request, and is dropped again for every genome', async () => {
  const s = await open(BANNER, {before: loadMaps});
  s.run('doUpdateGrameneGenomes', {3702: true, 4577: true});
  idleUntil(() => s.requests.length === 1, 'the search for two genomes is out');
  assert.match(s.requests[0].url, /&fq=taxon_id:\(3702 OR 4577\)$/);
  await settle(s);
  assertAtRest(s, 'with two genomes');
  s.run('doUpdateGrameneGenomes', Object.fromEntries(Object.keys(MAPS).map(taxon => [taxon, true])));
  idleUntil(() => s.requests.length === 1, 'the search for every genome is out');
  assert.ok(!s.requests[0].url.includes('&fq='), `it asked for ${s.requests[0].url}`);
  await settle(s);
  assertAtRest(s, 'with every genome');
});

for (const first of ['the page asked for first', 'the page asked for last']) {
  await check(`two pages asked for one after the other show the last, whichever answers first (${first})`, async () => {
    const s = await open(BANNER, {before: loadMaps});
    s.run('doRequestResultsPage', 1);
    idleUntil(() => s.requests.length === 1, 'the second page is out');
    s.run('doRequestResultsPage', 2);
    idleUntil(() => s.requests.length === 2, 'the third page is out');
    const [second, third] = s.requests.splice(0);
    const order = first === 'the page asked for first' ? [second, third] : [third, second];
    for (const request of order) {
      request.resolve(withUrl(request));
      await tick();
    }
    await settle(s);
    assert.equal(results(s).url, third.url, 'the second page is on screen');
    assert.equal(results(s).url, wantedUrl(s));
    assertAtRest(s, 'on the third page');
  });
}

await check('two pages each keep their own count of searches', async () => {
  const a = makeStore(BANNER);
  const wrapped = latestOnly(({answer}) => answer);
  const one = {store: a.store, answer: Promise.resolve('one')};
  const other = {store: {}, answer: Promise.resolve('other')};        // another page's store
  const got = [];
  wrapped(one).then(v => got.push(v));
  wrapped(other).then(v => got.push(v));
  await tick();
  assert.deepEqual(got.sort(), ['one', 'other']);
});

// ── random sequences ──────────────────────────────────────────────────────────

// mulberry32: the same numbers on every run.
function rng(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// One action picked at random: any of the panel's, a page of results, replacing
// or clearing the filters, Back or Forward. Returns which it was.
function randomAction(s, random, names, pages = [1]) {
  const pick = list => list[Math.floor(random() * list.length)];
  const node = pick(all(s));
  const other = pick(all(s));
  const what = pick(['add', 'add', 'interval', 'negate', 'operation', 'expand', 'unexpand', 'edit', 'delete', 'delete',
    'menu', 'mark-move', 'mark-copy', 'mark-move', 'mark-copy', 'unmark', 'select', 'select', 'select', 'page', 'replace', 'clear',
    'back', 'forward']);
  switch (what) {
    case 'add': add(s, `F${names.serial++}`); break;
    case 'interval': s.run('doAddGrameneInterval', {map: 'm', mapLabel: 'M', region: '1', start: names.serial, end: ++names.serial}); break;
    case 'negate': s.run('doNegateGrameneFilter', node); break;
    case 'operation': s.run('doChangeGrameneFilterOperation', node, pick(['AND', 'OR', undefined])); break;
    case 'expand': s.run('doExpandGrameneFilter', node, pick(['orthologs', 'paralogs', 'neighborhood'])); break;
    case 'unexpand': s.run('doRemoveGrameneExpansion', node); break;
    case 'edit': s.run('doEditGrameneFilter', node, `E${names.serial++}`, undefined); break;
    case 'delete': s.run('doDeleteGrameneFilter', node); break;
    case 'menu': s.run('doToggleGrameneFilterMenu', node); break;
    case 'mark-move': s.run('doMarkGrameneFilterTargets', node, 'move'); break;
    case 'mark-copy': s.run('doMarkGrameneFilterTargets', node, 'copy'); break;
    case 'unmark': s.run('doUnmarkGrameneFilterTargets'); break;
    case 'select': s.run('doMoveOrCopyGrameneFilter', other); break;
    case 'page': s.run('doRequestResultsPage', pages.length > 1 ? pick(pages) : pages[0]); break;
    case 'replace': if (random() < 0.2) s.run('doReplaceGrameneFilters', JSON.parse(JSON.stringify(s.filters))); break;
    case 'clear': if (random() < 0.1) s.run('doClearGrameneFilters'); break;
    case 'back': if (s.at > 1) press(-1); break;
    case 'forward': if (s.at + 1 < s.hist.length) press(1); break;
  }
  return what;
}

await check('random sequences of every action, Back and Forward among them, keep the tree sound', async () => {
  const random = rng(20261204);
  const names = {serial: 0};
  let steps = 0;
  for (let round = 0; round < 400; round++) {
    const s = makeStore();
    for (let i = 0; i < 3; i++) add(s, `F${names.serial++}`);
    for (let step = 0; step < 40; step++) {
      const seen = s.types.length;
      const what = randomAction(s, random, names);
      steps++;
      const where = `round ${round}, step ${step} (${what})`;
      assertSound(s, where);
      // whatever cleared the results must leave a search to run
      if (s.types.slice(seen).includes('GRAMENE_SEARCH_CLEARED')) {
        assert.equal(s.filters.status, 'search', `${where}: results cleared and no search follows`);
      }
      await settle(s);
      assertSound(s, `${where}, at rest`);
      // at rest there is a search with its link in the address bar, or (back on
      // the address the round began at) no search at all
      if (s.filters.status === 'ready') assertAtRest(s, where);
      else {
        // 'init' is the page before any search. That is the address the round
        // began at, and also any entry an unfiltered search left as a bare
        // address: coming back to one starts no search here (a host on /genes,
        // or one that keeps its landing page up, starts it).
        assert.equal(s.filters.status, 'init', `${where}: not at rest`);
        assert.equal(s.filters.rightIdx, 1, `${where}: filters are left on a page with no search`);
        assert.equal(written(s).filters, undefined, `${where}: no search, but the address bar names one`);
      }
    }
  }
  assert.ok(steps === 16000);
});

// The same actions, but time passes between them as it does on a site: a few
// idle callbacks run, and a few of the searches that are out are answered, in
// any order. Most answers are results; some are failures, and some never come.
// Whenever an answer is about to be put on screen, it has to be the answer to
// what the search would ask for now. (Genome changes are left out: one made
// while a search is out is not searched again, which is older than this check.)
await check('random sequences with answers late, out of order, failing or never: only answers for what is on screen are shown', async () => {
  const random = rng(4111);
  const names = {serial: 0};
  const stale = [];
  const counts = {answered: 0, failed: 0, never: 0, shown: 0, dropped: 0, failuresDropped: 0, mostOut: 0};
  for (let round = 0; round < 300; round++) {
    const s = makeStore();
    s.onAnswer = payload => {
      counts.shown++;
      try {
        const wanted = wantedUrl(s);
        if (!payload || payload.url !== wanted) stale.push(`round ${round}: ${payload && payload.url} for ${wanted}`);
      } catch (e) {
        stale.push(`round ${round}: ${e && e.message}`);
      }
    };
    for (let i = 0; i < 3; i++) add(s, `F${names.serial++}`);
    for (let step = 0; step < 30; step++) {
      const what = randomAction(s, random, names, [0, 1, 2, 3]);
      const where = `round ${round}, step ${step} (${what})`;
      assertSound(s, where);
      for (let i = Math.floor(random() * 3); i > 0; i--) idle();
      counts.mostOut = Math.max(counts.mostOut, s.requests.length);
      while (s.requests.length && random() < 0.6) {
        const [request] = s.requests.splice(Math.floor(random() * s.requests.length), 1);
        const how = random();
        const before = s.types.length;
        if (how < 0.75) {
          counts.answered++;
          request.resolve(withUrl(request));
          await tick();
          if (!s.types.slice(before).includes('GRAMENE_SEARCH_FETCH_FINISHED')) counts.dropped++;
        } else if (how < 0.9) {
          counts.failed++;
          request.reject(new Error('down'));
          await tick();
          if (!s.types.slice(before).includes('GRAMENE_SEARCH_FETCH_FAILED')) counts.failuresDropped++;
        } else {
          counts.never++;
        }
      }
      assertSound(s, `${where}, after the answers`);
    }
    // One more change, then everything runs to the end with every request
    // answered in turn: the results on screen are for what is on screen.
    add(s, `F${names.serial++}`);
    await settle(s, withUrl);
    assertAtRest(s, `round ${round}, at the end`);
    assert.equal(results(s).url, wantedUrl(s), `round ${round}: the results at rest are for something else`);
  }
  assert.deepEqual(stale, [], `${stale.length} answers were put on screen for something no longer there`);
  // The rounds did what they are for.
  assert.ok(counts.mostOut >= 3, `at most ${counts.mostOut} searches were out at once`);
  assert.ok(counts.dropped >= 100 && counts.failuresDropped >= 20 && counts.never >= 100,
    `too few late answers: ${JSON.stringify(counts)}`);
});

// ── the home view ─────────────────────────────────────────────────────────────
const viewsBundle = (await import('../src/bundles/views.js')).default;
const homeStore = homeView => makeStore('https://example.org/', [viewsBundle, {
  name: 'siteConfiguration',
  selectConfiguration: () => ({homeView, firebaseConfig: {}})
}]);
const viewsOn = s => [...s.store.selectGrameneViewsOn()].sort().join(' ');
const viewIds = s => s.store.selectGrameneViews().options.map(v => v.id);

await check('a host with a home view has it in place of the help view, and other hosts never see it', async () => {
  const withHome = homeStore(true);
  assert.ok(viewIds(withHome).includes('home') && !viewIds(withHome).includes('help'));
  assert.equal(viewsOn(withHome), 'home');
  const without = homeStore(false);
  assert.ok(viewIds(without).includes('help') && !viewIds(without).includes('home'));
  assert.equal(viewsOn(without), 'help');
});

await check('the home view gives way to another view, to a filter change, and is back alone when the last filter goes', async () => {
  const s = homeStore(true);
  // another view switched on
  s.run('doToggleGrameneView', 'userLists');
  assert.equal(viewsOn(s), 'userLists');
  // the host shows one of its pages: the home view alone, the other hidden
  s.run('doShowGrameneHomeView');
  assert.equal(viewsOn(s), 'home');
  // switching the hidden view takes the home view away and leaves that view on
  s.run('doToggleGrameneView', 'userLists');
  assert.equal(viewsOn(s), 'userLists');
  // a filter while the home view is asked for
  s.run('doShowGrameneHomeView');
  add(s, 'A');
  await settle(s);
  assert.ok(!viewsOn(s).split(' ').includes('home'), `home is still on: ${viewsOn(s)}`);
  assert.equal(s.store.selectRawGrameneViews().hadFilters, true);
  // the last filter goes: home alone, the gene-list view off again
  s.run('doDeleteGrameneFilter', named(s, 'A'));
  await settle(s);
  assert.equal(viewsOn(s), 'home');
  assert.equal(s.store.selectRawGrameneViews().hadFilters, false);
});

if (failures.length) {
  console.error(`\n${failures.length} of ${count} checks failed`);
  process.exit(1);
}
console.log(`${count} checks passed`);
