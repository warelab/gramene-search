import React, { useMemo, useRef } from 'react';
import { classColours, baseClass, segmentsPath } from './draw';

// DiagramJs thumbnail (thumbnail/diagram/DiagramThumbnail): 75px high, white,
// grey border, bottom left; the area outside the view is greyed and the view
// framed in black. Clicking or dragging in it moves the main view.
const HEIGHT = 75;
const FRAME = 40;

export default function Overview({ layout, compartments, view, size, onCenter, profile }) {
  const dw = Math.max(1, layout.maxX - layout.minX) + FRAME, dh = Math.max(1, layout.maxY - layout.minY) + FRAME;
  const k = HEIGHT / dh;
  const w = Math.ceil(dw * k), h = HEIGHT;
  const ox = FRAME / 2 - layout.minX, oy = FRAME / 2 - layout.minY;
  const dragging = useRef(false);
  const svgRef = useRef(null);

  const thumb = useMemo(() => (
    <g transform={`scale(${k}) translate(${ox},${oy})`}>
      {compartments.map(c => (
        <rect key={c.id} x={c.prop.x} y={c.prop.y} width={c.prop.width} height={c.prop.height}
              fill={profile.compartment.fill} stroke={profile.compartment.stroke} strokeWidth={1 / k} />
      ))}
      {layout.edges.map(e => (
        <path key={`e${e.id}`} d={segmentsPath(e.segments)} stroke="#000" strokeWidth={Math.max(0.15, k) / k} fill="none" />
      ))}
      {layout.nodes.map(n => {
        if (!n.prop || n.trivial) return null;
        const c = classColours(profile, baseClass(n.renderableClass));
        return <rect key={n.id} x={n.prop.x} y={n.prop.y} width={n.prop.width} height={n.prop.height}
                     fill={c.fill} stroke={c.stroke} strokeWidth={Math.max(0.15, k) / k} />;
      })}
    </g>
  ), [layout, compartments, k, ox, oy, profile]);

  const toDiagram = e => {
    const r = svgRef.current.getBoundingClientRect();
    return { x: (e.clientX - r.left) / k - ox, y: (e.clientY - r.top) / k - oy };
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

  // visible region, in thumbnail pixels
  const fx = (-view.x / view.k + ox) * k, fy = (-view.y / view.k + oy) * k;
  const fw = (size.w / view.k) * k, fh = (size.h / view.k) * k;

  return (
    <div className="rd-overview" style={{ width: w, height: h }}>
      <svg ref={svgRef} width={w} height={h} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}
           onPointerCancel={onUp}>
        {thumb}
        <path fillRule="evenodd" fill="rgba(200,200,200,0.4)"
              d={`M0,0H${w}V${h}H0Z M${fx},${fy}h${fw}v${fh}h${-fw}Z`} />
        <rect x={fx} y={fy} width={fw} height={fh} fill="none" stroke="#000" strokeWidth={0.5} />
      </svg>
    </div>
  );
}
