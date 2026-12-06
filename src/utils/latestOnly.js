// Only the newest request's answer is used, and only while it is still wanted.
//
// redux-bundler dispatches FETCH_FINISHED for every request it started, in the
// order the answers arrive. When a filter changes while a search is out, a
// second search starts, and whichever answer comes back last is what stays on
// screen: a slow answer to the earlier search replaces the results of the later
// one, under filters that no longer match it.
//
// Wrapped in latestOnly, a request that a newer one has overtaken never
// settles, so nothing is dispatched for it. Nor does one whose answer arrives
// when stillWanted(args) says no. That covers the gap before the newer request
// starts: redux-bundler runs one reaction at a time, each from its own idle
// callback, and another bundle's reaction can be waiting ahead of the search's,
// so a change can be made, and the old answer arrive, while the old request is
// still the newest. The newest request that is still wanted settles as usual,
// whether it succeeds or fails. Counted per store.
export const latestOnly = (getPromise, stillWanted = () => true) => {
  const newest = new WeakMap();
  return args => {
    const mine = (newest.get(args.store) || 0) + 1;
    newest.set(args.store, mine);
    const overtaken = () => newest.get(args.store) !== mine || !stillWanted(args);
    const never = () => new Promise(() => {});
    return getPromise(args).then(
      result => (overtaken() ? never() : result),
      error => {
        if (overtaken()) return never();
        throw error;
      }
    );
  };
};
