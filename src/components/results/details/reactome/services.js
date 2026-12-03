import { useEffect, useState } from 'react';
import { fetchJSON, postText } from './data';

// Interactor counts for the diagram's proteins (Reactome's static IntAct set).
// Plant Reactome currently has no interactor data, so this usually comes back
// empty there and no interactor bubbles are drawn.
export function useInteractorCounts(baseURL, layout, index) {
  const [counts, setCounts] = useState(new Map());
  useEffect(() => {
    setCounts(new Map());
    if (!layout || !index) return;
    const accs = new Set();
    layout.nodes.forEach(n => {
      if (!n.interactorsSummary) return;
      const g = index.graphByDb.get(n.reactomeId);
      if (g && g.identifier) accs.add(g.identifier);
    });
    if (!accs.size) return;
    let cancelled = false;
    postText(`${baseURL}/ContentService/interactors/static/molecules/summary`, [...accs].sort().join(','))
      .then(res => {
        if (cancelled || !res || !res.entities) return;
        setCounts(new Map(res.entities.filter(e => e.count > 0).map(e => [e.acc, e.count])));
      })
      .catch(() => { /* no interactors: nothing to draw */ });
    return () => { cancelled = true; };
  }, [baseURL, layout, index]);
  return counts;
}

export function fetchInteractors(baseURL, acc, max = 12) {
  return postText(`${baseURL}/ContentService/interactors/static/molecules/details?page=1&pageSize=${max}`, acc)
    .then(res => {
      const e = res && res.entities && res.entities.find(x => x.acc === acc);
      return e ? (e.interactors || []) : [];
    });
}

// Submit identifiers (optionally with one value column) to the AnalysisService.
// `rows` is [[id, value?], ...].
export function runAnalysis(baseURL, rows) {
  const withValues = rows.some(r => r.length > 1 && r[1] !== '' && !isNaN(+r[1]));
  const body = withValues
    ? ['#id\tvalue', ...rows.map(r => `${r[0]}\t${r.length > 1 ? r[1] : ''}`)].join('\n')
    : rows.map(r => r[0]).join('\n');
  const url = `${baseURL}/AnalysisService/identifiers/?interactors=false&pageSize=1&page=1&sortBy=ENTITIES_PVALUE&order=ASC&resource=TOTAL`;
  return postText(url, body, { allow404: false }).then(res => {
    if (!res || !res.summary) throw new Error('unexpected response');
    return {
      token: res.summary.token,
      type: res.summary.type, // OVERREPRESENTATION or EXPRESSION
      min: res.expression ? res.expression.min : undefined,
      max: res.expression ? res.expression.max : undefined,
      submitted: rows.length,
      notFound: res.identifiersNotFound || 0,
      pathwaysFound: res.pathwaysFound || 0,
    };
  });
}

// Identifiers of the current diagram that the analysis found, with values.
export function useAnalysisFound(baseURL, analysis, stId) {
  const [found, setFound] = useState(null);
  useEffect(() => {
    setFound(null);
    if (!analysis || !stId) return;
    let cancelled = false;
    fetchJSON(`${baseURL}/AnalysisService/token/${analysis.token}/found/all/${stId}?resource=TOTAL`)
      .then(res => {
        if (cancelled) return;
        const byId = new Map();
        ((res && res.entities) || []).forEach(e => {
          const v = e.exp && e.exp.length ? e.exp[0] : null;
          byId.set(e.id, v);
          (e.mapsTo || []).forEach(m => (m.ids || []).forEach(id => byId.set(id, v)));
        });
        setFound({ byId, count: res ? res.foundEntities || 0 : 0 });
      })
      .catch(() => { if (!cancelled) setFound({ byId: new Map(), count: 0, error: true }); });
    return () => { cancelled = true; };
  }, [baseURL, analysis, stId]);
  return found;
}
