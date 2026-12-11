// ============ PÁGINA DEL CLIENTE ============
import { db, auth, docs, priceOrder, configured, DEFAULT_CENTER, $, esc, money, LS, toast, okImg, pic, ST, makeT, isOpen, hoursTxt, errText, leafletIcon, makeMap, modal, closeModal, inArea, clampToArea, sendReceipt, applyTheme } from './shared/lib.js?v=12';
import { fire } from './shared/fire.js?v=11';

const S = { settings: {}, products: [], promos: [], loaded: false, view: 'menu', cat: 'Todo', q: '', cart: LS.get('cart', []), coupon: null, zone: -1, order: null, mine: [], pin: null, maps: {} };
const T = makeT(() => S.settings);
const zones = () => (Array.isArray(S.settings.zones) ? S.settings.zones : []);
const saveCart = () => LS.set('cart', S.cart);
const cartCount = () => S.cart.reduce((a, i) => a + i.qty, 0);
const cartSub = () => S.cart.reduce((a, i) => a + i.unit * i.qty, 0);
function fee() { const z = zones(); if (z.length) { const x = z[S.zone]; return x ? Number(x.p) || 0 : 0; } return Number(S.settings.fee) || 0; }
function discount(sub) {
  const c = S.coupon; if (!c) return { d: 0, free: false };
  if (sub < (Number(c.min) || 0)) return { d: 0, free: false, why: `El cupón pide compra mínima de ${money(c.min)}` };
  if (c.type === 'envio') return { d: 0, free: true };
  if (c.type === 'pct') return { d: Math.round(sub * (Number(c.value) || 0) / 100), free: false };
  return { d: Math.min(sub, Number(c.value) || 0), free: false };
}
function totals() { const sub = cartSub(), dc = discount(sub), f = dc.free ? 0 : fee(); return { sub, d: dc.d, f, why: dc.why, total: Math.max(0, sub - dc.d + f) }; }
const STX = () => ST.map(([k, l, d]) => [k, T('st_' + k) || l, T('std_' + k) || d]);
// Corta la foto de "Arma tu hamburguesa" en sus capas reales, buscando las franjas
// transparentes (o más angostas) entre ingredientes, y las hace caer una por una.
const layerCache = {};
function layersFor(src) {
  if (layerCache[src]) return layerCache[src];
  layerCache[src] = new Promise((res) => {
    const im = new Image();
    im.onload = () => {
      try {
        const n = 160, c = document.createElement('canvas'); c.width = n; c.height = n;
        const x = c.getContext('2d'); x.drawImage(im, 0, 0, n, n); const d = x.getImageData(0, 0, n, n).data;
        const cov = []; for (let y = 0; y < n; y++) { let k = 0; for (let i = 0; i < n; i++) if (d[(y * n + i) * 4 + 3] > 128) k++; cov.push(k / n); }
        const rows = cov.map((v, i) => (v > 0.02 ? i : -1)).filter((i) => i >= 0);
        if (!rows.length || Math.min(...cov.slice(rows[0], rows[rows.length - 1])) > 0.9) { res([0, 17, 34, 50, 66, 83, 100].map((v, i, a) => (i ? [a[i - 1], v] : null)).filter(Boolean)); return; }
        const top = rows[0], bot = rows[rows.length - 1] + 1, H = bot - top;
        const sm = cov.map((_, i) => (cov[i - 1] ?? cov[i]) / 3 + cov[i] / 3 + (cov[i + 1] ?? cov[i]) / 3);
        const isMin = (i, r) => { for (let j = Math.max(top, i - r); j <= Math.min(bot - 1, i + r); j++) if (sm[j] < sm[i]) return false; return true; };
        const md = Math.max(4, Math.round(H * 0.06));
        let cuts = []; [...Array(H).keys()].map((k) => k + top).filter((i) => i > top + 3 && i < bot - 3 && isMin(i, 4)).sort((a, b) => sm[a] - sm[b])
          .forEach((cIdx) => { if (cuts.length < 9 && cuts.every((v) => Math.abs(v - cIdx) >= md)) cuts.push(cIdx); });
        cuts.sort((a, b) => a - b);
        // si una capa quedó muy alta, la parte en su punto más angosto
        let edges = [top, ...cuts, bot];
        for (let pass = 0; pass < 3; pass++) {
          const out = [edges[0]];
          for (let k = 1; k < edges.length; k++) {
            const a0 = edges[k - 1], b0 = edges[k];
            if (b0 - a0 > H * 0.22 && edges.length < 11) { let best = Math.round((a0 + b0) / 2); for (let i = Math.round(a0 + (b0 - a0) * 0.3); i <= Math.round(b0 - (b0 - a0) * 0.3); i++) if (sm[i] < sm[best]) best = i; out.push(best); }
            out.push(b0);
          }
          edges = out;
        }
        res(edges.slice(1).map((e, k) => [edges[k] / n * 100, e / n * 100]));
      } catch (e) { res(null); }
    };
    im.onerror = () => res(null); im.src = src;
  });
  return layerCache[src];
}
// Imagen grande de "Arma tu hamburguesa" subida desde Local → Ajustes (se guarda aparte para no cargarla en todo)
let buildImgAt = null;
function loadBuildImg() {
  const at = S.settings.buildImgAt || null; if (at === buildImgAt) return; buildImgAt = at;
  const rr = () => { if (S.loaded && $('#modal').hidden && S.view === 'menu') render(); };
  if (!at) { S.buildImg = null; rr(); return; }
  db.collection('settings').doc('build').get().then((d) => { S.buildImg = d.exists && okImg(d.data().img) ? d.data().img : null; rr(); }).catch(() => {});
}
// Corta la imagen en capas reales (cada una su propio recorte, sin rayas) para la vista grande
const cropCache = {};
function cropLayers(src) {
  if (cropCache[src]) return cropCache[src];
  cropCache[src] = (async () => {
    const L = await layersFor(src); if (!L) return null;
    const im = new Image(); im.src = src; await im.decode();
    const out = [];
    for (const [t, b] of L) {
      const y0 = Math.floor(im.naturalHeight * t / 100), y1 = Math.ceil(im.naturalHeight * b / 100), c = document.createElement('canvas');
      c.width = im.naturalWidth; c.height = Math.max(1, y1 - y0); c.getContext('2d').drawImage(im, 0, -y0);
      const blob = await new Promise((r) => c.toBlob(r, 'image/webp', 0.95));
      out.push({ url: blob ? URL.createObjectURL(blob) : c.toDataURL(), t: y0 / im.naturalHeight * 100, h: (y1 - y0) / im.naturalHeight * 100 });
    }
    return { parts: out, ratio: im.naturalWidth / im.naturalHeight };
  })().catch(() => null);
  return cropCache[src];
}
async function hydrateStacks() {
  for (const el of document.querySelectorAll('.stack2[data-crop]:not(.on)')) {
    const r = await cropLayers(el.dataset.src); if (!r || !el.isConnected) continue;
    const n = r.parts.length; el.style.aspectRatio = String(r.ratio); if (r.ratio > 0.8) el.style.width = 'min(84vw,330px)';
    el.innerHTML = r.parts.map((p, i) => { const fromBottom = n - 1 - i; const sp = -((fromBottom - (n - 1) / 2) * 4);
      return `<img src="${p.url}" alt="" style="top:${p.t.toFixed(3)}%;height:${p.h.toFixed(3)}%;--d:${(fromBottom * 0.18).toFixed(2)}s;--w:${((i * 0.37) % 1.2).toFixed(2)}s;--sp:${sp.toFixed(1)}px;--r:${(i % 2 ? 1.5 : -1.5)}deg;z-index:${n - i}">`; }).join('');
    el.classList.add('on');
  }
  for (const el of document.querySelectorAll('.stack2[data-src]:not(.on):not([data-crop])')) {
    const files = el.dataset.layers ? el.dataset.layers.split(',') : null;
    const L = files ? files.map(() => [0, 100]) : await layersFor(el.dataset.src); if (!L || !el.isConnected) continue;
    const src = el.dataset.src, n = L.length, gap = el.dataset.gap ? Number(el.dataset.gap) : Math.max(5, Math.min(11, 60 / n));
    // primero cae el pan de abajo y al final el de arriba; después cada capa flota separada
    el.innerHTML = L.map(([t, b], i) => { const fromBottom = n - 1 - i; const sp = -((fromBottom - (n - 1) / 2) * gap);
      return `<img src="${esc(files ? files[i] : src)}" alt="" style="${files ? '' : `clip-path:inset(${t.toFixed(2)}% 0 ${(100 - b).toFixed(2)}% 0);`}--d:${(fromBottom * 0.18).toFixed(2)}s;--w:${((i * 0.37) % 1.2).toFixed(2)}s;--sp:${sp.toFixed(1)}px;--r:${(i % 2 ? 1.5 : -1.5)}deg;z-index:${n - i}">`; }).join('');
    el.classList.add('on');
  }
}
// Animación al bajar: cada bloque aparece cuando entra en pantalla
let io; const shown = new Set();
function reveal() {
  if (S.view === 'menu' && !document.body.classList.contains('seen')) setTimeout(() => document.body.classList.add('seen'), 1800);
  const els = [...document.querySelectorAll('.rv:not(.in)')]; if (!els.length) return;
  // lo que ya se vio antes aparece directo, sin repetir la animación
  els.forEach((e) => { const k = e.dataset.k; if (k && shown.has(k)) { e.classList.add('now', 'in'); requestAnimationFrame(() => e.classList.remove('now')); } });
  const rest = els.filter((e) => !e.classList.contains('in'));
  if (!('IntersectionObserver' in window)) { rest.forEach((e) => e.classList.add('in')); return; }
  io = io || new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { x.target.classList.add('in'); if (x.target.dataset.k) shown.add(x.target.dataset.k); io.unobserve(x.target); } }), { threshold: 0.12 });
  rest.forEach((e) => io.observe(e));
}
// Dibujos de comida flotando en el fondo
function doodles() {
  if (document.querySelector('.doodles')) return;
  const P = ['M4 10a8 6 0 0 1 16 0zM3 13h18M4 16h16a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z', 'M6 10h12l-2 11H8zM8 10V4M11 10V3M14 10V4M17 10V5', 'M6 7h12l-1.5 14h-9zM12 7l2-5h3', 'M7 10a5 5 0 0 1 10 0zM7 10l5 11 5-11'];
  const d = document.createElement('div'); d.className = 'doodles'; d.setAttribute('aria-hidden', 'true');
  d.innerHTML = [...Array(9)].map((_, i) => `<svg width="${34 + (i % 3) * 14}" height="${34 + (i % 3) * 14}" viewBox="0 0 24 24" fill="none" stroke="#3B0F6B" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="left:${(i * 37) % 92}%;animation-duration:${16 + (i % 4) * 5}s;animation-delay:-${i * 3}s"><path d="${P[i % P.length]}"/></svg>`).join('');
  document.body.prepend(d);
}
// El producto "vuela" al carrito
function flyToCart(from) {
  const to = document.querySelector('.cartbtn') || document.querySelector('.cartbar'); if (!from || !to) return;
  const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
  const f = document.createElement('div'); f.className = 'fly'; f.textContent = '+1';
  f.style.left = a.left + a.width / 2 - 32 + 'px'; f.style.top = a.top + a.height / 2 - 32 + 'px'; document.body.appendChild(f);
  requestAnimationFrame(() => { f.style.transform = `translate(${b.left + b.width / 2 - (a.left + a.width / 2)}px,${b.top + b.height / 2 - (a.top + a.height / 2)}px) scale(.3)`; f.style.opacity = '.4'; });
  setTimeout(() => { f.remove(); const c = document.querySelector('.cartbtn'); if (c) { c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump'); } }, 780);
}
const colorful = () => S.settings.theme !== 'oscuro';
const CAT_ICONS = [
  [/hambur|burger/, 'M4 10a8 6 0 0 1 16 0zM3 13h18M4 16h16a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z'],
  [/pollo|alita|chicken/, 'M15 4a5 5 0 0 1 3 9l-5 5-3-3 5-5a5 5 0 0 1 0-6zM10 15l-4 4M5 18l1 1'],
  [/papa|acomp|frit/, 'M6 10h12l-2 11H8zM8 10V4M11 10V3M14 10V4M17 10V5'],
  [/bebid|refres|jugo|batid/, 'M6 7h12l-1.5 14h-9zM12 7l2-5h3M6 11h12'],
  [/postre|helad|dulce/, 'M7 10a5 5 0 0 1 10 0zM7 10l5 11 5-11'],
  [/combo|oferta|promo/, 'M20 12l-8 8-9-9V3h8zM7.5 7.5h.01'],
  [/hot|perro|taco|burrit|pizza/, 'M3 12a9 4 0 0 0 18 0M5 12c0-3 3-5 7-5s7 2 7 5'],
];
const TILE = [['#FF6B1A', '#FFFFFF'], ['#FFD23F', '#1B0B33'], ['#C6F432', '#1B0B33'], ['#3B0F6B', '#FFFFFF'], ['#FF8FB1', '#1B0B33'], ['#1B0B33', '#C6F432']];
const catIcon = (c) => (CAT_ICONS.find(([re]) => re.test(norm(c))) || [0, 'M4 6h16M4 12h16M4 18h10'])[1];
const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// ---------- render ----------
function tabs() {
  $('#tabs').innerHTML = [['menu', T('tab_menu')], ['pedido', T('tab_track')]].map(([k, l]) => `<a href="#${k}" class="${S.view === k ? 'on' : ''}">${esc(l)}</a>`).join('');
}
function render() {
  tabs();
  if (!configured) { $('#app').innerHTML = `<div class="app"><div class="empty">Falta configurar la conexión con la base de datos en <b>shared/config.js</b>.</div></div>`; return; }
  if (!S.loaded) return;
  $('#app').innerHTML = S.view === 'pedido' ? track() : menu();
  reveal(); hydrateStacks();
  const cb = document.querySelector('.cbuild'); if (cb) { const big = cb.querySelector('.cbig'); fire(cb, { flames: false, grill: false, embers: 45, bokeh: 14 }); } document.querySelectorAll('.cvid video').forEach((v) => { v.muted = true; const pr = v.play(); if (pr) pr.catch(() => {}); });
  if (S.view === 'pedido') drawTrackMap();
}

function gridHtml() {
  const open = isOpen(S.settings), q = norm(S.q);
  if (!S.products.length) return `<div class="empty">El menú todavía está vacío.</div>`;
  const list = S.products.filter((p) => (S.cat === 'Todo' || (p.category || 'Otros') === S.cat) && (!q || norm(p.name + ' ' + p.description + ' ' + p.category).includes(q)));
  if (!list.length) return `<div class="empty">${esc(T('empty_search'))}</div>`;
  if (colorful()) return `<div class="clist">${list.map((p, i) => { const off = !p.available; return `<button class="crow rv from-r ${off ? 'off' : ''}" data-k="p-${esc(p.id)}" style="transition-delay:${Math.min(i, 6) * 0.06}s" data-act="prod" data-id="${esc(p.id)}" ${off || !open ? 'disabled' : ''}><span class="im">${pic(p, 'pimg')}</span><span class="tx"><strong>${esc(p.name)}</strong><span class="d">${esc(p.description)}</span><span class="price">${money(p.price)}</span></span>${off ? `<span class="tag">${esc(T('soldout'))}</span>` : '<span class="add" aria-hidden="true">+</span>'}</button>`; }).join('')}</div>`;
  return `<div class="grid">${list.map((p, i) => { const off = !p.available; return `<button class="pc rise ${off ? 'off' : ''}" style="animation-delay:${Math.min(i, 8) * 0.05}s" data-act="prod" data-id="${esc(p.id)}" ${off || !open ? 'disabled' : ''}><div class="im">${pic(p)}</div><strong>${esc(p.name)}</strong><span class="d">${esc(p.description)}</span><span class="r"><span class="price">${money(p.price)}</span>${off ? `<span class="tag">${esc(T('soldout'))}</span>` : '<span class="add" aria-hidden="true" style="display:flex;align-items:center;justify-content:center">+</span>'}</span></button>`; }).join('')}</div>`;
}

function menuColor() {
  const st = S.settings, open = isOpen(st);
  const cats = [...new Set(S.products.map((p) => p.category || 'Otros'))];
  if (S.cat !== 'Todo' && !cats.includes(S.cat)) S.cat = 'Todo';
  const hero = S.products.find((p) => p.featured && p.available) || S.products.find((p) => p.available);
  const build = S.products.find((p) => p.available && /arma/.test(norm(p.name)) && (p.groups || []).length);
  const promo = S.promos[0];
  const n = cartCount();
  const cartIco = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h2l2.4 11h11L21 8H6.2"/><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/></svg>';
  return `<div class="app">
  <header class="chead"><div class="r1"><div class="brand" aria-label="${esc(st.name || 'TU LOCAL')}">${[...(st.name || 'TU LOCAL')].map((ch, i) => `<span aria-hidden="true" style="animation-delay:${0.3 + i * 0.04}s">${ch === ' ' ? '&nbsp;' : esc(ch)}</span>`).join('')}</div><button class="cartbtn" data-act="cart" aria-label="Ver carrito">${cartIco}${n ? `<em>${n}</em>` : ''}</button></div>
   <div style="display:flex;gap:6px;flex-wrap:wrap"><span class="pill"><span class="dot" style="background:${open ? 'var(--li)' : 'var(--rd)'}"></span>${open ? esc(T('open')) : esc(T('closed')) + (hoursTxt(st) ? ' · Horario ' + esc(hoursTxt(st)) : '')}</span>${st.eta && open ? `<span class="pill">Entrega ${esc(st.eta)}</span>` : ''}${st.whatsapp ? `<a class="pill" style="text-decoration:none;color:#fff" href="https://wa.me/${esc(String(st.whatsapp).replace(/\D/g, ''))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</div>
   <label class="csearch"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#7A6A93" stroke-width="2.4" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg><input id="q" type="search" aria-label="${esc(T('search'))}" placeholder="${esc(T('search_ph'))}" value="${esc(S.q)}"></label></header>
  ${hero ? `<section class="cbanner rise"><div class="tx"><span class="tagn">${esc(T('tag_new'))}</span><h1>${esc(hero.name)}</h1><span class="ds">${esc(hero.description)}</span><span class="price">${money(hero.price)}</span><button class="btn" data-act="prod" data-id="${esc(hero.id)}" ${open ? '' : 'disabled'}>${esc(T('order_now'))}</button></div><div class="pic">${[...Array(8)].map((_, i) => { const a = i / 8 * Math.PI * 2; return `<span class="spark" style="left:50%;top:50%;--x:${Math.round(Math.cos(a) * 90)}px;--y:${Math.round(Math.sin(a) * 90)}px;animation-delay:${(i * 0.3).toFixed(1)}s;background:${i % 2 ? 'var(--ye)' : '#fff'}"></span>`; }).join('')}<div class="spin3d" style="width:100%;height:100%;display:flex">${pic(hero, 'pimg')}</div></div></section>` : ''}
  ${promo ? `<div class="ccoupon rise" style="animation-delay:.1s"><b class="bd">${promo.type === 'pct' ? '-' + esc(promo.value) + '%' : promo.type === 'envio' ? 'GRATIS' : '-' + esc(money(promo.value))}</b><div style="flex:1"><b>${esc(promo.title || T('promo_default'))}</b><div class="mute" style="font-size:12px">Código <b style="color:var(--pu)">${esc(promo.code)}</b></div></div><button class="btn sm" data-act="claim" data-c="${esc(promo.code)}">${esc(T('claim'))}</button></div>` : ''}
  ${cats.length ? `<h2 class="csec rv" data-k="cats">${esc(T('cats_title'))}</h2><div class="ctiles">${cats.map((c, i) => { const [bg, fg] = TILE[i % TILE.length]; return `<button class="ctile rise ${S.cat === c ? 'on' : ''}" style="animation-delay:${0.15 + i * 0.06}s;background:${bg};color:${fg}" data-act="cat" data-c="${esc(c)}"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="${fg}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${catIcon(c)}"/></svg>${esc(c)}</button>`; }).join('')}</div>` : ''}
  ${build ? `<section class="cbuild rv" data-k="build">${st.buildMedia !== 'foto' && st.buildMedia !== 'mp4' ? `<div class="cbig">${S.buildImg ? `<div class="stack2 big" role="img" aria-label="${esc(build.name)}" data-crop="1" data-src="${esc(S.buildImg)}"><img src="${esc(S.buildImg)}" alt="" style="top:0;height:100%"></div>` : `<div class="stack2 big" role="img" aria-label="${esc(build.name)}" data-src="media/capa1.webp" data-layers="${[1, 2, 3, 4, 5, 6, 7, 8].map((k) => `media/capa${k}.webp`).join(',')}" data-gap="4"><img src="media/capa1.webp" alt=""></div>`}</div><h2>${esc(build.name.toUpperCase())}</h2>` : st.buildMedia === 'mp4' ? `<div class="cvid"><video src="media/arma.mp4" poster="media/arma.jpg" autoplay muted loop playsinline preload="auto" aria-label="${esc(build.name)}"></video></div><h2>${esc(build.name.toUpperCase())}</h2>` : `<div style="display:flex;align-items:center;gap:10px"><h2 style="flex:1">${esc(build.name.toUpperCase())}</h2>${okImg(build.img) ? `<div class="stack2" role="img" aria-label="${esc(build.name)}" data-src="${esc(build.img)}"><img src="${esc(build.img)}" alt=""></div>` : '<div class="stack" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i></div>'}</div>`}<span class="ds">${esc(build.description)}</span><div class="ops">${build.groups.flatMap((g) => (g.opts || []).slice(0, 2).map((o) => o.n)).slice(0, 6).map((x) => `<span>${esc(x)}</span>`).join('')}</div><button class="btn" data-act="prod" data-id="${esc(build.id)}" ${open ? '' : 'disabled'}>${esc(T('build_btn'))}</button></section>` : ''}
  <div class="rv" data-k="list-${esc(S.cat)}" style="display:flex;justify-content:space-between;align-items:baseline;gap:10px"><h2 class="csec" id="lista">${esc(S.cat === 'Todo' ? T('fav_title') : S.cat)}</h2>${S.cat !== 'Todo' ? `<button class="btn ghost sm" data-act="cat" data-c="Todo">Ver todo</button>` : ''}</div>
  <div id="plist">${gridHtml()}</div>
  ${n ? `<button class="cartbar" data-act="cart"><span>${esc(T('cart_btn'))} · ${money(cartSub())}</span><span class="n">${n}</span></button>` : ''}
  </div>`;
}

function menu() {
  if (colorful()) return menuColor();
  const st = S.settings, open = isOpen(st);
  const cats = ['Todo', ...new Set(S.products.map((p) => p.category || 'Otros'))];
  if (!cats.includes(S.cat)) S.cat = 'Todo';
  const hero = S.products.find((p) => p.featured && p.available) || S.products.find((p) => p.available);
  const promo = S.promos[0];
  const n = cartCount();
  return `<div class="app">
  <div class="top"><div><div class="brand">${esc(st.name || 'TU LOCAL')}</div><span class="pill"><span class="dot" style="background:${open ? 'var(--gr)' : 'var(--rd)'}"></span>${open ? esc(T('open')) : esc(T('closed')) + (hoursTxt(st) ? ' · Horario ' + esc(hoursTxt(st)) : '')}</span>${st.eta && open ? ` <span class="pill">Entrega ${esc(st.eta)}</span>` : ''}</div>${st.whatsapp ? `<a class="btn ghost sm" style="display:flex;align-items:center;text-decoration:none" href="https://wa.me/${esc(String(st.whatsapp).replace(/\D/g, ''))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</div>
  ${hero ? `<section class="hero"><div class="glow"></div>
   <h1>${esc(st.slogan1 || 'SABOR QUE')}<br><span>${esc(st.slogan2 || 'SE SIENTE.')}</span></h1>
   <div class="pic">${pic(hero)}</div>
   <div class="hrow"><div><b>${esc(hero.name)}</b><div class="price">${money(hero.price)}</div></div><button class="btn" data-act="prod" data-id="${esc(hero.id)}" ${open ? '' : 'disabled'}>${esc(T('order_now'))}</button></div></section>` : ''}
  ${promo ? `<div class="promo rise"><b class="big">${promo.type === 'pct' ? '-' + esc(promo.value) + '%' : promo.type === 'envio' ? 'GRATIS' : '-' + esc(money(promo.value))}</b><div style="flex:1"><b>${esc(promo.title || T('promo_default'))}</b><div class="mute" style="font-size:12px">Código <b style="color:var(--ye)">${esc(promo.code)}</b></div></div></div>` : ''}
  <label class="f" style="margin-top:20px"><span class="mute">${esc(T('search'))}</span><input id="q" type="search" placeholder="${esc(T('search_ph'))}" value="${esc(S.q)}"></label>
  <div class="chips" role="tablist" style="padding-top:12px">${cats.map((c) => `<button class="chip ${c === S.cat ? 'on' : ''}" data-act="cat" data-c="${esc(c)}">${esc(c === 'Todo' ? T('all') : c)}</button>`).join('')}</div>
  <div id="plist">${gridHtml()}</div>
  ${n ? `<button class="cartbar" data-act="cart"><span>${esc(T('cart_btn'))} · ${money(cartSub())}</span><span class="n">${n}</span></button>` : ''}
  </div>`;
}

// ---------- producto ----------
function openProduct(id) {
  const p = S.products.find((x) => x.id === id); if (!p) return;
  const groups = Array.isArray(p.groups) ? p.groups : [];
  modal(`<button class="x" data-act="close" aria-label="Cerrar">✕</button>
  <div style="height:220px;display:flex;align-items:center;justify-content:center;margin-top:10px;position:relative"><div style="position:absolute;inset:0;background:radial-gradient(circle,rgba(255,122,26,.35),transparent 65%)"></div><div class="pzoom" style="width:240px;height:210px;display:flex">${pic(p)}</div></div>
  <h2>${esc(p.name)}</h2><p class="mute" style="margin:6px 0 0">${esc(p.description)}</p>
  <form id="pform" data-id="${esc(p.id)}">
  ${groups.map((g, gi) => `<div class="grp"><h4><span>${esc(g.name)}</span><span class="mute" style="font-size:12px">${g.req ? 'Obligatorio' : 'Opcional'} · ${g.type === 'many' ? 'varias' : 'una'}</span></h4>${(g.opts || []).map((o, oi) => `<label class="opt"><input type="${g.type === 'many' ? 'checkbox' : 'radio'}" name="g${gi}" value="${oi}" ${g.type !== 'many' && g.req && oi === 0 ? 'checked' : ''}><span>${esc(o.n)}</span><span>${Number(o.p) ? '+' + money(o.p) : ''}</span></label>`).join('')}</div>`).join('')}
  <label class="f">${esc(T('note'))}<input name="note" maxlength="120"></label>
  <div style="display:flex;justify-content:space-between;align-items:center;margin-top:18px;gap:12px"><div class="qty"><button type="button" data-act="q" data-d="-1" aria-label="Menos">−</button><b id="qn">1</b><button type="button" data-act="q" data-d="1" aria-label="Más">+</button></div><button class="btn" type="submit" id="padd">${esc(T('add'))} · ${money(p.price)}</button></div>
  </form>`);
  const f = $('#pform');
  f._up = () => { const b = $('#padd'); b.classList.remove('tick'); void b.offsetWidth; b.classList.add('tick'); $('#padd').textContent = T('add') + ' · ' + money(unitPrice(p, f) * Number($('#qn').textContent)); };
  f.addEventListener('change', f._up);
}
function unitPrice(p, f) { let u = Number(p.price) || 0; (p.groups || []).forEach((g, gi) => f.querySelectorAll(`[name="g${gi}"]:checked`).forEach((i) => { u += Number((g.opts[i.value] || {}).p) || 0; })); return u; }
function addProduct(f) {
  const p = S.products.find((x) => x.id === f.dataset.id); if (!p) return;
  const opts = [], sel = [];
  for (const [gi, g] of (p.groups || []).entries()) {
    const ch = [...f.querySelectorAll(`[name="g${gi}"]:checked`)];
    if (g.req && !ch.length) { toast('Elegí: ' + g.name); return; }
    ch.forEach((i) => { opts.push((g.opts[i.value] || {}).n); sel.push([gi, Number(i.value)]); });
  }
  S.cart.push({ pid: p.id, name: p.name, unit: unitPrice(p, f), qty: Number($('#qn').textContent) || 1, opts, sel, note: f.note.value.trim() });
  const btn = $('#padd'); const r = btn ? btn.getBoundingClientRect() : null;
  saveCart(); closeModal(); render(); toast('Agregado al carrito');
  if (r) { const ghost = { getBoundingClientRect: () => r }; flyToCart(ghost); }
}

// ---------- carrito ----------
function cartLines() { return S.cart.length ? S.cart.map((i, k) => `<div class="line"><div><b>${i.qty}× ${esc(i.name)}</b>${i.opts.length ? `<small>${esc(i.opts.join(', '))}</small>` : ''}${i.note ? `<small>Nota: ${esc(i.note)}</small>` : ''}</div><div style="text-align:right;white-space:nowrap">${money(i.unit * i.qty)}<br><button class="btn ghost sm" style="min-height:30px;margin-top:4px" data-act="rm" data-k="${k}">Quitar</button></div></div>`).join('') : '<p class="mute">Tu carrito está vacío.</p>'; }
function totHtml() {
  const t = totals(), min = Number(S.settings.minOrder) || 0;
  return `<div style="margin-top:12px"><div class="tot"><span>Subtotal</span><span>${money(t.sub)}</span></div>${t.d ? `<div class="tot" style="color:var(--gr)"><span>Descuento ${esc(S.coupon.code)}</span><span>−${money(t.d)}</span></div>` : ''}${t.why ? `<div class="tot" style="color:var(--rd)"><span>${esc(t.why)}</span><span></span></div>` : ''}<div class="tot"><span>Envío</span><span>${zones().length && S.zone < 0 ? 'Elegí tu zona' : t.f ? money(t.f) : 'Gratis'}</span></div><div class="tot big"><span>Total</span><span>${money(t.total)}</span></div>${min && t.sub < min ? `<div class="tot" style="color:var(--rd)"><span>Pedido mínimo ${money(min)}</span><span>faltan ${money(min - t.sub)}</span></div>` : ''}</div>`;
}
function openCart() {
  const addrs = LS.get('addrs', []), prof = LS.get('prof', {});
  modal(`<button class="x" data-act="close" aria-label="Cerrar">✕</button><h2>${esc(T('cart_title'))}</h2>
  <div id="cl">${cartLines()}</div>
  <div style="display:flex;gap:8px;margin-top:12px"><label class="f" style="flex:1;margin:0"><span class="mute">Cupón</span><input id="cc" placeholder="Código" value="${esc(S.coupon ? S.coupon.code : '')}" autocapitalize="characters"></label><button class="btn line sm" style="align-self:flex-end;min-height:44px" data-act="coupon">Aplicar</button></div>
  <div id="tt">${totHtml()}</div>
  <form id="oform">
  <h3 style="font-size:20px;margin-top:22px">${esc(T('data_title'))}</h3>
  <div class="two"><label class="f">Nombre<input name="name" required maxlength="80" value="${esc(prof.name || '')}"></label><label class="f">Teléfono<input name="phone" required inputmode="tel" maxlength="30" value="${esc(prof.phone || '')}"></label></div>
  <h3 style="font-size:20px;margin-top:22px">${esc(T('where_title'))}</h3>
  ${zones().length ? `<label class="f">Zona de entrega<select id="zsel"><option value="-1">Elegí tu zona</option>${zones().map((z, i) => `<option value="${i}" ${i === S.zone ? 'selected' : ''}>${esc(z.n)} · ${Number(z.p) ? money(z.p) : 'envío gratis'}</option>`).join('')}</select></label>` : ''}
  ${addrs.length ? `<label class="f">Direcciones guardadas<select id="asel"><option value="">Nueva dirección</option>${addrs.map((a, i) => `<option value="${i}">${esc(a.label)}</option>`).join('')}</select></label>` : ''}
  <button type="button" class="btn line" style="width:100%;margin-top:12px" data-act="gps">${esc(T('gps_btn'))}</button>
  <div id="cmap" class="map"></div><p class="note" id="pinmsg">Tocá el mapa o arrastrá el pin hasta tu casa.</p>
  <label class="f">Señas<textarea name="senas" required maxlength="400" placeholder="Ej: 200 m sur de la iglesia, casa esquinera"></textarea></label>
  <div class="two"><label class="f">Tipo de lugar<select name="tipo"><option>Casa</option><option>Apartamento</option><option>Condominio</option><option>Oficina</option><option>Local</option></select></label><label class="f">Número / apto<input name="numero" maxlength="40"></label>
  <label class="f">Color y portón<input name="color" maxlength="80" placeholder="Verde, portón negro"></label><label class="f">Condominio o edificio<input name="cond" maxlength="80"></label></div>
  <label class="f">Instrucciones para el repartidor<input name="instr" maxlength="200" placeholder="Llamar al llegar"></label>
  <label class="f">¿Recibe otra persona? Nombre y teléfono<input name="contacto" maxlength="120"></label>
  <label class="opt" style="border:0"><input type="checkbox" name="save"><span>Guardar esta dirección como</span><input name="label" placeholder="Casa" style="max-width:130px;min-height:36px;border-radius:10px;border:1px solid var(--line);background:var(--card);padding:0 8px"></label>
  <h3 style="font-size:20px;margin-top:18px">${esc(T('pay_title'))}</h3>
  <div class="seg"><label><input type="radio" name="pay" value="SINPE Móvil" checked>SINPE</label><label><input type="radio" name="pay" value="Efectivo">Efectivo</label><label><input type="radio" name="pay" value="Tarjeta (datáfono)">Tarjeta</label></div>
  <div id="payx"></div>
  <button class="btn" type="submit" style="width:100%;margin-top:18px;min-height:52px" id="send">${esc(T('send'))}</button>
  </form>`);
  const f = $('#oform');
  // mapa para marcar la casa
  const st = S.settings;
  const start = S.pin || (Number.isFinite(st.lat) ? [st.lat, st.lng] : DEFAULT_CENTER);
  const m = makeMap($('#cmap'), start, S.pin ? 17 : 14, st); S.maps.cart = m;
  const mk = window.L.marker(start, { draggable: true, icon: leafletIcon('home') }).addTo(m);
  const setPin = (ll) => { S.pin = [ll.lat, ll.lng]; mk.setLatLng(ll); const ok = inArea(st, S.pin); const pm = $('#pinmsg'); pm.textContent = ok ? 'Ubicación marcada. Podés ajustarla arrastrando el pin.' : 'Esa ubicación está fuera de nuestra área de entrega (el círculo naranja).'; pm.style.color = ok ? '' : 'var(--rd)'; };
  if (!S.pin) S.pin = null;
  mk.on('dragend', () => setPin(mk.getLatLng()));
  m.on('click', (e) => setPin(e.latlng));
  f._setPin = (lat, lng) => { setPin({ lat, lng }); m.setView([lat, lng], 17); };
  setTimeout(() => m.invalidateSize(), 250);
  const zs = $('#zsel'); if (zs) zs.addEventListener('change', () => { S.zone = Number(zs.value); $('#tt').innerHTML = totHtml(); });
  const sel = $('#asel');
  if (sel) sel.addEventListener('change', () => { const a = addrs[sel.value]; if (!a) return; ['senas', 'tipo', 'numero', 'color', 'cond', 'instr', 'contacto'].forEach((k) => { if (f[k]) f[k].value = a[k] || ''; }); f.label.value = a.label || ''; if (Number.isFinite(a.lat)) f._setPin(a.lat, a.lng); });
  const px = () => { const v = f.querySelector('[name=pay]:checked').value; $('#payx').innerHTML = v === 'Efectivo' ? `<label class="f">¿Con cuánto pagás? (para llevar el cambio)<input name="cash" inputmode="numeric" placeholder="Ej: 10000"></label>` : v === 'SINPE Móvil' ? `<p class="note">Hacé el SINPE al ${esc(S.settings.sinpe || '[número del local]')} a nombre de ${esc(S.settings.name || 'el local')} y escribí el número de comprobante.</p><label class="f">Número de comprobante<input name="ref" inputmode="numeric"></label><label class="f">Foto o captura del comprobante (opcional, también podés mandarla después)<input type="file" name="rfile" accept="image/*"></label>` : `<p class="note">El repartidor lleva datáfono.</p>`; };
  f.addEventListener('change', (e) => { if (e.target.name === 'pay') px(); }); px();
  // ofrecer detectar la ubicación y sugerir una dirección guardada cercana
  if (!S.pin) locate(true);
}
function locate(quiet) {
  if (!navigator.geolocation) { if (!quiet) toast('Este teléfono no permite ubicación'); return; }
  navigator.geolocation.getCurrentPosition((pos) => {
    const f = $('#oform'); if (!f) return;
    const { latitude: lat, longitude: lng } = pos.coords; f._setPin(lat, lng);
    const near = LS.get('addrs', []).map((a, i) => ({ a, i, d: Number.isFinite(a.lat) ? dist(lat, lng, a.lat, a.lng) : 1e9 })).sort((x, y) => x.d - y.d)[0];
    const sel = $('#asel');
    if (near && near.d < 150 && sel) { sel.value = String(near.i); sel.dispatchEvent(new Event('change')); toast(`Parece que estás en “${near.a.label}”`); }
    else if (LS.get('addrs', []).length) toast('Estás en un lugar nuevo. Completá las señas de aquí.');
  }, () => { if (!quiet) toast('No se pudo obtener tu ubicación. Marcala en el mapa.'); }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
}
function dist(a, b, c, d) { const R = 6371000, t = Math.PI / 180, x = (d - b) * t * Math.cos((a + c) / 2 * t), y = (c - a) * t; return Math.sqrt(x * x + y * y) * R; }

async function applyCoupon() {
  const code = ($('#cc').value || '').trim().toUpperCase();
  if (!code) { S.coupon = null; $('#tt').innerHTML = totHtml(); return; }
  let c = null; try { const d = await db.collection('coupons').doc(code).get(); c = d.exists ? { ...d.data(), id: d.id, code: d.id } : null; } catch (e) { c = null; }
  if (!c || !c.active || (c.max_uses && (c.uses || 0) >= c.max_uses)) { S.coupon = null; toast('Ese cupón no existe o ya no está activo'); } else { S.coupon = c; toast('Cupón aplicado'); }
  $('#tt').innerHTML = totHtml();
}

async function sendOrder(f) {
  if (!S.cart.length) { toast('Tu carrito está vacío'); return; }
  if (!isOpen(S.settings)) { toast(T('closed_toast')); return; }
  const g = (k) => ((f[k] && f[k].value) || '').trim();
  if (!g('name') || !g('phone') || !g('senas')) { toast('Completá nombre, teléfono y señas'); return; }
  if (zones().length && !zones()[S.zone]) { toast('Elegí tu zona de entrega'); return; }
  if (S.pin && !inArea(S.settings, S.pin)) { toast('Tu ubicación está fuera del área de entrega'); return; }
  const min = Number(S.settings.minOrder) || 0; if (min && cartSub() < min) { toast('El pedido mínimo es ' + money(min)); return; }
  const addr = { senas: g('senas'), tipo: g('tipo'), numero: g('numero'), color: g('color'), cond: g('cond'), instr: g('instr'), contacto: g('contacto') };
  const pr = priceOrder(S.cart, S.products, S.settings, S.coupon, S.zone);
  if (pr.problems.length) { toast(pr.problems[0]); return; }
  const off = pr.items.find((i) => { const p = S.products.find((x) => x.id === i.pid); return !p || !p.available; });
  if (off) { toast('Se agotó: ' + off.name); return; }
  const t = Date.now();
  const payload = {
    uid: auth.currentUser.uid, num: String(t).slice(-5), created_at: t, status: 'nuevo', times: { nuevo: t },
    items: pr.items, subtotal: pr.sub, discount: pr.disc, fee: pr.fee, total: pr.total, coupon: S.coupon ? S.coupon.code : '',
    customer: { name: g('name').slice(0, 80), phone: g('phone').slice(0, 30) }, address: addr,
    zone: zones()[S.zone] ? zones()[S.zone].n : '', zone_index: S.zone,
    lat: S.pin ? S.pin[0] : null, lng: S.pin ? S.pin[1] : null,
    pay: { method: f.querySelector('[name=pay]:checked').value, cash: g('cash'), ref: g('ref') },
    receipt: false,
  };
  const b = $('#send'); b.disabled = true; b.textContent = 'Enviando…';
  let ref;
  try { ref = await db.collection('orders').add(payload); } catch (error) { b.disabled = false; b.textContent = T('send'); toast(errText(error)); return; }
  const data = { id: ref.id, num: payload.num };
  LS.set('prof', { name: payload.customer.name, phone: payload.customer.phone });
  if (f.save.checked) { const a = LS.get('addrs', []); const label = g('label') || 'Mi dirección'; const i = a.findIndex((x) => x.label === label); const rec = { label, ...addr, lat: payload.lat, lng: payload.lng }; if (i >= 0) a[i] = rec; else a.push(rec); LS.set('addrs', a); }
  const rf = f.rfile && f.rfile.files[0];
  if (rf) { b.textContent = 'Enviando comprobante…'; try { await sendReceipt(data.id, rf); } catch (e) { toast('El pedido se envió, pero el comprobante no. Mandalo desde Mi pedido.'); } }
  S.cart = []; S.coupon = null; saveCart(); closeModal(); S.order = null; location.hash = 'pedido'; toast(T('sent'));
}

// ---------- seguimiento ----------
async function loadOrder() { S.order = S.mine[0] || null; }
function track() {
  const o = S.order;
  if (!o) return `<div class="app"><h1 style="font-size:40px;margin-top:20px">${esc(T('track_title'))}</h1><div class="empty">${esc(T('track_empty'))}</div>${prevHtml(0)}</div>`;
  const SX = STX(), idx = SX.findIndex((s) => s[0] === o.status);
  return `<div class="app"><h1 style="font-size:40px;margin-top:20px">PEDIDO #${esc(o.num)}</h1><p class="mute" style="margin:4px 0">${esc((o.items || []).map((i) => i.qty + '× ' + i.name).join(', '))} · <b style="color:var(--ye)">${money(o.total)}</b></p>
  ${o.status === 'cancelado' ? `<div class="warn">${esc(T('rejected'))}</div>` : `<div id="tmap" class="map tall"></div>
  <div class="stnow"><b>${esc(SX[idx][1])}</b><small>${esc(SX[idx][2])}</small></div>
  <div class="pdots" aria-label="Avance del pedido">${SX.map(([k, l], i) => `<span class="${i < idx || o.status === 'entregado' ? 'done' : i === idx ? 'cur' : ''}"><i></i><em>${esc(l)}</em></span>`).join('')}</div>`}
  ${o.driver_name && ['camino', 'llego'].includes(o.status) ? `<div class="warn" style="margin-top:14px">${esc(T('carrier'))} <b>${esc(o.driver_name)}</b>.${o.driver_at ? ` <span class="mute">Ubicación actualizada ${esc(timeAgoIso(o.driver_at))}.</span>` : ''}</div>` : ''}
  ${o.pay && o.pay.method === 'SINPE Móvil' && o.status !== 'cancelado' ? `<div class="stnow" style="margin-top:14px"><b style="font-size:20px">PAGO SINPE</b>${o.pay_ok ? '<small style="color:var(--gr)">El local confirmó tu pago.</small>' : o.receipt ? '<small>Comprobante enviado. El local lo está revisando.</small>' : `<small>Enviá la foto o captura del comprobante al ${esc(S.settings.sinpe || 'local')}.</small><label class="btn line" style="display:flex;align-items:center;justify-content:center;margin-top:10px;cursor:pointer">Enviar comprobante<input type="file" id="rfile" accept="image/*" hidden></label>`}</div>` : ''}
  ${S.settings.eta && ['nuevo', 'preparando'].includes(o.status) ? `<p class="note">Tiempo estimado de entrega: ${esc(S.settings.eta)}.</p>` : ''}
  ${o.status === 'entregado' && !o.rating ? `<div class="stnow" style="text-align:center"><b>${esc(T('rate'))}</b><div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button data-act="star" data-n="${n}" aria-label="${n} estrellas">★</button>`).join('')}</div><label class="f"><input id="rcom" maxlength="300" placeholder="Comentario (opcional)"></label><button class="btn" style="width:100%;margin-top:10px" data-act="rate">Enviar calificación</button></div>` : ''}
  ${['entregado', 'cancelado'].includes(o.status) ? `<button class="btn" style="width:100%;margin-top:18px" data-act="again">${esc(T('repeat'))}</button>` : ''}
  ${prevHtml(1)}</div>`;
}
const timeAgoIso = (t) => { const m = Math.max(0, Math.round((Date.now() - (typeof t === 'number' ? t : Date.parse(t))) / 60000)); return m < 1 ? 'hace un momento' : `hace ${m} min`; };
function prevHtml(from) { const mine = S.mine.slice(from, from + 5); return mine.length ? `<h3 style="font-size:20px;margin-top:26px">ANTERIORES</h3>${mine.map((x) => `<div class="line"><span>Pedido #${esc(x.num)} · ${esc(stName(x.status))}<small>${esc((x.items || []).map((i) => i.qty + '× ' + i.name).join(', '))}</small></span><span>${money(x.total)}</span></div>`).join('')}` : ''; }
const stName = (s) => (s === 'cancelado' ? 'Cancelado' : (STX().find((x) => x[0] === s) || [0, s])[1]);
function drawTrackMap() {
  const o = S.order, el = $('#tmap'); if (!o || !el) return;
  if (S.maps.track) { S.maps.track.remove(); S.maps.track = null; }
  const st = S.settings, pts = [];
  const m = makeMap(el, Number.isFinite(o.lat) ? [o.lat, o.lng] : Number.isFinite(st.lat) ? [st.lat, st.lng] : DEFAULT_CENTER, 15, st); S.maps.track = m;
  if (Number.isFinite(st.lat)) { window.L.marker([st.lat, st.lng], { icon: leafletIcon('local') }).addTo(m).bindTooltip(T('map_from')); pts.push([st.lat, st.lng]); }
  if (Number.isFinite(o.lat)) { window.L.marker([o.lat, o.lng], { icon: leafletIcon('home') }).addTo(m).bindTooltip(T('map_to')); pts.push([o.lat, o.lng]); }
  if (Number.isFinite(o.driver_lat)) { const c = clampToArea(st, [o.driver_lat, o.driver_lng]); window.L.marker(c.pt, { icon: leafletIcon('moto', c.out) }).addTo(m).bindTooltip(c.out ? `${o.driver_name || 'El repartidor'} está fuera del mapa, a ${c.km.toFixed(1)} km` : (o.driver_name || 'Repartidor'), { permanent: c.out }); pts.push(c.pt); }
  if (pts.length > 1) { window.L.polyline(pts.slice(0, 2), { color: '#FF7A1A', weight: 3, dashArray: '8 7' }).addTo(m); m.fitBounds(pts, { padding: [40, 40] }); }
  setTimeout(() => m.invalidateSize(), 200);
}
function repeatOrder() {
  const o = S.order; if (!o) return; let miss = 0;
  (o.items || []).forEach((i) => { const p = S.products.find((x) => x.id === i.pid); if (!p || !p.available) { miss++; return; }
    // reconstruir la selección de opciones por nombre
    const sel = []; (p.groups || []).forEach((g, gi) => (g.opts || []).forEach((op, oi) => { if ((i.opts || []).includes(op.n)) sel.push([gi, oi]); }));
    let unit = Number(p.price) || 0; sel.forEach(([gi, oi]) => { unit += Number(p.groups[gi].opts[oi].p) || 0; });
    S.cart.push({ pid: p.id, name: p.name, unit, qty: Number(i.qty) || 1, opts: sel.map(([gi, oi]) => p.groups[gi].opts[oi].n), sel, note: i.note || '' }); });
  saveCart(); location.hash = 'menu'; toast(miss ? `Agregado. ${miss} producto(s) ya no están disponibles.` : 'Pedido agregado al carrito');
}

// ---------- bienvenida ----------
let introShown = false;
function intro() {
  if (introShown || S.view !== 'menu') return; introShown = true;
  const st = S.settings, open = isOpen(st);
  const hero = S.products.find((p) => p.featured && p.available) || S.products.find((p) => p.available);
  const sp = [...Array(14)].map((_, i) => { const a = i / 14 * Math.PI * 2, r = 150 + Math.random() * 90; return `<span class="burst" style="--x:${Math.round(Math.cos(a) * r)}px;--y:${Math.round(Math.sin(a) * r)}px;animation-delay:${(i % 5) * 0.35}s;${i % 2 ? 'background:var(--or)' : ''}"></span>`; }).join('');
  const el = $('#intro');
  el.innerHTML = `<div class="ring"></div>${sp}<div class="logo">${okImg(st.logo) ? `<img src="${esc(st.logo)}" alt="">` : `<div class="ph" style="border-radius:22px">LOGO</div>`}</div>
  <h1>${esc(st.name || 'TU LOCAL')}<span>${esc(st.introText || '¡BIENVENIDO!')}</span></h1>
  ${hero ? `<div class="bg">${pic(hero)}</div>` : ''}
  <p class="mute" style="position:relative;margin:0">${esc(open ? T('open') : T('intro_closed'))}</p>
  <button class="btn go" data-act="intro">${esc(T('intro_btn'))}</button><div class="bar"><i></i></div>`;
  el.hidden = false; fitIntro(el); fire(el, { flames: false, grill: false, embers: 70, bokeh: 16 }); setTimeout(endIntro, 3400);
}
// Ajusta la bienvenida a cualquier pantalla: achica letras e imagen hasta que todo quepa
function fitIntro(el) {
  const h1 = el.querySelector('h1'), bg = el.querySelector('.bg'), fit = () => {
    h1.style.fontSize = ''; if (bg) bg.style.height = '';
    let fs = parseFloat(getComputedStyle(h1).fontSize);
    for (let k = 0; k < 24; k++) {
      const wide = [h1, ...h1.children].some((x) => x.scrollWidth > h1.clientWidth + 1), tall = el.scrollHeight > el.clientHeight + 1;
      if (!wide && !tall) break;
      if (tall && bg && bg.offsetHeight > 120) { bg.style.height = Math.round(bg.offsetHeight * 0.9) + 'px'; if (!wide) continue; }
      fs *= 0.92; h1.style.fontSize = fs + 'px';
    }
  };
  fit(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit); addEventListener('resize', fit);
}
function endIntro() { const el = $('#intro'); if (el.hidden) return; el.classList.add('out'); setTimeout(() => { el.hidden = true; el.innerHTML = ''; }, 600); }

// ---------- eventos ----------
document.addEventListener('click', async (e) => {
  if (e.target === $('#modal')) { closeModal(); return; }
  const t = e.target.closest('[data-act]'); if (!t) return; const a = t.dataset.act;
  if (a === 'close') closeModal();
  else if (a === 'intro') endIntro();
  else if (a === 'cat') { S.cat = t.dataset.c; if (colorful()) { render(); const l = $('#lista'); if (l) l.scrollIntoView({ behavior: 'smooth', block: 'start' }); } else { document.querySelectorAll('[data-act=cat]').forEach((b) => b.classList.toggle('on', b.dataset.c === S.cat)); $('#plist').innerHTML = gridHtml(); } }
  else if (a === 'claim') { const c = S.promos.find((x) => x.code === t.dataset.c); if (c) { S.coupon = c; toast(`Cupón ${c.code} listo: se aplica en tu carrito`); } }
  else if (a === 'prod') openProduct(t.dataset.id);
  else if (a === 'q') { const n = $('#qn'); n.textContent = Math.max(1, Number(n.textContent) + Number(t.dataset.d)); $('#pform')._up(); }
  else if (a === 'cart') openCart();
  else if (a === 'rm') { S.cart.splice(Number(t.dataset.k), 1); saveCart(); $('#cl').innerHTML = cartLines(); $('#tt').innerHTML = totHtml(); render(); }
  else if (a === 'coupon') { e.preventDefault(); applyCoupon(); }
  else if (a === 'gps') locate(false);
  else if (a === 'star') { S.stars = Number(t.dataset.n); document.querySelectorAll('[data-act=star]').forEach((b) => b.classList.toggle('on', Number(b.dataset.n) <= S.stars)); }
  else if (a === 'rate') { if (!S.stars) { toast('Elegí de 1 a 5 estrellas'); return; } try { await db.collection('orders').doc(S.order.id).update({ rating: S.stars, comment: ($('#rcom').value || '').trim().slice(0, 300) }); toast('¡Gracias por calificar!'); } catch (err) { toast(errText(err)); } }
  else if (a === 'again') repeatOrder();
});
document.addEventListener('submit', (e) => { e.preventDefault(); const f = e.target; if (f.id === 'pform') addProduct(f); else if (f.id === 'oform') sendOrder(f); });
document.addEventListener('change', async (e) => {
  if (e.target.id !== 'rfile' || !e.target.files[0]) return;
  if (!S.order) return;
  toast('Enviando comprobante…');
  try { await sendReceipt(S.order.id, e.target.files[0]); toast('Comprobante enviado'); } catch (err) { toast(errText(err)); }
});
document.addEventListener('input', (e) => { if (e.target.id === 'q') { S.q = e.target.value; $('#plist').innerHTML = gridHtml(); reveal(); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) closeModal(); });

async function route() {
  S.view = location.hash.slice(1) === 'pedido' ? 'pedido' : 'menu';
  if (S.view === 'pedido') await loadOrder();
  render(); window.scrollTo(0, 0);
}
window.addEventListener('hashchange', route);

// ---------- datos ----------
async function start() {
  if (!configured) { render(); return; }
  try {
    await new Promise((res) => { const off = auth.onAuthStateChanged((u) => { off(); res(u); }); });
    if (!auth.currentUser) await auth.signInAnonymously();
  } catch (e) { $('#app').innerHTML = `<div class="app"><div class="empty">${esc(errText(e))}</div></div>`; return; }
  let got = 0; const ready = () => { if (++got === 2 && !S.loaded) { S.loaded = true; route().then(intro); } };
  const fail = (e) => { $('#app').innerHTML = `<div class="app"><div class="empty">${esc(errText(e))}</div></div>`; };
  const live = () => { if (S.loaded && $('#modal').hidden && S.view === 'menu') render(); };
  db.collection('settings').doc('store').onSnapshot((d) => { S.settings = d.exists ? d.data() : {}; loadBuildImg(); applyTheme(S.settings); if (colorful()) doodles(); document.title = (S.settings.name || 'Menú') + ' · Pedidos'; ready(); live(); }, fail);
  db.collection('products').onSnapshot((q) => { S.products = docs(q).sort((x, y) => (Number(x.sort) || 0) - (Number(y.sort) || 0) || String(x.name).localeCompare(y.name)); ready(); live(); }, fail);
  db.collection('coupons').where('show', '==', true).where('active', '==', true).onSnapshot((q) => { S.promos = docs(q).map((c) => ({ code: c.id, ...c })); live(); }, () => {});
  db.collection('orders').where('uid', '==', auth.currentUser.uid).onSnapshot((q) => {
    S.mine = docs(q).sort((x, y) => (y.created_at || 0) - (x.created_at || 0)); S.order = S.mine[0] || null;
    if (S.loaded && S.view === 'pedido' && $('#modal').hidden) render();
  }, () => {});
  setTimeout(() => { if (!S.loaded) $('#app').innerHTML = `<div class="app"><div class="empty">Todavía no se pudo conectar. Revisá tu internet.</div></div>`; }, 12000);
}
start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
