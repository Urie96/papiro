import { html } from 'htm/preact';
import { useState, useRef } from 'preact/hooks';
import { t, tn } from './i18n';
import { Icon } from './icons';
import { store, here, touch, tick, toast, upload, buzz } from './core';

// Todo ocurre en el teléfono (canvas): el servidor recibe un PDF normal y le hace OCR como a cualquier otro.

/** Esquinas del papel en una imagen pequeña: el papel suele ser la mancha clara más grande. */
function findPaper(img) {
  const S = 320, k = Math.min(1, S / Math.max(img.width, img.height)), w = Math.max(8, Math.round(img.width * k)), h = Math.max(8, Math.round(img.height * k));
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data, lum = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) lum[i] = px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114;
  // desenfoque 5×5 (dos pasadas de caja) para que el texto no parta el papel en pedazos
  const blur = (src) => { const out = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w && Y < h) { s += src[Y * w + X]; n++; } } out[y * w + x] = s / n; } return out; };
  const L = blur(blur(lum));
  // umbral de Otsu sobre los píxeles entre lo y hi
  const otsu = (lo, hi) => {
    const hist = new Array(256).fill(0); let n = 0; for (const v of L) if (v >= lo && v < hi) { hist[v | 0]++; n++; }
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, th = (lo + hi) / 2;
    for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += i * hist[i]; const d = sB / wB - (sum - sB) / wF, v = wB * wF * d * d; if (v > best) { best = v; th = i; } }
    return th;
  };
  // componente clara más grande (BFS) para un umbral
  const seen = new Uint8Array(w * h), q = new Int32Array(w * h);
  const largest = (th) => {
    seen.fill(0); let bestPix = null;
    for (let i = 0; i < w * h; i++) {
      if (seen[i] || L[i] <= th) continue;
      let head = 0, tail = 0; q[tail++] = i; seen[i] = 1;
      while (head < tail) { const j = q[head++], x = j % w, y = (j / w) | 0;
        for (const m of [x + 1 < w ? j + 1 : -1, x > 0 ? j - 1 : -1, y + 1 < h ? j + w : -1, y > 0 ? j - w : -1]) if (m >= 0 && !seen[m] && L[m] > th) { seen[m] = 1; q[tail++] = m; } }
      if (!bestPix || tail > bestPix.length) bestPix = q.slice(0, tail);
    }
    return bestPix;
  };
  // esquinas (extremos de x+y y x−y) y cuánto llena la mancha su cuadrilátero: una hoja lo llena casi entero
  const corners = (pix) => {
    let tl, tr, br, bl, a = Infinity, b = -Infinity, c2 = -Infinity, d = Infinity;
    for (const j of pix) { const x = j % w, y = (j / w) | 0; if (x + y < a) { a = x + y; tl = [x, y]; } if (x + y > b) { b = x + y; br = [x, y]; } if (x - y > c2) { c2 = x - y; tr = [x, y]; } if (x - y < d) { d = x - y; bl = [x, y]; } }
    const quad = [tl, tr, br, bl], area = Math.abs(quad.reduce((s, p, i) => { const n = quad[(i + 1) % 4]; return s + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;
    return { quad, fill: pix.length / Math.max(1, area), n: pix.length };
  };
  const full = [[0.04, 0.04], [0.96, 0.04], [0.96, 0.96], [0.04, 0.96]].map(([x, y]) => [x * img.width, y * img.height]);
  // Primero el umbral normal; si una sombra parte la hoja en dos, un segundo umbral más bajo la junta.
  const t1 = otsu(0, 256), t2 = otsu(0, t1);
  const cands = [t1, t2].map((th) => largest(th)).filter(Boolean).map(corners).filter((c) => c.n > w * h * 0.12 && c.n < w * h * 0.97 && c.fill > 0.82);
  if (!cands.length) return full;
  const [tl, tr, br, bl] = cands.sort((x, y) => y.n - x.n)[0].quad;
  return [tl, tr, br, bl].map(([x, y]) => [(x + 0.5) / k, (y + 0.5) / k]);
}

/** Matriz 3×3 que lleva el rectángulo de salida (w×h) al cuadrilátero de la foto. */
function homography(w, h, quad) {
  const src = [[0, 0], [w, 0], [w, h], [0, h]], A = [], B = [];
  for (let i = 0; i < 4; i++) { const [x, y] = src[i], [u, v] = quad[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v); }
  for (let c = 0; c < 8; c++) { let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; B[r] -= f * B[c]; } }
  const m = B.map((v, i) => v / A[i][i]); return [...m, 1];
}

/** Endereza el papel y aplica el filtro (documento: blanco limpio y texto marcado; byn; original). */
function flatten(img, quad, filter, maxSide = 2000) {
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
  let W = Math.max(dist(quad[0], quad[1]), dist(quad[3], quad[2])), H = Math.max(dist(quad[0], quad[3]), dist(quad[1], quad[2]));
  const k = Math.min(1, maxSide / Math.max(W, H)); W = Math.max(50, Math.round(W * k)); H = Math.max(50, Math.round(H * k));
  const sc = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }), sg = sc.getContext('2d', { willReadFrequently: true });
  sg.drawImage(img, 0, 0); const S = sg.getImageData(0, 0, img.width, img.height).data, SW = img.width, SH = img.height;
  const out = Object.assign(document.createElement('canvas'), { width: W, height: H }), og = out.getContext('2d'), O = og.createImageData(W, H), D = O.data;
  const [a, b, c, d, e, f, g, h] = homography(W, H, quad);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const z = g * x + h * y + 1, u = (a * x + b * y + c) / z, v = (d * x + e * y + f) / z;
    const x0 = Math.max(0, Math.min(SW - 2, u | 0)), y0 = Math.max(0, Math.min(SH - 2, v | 0)), fx = Math.min(1, Math.max(0, u - x0)), fy = Math.min(1, Math.max(0, v - y0));
    const i00 = (y0 * SW + x0) * 4, i10 = i00 + 4, i01 = i00 + SW * 4, i11 = i01 + 4, o = (y * W + x) * 4;
    for (let ch = 0; ch < 3; ch++) D[o + ch] = (S[i00 + ch] * (1 - fx) + S[i10 + ch] * fx) * (1 - fy) + (S[i01 + ch] * (1 - fx) + S[i11 + ch] * fx) * fy;
    D[o + 3] = 255;
  }
  if (filter !== 'original') {
    // Fondo de papel por zonas: la imagen reducida (con el máximo de sus vecinos, para que el texto no
    // cuente) y ampliada de nuevo. Dividir por él quita sombras y el tono del papel; lo que queda cerca
    // del blanco se vuelve blanco puro (adiós al grano) y la tinta se oscurece.
    const sw = Math.max(4, Math.round(W / 22)), sh = Math.max(4, Math.round(H / 22));
    const small = Object.assign(document.createElement('canvas'), { width: sw, height: sh }), smg = small.getContext('2d', { willReadFrequently: true });
    smg.imageSmoothingQuality = 'high'; og.putImageData(O, 0, 0); smg.drawImage(out, 0, 0, W, H, 0, 0, sw, sh);
    const sd = smg.getImageData(0, 0, sw, sh), sp = sd.data, lumS = new Float32Array(sw * sh);
    for (let k = 0; k < sw * sh; k++) lumS[k] = sp[k * 4] * 0.299 + sp[k * 4 + 1] * 0.587 + sp[k * 4 + 2] * 0.114;
    // cierre (máximo y luego mínimo): el texto desaparece del fondo, pero el borde de una sombra se queda donde está
    const pass = (src, pick) => { const dst = new Float32Array(sw * sh); for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) { let m = pick === Math.max ? 0 : 255; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < sw && Y < sh) m = pick(m, src[Y * sw + X]); } dst[y * sw + x] = m; } return dst; };
    const closed = pass(pass(lumS, Math.max), Math.min);
    for (let k = 0; k < sw * sh; k++) sp[k * 4] = sp[k * 4 + 1] = sp[k * 4 + 2] = closed[k];
    smg.putImageData(sd, 0, 0);
    const bgc = Object.assign(document.createElement('canvas'), { width: W, height: H }), bgg = bgc.getContext('2d', { willReadFrequently: true });
    bgg.imageSmoothingQuality = 'high'; bgg.drawImage(small, 0, 0, W, H); const BG = bgg.getImageData(0, 0, W, H).data;
    const bw = filter === 'bw', white = 0.86, ink = bw ? 0.45 : 0.3;
    for (let i = 0; i < W * H * 4; i += 4) {
      const l = D[i] * 0.299 + D[i + 1] * 0.587 + D[i + 2] * 0.114, r = l / Math.max(24, BG[i]);
      const t2 = Math.max(0, Math.min(1, (r - ink) / (white - ink))), v = 255 * (bw ? t2 * t2 : Math.pow(t2, 1.35));
      if (bw || t2 >= 1) { D[i] = D[i + 1] = D[i + 2] = v; continue; }
      // en color, la tinta conserva su tono (firmas azules, sellos rojos): se escala sin desaturar
      const k = v / Math.max(1, l); D[i] = Math.min(255, D[i] * k); D[i + 1] = Math.min(255, D[i + 1] * k); D[i + 2] = Math.min(255, D[i + 2] * k);
    }
  }
  og.putImageData(O, 0, 0);
  return out;
}

/** PDF mínimo con una imagen JPEG por página (A4 de ancho, alto proporcional). */
async function makePdf(canvases) {
  const enc = new TextEncoder(), parts = [], offsets = [];
  let len = 0; const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
  const obj = (n, body) => { offsets[n] = len; push(`${n} 0 obj\n`); body(); push('\nendobj\n'); };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const n = canvases.length, kids = canvases.map((_, i) => `${3 + i * 3} 0 R`).join(' ');
  obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
  obj(2, () => push(`<< /Type /Pages /Kids [${kids}] /Count ${n} >>`));
  for (let i = 0; i < n; i++) {
    const cv = canvases[i], blob: any = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.82)), jpg = new Uint8Array(await blob.arrayBuffer());
    const pw = 595.28, ph = +(pw * cv.height / cv.width).toFixed(2), page = 3 + i * 3, img = page + 1, content = page + 2, draw = `q ${pw} 0 0 ${ph} 0 0 cm /Im0 Do Q`;
    obj(page, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pw} ${ph}] /Resources << /XObject << /Im0 ${img} 0 R >> >> /Contents ${content} 0 R >>`));
    obj(img, () => { push(`<< /Type /XObject /Subtype /Image /Width ${cv.width} /Height ${cv.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`); push(jpg); push('\nendstream'); });
    obj(content, () => push(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
  }
  const xref = len, count = 3 + n * 3;
  push(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let i = 1; i < count; i++) push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

async function loadPhoto(file) {
  const bmp = await createImageBitmap(file);
  // Las fotos enormes se reducen a 3000 px: más que suficiente para OCR y dentro del límite de canvas de iOS.
  const k = Math.min(1, 3000 / Math.max(bmp.width, bmp.height));
  if (k === 1) return bmp;
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * k), height: Math.round(bmp.height * k) });
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
  return c;
}
function rotate90(img, quad) {
  const c = Object.assign(document.createElement('canvas'), { width: img.height, height: img.width }), g = c.getContext('2d');
  g.translate(img.height, 0); g.rotate(Math.PI / 2); g.drawImage(img, 0, 0);
  return [c, [quad[3], quad[0], quad[1], quad[2]].map(([x, y]) => [img.height - y, x])];
}

export function Scanner() {
  const [pages, setPages] = useState([]), [edit, setEdit] = useState(null), [busy, setBusy] = useState(''), [filter, setFilter] = useState(localStorage.scanFilter || 'doc');
  const folder = here(), stage = useRef<any>(), drag = useRef(null);
  const close = () => store.set({ scan: false });
  const shoot = () => {
    const i = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*', multiple: true });
    if (touch) i.capture = 'environment';
    i.onchange = async () => {
      const files = [...i.files]; if (!files.length) return;
      setBusy(t('Finding the edges…'));
      try {
        for (const [n, f] of files.entries()) {
          const img = await loadPhoto(f), quad = findPaper(img);
          if (files.length === 1) { setEdit({ img, quad, index: null }); break; }
          const out = flatten(img, quad, filter); setPages((p) => [...p, { img, quad, out, filter }]);
          setBusy(t('Page {n} of {total}…', { n: n + 2, total: files.length }));
        }
      } catch (e) { toast(t('That photo couldn’t be read'), 'bad'); }
      setBusy('');
    };
    i.click();
  };
  const accept = async () => {
    setBusy(t('Straightening…')); await tick(30);
    const out = flatten(edit.img, edit.quad, filter), page = { img: edit.img, quad: edit.quad, out, filter };
    setPages((p) => (edit.index == null ? [...p, page] : p.map((x, i) => (i === edit.index ? page : x))));
    setEdit(null); setBusy(''); buzz();
  };
  const save = async () => {
    setBusy(t('Making the PDF…')); await tick(30);
    try {
      const pdf = await makePdf(pages.map((p) => p.out)), d = new Date(), pad = (x) => String(x).padStart(2, '0');
      const name = `${t('Scan')} ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.pdf`;
      close(); await upload([new File([pdf], name, { type: 'application/pdf' })]);
    } catch (e) { toast(e.message, 'bad'); setBusy(''); }
  };
  // arrastrar las esquinas
  const toImg = (e) => { const r = stage.current.getBoundingClientRect(), k = edit.img.width / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k]; };
  const onDown = (i) => (e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = i; };
  const onMove = (e) => { if (drag.current == null || !edit) return; const [x, y] = toImg(e); const q = edit.quad.map((p, i) => (i === drag.current ? [Math.max(0, Math.min(edit.img.width, x)), Math.max(0, Math.min(edit.img.height, y))] : p)); setEdit({ ...edit, quad: q }); };
  const onUp = () => { drag.current = null; };
  const setF = (f) => { setFilter(f); localStorage.scanFilter = f; };
  const filters = [['doc', t('Document')], ['bw', t('B&W')], ['original', t('Original')]];
  if (edit) {
    const W = edit.img.width, H = edit.img.height, pts = edit.quad.map((p) => p.join(',')).join(' ');
    return html`<div class="scanner"><div class="scan-bar"><button class="btn ghost" onClick=${() => setEdit(null)}>${t('Cancel')}</button><b class="grow">${t('Adjust the corners')}</b>
        <button class="btn icon ghost" title=${t('Rotate')} onClick=${() => { const [img, quad] = rotate90(edit.img, edit.quad); setEdit({ ...edit, img, quad }); }}><${Icon} n="restore" /></button></div>
      <div class="scan-stage"><div class="scan-photo" ref=${stage} style=${`aspect-ratio:${W}/${H}`} onPointerMove=${onMove} onPointerUp=${onUp} onPointerCancel=${onUp}>
        <canvas ref=${(c) => { const key = String(edit.img.__k ||= Math.random()); if (c && c.dataset.k !== key) { c.width = W; c.height = H; c.getContext('2d').drawImage(edit.img, 0, 0); c.dataset.k = key; } }} />
        <svg viewBox=${`0 0 ${W} ${H}`} preserveAspectRatio="none"><polygon points=${pts} /></svg>
        ${edit.quad.map(([x, y], i) => html`<span class="corner" style=${`left:${(x / W) * 100}%;top:${(y / H) * 100}%`} onPointerDown=${onDown(i)} />`)}</div></div>
      <div class="scan-foot"><div class="seg">${filters.map(([k, l]) => html`<button class=${filter === k ? 'on' : ''} onClick=${() => setF(k)}>${l}</button>`)}</div>
        <button class="btn primary" disabled=${!!busy} onClick=${accept}>${busy ? html`<span class="spinner" />` : html`<${Icon} n="check" />`}${t('Use this page')}</button></div></div>`;
  }
  return html`<div class="scanner"><div class="scan-bar"><button class="btn ghost" onClick=${close}>${t('Cancel')}</button>
      <b class="grow">${pages.length ? tn(pages.length, '{n} page', '{n} pages') : t('Scan a document')}</b>
      ${pages.length > 0 && html`<button class="btn primary" disabled=${!!busy} onClick=${save}><${Icon} n="upload" />${t('Save PDF')}</button>`}</div>
    <div class="scan-pages scroll">${pages.map((p, i) => html`<div class="scan-page" key=${i}>
        <img src=${p.url || (p.url = p.out.toDataURL('image/jpeg', 0.6))} alt="" onClick=${() => setEdit({ img: p.img, quad: p.quad, index: i })} />
        <span class="num">${i + 1}</span><button class="del" title=${t('Remove')} onClick=${() => setPages(pages.filter((_, j) => j !== i))}><${Icon} n="x" /></button></div>`)}
      <button class="scan-add" onClick=${shoot}><span class="ico"><${Icon} n="camera" /></span><b>${pages.length ? t('Add a page') : t('Open the camera')}</b>
        <small>${pages.length ? t('Tap a page to fix its corners') : t('Papiro finds the edges, straightens the page and joins several into one PDF.')}</small></button></div>
    ${folder && html`<p class="scan-dest"><${Icon} n="folder" />${t('It will be saved in “{name}”', { name: folder.name })}</p>`}
    ${busy && html`<div class="scan-busy"><span class="spinner" />${busy}</div>`}</div>`;
}

