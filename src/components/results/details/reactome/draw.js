import React from 'react';
import { DIAGRAM_PROFILES, ANALYSIS_PROFILES } from './profiles';

// SVG drawing of the Reactome diagram layout format, following the Reactome
// diagram viewer (DiagramJs, https://github.com/reactome/pwp-diagram,
// Apache-2.0) so the diagram looks the same as the widget it replaces: the
// same colour profiles, shapes (renderers/layout/abs, util/AdvancedContext2d),
// bold Arial labels wrapped the same way (TextRenderer), and the same
// level-of-detail rules per zoom factor (renderers/layout/s000..s300).
//
// All sizes are in diagram units, as DiagramJs scales its line widths and
// fonts by the zoom factor; the one exception is the label font, which
// DiagramJs caps at 19 screen pixels.

// --- constants (renderers/common/RendererProperties)
export const ARROW_LENGTH = 8;
export const ARROW_ANGLE = Math.PI / 6;
export const DASH = '5 5';
export const ROUND_RECT_ARC = 6;
export const COMPLEX_ARC = 6;
export const RNA_LOOP = 16;
export const GENE_SYMBOL_PAD = 4;
export const GENE_SYMBOL_WIDTH = 50;
export const SEPARATION = 3;
export const CELL_SEPARATION = 2;
export const PROCESS_INSET = 10;
export const TEXT_PADDING = 10;
export const FONT_SIZE = 9;
export const MAX_SCREEN_FONT = 19;
export const NODE_LINE_WIDTH = 2;
export const MAX_LINES = 4;
export const FONT_FAMILY = 'Arial, Helvetica, sans-serif';

// Line widths of the highlight layers (DiagramCanvas.setCanvasesProperties).
export const LINE = { flag: 10, halo: 6, hoverNode: 8, hoverEdge: 7, select: 3, edge: 1 };

// Interactor summary bubble colours (SummaryItemAbstractRenderer, type TR).
export const BUBBLE = { fill: '#F44336', pressed: '#B71C1C', text: '#FFFFFF' };

const PROFILE_KEY = {
  Protein: 'protein', Chemical: 'chemical', Complex: 'complex', EntitySet: 'entityset',
  Gene: 'gene', RNA: 'rna', Entity: 'otherentity', ProcessNode: 'processnode',
  EncapsulatedNode: 'encapsulatednode', Cell: 'cell', ChemicalDrug: 'chemicaldrug',
  ProteinDrug: 'proteindrug', ComplexDrug: 'complexdrug', EntitySetDrug: 'entitysetdrug', RNADrug: 'rnadrug',
};
const DRUG = { ChemicalDrug: 'Chemical', ProteinDrug: 'Protein', ComplexDrug: 'Complex', EntitySetDrug: 'EntitySet', RNADrug: 'RNA' };

export function baseClass(cls) {
  return DRUG[cls] || cls;
}

export function diagramProfile(name) {
  return DIAGRAM_PROFILES.find(p => p.name === name) || DIAGRAM_PROFILES[0];
}
export function analysisProfile(name) {
  return ANALYSIS_PROFILES.find(p => p.name === name) || ANALYSIS_PROFILES[0];
}

// Colours of one class in a profile: mode is 'normal', 'fadeOut' or 'lighter'
// (DiagramJs ColourProfileType NORMAL, FADE_OUT, ANALYSIS).
export function classColours(profile, cls, mode = 'normal') {
  const p = profile[PROFILE_KEY[cls]] || profile.otherentity;
  if (mode === 'lighter') return { fill: p.lighterFill || p.fill, stroke: p.lighterStroke || p.stroke, text: p.lighterText || p.text };
  if (mode === 'fadeOut') return { fill: p.fadeOutFill || p.fill, stroke: p.fadeOutStroke || p.stroke, text: p.fadeOutText || p.text };
  return { fill: p.fill, stroke: p.stroke, text: p.text };
}

// --- level of detail (RendererManager.setFactor)
export function lodOf(k) {
  return k < 0.5 ? 0 : k < 1 ? 50 : k < 3 ? 100 : 300;
}
// Trivial molecules (ATP, H2O...) are hidden when zoomed out, then fade in.
export function trivialAlpha(k) {
  return k < 0.5 ? 0 : k < 1 ? (k - 0.5) * 2 : 1;
}
export function fontSizeFor(k) {
  return Math.min(FONT_SIZE, MAX_SCREEN_FONT / Math.max(k, 1e-6));
}

// --- geometry (util/AdvancedContext2d); each returns an SVG path

const f = n => Math.round(n * 100) / 100;

export function roundedRect(x, y, w, h, a) {
  const r = x + w, b = y + h;
  return `M${f(x + a)},${f(y)}L${f(r - a)},${f(y)}Q${f(r)},${f(y)} ${f(r)},${f(y + a)}L${f(r)},${f(b - a)}` +
    `Q${f(r)},${f(b)} ${f(r - a)},${f(b)}L${f(x + a)},${f(b)}Q${f(x)},${f(b)} ${f(x)},${f(b - a)}` +
    `L${f(x)},${f(y + a)}Q${f(x)},${f(y)} ${f(x + a)},${f(y)}Z`;
}
// RoundedRectangleHelper: padding shrinks the box and the arc.
export function paddedRoundedRect(p, padding = 0, arc = ROUND_RECT_ARC) {
  const h = p.height - 2 * padding;
  const a = Math.max(1, Math.min(arc - padding, p.height / 2));
  return roundedRect(p.x + padding, p.y + padding, p.width - 2 * padding, h, a);
}
export function octagon(x, y, w, h, a) {
  return `M${f(x + a)},${f(y)}L${f(x + w - a)},${f(y)}L${f(x + w)},${f(y + a)}L${f(x + w)},${f(y + h - a)}` +
    `L${f(x + w - a)},${f(y + h)}L${f(x + a)},${f(y + h)}L${f(x)},${f(y + h - a)}L${f(x)},${f(y + a)}Z`;
}
export function ellipse(x, y, w, h) {
  const o = h * 0.15, x1 = x + w, y1 = y + h / 2;
  return `M${f(x)},${f(y1)}C${f(x)},${f(y - o)} ${f(x1)},${f(y - o)} ${f(x1)},${f(y1)}` +
    `C${f(x1)},${f(y + h + o)} ${f(x)},${f(y + h + o)} ${f(x)},${f(y1)}Z`;
}
export function bone(x, y, w, h, loop = RNA_LOOP) {
  const r = x + w, b = y + h;
  return `M${f(x + loop)},${f(y + loop / 2)}L${f(r - loop)},${f(y + loop / 2)}Q${f(r)},${f(y)} ${f(r)},${f(y + h / 2)}` +
    `Q${f(r)},${f(b)} ${f(r - loop)},${f(b - loop / 2)}L${f(x + loop)},${f(b - loop / 2)}` +
    `Q${f(x)},${f(b)} ${f(x)},${f(y + h / 2)}Q${f(x)},${f(y)} ${f(x + loop)},${f(y + loop / 2)}Z`;
}
export function hexagon(x, y, w, h, o) {
  return `M${f(x)},${f(y + h / 2)}L${f(x + o)},${f(y + h)}L${f(x + w - o)},${f(y + h)}L${f(x + w)},${f(y + h / 2)}` +
    `L${f(x + w - o)},${f(y)}L${f(x + o)},${f(y)}Z`;
}
export function rect(x, y, w, h) {
  return `M${f(x)},${f(y)}h${f(w)}v${f(h)}h${f(-w)}Z`;
}
function geneHolder(x, y, w, h) {
  const y1 = y + GENE_SYMBOL_WIDTH / 2, r = x + w, b = y + h, a = ROUND_RECT_ARC;
  return `M${f(x)},${f(y1)}L${f(r)},${f(y1)}L${f(r)},${f(b - a)}Q${f(r)},${f(b)} ${f(r - a)},${f(b)}` +
    `L${f(x + a)},${f(b)}Q${f(x)},${f(b)} ${f(x)},${f(b - a)}Z`;
}
// The gene symbol: a line across with a bent arrow at its right end.
function geneSymbol(x, y, w) {
  const y1 = y + GENE_SYMBOL_WIDTH / 2, x2 = x + w;
  const x1 = x2 - GENE_SYMBOL_PAD;
  const y2 = Math.trunc(y1 - GENE_SYMBOL_WIDTH / 2) + 2;
  const tip = { x: x1 + GENE_SYMBOL_PAD + ARROW_LENGTH, y: y2 };
  const a1 = ARROW_ANGLE, back = tip.x - ARROW_LENGTH * Math.cos(a1);
  return {
    line: `M${f(x)},${f(y1)}L${f(x2)},${f(y1)}M${f(x1)},${f(y1)}L${f(x1)},${f(y2)}L${f(x1 + GENE_SYMBOL_PAD)},${f(y2)}`,
    arrow: `M${f(back)},${f(y2 + ARROW_LENGTH * Math.sin(a1))}L${f(tip.x)},${f(tip.y)}L${f(back)},${f(y2 - ARROW_LENGTH * Math.sin(a1))}Z`,
  };
}

// The outline DiagramJs strokes to highlight, select, halo or flag a node
// (each renderer's shape()). Returns the path and, for pathway nodes, the
// fixed line width their highlight() uses.
export function outlineOf(node) {
  const p = node.prop;
  const { x, y, width: w, height: h } = p;
  switch (baseClass(node.renderableClass)) {
    case 'Chemical': return { d: ellipse(x, y, w, h) };
    case 'Complex': return { d: octagon(x, y, w, h, COMPLEX_ARC) };
    case 'EntitySet': return { d: paddedRoundedRect(p) + paddedRoundedRect(p, SEPARATION) };
    case 'Gene': { const g = geneSymbol(x, y, w); return { d: g.line + g.arrow }; }
    case 'RNA': return { d: bone(x, y, w, h) };
    case 'Entity': return { d: rect(x, y, w, h) };
    case 'Cell': return { d: paddedRoundedRect(p, 0, 2 * ROUND_RECT_ARC) };
    case 'ProcessNode':
      return { d: rect(x + PROCESS_INSET, y + PROCESS_INSET, w - 2 * PROCESS_INSET, h - 2 * PROCESS_INSET), width: PROCESS_INSET + 4 };
    case 'EncapsulatedNode':
      return { d: hexagon(x + PROCESS_INSET, y + PROCESS_INSET, w - 2 * PROCESS_INSET, h - 2 * PROCESS_INSET, PROCESS_INSET), width: PROCESS_INSET + 4 };
    case 'Protein':
    default: return { d: roundedRect(x, y, w, h, ROUND_RECT_ARC) };
  }
}

// The node's main fill area, for analysis overlays clipped to a fraction.
function fillPathOf(node) {
  const { x, y, width: w, height: h } = node.prop;
  switch (baseClass(node.renderableClass)) {
    case 'EntitySet': return paddedRoundedRect(node.prop);
    case 'Gene': return geneHolder(x, y, w, h);
    default: return outlineOf(node).d;
  }
}

// Draws a node body: colours {fill, stroke}, plus an optional analysis fill
// {hitFill, fraction} drawn over part of the shape (DiagramJs draws the found
// share of complexes and sets from the left).
export function NodeBody({ node, colours, hitFill, fraction, disease }) {
  const p = node.prop;
  const { x, y, width: w, height: h } = p;
  const stroke = disease || colours.stroke;
  const dash = node.needDashedBorder ? DASH : undefined;
  const cls = baseClass(node.renderableClass);
  const common = { stroke, strokeWidth: NODE_LINE_WIDTH, strokeDasharray: dash };
  let body;
  switch (cls) {
    case 'EntitySet':
      body = <>
        <path d={paddedRoundedRect(p)} fill={colours.fill} {...common} />
        <path d={paddedRoundedRect(p, SEPARATION)} fill="none" {...common} />
      </>;
      break;
    case 'Gene': {
      const g = geneSymbol(x, y, w);
      body = <>
        <path d={geneHolder(x, y, w, h)} fill={colours.fill} stroke="none" />
        <path d={g.line} fill="none" stroke={stroke} strokeWidth={NODE_LINE_WIDTH} />
        <path d={g.arrow} fill={stroke} stroke={stroke} strokeWidth={NODE_LINE_WIDTH} />
      </>;
      break;
    }
    case 'ProcessNode':
    case 'EncapsulatedNode': {
      const o = outlineOf(node);
      body = <path d={o.d} fill="#FEFDFF" stroke={colours.fill} strokeWidth={PROCESS_INSET} />;
      break;
    }
    case 'Cell': {
      const nucleus = { x, y, width: w, height: h / 2 + 3 * CELL_SEPARATION };
      body = <>
        <path d={paddedRoundedRect(p, 0, 2 * ROUND_RECT_ARC)} fill={colours.fill} {...common} />
        <path d={paddedRoundedRect(p, CELL_SEPARATION, 2 * ROUND_RECT_ARC)} fill={colours.fill} {...common} />
        <path d={paddedRoundedRect(nucleus, 3 * CELL_SEPARATION, 2 * ROUND_RECT_ARC)} fill={colours.nucleusFill || colours.fill} {...common} />
      </>;
      break;
    }
    default:
      body = <path d={outlineOf(node).d} fill={colours.fill} {...common} />;
  }
  if (!hitFill) return <>{body}{node.isCrossed && cross(p, disease)}</>;
  const id = `rd-clip-${node.id}`;
  const fw = w * (fraction === undefined ? 1 : Math.max(0, Math.min(1, fraction)));
  return <>
    {body}
    <clipPath id={id}><rect x={x} y={y} width={fw} height={h} /></clipPath>
    <path d={fillPathOf(node)} fill={hitFill} stroke="none" clipPath={`url(#${id})`} />
    {cls !== 'Gene' && cls !== 'ProcessNode' && cls !== 'EncapsulatedNode' &&
      <path d={outlineOf(node).d} fill="none" {...common} />}
    {node.isCrossed && cross(p, disease)}
  </>;
}

function cross(p, colour) {
  return <path d={`M${p.x},${p.y}L${p.x + p.width},${p.y + p.height}M${p.x},${p.y + p.height}L${p.x + p.width},${p.y}`}
               stroke={colour || '#FF0000'} strokeWidth={NODE_LINE_WIDTH} fill="none" />;
}

// --- text (renderers/layout/abs/TextRenderer)

let measureCtx;
const widthCache = new Map();
export function textWidth(text, fontSize, bold = true) {
  const key = `${bold ? 'b' : ''}${fontSize}|${text}`;
  let w = widthCache.get(key);
  if (w !== undefined) return w;
  if (measureCtx === undefined) {
    try { measureCtx = document.createElement('canvas').getContext('2d'); } catch (_) { measureCtx = null; }
  }
  if (measureCtx) {
    measureCtx.font = `${bold ? 'bold ' : ''}${fontSize}px ${FONT_FAMILY}`;
    w = measureCtx.measureText(text).width;
  } else {
    w = text.length * fontSize * 0.6;
  }
  if (widthCache.size > 20000) widthCache.clear();
  widthCache.set(key, w);
  return w;
}

const BREAK_CHARS = new Set([':', '.', '-', ',', ')', '/', '+']);

function splitLongWord(lines, current, word, available, fs) {
  const curW = textWidth(current.s, fs);
  for (let i = word.length - 1; i >= 0; i--) {
    if (BREAK_CHARS.has(word[i])) {
      let first = word.slice(0, i + 1);
      const second = word.slice(i + 1);
      if (curW > 0) first += ' ';
      if (Math.floor(textWidth(current.s + first, fs)) <= Math.floor(available) + 1) {
        current.s = curW > 0 ? `${current.s} ${first}` : current.s + first;
        lines.push(current.s);
        current.s = '';
        if (textWidth(second, fs) > available) splitLongWord(lines, current, second, available, fs);
        else current.s = second;
        return;
      }
    }
    if (i === 0 && current.s.length > 0) {
      lines.push(current.s);
      current.s = '';
      splitLongWord(lines, current, word, available, fs);
      return;
    } else if (i === 0) {
      lines.push(word);
      return;
    }
  }
}

export function splitText(text, available, fs) {
  const lines = [];
  const current = { s: '' };
  for (const word of String(text).trim().split(' ')) {
    if (textWidth(word, fs) > available) { splitLongWord(lines, current, word, available, fs); continue; }
    if (!current.s.length) current.s = word;
    else if (Math.floor(textWidth(`${current.s} ${word}`, fs)) <= Math.floor(available) + 2) current.s += ` ${word}`;
    else { lines.push(current.s); current.s = word; }
  }
  if (current.s.length) lines.push(current.s);
  return lines;
}

// Lines of a label in a box, as TextRenderer.drawTextMultiLine lays them out.
function multiLine(text, box, padding, fs) {
  let lines = splitText(text, box.width - padding, fs);
  if (lines.length === 1) {
    lines = /^chembl/i.test(text) ? [text.slice(0, 6), text.slice(6)] : [text];
  }
  if (lines.length > MAX_LINES) lines = [...lines.slice(0, MAX_LINES - 1), '...'];
  return lines;
}

function TextLines({ lines, cx, cy, fs, fill, opacity }) {
  const y0 = cy - ((lines.length - 1) * fs) / 2;
  return (
    <text x={cx} y={y0} fontSize={fs} fontWeight="bold" fill={fill} textAnchor="middle"
          dominantBaseline="central" opacity={opacity} className="rd-label">
      {lines.map((l, i) => <tspan key={i} x={cx} y={y0 + i * fs}>{l}</tspan>)}
    </text>
  );
}

// A node's label, per class (each renderer's drawText).
export function NodeLabel({ node, fs, fill, opacity }) {
  const name = node.displayName;
  if (!name) return null;
  const p = node.prop;
  const cx = p.x + p.width / 2, cy = p.y + p.height / 2;
  const w = textWidth(name, fs);
  const cls = baseClass(node.renderableClass);
  let padding = TEXT_PADDING, single;
  if (cls === 'Chemical') {
    padding = p.width - 4 * TEXT_PADDING < 0 ? 0 : 2 * TEXT_PADDING;
    single = w <= p.width - 0.5 * padding;
  } else if (cls === 'ProcessNode' || cls === 'EncapsulatedNode') {
    padding = TEXT_PADDING * (cls === 'ProcessNode' ? 3 : 4.5);
    single = w <= p.width - 2 * padding;
  } else if (cls === 'Gene') {
    if (w <= p.width - 2 * TEXT_PADDING) {
      return <TextLines lines={[name]} cx={cx} cy={p.y + p.height * 0.75} fs={fs} fill={fill} opacity={opacity} />;
    }
    const box = { x: p.x, y: p.y + p.height / 2, width: p.width, height: p.height / 2 };
    return <TextLines lines={multiLine(name, box, TEXT_PADDING, fs)} cx={cx} cy={box.y + box.height / 2} fs={fs} fill={fill} opacity={opacity} />;
  } else {
    single = w <= p.width - 2 * TEXT_PADDING;
  }
  const lines = single ? [name] : multiLine(name, p, padding, fs);
  return <TextLines lines={lines} cx={cx} cy={cy} fs={fs} fill={fill} opacity={opacity} />;
}

// Subpathway (shadow) label: 5 times the label font, in the shadow's colour.
export function ShadowLabel({ shadow, fs, opacity }) {
  const name = shadow.displayName;
  if (!name || opacity <= 0) return null;
  const p = shadow.prop;
  const big = fs * 5;
  let padding = 2 * TEXT_PADDING;
  padding = p.width - padding * 2 < 0 ? 0 : padding;
  const lines = textWidth(name, big) <= p.width - 0.5 * padding ? [name] : multiLine(name, p, padding, big);
  return <TextLines lines={lines} cx={p.x + p.width / 2} cy={p.y + p.height / 2} fs={big} fill={shadow.colour} opacity={opacity} />;
}

// --- edges and shapes

export function segmentsPath(segments) {
  if (!segments || !segments.length) return '';
  return segments.map(s => `M${s.from.x},${s.from.y}L${s.to.x},${s.to.y}`).join('');
}

export function pts(points) {
  return points.map(p => `${p.x},${p.y}`).join(' ');
}

// Arrow heads, reaction boxes and the like (ShapeAbstractRenderer): filled
// with the line colour unless "empty", which fills them white.
export function EndShape({ shape, color, width = LINE.edge, fs = FONT_SIZE }) {
  if (!shape) return null;
  const fill = shape.empty ? '#FFFFFF' : color;
  const common = { stroke: color, strokeWidth: width };
  switch (shape.type) {
    case 'ARROW':
      return <polygon points={pts([shape.a, shape.b, shape.c])} fill={fill} {...common} />;
    case 'CIRCLE':
      return <circle cx={shape.c.x} cy={shape.c.y} r={shape.r} fill={fill} {...common} />;
    case 'DOUBLE_CIRCLE':
      return <>
        <circle cx={shape.c.x} cy={shape.c.y} r={shape.r} fill={fill} {...common} />
        <circle cx={shape.c.x} cy={shape.c.y} r={shape.r1} fill="none" {...common} />
      </>;
    case 'STOP':
      return <line x1={shape.a.x} y1={shape.a.y} x2={shape.b.x} y2={shape.b.y} {...common} />;
    case 'BOX': {
      const x = Math.min(shape.a.x, shape.b.x), y = Math.min(shape.a.y, shape.b.y);
      const w = Math.abs(shape.b.x - shape.a.x), h = Math.abs(shape.b.y - shape.a.y);
      return <>
        <rect x={x} y={y} width={w} height={h} fill={fill} {...common} />
        {shape.s && <text x={x + w / 2} y={y + h / 2} fontSize={fs} fontWeight="bold" textAnchor="middle"
                          dominantBaseline="central" fill={color}>{shape.s}</text>}
      </>;
    }
    default:
      return null;
  }
}

// --- analysis colours (AnalysisColours / ThreeColorGradient)

function hexRGB(h) {
  const n = parseInt(String(h).replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mixHex(a, b, t) {
  const A = hexRGB(a), B = hexRGB(b);
  const c = A.map((v, i) => Math.round(v + (B[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

// Returns value -> colour along the profile's expression gradient
// (min colour at the minimum, max colour at the maximum, via the stop colour
// when the profile has one).
export function expressionScale(profile, min, max) {
  const g = profile.expression.gradient;
  return v => {
    if (!(isFinite(min) && isFinite(max)) || max === min) return g.max;
    const t = Math.max(0, Math.min(1, (v - min) / (max - min)));
    if (!g.stop) return mixHex(g.min, g.max, t);
    return t < 0.5 ? mixHex(g.min, g.stop, t * 2) : mixHex(g.stop, g.max, (t - 0.5) * 2);
  };
}

export function expressionGradientCSS(profile, direction = 'to top') {
  const g = profile.expression.gradient;
  return `linear-gradient(${direction}, ${[g.min, g.stop, g.max].filter(Boolean).join(', ')})`;
}

// Styles for elements inside the <svg>, carried by exported SVGs.
export const SVG_CSS = `
.rd-svg text { font-family: ${FONT_FAMILY}; }
.rd-label { pointer-events: none; }
.rd-hit { stroke: transparent; stroke-width: 8; fill: none; }
`;
