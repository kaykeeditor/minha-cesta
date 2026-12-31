// Guarda o app para abrir sem internet. Mude o número a cada versão, senão o iPhone fica na antiga.
const VERSAO = 'cesta-1.6.1';
const TUDO = ['./', 'index.html', 'estilo.css', 'app.js', 'logica.js', 'leitor.js', 'terceiros/zxing-browser.min.js', 'manifest.webmanifest', 'icone-180.png', 'icone-192.png', 'icone-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(VERSAO).then(c => c.addAll(TUDO.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('cesta-') && k !== VERSAO).map(k => caches.delete(k)))).then(() => self.clients.claim())));
// O leitor de etiqueta é grande: só baixa quando for usado e fica guardado fora da versão do app. Mude o número se trocar os arquivos.
const guardarLeitor = async r => { const c = await caches.open('leitor-1'), t = await c.match(r); if (t) return t; const n = await fetch(r); if (n.ok) await c.put(r, n.clone()); return n; };
self.addEventListener('fetch', e => {
  if (e.request.method === 'GET' && e.request.url.startsWith(new URL('terceiros/ler-texto/', location).href)) return e.respondWith(guardarLeitor(e.request));
  if (e.request.method === 'GET' && new URL(e.request.url).origin === location.origin) e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
