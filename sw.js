// Service worker do WildTrack: garante que a app reabre sem Internet.
// Só trata ficheiros da própria app; mosaicos, meteorologia e Overpass seguem direto (a app guarda-os em IndexedDB).
const VERSION = 'wt-e49ce09285';
const CORE = [
  './',
  './index.html',
  './wildtrack.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches
      .open(VERSION)
      .then(c => Promise.all(CORE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {}))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches
      .keys()
      .then(ks => Promise.all(ks.filter(k => k.startsWith('wt-') && k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

function cacheKey(req) {
  const u = new URL(req.url);
  u.search = '';
  u.hash = '';
  return u.href;
}

async function fromCache(req) {
  const c = await caches.open(VERSION);
  return (
    (await c.match(cacheKey(req))) ||
    (req.mode === 'navigate'
      ? (await c.match(new URL('./index.html', self.registration.scope).href)) ||
        (await c.match(new URL('./wildtrack.html', self.registration.scope).href))
      : undefined)
  );
}

async function store(req, res) {
  if (res && res.ok && res.type === 'basic') {
    const c = await caches.open(VERSION);
    await c.put(cacheKey(req), res.clone());
  }
  return res;
}

// Páginas: rede primeiro (para receber atualizações) mas com limite de 4 s; sem rede ou rede lenta, usa a cópia guardada
async function page(req) {
  const net = fetch(req).then(r => store(req, r));
  const cached = await fromCache(req);
  if (!cached) return net;
  const slow = new Promise(r => setTimeout(() => r(cached), 4000));
  return Promise.race([net.catch(() => cached), slow]);
}

// Restantes ficheiros da app: cópia guardada primeiro, rede como recurso
async function asset(req) {
  const cached = await fromCache(req);
  if (cached) return cached;
  return fetch(req).then(r => store(req, r));
}

// "Partilhar com WildTrack": guarda os ficheiros recebidos e abre a aplicação no ecrã de importação
async function shareTarget(req) {
  try {
    const fd = await req.formData(),
      c = await caches.open('wt-share');
    let i = 0;
    for (const f of fd.getAll('file'))
      if (f && f.name)
        await c.put(
          new Request(
            new URL('./shared/' + Date.now() + '-' + i++ + '/' + encodeURIComponent(f.name), self.registration.scope)
              .href
          ),
          new Response(f)
        );
  } catch (e) {}
  return Response.redirect(new URL('./#/importar', self.registration.scope).href, 303);
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method === 'POST' && new URL(req.url).searchParams.has('share-target'))
    return e.respondWith(shareTarget(req));
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(req.mode === 'navigate' || /\.html$/.test(new URL(req.url).pathname) ? page(req) : asset(req));
});
