import { SVG_CSS } from './draw';

const XMLNS = 'http://www.w3.org/2000/svg';

// Standalone SVG of the whole diagram: the live drawing layer, re-framed to
// the diagram bounds, with the diagram styles embedded.
export function diagramSVG(layerEl, layout, pad = 20) {
  const w = Math.ceil(layout.maxX - layout.minX + 2 * pad);
  const h = Math.ceil(layout.maxY - layout.minY + 2 * pad);
  const svg = document.createElementNS(XMLNS, 'svg');
  svg.setAttribute('xmlns', XMLNS);
  svg.setAttribute('width', w);
  svg.setAttribute('height', h);
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('class', 'rd-svg');
  const style = document.createElementNS(XMLNS, 'style');
  style.textContent = SVG_CSS;
  svg.appendChild(style);
  const bg = document.createElementNS(XMLNS, 'rect');
  bg.setAttribute('width', w);
  bg.setAttribute('height', h);
  bg.setAttribute('fill', '#fff');
  svg.appendChild(bg);
  const g = layerEl.cloneNode(true);
  g.setAttribute('transform', `translate(${pad - layout.minX},${pad - layout.minY})`);
  svg.appendChild(g);
  return { text: new XMLSerializer().serializeToString(svg), width: w, height: h };
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadSVG(layerEl, layout, name) {
  const { text } = diagramSVG(layerEl, layout);
  download(new Blob([text], { type: 'image/svg+xml' }), `${name}.svg`);
}

export function downloadPNG(layerEl, layout, name) {
  const { text, width, height } = diagramSVG(layerEl, layout);
  // Up to 2x, but keep the canvas within what browsers will allocate.
  const scale = Math.max(0.25, Math.min(2, 8000 / Math.max(width, height)));
  const img = new Image();
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  return new Promise((resolve, reject) => {
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const ctx = canvas.getContext('2d');
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      canvas.toBlob(blob => {
        if (blob) { download(blob, `${name}.png`); resolve(); }
        else reject(new Error('PNG export failed'));
      }, 'image/png');
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('PNG export failed')); };
    img.src = url;
  });
}
