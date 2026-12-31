// Lê o texto de uma foto, tudo no aparelho: acha as linhas (det) e lê cada uma (rec). Modelos PaddleOCR.
import * as ort from './terceiros/ler-texto/ort.js';
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = { wasm: new URL('./terceiros/ler-texto/ort-wasm-simd-threaded.wasm', import.meta.url).href };
const abrir = n => ort.InferenceSession.create(new URL('./terceiros/ler-texto/' + n, import.meta.url).href, { executionProviders: ['wasm'] });
const LADO = 640, CORTE = .4, VAO = 7; // medidos em 33 fotos reais de etiquetas
let pronto;
const carregar = () => pronto ||= Promise.all([abrir('acha.onnx'), abrir('le.onnx'), fetch(new URL('./terceiros/ler-texto/letras.txt', import.meta.url)).then(r => r.text())])
  .then(([det, rec, t]) => ({ det, rec, letras: ['', ...t.split('\n'), ' '] })).catch(e => { pronto = null; throw e; });

const tela = (w, h) => { const c = new OffscreenCanvas(w, h); return [c, c.getContext('2d', { willReadFrequently: true })]; };
function tensor(ctx, w, h, media, desvio) {
  const d = ctx.getImageData(0, 0, w, h).data, n = w * h, f = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) f[c * n + i] = (d[i * 4 + 2 - c] / 255 - media[c]) / desvio[c]; // os modelos usam azul, verde, vermelho
  return new ort.Tensor('float32', f, [1, 3, h, w]);
}
const rodar = async (s, t) => { const r = await s.run({ [s.inputNames[0]]: t }); return r[s.outputNames[0]]; };

// Cada mancha do mapa vira um retângulo inclinado: testa ângulos e fica com o de menor área.
function caixas(p, w, h) {
  const visto = new Uint8Array(w * h), r = [];
  for (let i = 0; i < w * h; i++) {
    if (visto[i] || p[i] < .3) continue;
    const fila = [i], borda = []; let soma = 0; visto[i] = 1;
    for (let q = 0; q < fila.length; q++) {
      const k = fila[q], x = k % w, y = k / w | 0; let fora = false; soma += p[k];
      for (let dy = -1; dy < 2; dy++) for (let dx = -1; dx < 2; dx++) {
        const a = x + dx, b = y + dy, j = b * w + a;
        if (a < 0 || b < 0 || a >= w || b >= h || p[j] < .3) fora = true; else if (!visto[j]) { visto[j] = 1; fila.push(j); }
      }
      if (fora) borda.push(x, y);
    }
    if (fila.length < 12 || soma / fila.length < .5) continue;
    let m;
    for (let g = -45; g < 45; g += 3) {
      const c = Math.cos(g * Math.PI / 180), s = Math.sin(g * Math.PI / 180); let a = 1e9, b = -1e9, d = 1e9, e = -1e9;
      for (let k = 0; k < borda.length; k += 2) { const u = borda[k] * c + borda[k + 1] * s, v = borda[k + 1] * c - borda[k] * s; if (u < a) a = u; if (u > b) b = u; if (v < d) d = v; if (v > e) e = v; }
      const L = b - a + 1, A = e - d + 1; if (!m || L * A < m.area) m = { area: L * A, L, A, g: g * Math.PI / 180, x: ((a + b) * c - (d + e) * s) / 2, y: ((a + b) * s + (d + e) * c) / 2 };
    }
    const folga = m.area * 1.6 / (m.L + m.A); // o modelo marca só o miolo da linha
    m.L += folga; m.A += folga;
    if (m.L > m.A * .8 && m.A > 6) r.push(m);
  }
  return r;
}
// Meio de cada vão entre palavras: colunas sem tinta, mais largas que o espaço entre letras.
function brancos(d, w) {
  const v = new Float32Array(w), r = [];
  for (let x = 0; x < w; x++) { let a = 255, b = 0; for (let y = 10; y < 38; y++) { const k = (y * w + x) * 4, l = d[k] * .3 + d[k + 1] * .6 + d[k + 2] * .1; if (l < a) a = l; if (l > b) b = l; } v[x] = b - a; }
  const corte = [...v].sort((a, b) => a - b)[w * .8 | 0] * CORTE;
  for (let x = 0, n = 0; x <= w; x++) { if (x < w && v[x] < corte) { n++; continue; } if (n >= VAO && x < w && x > n) r.push(x - n / 2); n = 0; }
  return r;
}
async function ler(img) {
  const { det, rec, letras } = await carregar(), k = Math.min(1, LADO / Math.max(img.width, img.height));
  const w = Math.max(32, Math.round(img.width * k / 32) * 32), h = Math.max(32, Math.round(img.height * k / 32) * 32), [, g] = tela(w, h);
  g.drawImage(img, 0, 0, w, h);
  const mapa = await rodar(det, tensor(g, w, h, [.485, .456, .406], [.229, .224, .225])), fx = img.width / w, fy = img.height / h, linhas = [];
  for (const b of caixas(mapa.data, w, h).sort((a, b) => b.area - a.area).slice(0, 60)) {
    const L = b.L * fx, A = b.A * fy, lw = Math.min(1600, Math.max(48, Math.round(48 * L / A))), [, c] = tela(lw, 48);
    c.scale(lw / L, 48 / A); c.translate(L / 2, A / 2); c.rotate(-b.g); c.translate(-b.x * fx, -b.y * fy); c.drawImage(img, 0, 0);
    const vaos = brancos(c.getImageData(0, 0, lw, 48).data, lw);
    const o = await rodar(rec, tensor(c, lw, 48, [.5, .5, .5], [.5, .5, .5])), [, T, N] = o.dims; let texto = '', antes = 0, nota = 0, q = 0, v = 0;
    for (let t = 0; t < T; t++) {
      let m = 0; for (let n = 1; n < N; n++) if (o.data[t * N + n] > o.data[t * N + m]) m = n;
      if (m && m !== antes) {
        let vao = false; while (v < vaos.length && vaos[v] < (t + .5) / T * lw) { vao = true; v++; }
        const l = letras[m] ?? '';
        if (vao && texto && !(/[\d.,]$/.test(texto) && /[\d.,]/.test(l))) texto += ' '; // o modelo gruda as palavras
        texto += l; nota += o.data[t * N + m]; q++;
      }
      antes = m;
    }
    if (q && nota / q > .5) linhas.push({ texto: texto.replace(/\s+/g, ' ').trim(), nota: nota / q, x: b.x * fx, y: b.y * fy, l: L, a: A, g: b.g });
  }
  return linhas;
}
onmessage = async e => {
  try { postMessage({ id: e.data.id, linhas: await ler(e.data.img) }); } catch (x) { postMessage({ id: e.data.id, erro: String(x) }); }
};
