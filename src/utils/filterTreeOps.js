// Pure operations on the filter tree. No imports, so the reducer
// (bundles/filters.js), the Filters panel (components/FilterTree.js) and the
// Node check script (scripts/check-filters.mjs) share one definition of what a
// node is and of what a valid move is.
//
// The tree is a nested set: every node has leftIdx/rightIdx, a group also has
// `children`, and the root is the group at leftIdx 0. Unless a function says it
// returns a copy, it changes the tree it is given, as the reducer always has
// (it copies the root and mutates below it).

const own = (node, key) => Object.prototype.hasOwnProperty.call(node, key);

/** A group is any node with a `children` key: the test the query builder uses. */
export const isGroup = node => !!node && own(node, 'children');

const kidsOf = node => (isGroup(node) && Array.isArray(node.children)) ? node.children : [];

/** Pre-order walk, calling fn(node, parent). */
export function eachNode(node, fn, parent = null) {
  fn(node, parent);
  kidsOf(node).slice().forEach(child => eachNode(child, fn, node));
}

export function findNode(root, leftIdx) {
  if (!root || typeof leftIdx !== 'number') return null;
  let hit = null;
  eachNode(root, node => { if (!hit && node.leftIdx === leftIdx) hit = node; });
  return hit;
}

/** The group holding the node with this leftIdx; null for the root or no match. */
export function findParent(root, leftIdx) {
  if (!root || typeof leftIdx !== 'number') return null;
  let hit = null;
  let seen = false;
  eachNode(root, (node, parent) => {
    if (!seen && node.leftIdx === leftIdx) { hit = parent; seen = true; }
  });
  return hit;
}

/** Renumber the subtree from idx; returns the next free index. */
export function reindexTree(node, idx = 0) {
  node.leftIdx = idx++;
  kidsOf(node).forEach(child => { idx = reindexTree(child, idx); });
  node.rightIdx = idx++;
  return idx;
}

/** Flag every node inside `source` (or, inverted, every node outside it). */
export function markSubtree(node, source, invert) {
  node.marked = (node.leftIdx >= source.leftIdx && node.rightIdx <= source.rightIdx);
  if (invert) node.marked = !node.marked;
  kidsOf(node).forEach(child => markSubtree(child, source, invert));
}

const contains = (outer, inner) =>
  inner.leftIdx >= outer.leftIdx && inner.rightIdx <= outer.rightIdx;

export function closeMenus(root) {
  eachNode(root, node => { node.showMenu = false; });
  return root;
}

/**
 * One panel open at a time. An open node closes and nothing else changes;
 * a closed node opens and every other one closes; an unknown index is ignored.
 */
export function toggleMenu(root, leftIdx) {
  const node = findNode(root, leftIdx);
  if (!node) return root;
  if (node.showMenu) {
    node.showMenu = false;
  } else {
    closeMenus(root);
    node.showMenu = true;
  }
  return root;
}

// State of the panel, and the link writer's notes (fromUrl, searchPath), not of
// the search. None of it belongs in a link, a saved view or a copied filter.
// parentIdx and isSource are no longer written; they are listed so that links
// made by older versions are cleaned on the way in.
export const UI_KEYS = [
  'showMenu', 'marked', 'showMarked', 'moveCopyMode', 'moveCopySource', 'fromUrl',
  'searchPath', 'parentIdx', 'isSource'
];

const isNode = value => !!value && typeof value === 'object' && !Array.isArray(value);
// A node's fields that hold a plain value (text, a number, true or false):
// shown on the page, or written into the query.
const PLAIN_KEYS = ['name', 'category', 'warning', 'fq_field', 'fq_value'];

/** A deep copy of the tree without panel state. The original is not touched. */
export function stripUiFlags(node) {
  const out = {};
  Object.keys(node).forEach(key => {
    if (UI_KEYS.indexOf(key) !== -1) return;
    // A key that shadows something every object inherits can only come from a
    // hand-made link. Copied, "__proto__" would become the copy's prototype
    // (and carry showMenu or negate in unseen), and "hasOwnProperty" would
    // break every reader of the node.
    if (key in Object.prototype) return;
    // An object or a list there can only come from a hand-made link, and one
    // stopped the page from drawing or searching.
    if (PLAIN_KEYS.indexOf(key) !== -1 && node[key] !== null && typeof node[key] === 'object') return;
    if (key === 'children') {
      // Anything that is not a node cannot be searched or drawn, so a hand-edited
      // link loses it here instead of breaking the walk further on.
      out.children = Array.isArray(node.children)
        ? node.children.filter(isNode).map(stripUiFlags)
        : [];
    } else {
      out[key] = node[key];
    }
  });
  return out;
}

/** A detached copy of one filter or group, ready to be placed elsewhere. */
export function cloneSubtree(node) {
  return closeMenus(stripUiFlags(node));
}

/**
 * Remove every group that has no filters left, bottom up. A group with no
 * children reaches Solr as "()" and matches nothing, whatever it is combined
 * with. The root stays, but an empty root forgets its NOT, its expansion and
 * its OR: none of them shows while the panel says "No filters defined", and
 * each would silently apply to the next filter added.
 */
export function pruneEmptyGroups(root) {
  const prune = node => {
    if (!isGroup(node)) return;
    if (!Array.isArray(node.children)) node.children = [];
    node.children.forEach(prune);
    node.children = node.children.filter(child => !(isGroup(child) && child.children.length === 0));
  };
  prune(root);
  if (isGroup(root) && root.children.length === 0) {
    root.negate = false;
    root.operation = 'AND';
    delete root.expand;
  }
  return root;
}

/**
 * A clean copy of a tree that came from outside the reducer (a link, a saved
 * view, an example search): no panel state, no empty groups, indices renumbered,
 * and a root that is always a group.
 */
export function normalizeTree(tree) {
  const copy = stripUiFlags(isNode(tree) ? tree : {});
  if (!Array.isArray(copy.children)) copy.children = [];
  pruneEmptyGroups(copy);
  reindexTree(copy, 0);
  return copy;
}

/**
 * The text of the `filters` parameter in a link to this search.
 *
 * `%` and `&` are escaped by hand because the URL API leaves both alone when a
 * query string is assigned: a value such as "50%" then makes the reader's
 * decodeURIComponent throw, and "a&b" ends the parameter early. Everything else
 * the URL API escapes itself.
 */
export function linkText(root) {
  return JSON.stringify(Object.assign(stripUiFlags(root), {status: 'init'}))
    .replace(/%/g, '%25')
    .replace(/&/g, '%26');
}

/**
 * The live node a pending move or copy refers to. The reference holds both
 * indices, so a tree that has been renumbered since no longer matches and the
 * move ends instead of acting on whichever filter now has that number.
 */
export function resolveSource(root, ref) {
  if (!root || !ref) return null;
  const node = findNode(root, ref.leftIdx);
  return (node && node.rightIdx === ref.rightIdx) ? node : null;
}

/**
 * What dropping `source` on `target` would do:
 *   'append'  target is a group, and the source becomes its last member
 *   'wrap'    target is a single filter, and the two become a new group
 *   null      not allowed: the root cannot be moved, nothing can go into
 *             itself, and moving a filter into the group it is already in
 *             would change nothing.
 */
export function dropKind(root, source, target, mode) {
  if (mode !== 'move' && mode !== 'copy') return null;
  if (!root || !source || !target || source === root || source.leftIdx === 0) return null;
  if (contains(source, target)) return null;
  if (!isGroup(target)) return 'wrap';
  if (mode === 'move' && findParent(root, source.leftIdx) === target) return null;
  return 'append';
}

/**
 * The operator for a group made by pairing two filters: the opposite of the
 * group they sit in, since the same operator would leave the search unchanged.
 * The query builder reads anything that is not AND as OR, hence the asymmetry.
 */
export function wrapOperationFor(parent) {
  return (parent && parent.operation === 'AND') ? 'OR' : 'AND';
}

export function hasDropTarget(root, source, mode) {
  let found = false;
  eachNode(root, node => {
    if (!found && dropKind(root, source, node, mode)) found = true;
  });
  return found;
}

/**
 * Move or copy one node onto another. Returns the node as placed, or null
 * (with the tree untouched) when the drop is not allowed.
 */
export function moveOrCopy(root, sourceLeftIdx, targetLeftIdx, mode) {
  const source = findNode(root, sourceLeftIdx);
  const target = findNode(root, targetLeftIdx);
  const kind = dropKind(root, source, target, mode);
  if (!kind) return null;

  let node;
  if (mode === 'copy') {
    node = cloneSubtree(source);
  } else {
    const from = findParent(root, source.leftIdx);
    from.children = from.children.filter(child => child !== source);
    node = source;
  }

  if (kind === 'append') {
    target.children = target.children.concat(node);
  } else {
    // Looked up after the source was detached, so this is the target's parent as
    // it stands now. The new group is a clean node: it takes nothing from the
    // target (no NOT, no expansion), which keeps its own settings inside it.
    const parent = findParent(root, target.leftIdx);
    const group = {
      operation: wrapOperationFor(parent),
      negate: false,
      showMenu: false,
      children: [target, node]
    };
    parent.children = parent.children.map(child => (child === target ? group : child));
  }

  pruneEmptyGroups(root);
  reindexTree(root, 0);
  closeMenus(root);
  return node;
}

/**
 * Delete one node. Returns the nearest ancestor that is still in the tree (the
 * node's group, unless that was left empty and went with it), or null when
 * there is no such node or it is the root.
 */
export function removeNode(root, leftIdx) {
  const node = findNode(root, leftIdx);
  if (!node || node === root) return null;

  const path = [];
  const walk = (current, trail) => {
    if (current === node) { path.push(...trail); return true; }
    return kidsOf(current).some(child => walk(child, trail.concat(current)));
  };
  walk(root, []);

  const parent = path[path.length - 1];
  parent.children = parent.children.filter(child => child !== node);
  pruneEmptyGroups(root);
  reindexTree(root, 0);

  const live = new Set();
  eachNode(root, n => live.add(n));
  for (let i = path.length - 1; i >= 0; i--) {
    if (live.has(path[i])) return path[i];
  }
  return root;
}
