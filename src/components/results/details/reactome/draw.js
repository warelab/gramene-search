import React from 'react';

// SVG drawing primitives for the Reactome diagram layout format.
// Layout model: https://github.com/reactome/pwp-diagram (data/layout).

export const NODE_STYLE = {
  Protein:          { fill: '#c8e6c9', stroke: '#2e7d32' },
  Chemical:         { fill: '#d6e4f5', stroke: '#3d6f9e' },
  Complex:          { fill: '#b2dfdb', stroke: '#00695c' },
  EntitySet:        { fill: '#e1f5fe', stroke: '#0277bd' },
  Gene:             { fill: '#ffe0b2', stroke: '#e65100' },
  RNA:              { fill: '#e1bee7', stroke: '#6a1b9a' },
  Entity:           { fill: '#eeeeee', stroke: '#616161' },
  Cell:             { fill: '#f8bbd0', stroke: '#ad1457' },
  ProcessNode:      { fill: '#f1f8e9', stroke: '#558b2f' },
  EncapsulatedNode: { fill: '#dcedc8', stroke: '#33691e' },
};
const DRUG = { ChemicalDrug: 'Chemical', ProteinDrug: 'Protein', ComplexDrug: 'Complex', EntitySetDrug: 'EntitySet', RNADrug: 'RNA' };

export const FLAG_COLOR = '#d81b60';
export const SELECT_COLOR = '#1e88e5';
export const HOVER_COLOR = '#00acc1';
export const GENE_REACTION_COLOR = '#ff8f00';
export const INTERACTOR_COLOR = '#7e57c2';

// Styles for elements inside the <svg>. Kept here rather than in the CSS file
// so an exported SVG carries them too.
export const SVG_CSS = `
.rd-compartment rect { fill: #fffaf0; stroke: #f0a35e; stroke-width: 2; }
.rd-compartment rect.rd-compartment-inner { fill: none; stroke-width: 1; }
.rd-compartment text { fill: #c06a14; font-weight: 600; }
.rd-label { fill: #222; pointer-events: none; }
.rd-link path { fill: none; stroke: #888; stroke-dasharray: 4 3; }
.rd-hit { stroke: transparent; stroke-width: 8; fill: none; }
.rd-svg text { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; }
`;

export function baseClass(cls) {
  return DRUG[cls] || cls;
}

export function styleFor(cls) {
  return NODE_STYLE[baseClass(cls)] || NODE_STYLE.Entity;
}

export function pts(points) {
  return points.map(p => `${p.x},${p.y}`).join(' ');
}

export function segmentsPath(segments) {
  if (!segments || !segments.length) return '';
  return segments.map(s => `M${s.from.x},${s.from.y}L${s.to.x},${s.to.y}`).join('');
}

// Rough text wrapping; diagram coordinates use ~8.5px text in Reactome.
export function wrapText(text, width, fontSize) {
  const maxChars = Math.max(4, Math.floor(width / (fontSize * 0.55)));
  const words = String(text || '').split(/(?<=[\s:,/-])/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if ((cur + w).length > maxChars && cur) {
      lines.push(cur.trim());
      cur = w;
    } else cur += w;
    while (cur.length > maxChars) {
      lines.push(cur.slice(0, maxChars));
      cur = cur.slice(maxChars);
    }
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines;
}

export function NodeLabel({ node, fontSize = 8.5 }) {
  const { x, y, width, height } = node.prop;
  const lines = wrapText(node.displayName, width - 4, fontSize);
  const maxLines = Math.max(1, Math.floor((height - 2) / (fontSize * 1.15)));
  const shown = lines.length > maxLines
    ? lines.slice(0, maxLines).map((l, i) => i === maxLines - 1 ? l + '…' : l)
    : lines;
  const lh = fontSize * 1.15;
  const y0 = y + height / 2 - ((shown.length - 1) * lh) / 2;
  return (
    <text className="rd-label" x={x + width / 2} y={y0} fontSize={fontSize} textAnchor="middle" dominantBaseline="central">
      {shown.map((l, i) => <tspan key={i} x={x + width / 2} dy={i === 0 ? 0 : lh}>{l}</tspan>)}
    </text>
  );
}

// Outline of a node's shape as an SVG element. `opts.fill` overrides the class
// colour (analysis overlay), `opts.fraction` (0..1) fills only the left part of
// the shape with that colour, as DiagramJs does for partly-found complexes.
export function nodeShape(node, opts = {}) {
  const partial = opts.fill && opts.fraction !== undefined;
  const base = shapeOf(node, opts, partial ? undefined : opts.fill);
  if (partial && opts.fraction > 0) {
    const { x, y, width: w, height: h } = node.prop;
    const id = `rd-clip-${node.id}`;
    return (
      <g>
        {base}
        <clipPath id={id}><rect x={x} y={y} width={w * Math.min(1, opts.fraction)} height={h} /></clipPath>
        <g clipPath={`url(#${id})`}>{shapeOf(node, opts, opts.fill)}</g>
      </g>
    );
  }
  return base;
}

function shapeOf(node, opts, fillOverride) {
  const { x, y, width: w, height: h } = node.prop;
  const cls = baseClass(node.renderableClass);
  const style = styleFor(node.renderableClass);
  const common = {
    fill: fillOverride || (opts.outlineOnly ? 'none' : style.fill),
    stroke: opts.stroke || style.stroke,
    strokeWidth: opts.strokeWidth || 1,
    strokeDasharray: node.needDashedBorder ? '4 2' : undefined,
  };
  switch (cls) {
    case 'Chemical':
      return <rect x={x} y={y} width={w} height={h} rx={Math.min(h / 2, w / 2)} {...common} />;
    case 'Complex': {
      const c = Math.min(6, w / 4, h / 4);
      const poly = [
        [x + c, y], [x + w - c, y], [x + w, y + c], [x + w, y + h - c],
        [x + w - c, y + h], [x + c, y + h], [x, y + h - c], [x, y + c],
      ].map(p => p.join(',')).join(' ');
      return <polygon points={poly} {...common} />;
    }
    case 'EntitySet':
    case 'ProcessNode':
      return (
        <g>
          <rect x={x} y={y} width={w} height={h} rx={4} {...common} />
          <rect x={x + 3} y={y + 3} width={Math.max(0, w - 6)} height={Math.max(0, h - 6)} rx={3}
                fill="none" stroke={common.stroke} strokeWidth={0.7} />
        </g>
      );
    case 'EncapsulatedNode': {
      const c = Math.min(10, w / 4);
      const poly = [[x + c, y], [x + w - c, y], [x + w, y + h / 2], [x + w - c, y + h], [x + c, y + h], [x, y + h / 2]]
        .map(p => p.join(',')).join(' ');
      return <polygon points={poly} {...common} />;
    }
    case 'Gene':
      return (
        <g>
          <rect x={x} y={y + h / 2} width={w} height={h / 2} {...common} />
          <path d={`M${x},${y + h / 2}L${x + w},${y + h / 2}M${x + w - 8},${y + h / 2}L${x + w - 8},${y + 3}L${x + w},${y + 3}`}
                fill="none" stroke={common.stroke} strokeWidth={1} />
        </g>
      );
    case 'RNA':
      return <path d={`M${x},${y + h}L${x},${y + 4}Q${x},${y} ${x + 4},${y}L${x + w - 4},${y}Q${x + w},${y} ${x + w},${y + 4}L${x + w},${y + h}Z`} {...common} />;
    case 'Protein':
    default:
      return <rect x={x} y={y} width={w} height={h} rx={5} {...common} />;
  }
}

export function EndShape({ shape, color }) {
  if (!shape) return null;
  switch (shape.type) {
    case 'ARROW':
      return <polygon points={pts([shape.a, shape.b, shape.c])} fill={shape.empty ? '#fff' : color} stroke={color} strokeWidth={1} />;
    case 'CIRCLE':
      return <circle cx={shape.c.x} cy={shape.c.y} r={shape.r} fill={shape.empty ? '#fff' : color} stroke={color} strokeWidth={1} />;
    case 'DOUBLE_CIRCLE':
      return (
        <g>
          <circle cx={shape.c.x} cy={shape.c.y} r={shape.r} fill="#fff" stroke={color} strokeWidth={1} />
          <circle cx={shape.c.x} cy={shape.c.y} r={shape.r1} fill={color} stroke={color} strokeWidth={1} />
        </g>
      );
    case 'STOP':
      return <line x1={shape.a.x} y1={shape.a.y} x2={shape.b.x} y2={shape.b.y} stroke={color} strokeWidth={2} />;
    case 'BOX': {
      const x = Math.min(shape.a.x, shape.b.x), y = Math.min(shape.a.y, shape.b.y);
      const w = Math.abs(shape.b.x - shape.a.x), h = Math.abs(shape.b.y - shape.a.y);
      return (
        <g>
          <rect x={x} y={y} width={w} height={h} fill={shape.empty === false ? color : '#fff'} stroke={color} strokeWidth={1} />
          {shape.s && <text x={x + w / 2} y={y + h / 2} fontSize={Math.max(5, h - 3)} textAnchor="middle" dominantBaseline="central" fill={color}>{shape.s}</text>}
        </g>
      );
    }
    default:
      return null;
  }
}

// --- analysis colour scales

function lerp(a, b, t) { return Math.round(a + (b - a) * t); }
function mix(c1, c2, t) {
  return `rgb(${lerp(c1[0], c2[0], t)},${lerp(c1[1], c2[1], t)},${lerp(c1[2], c2[2], t)})`;
}
const BLUE = [33, 102, 172], WHITE = [247, 247, 247], RED = [178, 24, 43];
const YELLOW = [255, 237, 160], ORANGE = [240, 59, 32];
export const FOUND_COLOR = '#ffd54f';

// Returns value -> colour for the expression range, diverging around 0 when
// the range spans it.
export function expressionScale(min, max) {
  if (!(isFinite(min) && isFinite(max)) || min === max) return () => FOUND_COLOR;
  if (min < 0 && max > 0) {
    return v => v < 0 ? mix(WHITE, BLUE, Math.min(1, v / min)) : mix(WHITE, RED, Math.min(1, v / max));
  }
  return v => mix(YELLOW, ORANGE, Math.max(0, Math.min(1, (v - min) / (max - min))));
}

export function expressionGradient(min, max) {
  if (min < 0 && max > 0) return `linear-gradient(to right, ${mix(WHITE, BLUE, 1)}, ${mix(WHITE, WHITE, 0)}, ${mix(WHITE, RED, 1)})`;
  return `linear-gradient(to right, ${mix(YELLOW, YELLOW, 0)}, ${mix(YELLOW, ORANGE, 1)})`;
}
