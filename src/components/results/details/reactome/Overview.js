import React, { useMemo, useRef } from 'react';
import { styleFor } from './draw';

const MAX_W = 170, MAX_H = 120;

// Thumbnail of the whole diagram with the visible area outlined. Clicking or
// dragging in it moves the main view.
export default function Overview({ layout, compartments, view, size, onCenter }) {
  const dw = Math.max(1, layout.maxX - layout.minX), dh = Math.max(1, layout.maxY - layout.minY);
  const k = Math.min(MAX_W / dw, MAX_H / dh);
  const w = Math.round(dw * k), h = Math.round(dh * k);
  const dragging = useRef(false);
  const svgRef = useRef(null);

  const thumb = useMemo(() => (
    <g transform={`scale(${k}) translate(${-layout.minX},${-layout.minY})`}>
      {compartments.map(c => (
        <rect key={c.id} x={c.prop.x} y={c.prop.y} width={c.prop.width} height={c.prop.height}
              fill="#fff4e0" stroke="#f0a35e" strokeWidth={2 / k} />
      ))}
      {layout.nodes.map(n => n.prop && (
        <rect key={n.id} x={n.prop.x} y={n.prop.y} width={n.prop.width} height={n.prop.height}
              fill={styleFor(n.renderableClass).stroke} opacity={0.7} />
      ))}
    </g>
  ), [layout, compartments, k]);

  const toDiagram = e => {
    const r = svgRef.current.getBoundingClientRect();
    return { x: layout.minX + (e.clientX - r.left) / k, y: layout.minY + (e.clientY - r.top) / k };
  };
  const onDown = e => {
    e.stopPropagation();
    dragging.current = true;
    try { svgRef.current.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    const p = toDiagram(e);
    onCenter(p.x, p.y);
  };
  const onMove = e => {
    if (!dragging.current) return;
    const p = toDiagram(e);
    onCenter(p.x, p.y);
  };
  const onUp = e => {
    dragging.current = false;
    try { svgRef.current.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  };

  // visible region, in diagram coordinates
  const vx = -view.x / view.k, vy = -view.y / view.k;
  const vw = size.w / view.k, vh = size.h / view.k;

  return (
    <div className="rd-overview" title="Overview: click or drag to move the view">
      <svg ref={svgRef} width={w} height={h} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
           onPointerCancel={onUp}>
        <rect width={w} height={h} fill="#fff" />
        {thumb}
        <rect x={(vx - layout.minX) * k} y={(vy - layout.minY) * k} width={vw * k} height={vh * k}
              fill="rgba(30,136,229,0.12)" stroke="#1e88e5" strokeWidth={1.5} />
      </svg>
    </div>
  );
}
