// ============ PANEL DEL LOCAL (administrador) ============
import { db, auth, fb, docs, priceOrder, OWNER_EMAIL, configured, DEFAULT_CENTER, $, esc, money, num, toast, pic, shrink, ST, TXT, makeT, isOpen, hoursOk, hoursTxt, DAYS, errText, ago, ms, leafletIcon, makeMap, modal, closeModal, clampToArea, applyTheme, waSheet } from '../shared/lib.js?v=12';

const run = (p) => p.then(() => ({ error: null }), (error) => ({ error }));
const col = (c) => db.collection(c);
const S = { me: null, subs: [], tab: 'pedidos', settings: {}, products: [], coupons: [], orders: [], people: [], edit: null, confirmDel: null, sound: false, ac: null, seen: null, maps: {} };
const T = makeT(() => S.settings);
const zones = () => (Array.isArray(S.settings.zones) ? S.settings.zones : []);
const stName = (s) => (s === 'cancelado' ? 'Cancelado' : (ST.find((x) => x[0] === s) || [0, s])[1]);

// Imagen grande: hasta 1600 px, baja calidad/tamaño hasta que quepa en Firestore (~950 KB)
function shrinkHD(file) {
  return new Promise((res, rej) => {
    const im = new Image(), url = URL.createObjectURL(file); im.onerror = () => rej(new Error('No se pudo leer la imagen'));
    im.onload = () => {
      for (const max of [1600, 1400, 1200, 1000, 800]) for (const q of [0.92, 0.85, 0.78]) {
        const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas');
        c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
        let u = c.toDataURL('image/webp', q); if (!u.startsWith('data:image/webp')) u = c.toDataURL('image/png');
        if (u.length < 950000) { URL.revokeObjectURL(url); res(u); return; }
      }
      rej(new Error('muy pesada'));
    };
    im.src = url;
  });
}
// ---------- acceso ----------
function loginView(msg = '') {
  $('#app').innerHTML = `<div class="auth"><h1 style="font-size:44px">PANEL DEL LOCAL</h1><p class="mute">Entrá con la cuenta de administrador.</p>
  <form id="login"><label class="f">Correo<input name="email" type="email" required autocomplete="username"></label><label class="f">Contraseña<input name="pass" type="password" required autocomplete="current-password"></label>
  <button class="btn" style="width:100%;margin-top:16px" type="submit">Entrar</button></form>${msg ? `<div class="warn">${esc(msg)}</div>` : ''}</div>`;
}
async function boot() {
  if (!configured) { $('#app').innerHTML = `<div class="auth"><div class="empty">Falta configurar <b>shared/config.js</b>.</div></div>`; return; }
  const user = await new Promise((res) => { const off = auth.onAuthStateChanged((u) => { off(); res(u); }); });
  if (!user || user.isAnonymous) { loginView(); return; }
  const isOwner = String(user.email || '').toLowerCase() === String(OWNER_EMAIL).toLowerCase();
  const ref = col('profiles').doc(user.uid);
  let snap = await ref.get().catch(() => null);
  if ((!snap || !snap.exists) && isOwner) { await ref.set({ role: 'admin', name: 'Dueño', phone: '', active: true, created_at: Date.now() }); snap = await ref.get(); }
  const prof = snap && snap.exists ? { id: user.uid, ...snap.data() } : null;
  if (!isOwner && (!prof || prof.role !== 'admin' || !prof.active)) { await auth.signOut(); loginView('Esta cuenta no es de administrador.'); return; }
  S.me = prof || { id: user.uid, role: 'admin', name: 'Dueño', active: true };
  subscribe();
}

// ---------- datos (en tiempo real) ----------
let rT;
function later() { clearTimeout(rT); rT = setTimeout(() => { if ($('#modal').hidden) render(); }, 250); }
function subscribe() {
  let first = 0; const ready = () => { if (++first === 5) render(); else if (first > 5) later(); };
  const fail = (e) => toast(errText(e));
  S.subs.push(col('settings').doc('store').onSnapshot((d) => { S.settings = d.exists ? d.data() : {}; applyTheme(S.settings); if (!d.exists) col('settings').doc('store').set({ name: 'TU COMIDA RÁPIDA', open: true, fee: 1000, slogan1: 'SABOR QUE', slogan2: 'SE SIENTE.', introText: '¡BIENVENIDO!' }); ready(); }, fail));
  S.subs.push(col('products').onSnapshot((q) => { S.products = docs(q).sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0) || String(a.name).localeCompare(b.name)); ready(); }, fail));
  S.subs.push(col('coupons').onSnapshot((q) => { S.coupons = docs(q).map((c) => ({ ...c, code: c.id })).sort((a, b) => a.code.localeCompare(b.code)); ready(); }, fail));
  S.subs.push(col('orders').orderBy('created_at', 'desc').limit(400).onSnapshot((q) => { S.orders = docs(q); alertNew(); ready(); }, fail));
  S.subs.push(col('profiles').onSnapshot((q) => { S.people = docs(q).sort((a, b) => (a.created_at || 0) - (b.created_at || 0)); ready(); }, fail));
}
async function saveSettings(patch) {
  const data = { ...S.settings, ...patch };
  const { error } = await run(col('settings').doc('store').set(data));
  if (error) { toast(errText(error)); return false; }
  S.settings = data; return true;
}

// ---------- alertas ----------
function beep() { if (!S.sound || !S.ac) return; const c = S.ac, t = c.currentTime; [0, 0.18, 0.36].forEach((d, i) => { const o = c.createOscillator(), g = c.createGain(); o.type = 'triangle'; o.frequency.value = [880, 1175, 1568][i]; g.gain.setValueAtTime(0.0001, t + d); g.gain.exponentialRampToValueAtTime(0.35, t + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.16); o.connect(g).connect(c.destination); o.start(t + d); o.stop(t + d + 0.18); }); }
function alertNew() {
  const nw = S.orders.filter((o) => o.status === 'nuevo'); const ids = new Set(nw.map((o) => o.id));
  if (S.seen) { const fresh = nw.filter((o) => !S.seen.has(o.id)); if (fresh.length) { beep(); toast(fresh.length === 1 ? '¡Nuevo pedido!' : `¡${fresh.length} pedidos nuevos!`); } }
  S.seen = ids; document.title = nw.length ? `(${nw.length}) Pedidos nuevos` : 'Panel del local';
}

// ---------- vistas ----------
const TABS = [['pedidos', 'Pedidos'], ['menu', 'Menú'], ['cupones', 'Cupones'], ['repartidores', 'Repartidores'], ['reportes', 'Reportes'], ['textos', 'Textos'], ['ajustes', 'Ajustes']];
function render() {
  if (!S.me) return;
  Object.values(S.maps).forEach((m) => m && m.remove()); S.maps = {};
  const st = S.settings, open = st.open !== false;
  const pending = S.people.filter((p) => !p.active).length;
  $('#app').innerHTML = `<div class="wrap"><div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;padding-top:8px"><h1 style="font-size:clamp(30px,5vw,44px)">${esc(st.name || 'TU LOCAL')}</h1>
  <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn ghost" data-act="sound">${S.sound ? 'Sonido activado' : 'Activar sonido de pedidos'}</button><button class="btn ${open ? '' : 'dan'}" data-act="open">${open ? 'Abierto' : 'Cerrado'} · tocar para ${open ? 'cerrar' : 'abrir'}</button><button class="btn ghost" data-act="logout">Salir</button></div></div>
  ${open && !hoursOk(st) ? `<div class="warn">Está abierto, pero fuera del horario (${esc(hoursTxt(st))}), así que los clientes lo ven cerrado.</div>` : ''}
  <div class="sub">${TABS.map(([k, l]) => `<button class="chip ${S.tab === k ? 'on' : ''}" data-act="tab" data-t="${k}">${l}${k === 'repartidores' && pending ? ` (${pending})` : ''}</button>`).join('')}</div>
  ${S.tab === 'pedidos' ? orders() : S.tab === 'menu' ? menu() : S.tab === 'cupones' ? coupons() : S.tab === 'repartidores' ? people() : S.tab === 'reportes' ? reports() : S.tab === 'textos' ? textsTab() : settingsTab()}</div>`;
  if (S.tab === 'pedidos') drawFleet();
}
const today = (o) => new Date(o.created_at).toDateString() === new Date().toDateString();
function orders() {
  const td = S.orders.filter(today).filter((o) => o.status !== 'cancelado'); const sales = td.reduce((a, o) => a + (Number(o.total) || 0), 0);
  const cols = [['nuevo', 'Nuevos', '#FF7A1A'], ['preparando', 'En preparación', '#A855F7'], ['listo', 'Listos para salir', '#3DDC97'], ['camino', 'En camino', '#FFC531']];
  const riding = S.orders.filter((o) => ['camino', 'llego'].includes(o.status) && Number.isFinite(o.driver_lat));
  return `<div class="kpis"><div class="kpi"><b>${td.length}</b><span>Pedidos hoy</span></div><div class="kpi"><b>${money(sales)}</b><span>Ventas hoy</span></div><div class="kpi"><b>${td.length ? money(sales / td.length) : '—'}</b><span>Ticket promedio</span></div><div class="kpi"><b>${td.filter((o) => o.status === 'entregado').length}</b><span>Entregados</span></div></div>
  <div class="board">${cols.map(([k, l, c]) => { const os = S.orders.filter((o) => o.status === k || (k === 'camino' && o.status === 'llego')); return `<section class="col"><h3>${l}<em>${os.length}</em></h3>${os.length ? os.map((o) => ocard(o, c)).join('') : '<p class="mute" style="font-size:12px;padding:4px">Sin pedidos</p>'}</section>`; }).join('')}</div>
  ${riding.length ? `<h2 style="font-size:24px;margin-top:20px">REPARTIDORES EN RUTA</h2><div id="fleet" class="map tall"></div>` : ''}`;
}
function ocard(o, c) {
  const a = o.address || {}, p = o.pay || {}; const isNew = o.status === 'nuevo' && Date.now() - ms(o.created_at) < 180000;
  const b = (s, l, cls = '') => `<button class="btn sm ${cls}" data-act="st" data-id="${esc(o.id)}" data-s="${s}">${l}</button>`;
  const acts = o.status === 'nuevo' ? b('preparando', 'Aceptar') + b('cancelado', 'Rechazar', 'dan') : o.status === 'preparando' ? b('listo', 'Marcar listo') : o.status === 'listo' ? '<span class="mute" style="font-size:12px">Esperando al repartidor</span>' : `<span class="mute" style="font-size:12px">${o.status === 'llego' ? 'El repartidor llegó' : 'En ruta'}${o.driver_name ? ' · ' + esc(o.driver_name) : ''}</span>`;
  const chk = priceOrder(o.items, S.products, S.settings, S.coupons.find((c) => c.id === o.coupon), o.zone_index);
  const bad = !chk.problems.length && Math.abs(chk.total - Number(o.total)) > 1;
  const warn = bad ? `<div class="warn" style="margin:4px 0;border-color:var(--rd);color:var(--rd)">Revisá el total: con el menú actual debería ser ${money(chk.total)}.</div>` : '';
  const map = Number.isFinite(o.lat) ? `<a class="mute" style="font-size:12px" href="https://www.google.com/maps?q=${o.lat},${o.lng}" target="_blank" rel="noopener">Ver ubicación en el mapa</a>` : '';
  return `<article class="oc ${isNew ? 'new' : ''}" style="--c:${c}"><div class="h"><b>#${esc(o.num)}</b><span class="mute">${ago(o.created_at)}</span></div><div class="h" style="gap:8px"><b>${esc(o.customer && o.customer.name)} · ${esc(o.customer && o.customer.phone)}</b><button class="btn sm wa" data-act="wa" data-id="${esc(o.id)}">WhatsApp</button></div>${o.zone ? `<span class="pill" style="align-self:flex-start">${esc(o.zone)}</span>` : ''}
  <ul>${(o.items || []).map((i) => `<li>${esc(i.qty)}× ${esc(i.name)}${i.opts && i.opts.length ? ` <span class="mute">(${esc(i.opts.join(', '))})</span>` : ''}${i.note ? ` <span class="mute">– ${esc(i.note)}</span>` : ''}</li>`).join('')}</ul>
  ${warn}<span class="mute">${esc(a.senas)}</span>${map}<div class="h"><span class="pill">${esc(p.method)}${p.cash ? ' · paga con ' + esc(money(p.cash)) : ''}${p.ref ? ' · ref ' + esc(p.ref) : ''}</span><b style="color:var(--ye)">${money(o.total)}</b></div>${p.method === 'SINPE Móvil' ? (o.pay_ok ? '<span class="pill" style="align-self:flex-start;color:var(--gr)">Pago confirmado</span>' : o.receipt ? `<button class="btn line sm" data-act="rcpt" data-id="${esc(o.id)}">Ver comprobante SINPE</button>` : '<span class="mute" style="font-size:12px">Sin comprobante todavía</span>') : ''}${o.coupon ? `<span class="mute" style="font-size:12px">Cupón ${esc(o.coupon)} · −${money(o.discount)}</span>` : ''}<div class="acts">${acts}</div></article>`;
}
function drawFleet() {
  const el = $('#fleet'); if (!el) return; const st = S.settings, pts = [];
  const m = makeMap(el, Number.isFinite(st.lat) ? [st.lat, st.lng] : DEFAULT_CENTER, 14, st); S.maps.fleet = m;
  if (Number.isFinite(st.lat)) { window.L.marker([st.lat, st.lng], { icon: leafletIcon('local') }).addTo(m).bindTooltip('Local'); pts.push([st.lat, st.lng]); }
  S.orders.filter((o) => ['camino', 'llego'].includes(o.status)).forEach((o) => {
    if (Number.isFinite(o.driver_lat)) { const c = clampToArea(st, [o.driver_lat, o.driver_lng]); window.L.marker(c.pt, { icon: leafletIcon('moto', c.out) }).addTo(m).bindTooltip(`${o.driver_name || 'Repartidor'} · #${o.num}${c.out ? ` · fuera del mapa (${c.km.toFixed(1)} km)` : ''}`, { permanent: c.out }); pts.push(c.pt); }
    if (Number.isFinite(o.lat)) { window.L.marker([o.lat, o.lng], { icon: leafletIcon('home') }).addTo(m).bindTooltip(`#${o.num} · ${(o.customer || {}).name || ''}`); pts.push([o.lat, o.lng]); }
  });
  if (pts.length > 1) m.fitBounds(pts, { padding: [40, 40] });
  setTimeout(() => m.invalidateSize(), 200);
}

function menu() {
  return `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:16px;gap:10px;flex-wrap:wrap"><h2 style="font-size:28px">MENÚ (${S.products.length})</h2><button class="btn" data-act="pnew">+ Nuevo producto</button></div>
  ${S.products.length ? '' : '<div class="warn">El menú está vacío. <button class="btn sm" data-act="seed" style="margin-left:8px">Cargar menú de ejemplo</button> (después lo editás o borrás)</div>'}
  <div class="rows">${S.products.length ? S.products.map((p) => { const off = !p.available; return `<div class="row"><div class="im">${pic(p, 'pimg')}</div><div class="tx"><b>${esc(p.name)}</b>${p.featured ? ' <span class="tag" style="background:var(--ye);color:#0A0A0C">DESTACADO</span>' : ''}<div class="mute" style="font-size:12px">${esc(p.category || 'Otros')} · ${money(p.price)} · ${(p.groups || []).length} grupos de opciones</div></div><div class="acts"><button class="btn sm ${off ? 'dan' : ''}" data-act="avail" data-id="${esc(p.id)}">${off ? 'Agotado' : 'Disponible'}</button><button class="btn ghost sm" data-act="pedit" data-id="${esc(p.id)}">Editar</button>${S.confirmDel === p.id ? `<button class="btn dan sm" data-act="pdel" data-id="${esc(p.id)}">Confirmar borrar</button>` : `<button class="btn ghost sm" data-act="pdel0" data-id="${esc(p.id)}">Borrar</button>`}</div></div>`; }).join('') : '<div class="empty">Aún no hay productos.</div>'}</div>`;
}
function editProduct(id) {
  const p = id ? S.products.find((x) => x.id === id) : null;
  S.edit = { id: p ? p.id : null, img: p ? p.img : '', blob: null, groups: JSON.parse(JSON.stringify((p && p.groups) || [])) };
  modal(`<button class="x" data-act="close" aria-label="Cerrar">✕</button><h2>${p ? 'EDITAR' : 'NUEVO'} PRODUCTO</h2>
  <form id="eform"><label class="f">Nombre<input name="name" required maxlength="80" value="${esc(p ? p.name : '')}"></label>
  <label class="f">Descripción<textarea name="description">${esc(p ? p.description : '')}</textarea></label>
  <div class="two"><label class="f">Precio base (₡)<input name="price" inputmode="numeric" required value="${esc(p ? p.price : '')}"></label><label class="f">Categoría<input name="category" list="catl" value="${esc(p ? p.category : '')}"></label>
  <label class="f">Orden en el menú<input name="sort" inputmode="numeric" value="${esc(p ? p.sort : S.products.length)}"></label></div>
  <datalist id="catl">${[...new Set(S.products.map((x) => x.category).filter(Boolean))].map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
  <label class="f">Imagen PNG sin fondo<input type="file" name="img" accept="image/png,image/webp,image/jpeg"></label><div id="eimg" style="width:120px;height:110px;display:flex;margin-top:8px">${pic({ img: S.edit.img }, 'pimg')}</div>
  <label class="opt"><input type="checkbox" name="featured" ${p && p.featured ? 'checked' : ''}><span>Destacar en la portada</span></label>
  <label class="opt"><input type="checkbox" name="available" ${!p || p.available ? 'checked' : ''}><span>Disponible</span></label>
  <h3 style="font-size:20px;margin-top:16px">OPCIONES Y EXTRAS</h3><p class="note">Una línea por opción: <b>Nombre = precio extra</b>. Ej: “Doble torta = 1200”.</p>
  <div id="gl">${gEditors()}</div><button type="button" class="btn line sm" data-act="gadd" style="margin-top:10px">+ Agregar grupo</button>
  <button class="btn" type="submit" style="width:100%;margin-top:18px" id="psave">Guardar producto</button></form>`);
  $('#eform').img.addEventListener('change', async (e) => { const f = e.target.files[0]; if (!f) return; try { S.edit.blob = await shrink(f); const u = S.edit.blob; $('#eimg').innerHTML = `<img class="pimg" src="${u}" alt="" style="width:100%;height:100%">`; } catch (err) { toast('No se pudo leer la imagen'); } });
}
function gEditors() { return S.edit.groups.map((g, i) => `<div class="gedit"><div class="two"><label class="f">Nombre del grupo<input data-k="name" value="${esc(g.name)}" placeholder="Tipo de torta"></label><label class="f">Se puede elegir<select data-k="type"><option value="one" ${g.type !== 'many' ? 'selected' : ''}>Solo una</option><option value="many" ${g.type === 'many' ? 'selected' : ''}>Varias</option></select></label></div>
  <label class="opt" style="border:0"><input type="checkbox" data-k="req" ${g.req ? 'checked' : ''}><span>Obligatorio</span></label>
  <label class="f">Opciones<textarea data-k="opts" placeholder="Res = 0&#10;Pollo = 0&#10;Doble = 1200">${esc((g.opts || []).map((o) => o.n + ' = ' + (Number(o.p) || 0)).join('\n'))}</textarea></label><button type="button" class="btn ghost sm" data-act="gdel" data-i="${i}" style="margin-top:8px">Quitar grupo</button></div>`).join(''); }
function readGroups() { return [...document.querySelectorAll('.gedit')].map((el) => ({ name: el.querySelector('[data-k=name]').value.trim(), type: el.querySelector('[data-k=type]').value, req: el.querySelector('[data-k=req]').checked, opts: el.querySelector('[data-k=opts]').value.split('\n').map((l) => { const [n, p] = l.split('='); return { n: (n || '').trim(), p: num(p) }; }).filter((o) => o.n) })); }
async function saveProduct(f) {
  const b = $('#psave'); b.disabled = true; b.textContent = 'Guardando…';
  try {
    let img = S.edit.img || '';
    if (S.edit.blob) img = S.edit.blob;
    const d = { name: f.name.value.trim(), description: f.description.value.trim(), price: num(f.price.value), category: f.category.value.trim() || 'Otros', sort: num(f.sort.value), featured: f.featured.checked, available: f.available.checked, img, groups: readGroups().filter((x) => x.name && x.opts.length) };
    if (!d.name) throw new Error('Poné un nombre');
    const { error } = await run(S.edit.id ? col('products').doc(S.edit.id).set(d) : col('products').add(d)); if (error) throw error;
    closeModal(); toast('Producto guardado'); render();
  } catch (e) { b.disabled = false; b.textContent = 'Guardar producto'; toast(e.message === 'Poné un nombre' ? e.message : errText(e)); }
}

function coupons() {
  return `<div style="display:flex;justify-content:space-between;align-items:center;margin-top:16px;gap:10px;flex-wrap:wrap"><h2 style="font-size:28px">CUPONES</h2><button class="btn" data-act="cnew">+ Nuevo cupón</button></div>
  <div class="rows">${S.coupons.length ? S.coupons.map((c) => `<div class="row"><div class="tx"><b style="color:var(--ye)">${esc(c.code)}</b> · ${esc(c.title)}<div class="mute" style="font-size:12px">${c.type === 'pct' ? esc(c.value) + '% de descuento' : c.type === 'envio' ? 'Envío gratis' : money(c.value) + ' de descuento'}${Number(c.min) ? ' · mínimo ' + money(c.min) : ''} · usado ${esc(c.uses)}${c.max_uses ? ' de ' + esc(c.max_uses) : ''} veces${c.show ? ' · se muestra en el menú' : ''}</div></div><div class="acts"><button class="btn sm ${c.active ? '' : 'dan'}" data-act="cact" data-id="${esc(c.id)}">${c.active ? 'Activo' : 'Inactivo'}</button><button class="btn ghost sm" data-act="cedit" data-id="${esc(c.id)}">Editar</button><button class="btn ghost sm" data-act="cdel" data-id="${esc(c.id)}">Borrar</button></div></div>`).join('') : '<div class="empty">Aún no hay cupones.</div>'}</div>`;
}
function editCoupon(id) {
  const c = id ? S.coupons.find((x) => x.id === id) : null;
  modal(`<button class="x" data-act="close" aria-label="Cerrar">✕</button><h2>${c ? 'EDITAR' : 'NUEVO'} CUPÓN</h2><form id="cform" data-id="${esc(c ? c.id : '')}">
  <div class="two"><label class="f">Código<input name="code" required value="${esc(c ? c.code : '')}" autocapitalize="characters"></label><label class="f">Título<input name="title" value="${esc(c ? c.title : '')}" placeholder="Tu primer pedido"></label>
  <label class="f">Tipo<select name="type"><option value="pct" ${c && c.type === 'pct' ? 'selected' : ''}>Porcentaje (%)</option><option value="monto" ${c && c.type === 'monto' ? 'selected' : ''}>Monto fijo (₡)</option><option value="envio" ${c && c.type === 'envio' ? 'selected' : ''}>Envío gratis</option></select></label><label class="f">Valor<input name="value" inputmode="numeric" value="${esc(c ? c.value : '')}"></label>
  <label class="f">Compra mínima (₡)<input name="min" inputmode="numeric" value="${esc(c ? c.min : '')}"></label><label class="f">Usos máximos (vacío = sin límite)<input name="max_uses" inputmode="numeric" value="${esc(c && c.max_uses ? c.max_uses : '')}"></label></div>
  <label class="opt"><input type="checkbox" name="active" ${!c || c.active ? 'checked' : ''}><span>Activo</span></label><label class="opt"><input type="checkbox" name="show" ${c && c.show ? 'checked' : ''}><span>Mostrar como promoción en el menú</span></label>
  <button class="btn" type="submit" style="width:100%;margin-top:16px">Guardar cupón</button></form>`);
}
async function saveCoupon(f) {
  const d = { code: f.code.value.trim().toUpperCase(), title: f.title.value.trim(), type: f.type.value, value: num(f.value.value), min: num(f.min.value), max_uses: num(f.max_uses.value) || null, active: f.active.checked, show: f.show.checked };
  if (d.code.length < 2) { toast('El código necesita al menos 2 letras'); return; }
  if (!/^[A-Z0-9_-]{2,30}$/.test(d.code)) { toast('El código solo puede tener letras, números y guiones'); return; }
  const old = f.dataset.id; if (old !== d.code && S.coupons.some((c) => c.id === d.code)) { toast('Ya existe un cupón con ese código'); return; }
  const prev = S.coupons.find((c) => c.id === old); d.uses = prev ? prev.uses || 0 : 0; delete d.code;
  const { error } = await run(col('coupons').doc(d.code || f.code.value.trim().toUpperCase()).set(d)); if (error) { toast(errText(error)); return; }
  if (old && old !== f.code.value.trim().toUpperCase()) await run(col('coupons').doc(old).delete());
  closeModal(); toast('Cupón guardado'); render();
}

function people() {
  const ps = S.people.filter((p) => p.id !== S.me.id);
  return `<h2 style="font-size:28px;margin-top:16px">REPARTIDORES Y ADMINISTRADORES</h2>
  <p class="note">Los repartidores se registran en la página <b>/repartidor</b>. Aparecen aquí como pendientes hasta que los aprobés.</p>
  <div class="rows">${ps.length ? ps.map((p) => { const delivered = S.orders.filter((o) => o.driver_id === p.id && o.status === 'entregado' && today(o)).length; return `<div class="row"><div class="tx"><b>${esc(p.name || 'Sin nombre')}</b> ${p.active ? '' : '<span class="tag" style="background:var(--ye);color:#0A0A0C">PENDIENTE</span>'}<div class="mute" style="font-size:12px">${p.role === 'admin' ? 'Administrador' : 'Repartidor'}${p.phone ? ' · ' + esc(p.phone) : ''}${p.role === 'driver' ? ` · ${delivered} entregas hoy` : ''}</div></div><div class="acts"><button class="btn sm ${p.active ? 'dan' : ''}" data-act="pact" data-id="${esc(p.id)}">${p.active ? 'Desactivar' : 'Aprobar'}</button>${p.role === 'driver' ? `<button class="btn ghost sm" data-act="padm" data-id="${esc(p.id)}">Hacer administrador</button>` : `<button class="btn ghost sm" data-act="pdrv" data-id="${esc(p.id)}">Pasar a repartidor</button>`}</div></div>`; }).join('') : '<div class="empty">Todavía no se registró nadie.</div>'}</div>`;
}

function reports() {
  const DAY = 86400000; const valid = S.orders.filter((o) => o.status !== 'cancelado'); const start = new Date(); start.setHours(0, 0, 0, 0);
  const days = [...Array(7)].map((_, i) => { const a = start.getTime() - (6 - i) * DAY; const os = valid.filter((o) => ms(o.created_at) >= a && ms(o.created_at) < a + DAY); return { l: new Date(a).toLocaleDateString('es-CR', { weekday: 'short', day: 'numeric' }), v: os.reduce((s, o) => s + (Number(o.total) || 0), 0) }; });
  const mx = Math.max(1, ...days.map((d) => d.v)); const wk = valid.filter((o) => ms(o.created_at) >= start.getTime() - 6 * DAY);
  const top = {}; wk.forEach((o) => (o.items || []).forEach((i) => { top[i.name] = (top[i.name] || 0) + (Number(i.qty) || 0); })); const tl = Object.entries(top).sort((a, b) => b[1] - a[1]).slice(0, 6); const tm = Math.max(1, ...tl.map((x) => x[1]));
  const pay = {}; wk.forEach((o) => { const m = (o.pay && o.pay.method) || 'Otro'; pay[m] = (pay[m] || 0) + (Number(o.total) || 0); });
  const rated = wk.filter((o) => o.rating); const avg = rated.length ? (rated.reduce((s, o) => s + o.rating, 0) / rated.length).toFixed(1) : '—';
  const bar = (l, w, r, c = 'var(--or)') => `<div style="display:grid;grid-template-columns:110px minmax(0,1fr) auto;gap:10px;align-items:center;font-size:13px;min-height:30px"><span class="mute">${l}</span><div style="height:12px;border-radius:6px;background:var(--line)"><div style="height:100%;width:${Math.max(2, w)}%;border-radius:6px;background:${c}"></div></div><b style="white-space:nowrap">${r}</b></div>`;
  const total = wk.reduce((s, o) => s + (Number(o.total) || 0), 0);
  return `<div class="kpis"><div class="kpi"><b>${wk.length}</b><span>Pedidos · 7 días</span></div><div class="kpi"><b>${money(total)}</b><span>Ventas · 7 días</span></div><div class="kpi"><b>${wk.length ? money(total / wk.length) : '—'}</b><span>Ticket promedio</span></div><div class="kpi"><b>${avg}</b><span>Calificación (${rated.length})</span></div></div>
  <div class="board" style="grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr))">
  <section class="col"><h3>Ventas por día</h3>${days.map((d) => bar(esc(d.l), d.v / mx * 100, money(d.v))).join('')}</section>
  <section class="col"><h3>Más vendidos</h3>${tl.length ? tl.map(([n, q]) => bar(esc(n), q / tm * 100, q + ' u', 'var(--ye)')).join('') : '<p class="mute">Sin ventas esta semana</p>'}</section>
  <section class="col"><h3>Formas de pago</h3>${Object.keys(pay).length ? Object.entries(pay).map(([m, v]) => bar(esc(m), v / Math.max(...Object.values(pay)) * 100, money(v), 'var(--gr)')).join('') : '<p class="mute">Sin datos</p>'}
  <h3 style="margin-top:10px">Últimos comentarios</h3>${rated.filter((o) => o.comment).slice(0, 5).map((o) => `<div class="line"><span>${'★'.repeat(o.rating)} ${esc(o.comment)}</span></div>`).join('') || '<p class="mute">Sin comentarios</p>'}</section></div>`;
}

function textsTab() {
  return `<div class="rows">${TXT.map(([g, l]) => `<div class="row"><div class="tx"><b>${esc(g)}</b><div class="mute" style="font-size:12px">${l.slice(0, 4).map(([k]) => esc(T(k))).join(' · ')}${l.length > 4 ? ' …' : ''}</div></div><button class="btn ghost sm" data-act="tedit" data-g="${esc(g)}">Editar</button></div>`).join('')}</div><p class="note">Todos los textos que ve el cliente se pueden cambiar. Si dejás un campo vacío vuelve al texto original.</p>`;
}
function editTexts(g) {
  const grp = TXT.find((x) => x[0] === g); if (!grp) return; const tx = S.settings.texts || {};
  modal(`<button class="x" data-act="close" aria-label="Cerrar">✕</button><h2>TEXTOS · ${esc(g.toUpperCase())}</h2><form id="tform">${grp[1].map(([k, l, d]) => `<label class="f">${esc(l)}<input name="${esc(k)}" value="${esc(tx[k] || '')}" placeholder="${esc(d)}"></label>`).join('')}<button class="btn" type="submit" style="width:100%;margin-top:16px">Guardar textos</button></form>`);
}

function settingsTab() {
  const s = S.settings;
  return `<div class="rows"><div class="row"><div class="tx"><b>${esc(s.name || 'TU LOCAL')}</b><div class="mute" style="font-size:12px">${zones().length ? zones().length + ' zonas de entrega' : 'Envío ' + money(s.fee)} · SINPE ${esc(s.sinpe || 'sin definir')}${hoursTxt(s) ? ' · Horario ' + esc(hoursTxt(s)) : ''}${Number(s.minOrder) ? ' · mínimo ' + money(s.minOrder) : ''}${Number.isFinite(s.lat) ? ' · ubicación marcada' : ' · falta marcar la ubicación del local'}</div></div><button class="btn" data-act="sedit">Editar ajustes</button></div></div>`;
}
function editSettings() {
  const s = S.settings; S.edit = { logo: s.logo || '', blob: null, pin: Number.isFinite(s.lat) ? [s.lat, s.lng] : null };
  modal(`<button class="x" data-act="close" aria-label="Cerrar">✕</button><h2>AJUSTES</h2><form id="sform">
  <label class="f">Nombre del negocio<input name="name" value="${esc(s.name || '')}"></label>
  <label class="f">Estilo de la app<select name="theme"><option value="colorido" ${s.theme !== 'oscuro' ? 'selected' : ''}>Colorido (morado, naranja y verde limón)</option><option value="oscuro" ${s.theme === 'oscuro' ? 'selected' : ''}>Oscuro (negro y naranja fuego)</option></select></label>
  <label class="f">"Arma tu hamburguesa" muestra<select name="buildMedia"><option value="capas" ${!['mp4', 'foto'].includes(s.buildMedia) ? 'selected' : ''}>La hamburguesa flotando por capas</option><option value="mp4" ${s.buildMedia === 'mp4' ? 'selected' : ''}>El video de la hamburguesa</option><option value="foto" ${s.buildMedia === 'foto' ? 'selected' : ''}>La foto del producto armándose en capas</option></select></label>
  <label class="f">Animaciones<select name="motion"><option value="siempre" ${s.motion !== 'calma' ? 'selected' : ''}>Siempre (aunque el teléfono esté en ahorro de batería)</option><option value="calma" ${s.motion === 'calma' ? 'selected' : ''}>Respetar "reducir animaciones" del teléfono</option></select></label>
  <div class="two"><label class="f">Portada, línea 1<input name="slogan1" value="${esc(s.slogan1 || 'SABOR QUE')}"></label><label class="f">Portada, línea 2 (naranja)<input name="slogan2" value="${esc(s.slogan2 || 'SE SIENTE.')}"></label>
  <label class="f">Costo de envío fijo (₡)<input name="fee" inputmode="numeric" value="${esc(s.fee || '')}"></label><label class="f">Número SINPE Móvil<input name="sinpe" inputmode="tel" value="${esc(s.sinpe || '')}"></label>
  <label class="f">Pedido mínimo (₡)<input name="minOrder" inputmode="numeric" value="${esc(s.minOrder || '')}"></label><label class="f">WhatsApp (con 506)<input name="whatsapp" inputmode="tel" value="${esc(s.whatsapp || '')}" placeholder="50688888888"></label></div>
  <label class="f">Tiempo estimado de entrega<input name="eta" value="${esc(s.eta || '')}" placeholder="30–45 min"></label>
  <label class="f">Zonas de entrega (una por línea: <b>Zona = costo</b>). Si las llenás, reemplazan el envío fijo.<textarea name="zones" placeholder="Centro = 800&#10;San Rafael = 1200">${esc(zones().map((z) => z.n + ' = ' + (Number(z.p) || 0)).join('\n'))}</textarea></label>
  <div class="two"><label class="f">Abre a las<input type="time" name="hfrom" value="${esc((s.hours || {}).from || '')}"></label><label class="f">Cierra a las<input type="time" name="hto" value="${esc((s.hours || {}).to || '')}"></label></div>
  <div class="seg" style="margin-top:8px">${DAYS.map((d, i) => `<label><input type="checkbox" name="hd" value="${i}" ${!(s.hours && s.hours.days && s.hours.days.length) || s.hours.days.includes(i) ? 'checked' : ''}>${d}</label>`).join('')}</div>
  <p class="note">Fuera del horario el menú se ve cerrado aunque el botón diga Abierto. Dejá las horas vacías para manejarlo solo con el botón.</p>
  <label class="f">Texto de bienvenida<input name="introText" value="${esc(s.introText || '¡BIENVENIDO!')}"></label>
  <label class="f">Imagen de alta definición para "Arma tu hamburguesa" (PNG sin fondo, con espacio entre ingredientes)<input type="file" id="bimg" accept="image/png,image/webp"></label><div style="display:flex;gap:10px;align-items:center;margin-top:8px"><div id="sbimg" style="width:90px;height:120px;display:flex;align-items:center;justify-content:center;background:#2a2340;border-radius:12px;color:#bbb;font-size:12px;text-align:center">${s.buildImgAt ? 'Cargando…' : 'Usando la de ejemplo'}</div>${s.buildImgAt ? '<button type="button" class="btn ghost" data-act="bimgdel">Volver a la de ejemplo</button>' : ''}</div><p class="note" style="margin:4px 0 0">Se guarda al elegirla. Se corta sola en capas donde hay espacio vacío entre ingredientes.</p>
  <label class="f">Logo (PNG sin fondo)<input type="file" name="logo" accept="image/png,image/webp,image/jpeg"></label><div id="slogo" style="width:90px;height:90px;display:flex;margin-top:8px">${pic({ img: s.logo }, 'pimg')}</div>
  <h3 style="font-size:20px;margin-top:16px">UBICACIÓN Y ÁREA DE ENTREGA</h3><p class="note">Tocá el mapa donde está el local. El radio define el área del pueblo: el mapa se queda dentro de ella, los clientes de afuera no pueden pedir, y si el repartidor sale del área se ve en el borde del mapa con su distancia.</p>
  <label class="f">Radio de entrega en km (vacío = sin límite)<input name="radiusKm" inputmode="decimal" value="${esc(s.radiusKm || '')}" placeholder="Ej: 4"></label>
  <button type="button" class="btn line sm" data-act="sgps">Usar mi ubicación actual</button><div id="smap" class="map"></div>
  <button class="btn" type="submit" style="width:100%;margin-top:16px" id="ssave">Guardar</button></form>`);
  if (s.buildImgAt) db.collection('settings').doc('build').get().then((d) => { const el = $('#sbimg'); if (el && d.exists) el.innerHTML = `<img src="${d.data().img}" alt="" style="max-width:100%;max-height:100%">`; }).catch(() => {});
  $('#bimg').addEventListener('change', async (e) => {
    const file = e.target.files[0]; if (!file) return; const el = $('#sbimg'); el.textContent = 'Guardando…';
    try {
      const img = await shrinkHD(file);
      await db.collection('settings').doc('build').set({ img, at: Date.now() });
      const at = Date.now(); await db.collection('settings').doc('store').set({ buildImgAt: at, buildMedia: 'capas' }, { merge: true });
      S.settings.buildImgAt = at; S.settings.buildMedia = 'capas'; if ($('#sform')) $('#sform').buildMedia.value = 'capas';
      el.innerHTML = `<img src="${img}" alt="" style="max-width:100%;max-height:100%">`; toast('Imagen guardada. Ya sale en el menú.');
    } catch (err) { el.textContent = 'No se guardó'; toast(String(err.message || '').includes('pesada') ? 'La imagen es muy pesada aun reducida. Probá con otra.' : errText(err)); }
  });
  $('#sform').logo.addEventListener('change', async (e) => { const f = e.target.files[0]; if (!f) return; try { S.edit.blob = await shrink(f, 400); $('#slogo').innerHTML = `<img class="pimg" src="${S.edit.blob}" alt="" style="width:100%;height:100%">`; } catch (err) { toast('No se pudo leer la imagen'); } });
  const m = makeMap($('#smap'), S.edit.pin || DEFAULT_CENTER, S.edit.pin ? 17 : 13); S.maps.settings = m;
  const mk = window.L.marker(S.edit.pin || DEFAULT_CENTER, { draggable: true, icon: leafletIcon('local') }).addTo(m);
  const set = (ll) => { S.edit.pin = [ll.lat, ll.lng]; mk.setLatLng(ll); };
  mk.on('dragend', () => set(mk.getLatLng())); m.on('click', (e) => set(e.latlng));
  S.edit.setPin = (lat, lng) => { set({ lat, lng }); m.setView([lat, lng], 17); };
  let circ = null; const drawC = () => { if (circ) { circ.remove(); circ = null; } const r = Number(String($('#sform').radiusKm.value).replace(',', '.')) || 0; if (r > 0 && S.edit.pin) { circ = window.L.circle(S.edit.pin, { radius: r * 1000, color: '#FF7A1A', weight: 2, fillOpacity: 0.05, dashArray: '6 6', interactive: false }).addTo(m); m.fitBounds(circ.getBounds()); } };
  $('#sform').radiusKm.addEventListener('change', drawC); mk.on('dragend', drawC); m.on('click', () => setTimeout(drawC, 0)); setTimeout(drawC, 300);
  setTimeout(() => m.invalidateSize(), 250);
}
async function submitSettings(f) {
  const b = $('#ssave'); b.disabled = true; b.textContent = 'Guardando…';
  try {
    let logo = S.edit.logo; if (S.edit.blob) logo = S.edit.blob;
    const ok = await saveSettings({ theme: f.theme.value, motion: f.motion.value, buildMedia: f.buildMedia.value, name: f.name.value.trim(), slogan1: f.slogan1.value.trim(), slogan2: f.slogan2.value.trim(), fee: num(f.fee.value), sinpe: f.sinpe.value.trim(), minOrder: num(f.minOrder.value), whatsapp: f.whatsapp.value.trim(), eta: f.eta.value.trim(), introText: f.introText.value.trim(), logo, radiusKm: Number(String(f.radiusKm.value).replace(',', '.')) || 0,
      zones: f.zones.value.split('\n').map((l) => { const [n, p] = l.split('='); return { n: (n || '').trim(), p: num(p) }; }).filter((z) => z.n),
      hours: { from: f.hfrom.value, to: f.hto.value, days: [...f.querySelectorAll('[name=hd]:checked')].map((i) => Number(i.value)) },
      ...(S.edit.pin ? { lat: S.edit.pin[0], lng: S.edit.pin[1] } : {}) });
    if (ok) { closeModal(); toast('Ajustes guardados'); render(); } else { b.disabled = false; b.textContent = 'Guardar'; }
  } catch (e) { b.disabled = false; b.textContent = 'Guardar'; toast(errText(e)); }
}

async function seedMenu() {
  const G = (name, type, req, opts) => ({ name, type, req, opts: opts.map(([n, p]) => ({ n, p })) });
  const items = [
    ['Clásica', 'Torta de res, queso, lechuga, tomate y salsa de la casa', 3500, 'Hamburguesas', true, [G('Tipo de torta', 'one', true, [['Res', 0], ['Pollo', 0], ['Doble res', 1200]]), G('Extras', 'many', false, [['Queso extra', 500], ['Tocineta', 800], ['Aguacate', 700]]), G('Vegetales', 'many', false, [['Sin lechuga', 0], ['Sin tomate', 0], ['Sin cebolla', 0]])]],
    ['Doble Tocineta', 'Dos tortas de res, cheddar y tocineta crujiente', 5200, 'Hamburguesas', false, [G('Salsas', 'many', false, [['BBQ', 0], ['Mostaza miel', 0], ['Picante', 0]])]],
    ['Arma tu hamburguesa', 'Empezá con el pan y escogé cada ingrediente', 2500, 'Hamburguesas', false, [G('Pan', 'one', true, [['Brioche', 0], ['Ajonjolí', 0], ['Pan negro', 300]]), G('Torta', 'one', true, [['Res', 1000], ['Pollo', 1000], ['Doble res', 2200]]), G('Quesos', 'many', false, [['Cheddar', 500], ['Mozzarella', 500]]), G('Vegetales', 'many', false, [['Lechuga', 0], ['Tomate', 0], ['Cebolla', 0], ['Pepinillos', 0]]), G('Salsas', 'many', false, [['De la casa', 0], ['BBQ', 0], ['Picante', 0]])]],
    ['Papas', 'Papas fritas crujientes', 1500, 'Acompañantes', false, [G('Tamaño', 'one', true, [['Regular', 0], ['Grande', 700]])]],
    ['Refresco', 'Bebida fría', 1000, 'Bebidas', false, []],
  ];
  for (const [i, [name, description, price, category, featured, groups]] of items.entries()) await col('products').add({ name, description, price, category, featured, available: true, img: '', sort: i, groups });
  await col('coupons').doc('BIENVENIDO').set({ title: 'Tu primer pedido', type: 'pct', value: 10, min: 0, active: true, show: true, uses: 0, max_uses: null });
}

// ---------- eventos ----------
async function setStatus(id, s) {
  const o = S.orders.find((x) => x.id === id); if (!o) return;
  const { error } = await run(col('orders').doc(id).update({ status: s, ['times.' + s]: Date.now() }));
  if (error) { toast(errText(error)); return; }
  if (s === 'preparando' && o.coupon) run(col('coupons').doc(o.coupon).update({ uses: fb.firestore.FieldValue.increment(1) }));
}
document.addEventListener('click', async (e) => {
  if (e.target === $('#modal')) { closeModal(); S.edit = null; return; }
  const t = e.target.closest('[data-act]'); if (!t) return; const a = t.dataset.act, id = t.dataset.id;
  if (a === 'close') { closeModal(); S.edit = null; }
  else if (a === 'tab') { S.tab = t.dataset.t; S.confirmDel = null; render(); }
  else if (a === 'wa') { const o = S.orders.find((x) => x.id === t.dataset.id); if (o) modal(waSheet(o, 'local', S.settings)); }
  else if (a === 'bimgdel') { await db.collection('settings').doc('store').set({ buildImgAt: null }, { merge: true }); S.settings.buildImgAt = null; const sb = $('#sbimg'); if (sb) sb.textContent = 'Usando la de ejemplo'; await db.collection('settings').doc('build').delete().catch(() => {}); toast('Volvió la imagen de ejemplo'); }
  else if (a === 'logout') { await auth.signOut(); location.reload(); }
  else if (a === 'open') { if (await saveSettings({ open: S.settings.open === false })) render(); }
  else if (a === 'sound') { try { S.ac = S.ac || new (window.AudioContext || window.webkitAudioContext)(); await S.ac.resume(); S.sound = true; beep(); render(); } catch (err) { toast('Este navegador no permite sonido'); } }
  else if (a === 'st') setStatus(id, t.dataset.s);
  else if (a === 'pnew') editProduct(null);
  else if (a === 'pedit') editProduct(id);
  else if (a === 'pdel0') { S.confirmDel = id; render(); }
  else if (a === 'pdel') { S.confirmDel = null; const { error } = await run(col('products').doc(id).delete()); if (error) toast(errText(error)); }
  else if (a === 'avail') { const p = S.products.find((x) => x.id === id); if (p) { const { error } = await run(col('products').doc(id).update({ available: !p.available })); if (error) toast(errText(error)); } }
  else if (a === 'gadd') { S.edit.groups = readGroups(); S.edit.groups.push({ name: '', type: 'one', req: false, opts: [] }); $('#gl').innerHTML = gEditors(); }
  else if (a === 'gdel') { S.edit.groups = readGroups(); S.edit.groups.splice(Number(t.dataset.i), 1); $('#gl').innerHTML = gEditors(); }
  else if (a === 'cnew') editCoupon(null);
  else if (a === 'cedit') editCoupon(id);
  else if (a === 'cdel') { const { error } = await run(col('coupons').doc(id).delete()); if (error) toast(errText(error)); }
  else if (a === 'cact') { const c = S.coupons.find((x) => x.id === id); if (c) { const { error } = await run(col('coupons').doc(id).update({ active: !c.active })); if (error) toast(errText(error)); } }
  else if (a === 'pact' || a === 'padm' || a === 'pdrv') { const p = S.people.find((x) => x.id === id); if (!p) return; const patch = a === 'pact' ? { active: !p.active } : { role: a === 'padm' ? 'admin' : 'driver' }; const { error } = await run(col('profiles').doc(id).update(patch)); if (error) toast(errText(error)); }
  else if (a === 'rcpt') { const o = S.orders.find((x) => x.id === id); if (!o) return; let data; try { const r = await col('receipts').doc(o.id).get(); data = { signedUrl: r.exists ? r.data().img : '' }; } catch (error) { toast(errText(error)); return; } if (!String(data.signedUrl).startsWith('data:image/')) { toast('No se encontró la imagen'); return; }
    modal(`<button class="x" data-act="close" aria-label="Cerrar">✕</button><h2>COMPROBANTE #${esc(o.num)}</h2><p class="mute">${esc((o.customer || {}).name)} · ${money(o.total)}${(o.pay || {}).ref ? ' · ref ' + esc(o.pay.ref) : ''}</p><img src="${esc(data.signedUrl)}" alt="Comprobante SINPE" style="width:100%;border-radius:14px;margin-top:10px;background:#fff"><button class="btn" style="width:100%;margin-top:14px" data-act="payok" data-id="${esc(o.id)}">Confirmar pago recibido</button>`); }
  else if (a === 'payok') { const { error } = await run(col('orders').doc(id).update({ pay_ok: true })); if (error) toast(errText(error)); else { closeModal(); toast('Pago confirmado'); } }
  else if (a === 'seed') { t.disabled = true; await seedMenu(); toast('Menú de ejemplo cargado'); }
  else if (a === 'tedit') editTexts(t.dataset.g);
  else if (a === 'sedit') editSettings();
  else if (a === 'sgps') navigator.geolocation && navigator.geolocation.getCurrentPosition((p) => S.edit.setPin(p.coords.latitude, p.coords.longitude), () => toast('No se pudo obtener la ubicación'), { enableHighAccuracy: true, timeout: 10000 });
});
document.addEventListener('submit', async (e) => {
  e.preventDefault(); const f = e.target;
  if (f.id === 'login') { try { await auth.signInWithEmailAndPassword(f.email.value.trim(), f.pass.value); boot(); } catch (error) { loginView(errText(error)); } }
  else if (f.id === 'eform') saveProduct(f);
  else if (f.id === 'cform') saveCoupon(f);
  else if (f.id === 'sform') submitSettings(f);
  else if (f.id === 'tform') { const tx = { ...(S.settings.texts || {}) }; [...f.elements].forEach((el) => { if (el.name) tx[el.name] = el.value.trim(); }); if (await saveSettings({ texts: tx })) { closeModal(); toast('Textos guardados'); render(); } }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden) { closeModal(); S.edit = null; } });
boot();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('../sw.js').catch(() => {});
