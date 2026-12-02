/** Colors and fonts baked into exported files (always the light, print-friendly palette). */
const EXPORT_STYLE = `
svg { --ink:#18222f; --plan-bg:#ffffff; --dim:#5b6b7f; --accent:#18222f; --accent-soft:transparent; --muted:#6b7686; --grid:#eef1f5; }
text { font-family: "IBM Plex Sans", "Helvetica Neue", Arial, sans-serif; }
text.mono { font-variant-numeric: tabular-nums; }
`;

function serialize(svg: SVGSVGElement): { text: string; w: number; h: number } {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll('.ui-only').forEach(n => n.remove());
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = EXPORT_STYLE;
  clone.insertBefore(style, clone.firstChild);
  const vb = svg.viewBox.baseVal;
  const scale = 2400 / Math.max(vb.width, vb.height);
  const w = Math.round(vb.width * scale);
  const h = Math.round(vb.height * scale);
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(w));
  clone.setAttribute('height', String(h));
  return { text: new XMLSerializer().serializeToString(clone), w, h };
}

function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportSvg(svg: SVGSVGElement) {
  save(new Blob([serialize(svg).text], { type: 'image/svg+xml' }), 'walk-in-plan.svg');
}

export function exportPng(svg: SVGSVGElement, caption: string) {
  const { text, w, h } = serialize(svg);
  const img = new Image();
  img.onload = () => {
    const lines = caption.split('\n');
    const lh = 34;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h + lines.length * lh + 60;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, w, h);
    ctx.fillStyle = '#18222f';
    ctx.font = '26px "IBM Plex Mono", Menlo, monospace';
    lines.forEach((line, i) => ctx.fillText(line, 60, h + 20 + (i + 1) * lh));
    canvas.toBlob(b => b && save(b, 'walk-in-plan.png'), 'image/png');
  };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
}
