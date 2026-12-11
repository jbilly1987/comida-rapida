// Fondo de fuego a la parrilla: llamas, brasas, chispas que suben y destellos (bokeh).
// fire(el, { grillAt: () => y en px desde arriba, height: alto de llamas, embers: n })
const sprites = {};
function sprite(key, r, stops) {
  if (sprites[key]) return sprites[key];
  const c = document.createElement('canvas'); c.width = c.height = r * 2;
  const x = c.getContext('2d'), g = x.createRadialGradient(r, r, 0, r, r, r);
  stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, r * 2, r * 2);
  return (sprites[key] = c);
}
const FL = () => [
  sprite('f0', 32, [[0, 'rgba(255,250,210,.85)'], [0.35, 'rgba(255,220,110,.55)'], [1, 'rgba(255,200,60,0)']]),
  sprite('f1', 32, [[0, 'rgba(255,190,60,.75)'], [0.4, 'rgba(255,130,20,.45)'], [1, 'rgba(255,100,0,0)']]),
  sprite('f2', 32, [[0, 'rgba(255,110,20,.8)'], [0.45, 'rgba(230,50,10,.45)'], [1, 'rgba(200,20,0,0)']]),
  sprite('f3', 32, [[0, 'rgba(200,40,20,.45)'], [0.5, 'rgba(120,10,30,.2)'], [1, 'rgba(80,0,40,0)']]),
];
const EMB = () => sprite('e', 8, [[0, 'rgba(255,255,220,1)'], [0.3, 'rgba(255,190,60,.9)'], [1, 'rgba(255,90,0,0)']]);
const BOK = (k, col) => sprite('b' + k, 40, [[0, col], [0.7, col.replace(/[\d.]+\)$/, '0.12)')], [1, col.replace(/[\d.]+\)$/, '0)')]]);

const live = new Set(); let raf = 0;
function loop(t) {
  raf = 0; let any = false;
  for (const f of live) { if (!f.el.isConnected) { live.delete(f); continue; } if (f.vis && !document.hidden) { f.step(t); any = true; } }
  if (any) raf = requestAnimationFrame(loop);
}
function kick() { if (!raf) raf = requestAnimationFrame(loop); }

export function fire(el, o = {}) {
  if (!el || el.querySelector(':scope > canvas.fire')) return;
  const cv = document.createElement('canvas'); cv.className = 'fire'; cv.setAttribute('aria-hidden', 'true'); el.prepend(cv);
  const ctx = cv.getContext('2d'), dpr = 1;
  const calm = document.documentElement.dataset.motion === 'calm' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  let W = 0, H = 0, gy = 0;
  const fl = [], em = [], bk = [], tongues = [...Array(6)].map((_, i) => ({ x: (i + 0.5) / 6, v: (Math.random() - 0.5) * 0.0015, p: Math.random() * 6 }));
  const size = () => {
    const r = el.getBoundingClientRect(); W = Math.max(1, r.width); H = Math.max(1, r.height);
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    gy = o.grillAt ? o.grillAt() : H - 8;
  };
  size(); new ResizeObserver(size).observe(el);
  const fh = () => (o.height || 220) * (0.85 + 0.15 * Math.sin(Date.now() / 900));
  const cols = ['rgba(255,170,40,.5)', 'rgba(255,90,60,.45)', 'rgba(255,220,90,.45)', 'rgba(255,80,180,.35)'];
  for (let i = 0; i < (o.bokeh ?? 12); i++) bk.push({ x: Math.random(), y: Math.random(), r: 10 + Math.random() * 28, s: 0.02 + Math.random() * 0.05, c: i % cols.length, p: Math.random() * 6 });
  const spawnEmber = (init) => em.push({ x: Math.random() * W, y: init ? Math.random() * H : gy + Math.random() * 10, vy: 0.5 + Math.random() * 1.3, p: Math.random() * 6, w: 0.6 + Math.random() * 1.4, life: 1, s: 1.5 + Math.random() * 2.5 });
  for (let i = 0; i < (o.embers ?? 40); i++) spawnEmber(true);
  const f = { el, vis: true };
  let last = 0;
  f.step = (t) => {
    const dt = Math.min(2.5, last ? (t - last) / 16.7 : 1); last = t;
    ctx.clearRect(0, 0, W, H);
    // destellos desenfocados
    for (const b of bk) { b.y -= b.s * dt / 60; if (b.y < -0.1) { b.y = 1.1; b.x = Math.random(); } const a = 0.5 + 0.5 * Math.sin(t / 1300 + b.p);
      ctx.globalAlpha = 0.35 + 0.45 * a; ctx.drawImage(BOK(b.c, cols[b.c]), b.x * W - b.r, b.y * H - b.r, b.r * 2, b.r * 2); }
    ctx.globalAlpha = 1;
    // brasas debajo de la parrilla
    if (o.grill !== false) {
      const g = ctx.createLinearGradient(0, gy - 6, 0, gy + 34);
      const k = 0.75 + 0.25 * Math.sin(t / 400);
      g.addColorStop(0, `rgba(255,120,20,${0.55 * k})`); g.addColorStop(0.5, `rgba(220,40,10,${0.5 * k})`); g.addColorStop(1, 'rgba(120,0,30,0)');
      ctx.fillStyle = g; ctx.fillRect(0, gy - 6, W, 40);
    }
    // llamas
    ctx.globalCompositeOperation = 'lighter';
    const S = FL(), n = o.flames === false ? 0 : Math.round(W / 22 * dt);
    for (const tg of tongues) { tg.x += tg.v * dt; if (tg.x < 0.05 || tg.x > 0.95) tg.v *= -1; }
    for (let i = 0; i < n; i++) {
      const tg = tongues[(Math.random() * tongues.length) | 0], uni = Math.random() < 0.3;
      const x = uni ? Math.random() * W : tg.x * W + (Math.random() + Math.random() - 1) * W * 0.06;
      fl.push({ x, y: gy + 4 + Math.random() * 6, vx: (Math.random() - 0.5) * 0.4, vy: -(1.6 + Math.random() * 2.2) * (uni ? 0.7 : 1), r: 13 + Math.random() * 15, life: 0, max: fh() / 1.4 * (uni ? 0.35 : 1) });
    }
    for (let i = fl.length - 1; i >= 0; i--) {
      const p = fl[i]; p.life += dt; const u = p.life / p.max * 2.2;
      if (u >= 1) { fl.splice(i, 1); continue; }
      p.x += (p.vx + Math.sin((p.y + t / 6) / 22) * 0.35) * dt; p.y += p.vy * dt; const r = p.r * (1 - u * 0.75);
      ctx.globalAlpha = Math.min(0.9, (1 - u) * 1.2); ctx.drawImage(S[Math.min(3, (u * 4) | 0)], p.x - r, p.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    // parrilla
    if (o.grill !== false) {
      for (let k = 0; k < 2; k++) {
        const y = gy + k * 8;
        const g = ctx.createLinearGradient(0, y - 3, 0, y + 3); g.addColorStop(0, '#9a8f8a'); g.addColorStop(0.45, '#3a3030'); g.addColorStop(1, '#120a0c');
        ctx.fillStyle = g; ctx.fillRect(6, y - 2, W - 12, 4);
        ctx.fillStyle = 'rgba(255,150,40,.55)'; ctx.fillRect(6, y - 2, W - 12, 1);
      }
    }
    // chispas
    ctx.globalCompositeOperation = 'lighter'; const E = EMB();
    for (let i = em.length - 1; i >= 0; i--) {
      const e = em[i]; e.y -= e.vy * dt; e.x += Math.sin(t / 500 + e.p) * e.w * 0.5 * dt; e.life -= 0.0025 * dt;
      if (e.y < -10 || e.life <= 0) { em.splice(i, 1); spawnEmber(false); continue; }
      ctx.globalAlpha = Math.max(0, Math.min(1, e.life * (0.6 + 0.4 * Math.sin(t / 120 + e.p)))); const s = e.s * 2;
      ctx.drawImage(E, e.x - s, e.y - s, s * 2, s * 2);
    }
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
    if (calm) { f.vis = false; }
  };
  new IntersectionObserver(([en]) => { f.vis = en.isIntersecting && !calm; if (f.vis) kick(); }).observe(el);
  live.add(f);
  if (calm) { for (let i = 0; i < 60; i++) f.step(i * 16.7); }
  kick();
}
