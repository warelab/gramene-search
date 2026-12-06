import React, { useEffect, useRef, useState } from 'react'
import { OverlayTrigger, Popover } from 'react-bootstrap'
import { IoAlertCircle } from 'react-icons/io5'
import { BsPencil, BsSlashCircle, BsArrowsMove, BsFiles, BsTrash, BsThreeDots } from 'react-icons/bs'
import ReactGA from 'react-ga4'
import { EXPANSIONS, expansionType, expansionLabel, safeClassName, editorKindFor } from '../bundles/filters'
import {
  isGroup, resolveSource, dropKind, hasDropTarget, findParent, wrapOperationFor
} from '../utils/filterTreeOps.js'
import FilterEditor from './FilterEditor'

// The Filters panel: the filter tree, one row per filter or group. Clicking a row
// opens a panel under it with a toolbar (Edit, NOT, Move, Copy, Delete) and the
// "Expand search to include" choice. One panel is open at a time.
//
// THE GUIDED TOUR DRIVES THIS PANEL (gramene-search-tour: src/kit.js, src/steps.js,
// src/GeneSearchTour.jsx). It is vendored into the host sites as a tarball, so it
// cannot change in step with this file. Keep all of these true:
//
//   .gramene-filter-text        a filter's label. Its text contains the filter's
//                               name, and a click on it opens or closes the panel.
//   .gramene-filter-menu        exists exactly while a panel is open. The tour
//                               takes the first one in the document, so nothing
//                               else may use the class, and the panel must not
//                               close by itself (no dismissal on outside clicks).
//   .gramene-filter-menu-radio  one row per expansion type, inside the panel. Its
//                               text contains the type's label, it holds an
//                               input[type=radio] whose `checked` mirrors the
//                               state, and a click on the ROW picks the type, or
//                               clears it when it is the selected one. The tour
//                               calls row.click(), so the handler is on the row
//                               and the row is not a <label> (a label would
//                               forward the click to its input and fire twice).
//                               The "none" row has a different class on purpose.
//   .gramene-filter-expansion   present only while the filter has an expansion.
//   node.showMenu               true on the node whose panel is open;
//                               doToggleGrameneFilterMenu(node) closes it.
//   Picking an expansion leaves the panel open.
//
// The controls are plain <button>s with their own classes, never react-bootstrap
// Buttons: SorghumBase's theme restyles .btn with !important (see styles.css).

function logAction(action) {
  ReactGA.event({
    category: 'Search',
    action: action
  })
}

// What the query builder does with a group: anything that is not AND is OR.
const operationOf = node => (node.operation === 'AND' ? 'AND' : 'OR');

const countFilters = node => isGroup(node)
  ? (Array.isArray(node.children) ? node.children : []).reduce((n, child) => n + countFilters(child), 0)
  : 1;

const describe = node => {
  if (!isGroup(node)) return node.name || node.category || String(node.fq_value);
  if (node.category) return node.category;
  const n = countFilters(node);
  return `group of ${n} filter${n === 1 ? '' : 's'}`;
};

const moreSelector = leftIdx => `.gramene-filter-more[data-filter-idx="${leftIdx}"]`;
const MARKED_MORE = '.gramene-filter-marked > .gramene-filter-head .gramene-filter-more';

// The second click of a double-click. The first click often moves what is under
// the pointer (a move starts and every row shifts down, a pick adds a line to
// the row, a delete closes the gap), so the second would land on a control the
// user never aimed at. `detail` counts the clicks the system takes for one
// double-click; it is 0 for the keyboard and for element.click(), which is how
// the guided tour clicks. A slow double-click setting (an accessibility
// adjustment) stretches that to seconds, and a deliberate click on the same
// control a second later would then count as part of a double-click. So a
// repeat also has to come quickly after the click before it, anywhere on the
// page (a first click outside the tree can move the tree too). FilterTree
// times every click and lists the repeats here, before any control sees them.
const REPEAT_GAP = 500;   // ms
const repeatClicks = new WeakSet();
const isRepeatClick = e => repeatClicks.has(e.nativeEvent || e);

// The same hazard for a later click: one that lands where the previous click
// did, on a different control, the pointer not having moved in between. The
// tree keeps track (FilterTree, below); these say what "the same spot" and "a
// control" are.
const SAME_SPOT = 5;      // px
const LATE_CLICK = 1000;  // ms: after this a click on a row's header counts at the same spot
// Keys that only change another key or a click (Shift-click, Cmd-click). On
// their own they scroll nothing and move nothing under the pointer.
const MODIFIER_KEYS = ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'OS', 'Super', 'Hyper',
  'Fn', 'FnLock', 'CapsLock', 'NumLock', 'ScrollLock', 'Symbol', 'SymbolLock'];
const sameSpot = (a, e) => Math.abs(a.x - e.clientX) <= SAME_SPOT && Math.abs(a.y - e.clientY) <= SAME_SPOT;
// A row's ⋯ has no handler of its own (its click is the header's), so here it
// is the header too.
const CONTROLS = 'button:not(.gramene-filter-more), .gramene-filter-menu-radio, .gramene-filter-expand-none, .gramene-filter-head';
const controlAt = el => (el && typeof el.closest === 'function' ? el.closest(CONTROLS) : null);

const ToolButton = ({icon, label, title, onClick, pressed, disabled, danger, negation}) => {
  let classes = 'gramene-filter-tool';
  if (danger) classes += ' gramene-filter-tool-danger';
  if (negation) classes += ' gramene-filter-tool-not';
  if (pressed) classes += ' gramene-filter-tool-on';
  return (
    // aria-disabled rather than disabled, so that the button can still be reached
    // and its title can say why it does nothing.
    <button type="button" className={classes} title={title} aria-label={title}
            aria-pressed={pressed === undefined ? undefined : !!pressed}
            aria-disabled={disabled ? true : undefined}
            onClick={e => { e.stopPropagation(); if (!disabled && !isRepeatClick(e)) onClick(); }}>
      <span className="gramene-filter-tool-icon" aria-hidden="true">{icon}</span>
      <span className="gramene-filter-tool-label">{label}</span>
    </button>
  );
};

// A node carries at most one expansion, so the types are radios, with "none" as
// the way to see that nothing is selected. Any node can carry one, leaf or group:
// on a group it means "expand whatever this group matches".
const ExpandChooser = ({node, actions}) => {
  const expType = expansionType(node);
  const name = `gramene-expand-${node.leftIdx}`;
  const noop = () => {};
  return (
    <div className="gramene-filter-expand" role="radiogroup" aria-label="Expand search to include">
      <div className="gramene-filter-menu-label">Expand search to include</div>
      <div className="gramene-filter-expand-none"
           onClick={e => {
             e.stopPropagation();
             if (isRepeatClick(e)) return;
             if (expType) { logAction(`Remove expansion`); actions.removeExpansion(node); }
           }}>
        <input type="radio" checked={!expType} onChange={noop} name={name} aria-label="none"/>
        <span>none</span>
      </div>
      {Object.keys(EXPANSIONS).map(type => {
        const checked = expType === type;
        return (
          <div key={type} className="gramene-filter-menu-radio"
               onClick={e => {
                 e.stopPropagation();
                 if (isRepeatClick(e)) return;
                 // Re-picking the active type clears it. The guided tour relies
                 // on that to undo an expansion.
                 if (checked) { logAction(`Remove expansion`); actions.removeExpansion(node); }
                 else { logAction(`Expand by ${type}`); actions.expand(node, type); }
               }}>
            <input type="radio" checked={checked} onChange={noop} name={name}
                   aria-label={EXPANSIONS[type].label}/>
            <span>{EXPANSIONS[type].label}</span>
          </div>
        );
      })}
    </div>
  );
};

// Mounted only while its node's panel is open, so `editing` starts again each
// time. The editor is keyed by the node's index and value as well: a form must
// never outlive the filter it was opened for.
const FilterPanel = ({node, root, actions, ui, id}) => {
  const [editing, setEditing] = useState(false);
  const group = isGroup(node);
  const isRoot = node.leftIdx === 0;
  const what = group ? 'group' : 'filter';
  const canEdit = !!editorKindFor(node);
  const canMove = !isRoot && hasDropTarget(root, node, 'move');
  const canCopy = !isRoot && hasDropTarget(root, node, 'copy');
  const focusMore = () => ui.focusAfter(tree => tree.querySelector(moreSelector(node.leftIdx)));

  // Closing the editor removes the field or button that had the focus. Put it on
  // the Edit button, so that the keyboard stays inside the panel.
  const panelRef = useRef(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing && panelRef.current) {
      const edit = panelRef.current.querySelector('.gramene-filter-tool');
      if (edit) edit.focus({preventScroll: true});
    }
    wasEditing.current = editing;
  }, [editing]);

  const onKeyDown = e => {
    // Enter in one of the editor's fields saves, and saving moves the focus to
    // the row's own button while the key is still down. Left alone, the same
    // keystroke would go on to press that button and open the panel again.
    if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.closest('.gramene-filter-editor')) {
      e.preventDefault();
      return;
    }
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    // Marked as handled, but not stopped: the guided tour listens for Esc on the
    // document, and one press has to reach it too.
    e.preventDefault();
    if (editing) {
      setEditing(false);
      return;
    }
    focusMore();
    actions.toggleMenu(node);
  };

  return (
    <div className="gramene-filter-menu" id={id} ref={panelRef} onKeyDown={onKeyDown}
         onClick={e => e.stopPropagation()}>
      <div className="gramene-filter-tools" role="toolbar" aria-label={`Change this ${what}`}>
        {canEdit && (
          <ToolButton icon={<BsPencil/>} label="Edit" title="Edit this filter's value"
                      pressed={editing}
                      onClick={() => {
                        if (!editing) logAction(`Edit filter`);
                        setEditing(!editing);
                      }}/>
        )}
        <ToolButton icon={<BsSlashCircle/>} label="NOT" pressed={!!node.negate} negation
                    title={node.negate
                      ? `NOT is on: genes matching this ${what} are excluded. Click to include them again`
                      : `NOT: exclude genes matching this ${what}`}
                    onClick={() => { logAction(`Negate filter`); actions.negate(node); }}/>
        {!isRoot && (
          <ToolButton icon={<BsArrowsMove/>} label="Move" disabled={!canMove}
                      title={canMove
                        ? `Move this ${what} into another group, or pair it with another filter`
                        : `Move: there is nowhere to move this ${what} yet. Add another filter first`}
                      onClick={() => {
                        logAction(`Move filter`);
                        ui.focusAfter(tree => tree.querySelector('.gramene-filter-banner-cancel'));
                        actions.markTargets(node, 'move');
                      }}/>
        )}
        {!isRoot && (
          <ToolButton icon={<BsFiles/>} label="Copy" disabled={!canCopy}
                      title={`Copy this ${what} into a group, or pair the copy with another filter`}
                      onClick={() => {
                        logAction(`Copy filter`);
                        ui.focusAfter(tree => tree.querySelector('.gramene-filter-banner-cancel'));
                        actions.markTargets(node, 'copy');
                      }}/>
        )}
        {!isRoot && (
          <ToolButton icon={<BsTrash/>} label="Delete" danger title={`Delete this ${what}`}
                      onClick={() => {
                        logAction(`Delete filter`);
                        // The focus stays where the user was working: on the row that
                        // takes this one's place (it gets this one's index), else on
                        // the row before it, else on the group that is left.
                        const parent = findParent(root, node.leftIdx);
                        const rows = parent && Array.isArray(parent.children) ? parent.children : [];
                        const at = rows.indexOf(node);
                        let stay = null;
                        if (at >= 0 && at < rows.length - 1) stay = node.leftIdx;
                        else if (at > 0) stay = rows[at - 1].leftIdx;
                        ui.focusAfter(tree => (stay !== null && tree.querySelector(moreSelector(stay)))
                          || tree.querySelector(MARKED_MORE)
                          || tree.querySelector('.gramene-filter-more'));
                        actions.deleteNode(node);
                      }}/>
        )}
      </div>
      {editing && (
        <FilterEditor key={`${node.leftIdx}:${node.fq_value}`}
                      node={node}
                      grameneMaps={actions.grameneMaps}
                      targetTaxonId={actions.targetTaxonId}
                      onCancel={() => setEditing(false)}
                      onSave={(fq_value, name) => {
                        // Saving closes the panel (the reducer does that).
                        focusMore();
                        actions.editNode(node, fq_value, name);
                      }}/>
      )}
      <ExpandChooser node={node} actions={actions}/>
    </div>
  );
};

// The AND | OR switch on a group's header.
const OperationSwitch = ({node, actions}) => {
  const current = operationOf(node);
  return (
    <span className="gramene-filter-switch" role="group" aria-label="Combine these filters with">
      {['AND', 'OR'].map(operation => (
        <button key={operation} type="button"
                className={'gramene-filter-switch-btn' + (operation === current ? ' gramene-filter-switch-on' : '')}
                aria-pressed={operation === current}
                title={operation === 'AND' ? 'AND: genes must match all of these' : 'OR: genes may match any of these'}
                onClick={e => {
                  e.stopPropagation();
                  if (operation === current) return;
                  logAction(`Change to ${operation}`);
                  actions.changeOperation(node, operation);
                }}>{operation}</button>
      ))}
    </span>
  );
};

const FilterNode = ({node, root, actions, ui}) => {
  const pending = ui.pending;
  const group = isGroup(node);
  const expType = expansionType(node);
  // During a move or copy: what dropping the source on this node would do, if anything.
  const drop = pending ? dropKind(root, pending.source, node, pending.mode) : null;
  const isSource = !!pending && pending.source === node;
  const open = !!node.showMenu && !pending;
  const panelId = `gramene-filter-panel-${node.leftIdx}`;
  // An open header hides its NOT badge and pill (styles.css). It keeps the
  // height it had before the click that opened it, so that the click does not
  // pull the panel up under the pointer. Rows are reused by position, hence
  // the index.
  const headRef = useRef(null);
  const [closedHeight, setClosedHeight] = useState(null);   // {idx, h}

  let classes = `gramene-filter gramene-filter-${group ? 'group' : 'leaf'}`;
  if (group) {
    classes = `${classes} gramene-filter-${safeClassName(operationOf(node))}`
  }
  // An expansion decorates whatever node it sits on, leaf or group — same as negate.
  if (expType) {
    classes = `${classes} gramene-filter-EXPAND gramene-filter-EXPAND-${safeClassName(expType)}`
  }
  if (node.negate) {
    classes = `${classes} gramene-filter-NOT`
  }
  const marked = !!root.showMarked && !!node.marked;
  if (marked) {
    classes = `${classes} gramene-filter-marked`
  }
  if (open) classes = `${classes} gramene-filter-open`;
  if (drop) classes = `${classes} gramene-filter-droppable`;
  if (isSource) classes = `${classes} gramene-filter-source`;

  // The whole header row is the click target. During a move or copy it does one
  // thing only: choose this node if it is a destination, otherwise call the move off.
  const choose = () => {
    ui.focusAfter(tree => tree.querySelector(MARKED_MORE));
    actions.selectTarget(node);
  };
  const onHeadClick = e => {
    e.stopPropagation();
    if (isRepeatClick(e)) return;
    // (During a move a row opens again after the click only if it is the
    // source: the click calls the move off and its panel comes back.)
    if (!open && headRef.current) {
      setClosedHeight({idx: node.leftIdx, h: headRef.current.getBoundingClientRect().height});
    }
    if (!pending) {
      // From the keyboard the focus is on this row's ⋯. Opening this panel
      // closes any other, and one above takes its height out from above the
      // focus, which can leave it off the top of the view: it is shown again.
      if (e.currentTarget.contains(document.activeElement)) {
        ui.focusAfter(tree => tree.querySelector(moreSelector(node.leftIdx)));
      }
      actions.toggleMenu(node);
    } else if (drop) {
      choose();
    } else {
      ui.cancelMove();
    }
  };
  // Opening a panel from the keyboard leaves the focus on the row's own button,
  // outside the panel, so Esc has to close the panel from here as well.
  const onHeadKeyDown = e => {
    if (e.key !== 'Escape' || e.defaultPrevented || !open) return;
    e.preventDefault();          // not stopped, as in the panel's own handler
    actions.toggleMenu(node);
  };

  // The trailing space is part of the label's text: without it the badge and
  // what follows read as one word ("NOTGene") to a screen reader and when copied.
  const notBadge = node.negate
    ? <React.Fragment><span className="gramene-filter-not">NOT</span>{' '}</React.Fragment>
    : null;
  const expBadge = expType
    ? <span className="gramene-filter-expansion">{expansionLabel(node)}</span>
    : null;
  // The stripes that mark the source of a move or copy are not read out.
  const sourceNote = isSource
    ? <span className="gramene-filter-unseen">{pending.mode === 'move' ? ' (being moved)' : ' (being copied)'}</span>
    : null;

  let warning = null;
  if (node.warning) {
    const popover = (
      <Popover>
        <Popover.Header as="h3">Warning</Popover.Header>
        <Popover.Body>{node.warning}</Popover.Body>
      </Popover>
    );
    warning = (
      <OverlayTrigger placement="auto" overlay={popover}>
        <span className="gramene-filter-warning"><IoAlertCircle/></span>
      </OverlayTrigger>
    );
  }

  let label;
  if (group) {
    const operation = operationOf(node);
    label = (
      <div className="gramene-filter-label">
        {/* The switch comes first: an open header hides the badge, and the
            switch must not slide under the pointer when it does. */}
        {pending
          ? <span className="gramene-filter-op-text">{operation}</span>
          : <OperationSwitch node={node} actions={actions}/>}
        {' '}
        {notBadge}
        <span className="gramene-filter-hint">
          {node.category || (operation === 'AND' ? 'all of these' : 'any of these')}
        </span>
        {sourceNote}
        {warning}
        {expBadge}
      </div>
    );
  } else {
    label = (
      <div className="gramene-filter-label">
        {notBadge}
        <span className="gramene-filter-text">
          {node.category ? <span className="gramene-filter-category">{node.category} |</span> : null}
          {node.category ? ' ' : null}
          <span className="gramene-filter-name">{node.name}</span>
        </span>
        {sourceNote}
        {warning}
        {expBadge}
      </div>
    );
  }

  let control = null;
  if (!pending) {
    // No handler of its own: its click reaches the header row.
    control = (
      <button type="button" className="gramene-filter-more"
              data-filter-idx={node.leftIdx}
              aria-expanded={open} aria-controls={open ? panelId : undefined}
              aria-label={`Options for ${describe(node)}`} title="Options">
        <BsThreeDots aria-hidden="true"/>
      </button>
    );
  } else if (drop) {
    const tag = drop === 'append'
      ? 'Put here'
      : `${wrapOperationFor(findParent(root, node.leftIdx))} with this`;
    control = (
      <button type="button" className="gramene-filter-drop" aria-label={`${tag}: ${describe(node)}`}
              onClick={e => { e.stopPropagation(); if (!isRepeatClick(e)) choose(); }}>{tag}</button>
    );
  }

  // The highlight is a one-shot flash (styles.css). Dropping the mark when it
  // has played lets the next change to this row flash again. Only the outermost
  // marked node animates; its event also bubbles to the nodes around it, hence
  // the target test.
  const onFlashEnd = e => {
    if (e.target === e.currentTarget && e.animationName === 'grameneFilterFlash') actions.hideMarks();
  };

  return (
    <div className={classes} onAnimationEnd={marked ? onFlashEnd : undefined}>
      <div className="gramene-filter-head" ref={headRef} onClick={onHeadClick} onKeyDown={onHeadKeyDown}
           style={open && closedHeight && closedHeight.idx === node.leftIdx
             ? {minHeight: closedHeight.h, boxSizing: 'border-box'} : undefined}>
        {label}
        {control}
      </div>
      {open && (
        <FilterPanel key={node.leftIdx} id={panelId} node={node} root={root} actions={actions} ui={ui}/>
      )}
      {group && (Array.isArray(node.children) ? node.children : []).map((child, idx) => (
        <FilterNode key={idx} node={child} root={root} actions={actions} ui={ui}/>
      ))}
    </div>
  );
};

const BANNER_TEXT_ID = 'gramene-filter-banner-text';

const MoveBanner = ({pending, onCancel}) => (
  <div className="gramene-filter-banner" role="status">
    <div className="gramene-filter-banner-text" id={BANNER_TEXT_ID}>
      <b>{pending.mode === 'move' ? 'Moving' : 'Copying'}:</b> {describe(pending.source)}
      <div className="gramene-filter-banner-hint">Choose where it goes</div>
    </div>
    <button type="button" className="gramene-filter-banner-cancel" aria-describedby={BANNER_TEXT_ID}
            onClick={e => { e.stopPropagation(); if (!isRepeatClick(e)) onCancel(); }}>Cancel</button>
  </div>
);

const FilterTree = ({root, actions}) => {
  const treeRef = useRef(null);
  const focusNext = useRef(null);
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  const mode = root.moveCopyMode;
  const source = (mode === 'move' || mode === 'copy') ? resolveSource(root, root.moveCopySource) : null;
  const pending = source ? {mode, source} : null;
  const sourceIdx = source ? source.leftIdx : null;

  // Several actions remove the control that has the keyboard focus (Delete, Save,
  // choosing a destination). They name where the focus should land, and it is
  // moved there once the tree has rendered again.
  const focusAfter = pick => { focusNext.current = {pick, at: Date.now()}; };
  useEffect(() => {
    const queued = focusNext.current;
    if (!queued) return;
    focusNext.current = null;
    // An action that changed nothing causes no render; whatever it queued must
    // not fire on some later, unrelated one.
    if (Date.now() - queued.at > 1000) return;
    const tree = treeRef.current;
    // With no filter left, the line that says so takes the focus.
    const el = tree ? (queued.pick(tree) || tree.querySelector('.gramene-filter-none')) : null;
    if (!el || typeof el.focus !== 'function') return;
    el.focus({preventScroll: true});
    // A keyboard user has to see where the focus went: the banner is at the top
    // of the tree, and the row may be far down a long list. A mouse user's view
    // stays where it is.
    let byKeyboard = false;
    try { byKeyboard = el.matches(':focus-visible'); } catch (err) { /* no such selector in this browser */ }
    if (byKeyboard) {
      const show = el.closest('.gramene-filter-banner') || el;
      if (typeof show.scrollIntoView === 'function') show.scrollIntoView({block: 'nearest'});
    }
  });

  // Calling the move off shows the source's panel again, since it never closed.
  const cancelMove = () => {
    if (sourceIdx !== null) focusAfter(tree => tree.querySelector(moreSelector(sourceIdx)));
    actionsRef.current.unmarkTargets();
  };
  const cancelRef = useRef(cancelMove);
  cancelRef.current = cancelMove;

  const hasPending = !!pending;
  useEffect(() => {
    if (!hasPending) return undefined;
    const onKeyDown = e => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Esc belongs to whatever the user is typing in, and to an open dialog.
      const target = e.target;
      const tag = target && target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (target && target.isContentEditable)) return;
      if (document.querySelector('.modal.show')) return;
      cancelRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [hasPending]);

  // A mode with no source it still refers to can only be left over: clear it.
  const stale = !!mode && !pending;
  useEffect(() => {
    if (stale) actionsRef.current.unmarkTargets();
  }, [stale]);

  // The panel can move under a pointer that is standing still: a move starts and
  // every row shifts down, a deleted row closes the gap, a panel opening closes
  // the one above it. A mouse click at the spot of the previous click that lands
  // on a different control, with no pointer movement, wheel turn or key press
  // (other than a modifier) in between, was not aimed at that control, so it
  // does not count. A late one on a row's header does (LATE_CLICK after the
  // last click that counted): opening or closing a row is undone by another
  // click, and a row that has slid under a resting pointer would otherwise be
  // dead there until the pointer moved. Not during a move, where a header
  // chooses a destination. (The later clicks of a double-click on one
  // control are dropped by the control itself: isRepeatClick.) Clicks from the
  // keyboard and from element.click(), which is how the guided tour clicks, have
  // no position and always count. So do taps: a finger is aimed every time it
  // comes down. What made a click is on the click event itself only where that
  // is a PointerEvent (Chrome 92, Firefox 129, Safari 18.2 and later); before
  // those it is a MouseEvent, and the pointerdown that came first says.
  const lastClick = useRef(null);   // {x, y, control, at}
  const lastPointer = useRef(null); // pointerType of the latest pointerdown in the tree
  const forgetClick = () => { lastClick.current = null; };
  const onPointerDownCapture = e => { lastPointer.current = e.pointerType || null; };
  const onClickCapture = e => {
    const native = e.nativeEvent || {};
    const pointer = native.pointerType || lastPointer.current || 'mouse';
    const byMouse = e.detail > 0 && native.isTrusted !== false && pointer === 'mouse';
    if (!byMouse) { forgetClick(); return; }
    const control = controlAt(e.target);
    const last = lastClick.current;
    const lateOnHeader = !!last && !pending && !!control
      && control.classList.contains('gramene-filter-head') && e.timeStamp - last.at >= LATE_CLICK;
    if (last && last.control !== control && sameSpot(last, e) && !lateOnHeader) {
      // Not only stopped: a radio would still check itself.
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    lastClick.current = {x: e.clientX, y: e.clientY, control, at: e.timeStamp};
  };
  const onMouseMoveCapture = e => {
    if (lastClick.current && !sameSpot(lastClick.current, e)) forgetClick();
  };
  // A key press counts wherever the focus is: Space, PageDown or an arrow key
  // with the focus outside the tree scrolls other rows under a pointer that
  // stands still. A modifier pressed on its own, or held for a Shift- or
  // Cmd-click, does not. And every click on the page is timed for
  // isRepeatClick. Both listen on the document, in the capture phase, so they
  // run before the tree's own handlers.
  useEffect(() => {
    let prevAt = -Infinity;
    const onKey = e => { if (MODIFIER_KEYS.indexOf(e.key) === -1) lastClick.current = null; };
    const onClick = e => {
      const gap = e.timeStamp - prevAt;
      prevAt = e.timeStamp;
      if (e.detail > 1 && gap < REPEAT_GAP) repeatClicks.add(e);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('click', onClick, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('click', onClick, true);
    };
  }, []);

  // With no filter the tree stays mounted, so that the focus has somewhere to
  // go when the last one is deleted from the keyboard.
  if (!(root.rightIdx > 1)) {
    return (
      <div ref={treeRef} className="gramene-filter-tree">
        <div className="gramene-filter gramene-filter-AND gramene-filter-none" tabIndex={-1}>No filters defined</div>
      </div>
    );
  }

  const ui = {pending, focusAfter, cancelMove};
  return (
    <div ref={treeRef} className={'gramene-filter-tree' + (pending ? ' gramene-filter-tree-moving' : '')}
         onPointerDownCapture={onPointerDownCapture}
         onClickCapture={onClickCapture} onMouseMoveCapture={onMouseMoveCapture} onMouseLeave={forgetClick}
         onWheelCapture={forgetClick}>
      {pending && <MoveBanner pending={pending} onCancel={cancelMove}/>}
      <FilterNode node={root} root={root} actions={actions} ui={ui}/>
    </div>
  );
};

export default FilterTree;
