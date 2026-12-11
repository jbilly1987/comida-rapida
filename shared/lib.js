// Utilidades compartidas por las tres páginas
// Firebase se carga con <script> (versión compat), igual que en la Pescadería.
import { firebaseConfig, DEFAULT_CENTER, OWNER_EMAIL } from './config.js';

export const configured = !String(firebaseConfig.apiKey || '').includes('PEGAR');
if (configured && !window.firebase.apps.length) window.firebase.initializeApp(firebaseConfig);
export const fb = window.firebase;
export const db = configured ? fb.firestore() : null;
if (db) { try { db.settings({ ignoreUndefinedProperties: true, merge: true }); } catch (e) { /* ya iniciado */ } }
export const auth = configured ? fb.auth() : null;
export const now = () => Date.now();
export { DEFAULT_CENTER, OWNER_EMAIL };
export const docs = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));

export const $ = (s) => document.querySelector(s);
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const money = (n) => '₡' + Math.round(Number(n) || 0).toLocaleString('es-CR');
export const num = (v) => Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0;
export const LS = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sin almacenamiento */ } },
};
export const ms = (t) => (typeof t === 'number' ? t : t ? Date.parse(t) : 0);
export function ago(t) { const m = Math.max(0, Math.round((Date.now() - ms(t)) / 60000)); return m < 1 ? 'ahora' : m < 60 ? `hace ${m} min` : `hace ${Math.round(m / 60)} h`; }

export function toast(t) { const e = $('#toast'); if (!e) return; e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2600); }

// Imágenes: se guardan comprimidas dentro de la base de datos (data:image/…)
export const okImg = (u) => typeof u === 'string' && (u.startsWith('data:image/') || u.startsWith('https://'));
export function pic(p, cls = 'pimg float') {
  return okImg(p && p.img)
    ? `<img class="${cls}" src="${esc(p.img)}" alt="${esc(p.name || '')}" loading="lazy">`
    : `<div class="ph ${cls.includes('float') ? 'float' : ''}">PNG<br>sin fondo</div>`;
}

// Reduce una imagen y la devuelve como texto data:image/webp (para guardarla en Firestore)
export function shrink(file, max = 600, quality = 0.8) {
  return new Promise((res, rej) => {
    const r = new FileReader(); r.onerror = rej;
    r.onload = () => {
      const im = new Image(); im.onerror = rej;
      im.onload = () => {
        const k = Math.min(1, max / Math.max(im.width, im.height));
        const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        let u = c.toDataURL('image/webp', quality);
        if (!u.startsWith('data:image/webp')) u = c.toDataURL('image/jpeg', quality);
        if (u.length > 700000) { rej(new Error('La imagen es muy pesada')); return; }
        res(u);
      };
      im.src = r.result;
    };
    r.readAsDataURL(file);
  });
}

// Guarda el comprobante SINPE del pedido (solo el dueño del pedido puede, solo el local lo ve)
export async function sendReceipt(orderId, file) {
  const img = await shrink(file, 1000, 0.6);
  await db.collection('receipts').doc(orderId).set({ img, uid: auth.currentUser.uid, at: Date.now() });
  await db.collection('orders').doc(orderId).update({ receipt: true, receiptAt: Date.now() });
}

// Calcula precios de un pedido con el menú actual. Lo usa el cliente para cobrar
// y el panel del local para verificar que nadie haya cambiado los precios.
export function priceItems(items, products) {
  let sub = 0; const out = []; const problems = [];
  for (const it of items || []) {
    const p = products.find((x) => x.id === (it.pid || it.product_id));
    if (!p) { problems.push(`${it.name || 'Producto'} ya no existe`); continue; }
    let unit = Number(p.price) || 0; const names = [];
    // Firestore no acepta listas dentro de listas: se guarda como "grupo:opción"
    const pairs = (it.sel || []).map((x) => (Array.isArray(x) ? x : String(x).split(':').map(Number)));
    for (const [gi, oi] of pairs) { const o = p.groups && p.groups[gi] && p.groups[gi].opts && p.groups[gi].opts[oi]; if (!o) { problems.push(`Opción inválida en ${p.name}`); continue; } unit += Number(o.p) || 0; names.push(o.n); }
    const qty = Math.max(1, Math.min(50, Number(it.qty) || 1));
    sub += unit * qty; out.push({ pid: p.id, name: p.name, qty, unit, sel: pairs.map(([gi, oi]) => gi + ':' + oi), opts: names, note: String(it.note || '').slice(0, 120) });
  }
  return { items: out, sub, problems };
}
export function priceOrder(items, products, settings, coupon, zoneIndex) {
  const r = priceItems(items, products);
  const zones = Array.isArray(settings.zones) ? settings.zones : [];
  let fee = zones.length ? Number((zones[zoneIndex] || {}).p) || 0 : Number(settings.fee) || 0, disc = 0;
  if (coupon && coupon.active && r.sub >= (Number(coupon.min) || 0)) {
    if (coupon.type === 'pct') disc = Math.round(r.sub * (Number(coupon.value) || 0) / 100);
    else if (coupon.type === 'monto') disc = Math.min(r.sub, Number(coupon.value) || 0);
    else if (coupon.type === 'envio') fee = 0;
  }
  return { ...r, fee, disc, total: Math.max(0, r.sub - disc + fee) };
}

// Estados del pedido
export const ST = [
  ['nuevo', 'Pedido recibido', 'El local lo está revisando'],
  ['preparando', 'En preparación', 'Tu comida se está cocinando'],
  ['listo', 'Listo para salir', 'Esperando al repartidor'],
  ['camino', 'En camino', 'El repartidor va hacia vos'],
  ['llego', 'El repartidor llegó', 'Salí a recibir tu pedido'],
  ['entregado', 'Entregado', '¡Buen provecho!'],
];

// Textos editables desde el panel (Local → Textos)
export const TXT = [
  ['Portada y menú', [['open', 'Estado abierto', 'Abierto · Recibiendo pedidos'], ['closed', 'Estado cerrado', 'Cerrado por ahora'], ['order_now', 'Botón de la portada', 'Pedir ahora'], ['promo_default', 'Título de promoción por defecto', 'Promoción'], ['search', 'Título del buscador', 'Buscar en el menú'], ['search_ph', 'Ejemplo dentro del buscador', 'Hamburguesa, papas, pollo…'], ['all', 'Categoría que muestra todo', 'Todo'], ['soldout', 'Etiqueta de agotado', 'AGOTADO'], ['empty_search', 'Búsqueda sin resultados', 'No encontramos ese producto. Probá con otra palabra.'], ['cats_title', 'Título de categorías', '¿Qué vas a pedir?'], ['fav_title', 'Título de la lista', 'Los favoritos'], ['build_btn', 'Botón de arma tu hamburguesa', 'Empezar a armar'], ['claim', 'Botón del cupón', 'Reclamar'], ['tag_new', 'Etiqueta de la portada', 'DESTACADO']]],
  ['Bienvenida', [['intro_closed', 'Mensaje si está cerrado', 'Cerrado por ahora · Podés ver el menú'], ['intro_btn', 'Botón de la bienvenida', 'Ver el menú']]],
  ['Producto y carrito', [['add', 'Botón agregar', 'Agregar'], ['note', 'Campo de nota', 'Nota para la cocina (opcional)'], ['cart_btn', 'Barra del carrito', 'Ver carrito'], ['cart_title', 'Título del carrito', 'TU PEDIDO'], ['data_title', 'Título de datos', 'TUS DATOS'], ['where_title', 'Título de dirección', '¿DÓNDE ENTREGAMOS?'], ['gps_btn', 'Botón de ubicación', 'Usar mi ubicación'], ['pay_title', 'Título de pago', 'PAGO'], ['send', 'Botón enviar', 'Enviar pedido'], ['sent', 'Aviso de pedido enviado', '¡Pedido enviado!'], ['closed_toast', 'Aviso de local cerrado', 'El local está cerrado']]],
  ['Seguimiento', [['track_title', 'Título sin pedidos', 'MI PEDIDO'], ['track_empty', 'Mensaje sin pedidos', 'Cuando hagas un pedido, aquí vas a ver cómo avanza.'], ...ST.flatMap(([k, l, d], i) => [['st_' + k, 'Etapa ' + (i + 1), l], ['std_' + k, 'Detalle etapa ' + (i + 1), d]]), ['map_from', 'Mapa: punto de salida', 'Local'], ['map_to', 'Mapa: punto de llegada', 'Tu casa'], ['carrier', 'Texto del repartidor', 'Te lo lleva'], ['rejected', 'Pedido rechazado', 'El local no pudo aceptar este pedido. Llamalos para más información.'], ['repeat', 'Botón repetir', 'Repetir este pedido'], ['rate', 'Pregunta de calificación', '¿Cómo estuvo todo?']]],
  ['Pestañas', [['tab_menu', 'Pestaña del menú', 'Menú'], ['tab_track', 'Pestaña del pedido', 'Mi pedido']]],
];
const TXD = {}; TXT.forEach(([, l]) => l.forEach(([k, , d]) => { TXD[k] = d; }));
export const textDefaults = TXD;
export function makeT(getSettings) {
  return (k) => { const s = getSettings(); const v = s && s.texts && s.texts[k]; return typeof v === 'string' && v.trim() ? v : (TXD[k] || ''); };
}

// Horario (hora del teléfono; el servidor vuelve a revisar con la hora de Costa Rica)
const toM = (t) => { const [h, m] = String(t || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
export function hoursOk(s) {
  const h = (s && s.hours) || {}; if (!h.from || !h.to) return true;
  const d = new Date(); if (Array.isArray(h.days) && h.days.length && !h.days.includes(d.getDay())) return false;
  const m = d.getHours() * 60 + d.getMinutes(), a = toM(h.from), b = toM(h.to);
  return a <= b ? m >= a && m < b : m >= a || m < b;
}
export const isOpen = (s) => s.open !== false && hoursOk(s);
export const hoursTxt = (s) => { const h = (s && s.hours) || {}; return h.from && h.to ? `${h.from} a ${h.to}` : ''; };
export function applyTheme(s) { const d = document.documentElement; d.dataset.theme = s && s.theme === 'oscuro' ? 'dark' : 'color'; d.dataset.motion = s && s.motion === 'calma' ? 'calm' : 'always'; }
export const DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

// Mensajes de error del servidor en palabras claras
export function errText(e) {
  const m = String((e && (e.code || e.message)) || e || '');
  if (m.includes('permission-denied')) return 'No hay permiso para esa acción.';
  if (m.includes('invalid-credential') || m.includes('wrong-password') || m.includes('user-not-found')) return 'Correo o contraseña incorrectos.';
  if (m.includes('email-already-in-use')) return 'Ese correo ya tiene cuenta. Entrá con él.';
  if (m.includes('weak-password')) return 'La contraseña necesita al menos 6 caracteres.';
  if (m.includes('operation-not-allowed')) return 'Falta activar ese tipo de acceso en Firebase → Authentication.';
  if (m.includes('unavailable') || m.includes('network')) return 'Sin conexión. Revisá tu internet.';
  if (m.includes('muy pesada')) return 'La imagen es muy pesada. Probá con otra más liviana.';
  if (m.includes('CERRADO')) return 'El local está cerrado en este momento.';
  if (m.includes('FALTAN_DATOS')) return 'Completá nombre, teléfono y señas.';
  if (m.includes('MINIMO')) return 'No alcanzás el pedido mínimo.';
  if (m.includes('FUERA_AREA')) return 'Esa ubicación está fuera de nuestra área de entrega.';
  if (m.includes('ZONA')) return 'Elegí tu zona de entrega.';
  if (m.includes('NO_DISPONIBLE')) return 'Un producto se agotó: ' + m.split(':').pop();
  if (m.includes('FALTA_OPCION')) return 'Falta elegir: ' + m.split(':').pop();
  if (m.includes('SIN_PERMISO')) return 'Tu cuenta no tiene permiso.';
  if (m.includes('Invalid login')) return 'Correo o contraseña incorrectos.';
  if (m.includes('Failed to fetch')) return 'Sin conexión. Revisá tu internet.';
  const code = String((e && e.code) || '').replace(/^firestore\//, '');
  return 'Algo salió mal. Probá de nuevo.' + (code ? ` (${code})` : '');
}

// Mapa (Leaflet + OpenStreetMap)
const ICONS = {
  local: '<path d="M7 3v8M11 3v8M7 7h4M9 11v10M16 3c-2 2-2 6 0 8v10" />',
  home: '<path d="M4 11l8-7 8 7v9H4z" /><path d="M10 20v-5h4v5" />',
  moto: '<circle cx="6" cy="17" r="3" /><circle cx="18" cy="17" r="3" /><path d="M9 17h6l-3-7H8M15 6h3l2 6" />',
};
export function leafletIcon(kind, out = false) {
  const size = kind === 'moto' ? 36 : 32;
  const svg = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#0A0A0C" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[kind] || ''}</svg>`;
  return window.L.divIcon({ className: '', html: `<div class="pinx ${kind} ${out ? 'out' : ''}" style="width:${size}px;height:${size}px">${svg}</div>`, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
}
// Área de servicio: círculo alrededor del local (Ajustes → Radio de entrega)
export function areaOf(s) {
  const r = Number(s && s.radiusKm) || 0;
  return r > 0 && Number.isFinite(s.lat) && Number.isFinite(s.lng) ? { c: [s.lat, s.lng], r } : null;
}
export function distKm(a, b) { const R = 6371, t = Math.PI / 180, dLa = (b[0] - a[0]) * t, dLo = (b[1] - a[1]) * t; const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * t) * Math.cos(b[0] * t) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
export const inArea = (s, pt) => { const a = areaOf(s); return !a || distKm(a.c, pt) <= a.r; };
// Si un punto queda fuera del área, lo pone en el borde del mapa, en la dirección correcta
export function clampToArea(s, pt) {
  const a = areaOf(s); if (!a) return { pt, out: false };
  const d = distKm(a.c, pt); if (d <= a.r) return { pt, out: false };
  const k = (a.r * 0.97) / d;
  return { pt: [a.c[0] + (pt[0] - a.c[0]) * k, a.c[1] + (pt[1] - a.c[1]) * k], out: true, km: d - a.r };
}
export function makeMap(el, center, zoom = 15, s = null) {
  const a = areaOf(s);
  const m = window.L.map(el, { zoomControl: true, attributionControl: true }).setView(center, zoom);
  window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
  if (a) {
    const circle = window.L.circle(a.c, { radius: a.r * 1000, color: '#FF7A1A', weight: 2, fillOpacity: 0.04, dashArray: '6 6', interactive: false }).addTo(m);
    const b = circle.getBounds();
    m.setMaxBounds(b.pad(0.15));
    m.setMinZoom(Math.max(10, m.getBoundsZoom(b.pad(0.15)) - 0));
  }
  return m;
}

// Modal y escape
export function modal(h) { const m = $('#modal'); m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${h}</div>`; m.hidden = false; document.body.style.overflow = 'hidden'; }
export function closeModal() { const m = $('#modal'); m.hidden = true; m.innerHTML = ''; document.body.style.overflow = ''; }

// ---------- WhatsApp al cliente ----------
// Números de Costa Rica: si son 8 dígitos se les pone el 506 adelante
export function waNumber(phone) { let d = String(phone || '').replace(/\D/g, ''); if (d.length === 8) d = '506' + d; return d; }
export function waLink(phone, text) { const n = waNumber(phone); return n ? `https://wa.me/${n}?text=${encodeURIComponent(text || '')}` : ''; }
const WA = {
  local: [
    ['Pedido recibido', 'Hola {nombre}, recibimos tu pedido #{num} en {local}. Ya lo estamos preparando.'],
    ['En preparación', 'Hola {nombre}, tu pedido #{num} ya se está preparando.'],
    ['Va en camino', 'Hola {nombre}, tu pedido #{num} ya va en camino{rep}.'],
    ['Falta el comprobante', 'Hola {nombre}, para tu pedido #{num} nos falta el comprobante del SINPE de {total} al {sinpe}. ¿Nos lo podés mandar por aquí?'],
    ['Pago confirmado', 'Hola {nombre}, confirmamos tu pago de {total} del pedido #{num}. ¡Gracias!'],
    ['Producto agotado', 'Hola {nombre}, sobre tu pedido #{num}: se nos agotó un producto. ¿Te lo cambiamos por otro?'],
    ['Pedimos la ubicación', 'Hola {nombre}, ¿nos podés mandar tu ubicación por aquí para entregar tu pedido #{num}?'],
  ],
  driver: [
    ['Voy en camino', 'Hola {nombre}, soy {yo}, el repartidor de {local}. Ya voy con tu pedido #{num}.'],
    ['Ya llegué', 'Hola {nombre}, ya llegué con tu pedido #{num}. Estoy afuera.'],
    ['No encuentro la casa', 'Hola {nombre}, soy el repartidor de {local}. No encuentro la dirección, ¿me podés mandar tu ubicación o una seña?'],
    ['Tener el vuelto', 'Hola {nombre}, voy con tu pedido #{num}. El total es {total}.'],
  ],
};
export function waSheet(o, kind, settings = {}, me = '') {
  const c = o.customer || {}, phone = c.phone || '';
  const fill = (t) => t.replace(/\{nombre\}/g, (c.name || '').split(' ')[0]).replace(/\{num\}/g, o.num || '').replace(/\{local\}/g, settings.name || 'el local')
    .replace(/\{total\}/g, money(o.total)).replace(/\{sinpe\}/g, settings.sinpe || 'número del local').replace(/\{yo\}/g, me || 'el repartidor')
    .replace(/\{rep\}/g, o.driver_name ? ' con ' + o.driver_name : '');
  if (!waNumber(phone)) return `<button class="x" data-act="close" aria-label="Cerrar">✕</button><h2>WHATSAPP</h2><p class="mute">Este pedido no tiene teléfono.</p>`;
  const a = (href, label, cls = 'btn line') => `<a class="${cls}" style="display:flex;align-items:center;justify-content:center;text-decoration:none;margin-top:8px" href="${esc(href)}" target="_blank" rel="noopener">${esc(label)}</a>`;
  return `<button class="x" data-act="close" aria-label="Cerrar">✕</button><h2>WHATSAPP · #${esc(o.num)}</h2><p class="mute" style="margin:0 0 6px">${esc(c.name)} · ${esc(phone)}</p>
  ${(WA[kind] || WA.local).map(([l, t]) => a(waLink(phone, fill(t)), l)).join('')}
  <label class="f" style="margin-top:12px">Otro mensaje<textarea id="wafree" rows="3" maxlength="600" placeholder="Escribí tu mensaje"></textarea></label>
  <button class="btn" style="width:100%;margin-top:8px" data-act="wafree" data-phone="${esc(phone)}">Enviar por WhatsApp</button>
  ${a('tel:' + String(phone).replace(/[^\d+]/g, ''), 'Llamar', 'btn ghost')}`;
}
// el botón "Enviar por WhatsApp" del texto libre (funciona en cualquier página)
document.addEventListener('click', (e) => {
  const t = e.target.closest('[data-act=wafree]'); if (!t) return; e.stopPropagation();
  const tx = (document.getElementById('wafree') || {}).value || ''; if (!tx.trim()) { toast('Escribí el mensaje'); return; }
  window.open(waLink(t.dataset.phone, tx.trim()), '_blank', 'noopener');
}, true);
