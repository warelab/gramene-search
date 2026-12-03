import React, { useState } from 'react';

// Parse "id" or "id<TAB|,|space>value" lines; '#' lines are headers/comments.
export function parseIdentifiers(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#'))
    .map(l => l.split(/[\t,; ]+/).slice(0, 2));
}

// Panel for running a Reactome analysis (over-representation, or expression
// when a value column is given) and overlaying it on the diagram.
export default function OverlayPanel({ presets = [], analysis, busy, error, onRun, onClear, onClose }) {
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(null);

  const loadPreset = async p => {
    setLoading(p.label);
    try {
      const rows = await p.load();
      setText(rows.map(r => (Array.isArray(r) ? r : [r]).join('\t')).join('\n'));
    } catch (e) {
      setText(`# could not load: ${e.message}`);
    }
    setLoading(null);
  };
  const rows = parseIdentifiers(text);

  return (
    <div className="rd-panel rd-overlay-panel" onPointerDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}>
      <button className="rd-info-close" title="Close" onClick={onClose}>×</button>
      <div className="rd-info-title">Analysis overlay</div>
      <div className="rd-info-meta">
        Paste identifiers, one per line. Add a value after a tab to colour by expression.
      </div>
      {presets.length > 0 && <div className="rd-preset-row">
        {presets.map(p => <button key={p.label} className="btn btn-sm btn-outline-secondary"
                                  disabled={!!loading} onClick={() => loadPreset(p)}>
          {loading === p.label ? 'Loading…' : p.label}
        </button>)}
      </div>}
      <textarea value={text} onChange={e => setText(e.target.value)} rows={7} spellCheck={false}
                placeholder={'SORBI_3001G007000\nSORBI_3006G220800\t1.8'} />
      <div className="rd-preset-row">
        <button className="btn btn-sm btn-primary" disabled={!rows.length || busy} onClick={() => onRun(rows)}>
          {busy ? 'Analysing…' : `Analyse ${rows.length || ''} identifier${rows.length === 1 ? '' : 's'}`}
        </button>
        {analysis && <button className="btn btn-sm btn-outline-secondary" onClick={onClear}>Clear overlay</button>}
      </div>
      {error && <div className="rd-error">Analysis failed: {error}</div>}
      {analysis && <div className="rd-muted">
        {analysis.type === 'EXPRESSION' ? 'Expression' : 'Over-representation'} analysis:
        {' '}{analysis.submitted - analysis.notFound} of {analysis.submitted} identifiers found,
        {' '}{analysis.pathwaysFound} pathways hit.
      </div>}
    </div>
  );
}
