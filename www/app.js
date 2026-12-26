const $ = id => document.getElementById(id);
const { detectCard, homography, project, css, dist } = Detect;
const F = ['nombre', 'numero', 'set', 'rareza', 'idioma', 'variante'];
const STYLES = ['planta', 'agua', 'fuego', 'electrico', 'psiquico', 'lucha', 'oscuridad', 'metal', 'hada', 'dragon', 'normal', 'arcoiris', 'dorado', 'hielo', 'sombra'];
const LANGS = { en: 'Inglés', es: 'Español', ja: 'Japonés', fr: 'Francés', de: 'Alemán', it: 'Italiano', pt: 'Portugués' };
const W = 500, H = 700, BT = W * 128 / 728, BB = W * 120 / 728;

let stream = null, timer = null, quad = null, prevQuad = null, sig = null, lost = 0, stable = 0;
let token = 0, busy = false, nextAt = 0, prevSig = null, card = null, torchOn = false, starting = false;
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const store = {
  get(k, d = '') { try { return localStorage.getItem(k) || d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  list(k) { try { return JSON.parse(localStorage.getItem(k)) || []; } catch { return []; } }
};
const why = e => e.status === 429 ? 'Se acabó la cuota gratis por ahora.' : [400, 401, 403].includes(e.status) ? 'Revisa la clave en Configuración.' : e.status === 404 ? 'Revisa el modelo en Configuración.' : 'Revisa tu internet.';
const say = (t, working) => { $('status').textContent = t; $('spin').hidden = !working; if ($('prices').offsetHeight) requestAnimationFrame(place); };
const money = v => '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const scanning = () => say('Escaneando cartas…', true);

for (const s of ['', ...STYLES]) $('tipo').append(new Option(s || 'Sin tipo', s));
for (const k of ['gkey', 'pkey', 'model']) {
  $(k).value = store.get(k, k === 'model' ? 'gemini-3.5-flash-lite' : '');
  $(k).oninput = () => { store.set(k, $(k).value.trim()); needKeys(); };
}
$('bars').checked = store.get('bars') === '1';
$('bars').onchange = () => { store.set('bars', $('bars').checked ? '1' : ''); setStyle($('tipo').value); place(); };

function setStyle(t) {
  if (!STYLES.includes(t)) t = '';
  $('tipo').value = t;
  for (const [id, part] of [['barTop', 'arriba'], ['barBot', 'abajo']]) {
    $(id).dataset.on = t && $('bars').checked ? '1' : '';
    if (t) $(id).src = `overlays/${t}-${part}.webp`;
  }
}

// El marco sigue a la carta; los precios quedan encima y el aviso en su borde inferior
function place() {
  const media = $('photo').hidden ? $('video') : $('photo');
  const vw = media.videoWidth || media.naturalWidth, vh = media.videoHeight || media.naturalHeight;
  const cw = innerWidth, ch = innerHeight, pill = $('prices');
  const pillTop = document.querySelector('header').offsetHeight + 10 + ($('setup').hidden ? 0 : $('setup').offsetHeight + 8);
  pill.style.top = pillTop + 'px';
  // Zona libre entre los precios y la ficha: el marco no sale de ahí
  const top = pillTop + pill.offsetHeight + 10;
  const bottom = ($('info').hidden ? document.querySelector('nav') : $('info')).getBoundingClientRect().top - 10;
  let box, q = null;
  if (quad && vw) {
    const s = (media === $('photo') ? Math.min : Math.max)(cw / vw, ch / vh);
    q = quad.map(p => ({ x: p.x * s + (cw - vw * s) / 2, y: p.y * s + (ch - vh * s) / 2 }));
    const xs = q.map(p => p.x), ys = q.map(p => p.y);
    box = { x: Math.max(6, Math.min(...xs) - 14), y: Math.max(top, Math.min(...ys) - 14), r: Math.min(cw - 6, Math.max(...xs) + 14), b: Math.min(bottom, Math.max(...ys) + 14) };
  } else {
    const h = Math.max(160, bottom - top), w = Math.min(cw * .74, h / 1.4);
    box = { x: (cw - w) / 2, y: top + (h - w * 1.4) / 2, r: (cw + w) / 2, b: top + (h + w * 1.4) / 2 };
  }
  Object.assign($('frame').style, { left: box.x + 'px', top: box.y + 'px', width: box.r - box.x + 'px', height: Math.max(0, box.b - box.y) + 'px' });
  $('statusbox').style.top = bottom - $('statusbox').offsetHeight / 2 - 4 + 'px';
  const bars = q && $('barTop').dataset.on;
  $('barTop').hidden = $('barBot').hidden = !bars;
  if (!bars) return;
  const h = homography(W, H, q), at = (x, y) => project(h, x, y);
  // Si la carta está muy cerca, las barras quedarían bajo los paneles: se ocultan
  if (at(W / 2, -BT).y < top - 12 || at(W / 2, H + BB).y > bottom + 12) { $('barTop').hidden = $('barBot').hidden = true; return; }
  for (const [id, y0, bh] of [['barTop', -BT, BT], ['barBot', H, BB]]) {
    $(id).style.width = W + 'px'; $(id).style.height = bh + 'px';
    $(id).style.transform = css(homography(W, bh, [at(0, y0), at(W, y0), at(W, y0 + bh), at(0, y0 + bh)]));
  }
}

function paintPrices(info, loading) {
  for (const g of [8, 9, 10]) {
    const v = info?.psa?.[g];
    $('v' + g).textContent = v ? money(v) : info ? 'Sin datos' : loading ? '…' : '—';
  }
}

function needKeys() {
  const miss = [!$('gkey').value && 'Gemini (reconocer)', !$('pkey').value && 'precios'].filter(Boolean);
  $('setup').hidden = !miss.length;
  $('setup').textContent = 'Falta la clave de ' + miss.join(' y de ') + '. Toca para ponerla.';
}

function clearInfo() {
  card = null; token++;
  setStyle(''); paintPrices(null);
  $('info').hidden = true; $('thumbimg').removeAttribute('src');
  $('result').textContent = ''; $('links').textContent = ''; $('formmsg').textContent = '';
}

function showInfo(c) {
  $('info').hidden = false;
  $('iname').textContent = c.nombre;
  $('iset').textContent = c.set || 'Set sin identificar';
  $('imeta').textContent = [c.numero && '#' + c.numero, c.rareza, LANGS[c.idioma] || c.idioma].filter(Boolean).join(' · ') || 'Toca para completar datos';
}

async function lookup(c, snapshot) {
  if (snapshot) c.foto = snapshot.thumb;
  const t = ++token;
  card = c; setStyle(c.especial || c.tipo); showInfo(c); paintPrices(null, true);
  const own = snapshot?.url || c.img || c.foto;
  if (own) $('thumbimg').src = own; else $('thumbimg').removeAttribute('src');
  $('result').textContent = 'Buscando…'; $('links').textContent = ''; place();
  // Primero la imagen: también entrega el nombre del set para buscar el precio
  const found = await Data.image(c).catch(() => null);
  if (t !== token) return;
  if (found) {
    const img = new Image();
    img.onload = () => { if (t === token) $('thumbimg').src = found.url; };
    img.src = found.url;
    c.img = found.url;
    if (!c.set && found.set) { c.set = found.set; $('set').value = found.set; showInfo(c); }
  }
  let p;
  try {
    p = $('pkey').value ? await Data.prices(c, $('pkey').value) : { psa: {}, note: 'Falta la clave de precios en Configuración', date: Date.now() };
  } catch (e) { p = { psa: {}, note: e.status === 429 ? 'Sin créditos de precios por ahora. Los diarios vuelven a las 21:00' : 'No se pudo consultar el precio. ' + why(e), date: Date.now() }; }
  if (t !== token) return;
  if (!found && p.img) { c.img = p.img; $('thumbimg').src = p.img; }
  paintPrices(p);
  if (!p.psa[8] && !p.psa[9] && !p.psa[10]) say(p.note);
  $('result').textContent = p.note + '. Ventas graduadas en dólares (PokemonPriceTracker), actualizado ' + new Date(p.date).toLocaleDateString('es-CL') + '.';
  const name = [c.nombre_en || c.nombre, c.numero, c.set].filter(Boolean).join(' ');
  $('links').textContent = '';
  for (const [text, url] of [['Ver ventas en eBay', 'https://www.ebay.com/sch/i.html?LH_Sold=1&LH_Complete=1&_nkw=' + encodeURIComponent('pokemon ' + name + ' PSA')], ['Auction Prices de PSA', 'https://www.psacard.com/auctionprices']]) {
    const a = el('a', text); a.href = url; a.target = '_blank'; $('links').append(a);
  }
  remember('hist', c, 50);
}

function fill(c) { F.forEach(k => { $(k).value = c[k] || ''; }); }

// Foto completa de la cámara: así se lee aunque la carta esté inclinada
function snapshot(source, sw, sh) {
  const k = Math.min(1, 1280 / Math.max(sw, sh)), out = document.createElement('canvas');
  out.width = Math.round(sw * k); out.height = Math.round(sh * k);
  out.getContext('2d').drawImage(source, 0, 0, out.width, out.height);
  return out;
}
// Miniatura de la carta (recortada de la foto) para cuando no hay imagen oficial
function thumb(canvas, q, k) {
  let x = canvas.width * .12, y = canvas.height * .18, w = canvas.width * .76, h = canvas.height * .64;
  if (q) {
    const xs = q.map(p => p.x * k), ys = q.map(p => p.y * k);
    x = Math.max(0, Math.min(...xs)); y = Math.max(0, Math.min(...ys));
    w = Math.min(canvas.width, Math.max(...xs)) - x; h = Math.min(canvas.height, Math.max(...ys)) - y;
  }
  const out = document.createElement('canvas'); out.width = 160; out.height = 223;
  const s = Math.max(160 / w, 223 / h);
  out.getContext('2d').drawImage(canvas, x + (w - 160 / s) / 2, y + (h - 223 / s) / 2, 160 / s, 223 / s, 0, 0, 160, 223);
  return out.toDataURL('image/jpeg', .65);
}
// Huella del centro de la imagen, para saber si cambió lo que hay delante
function signature(canvas) {
  const s = document.createElement('canvas'); s.width = 16; s.height = 22;
  const c = s.getContext('2d', { willReadFrequently: true });
  c.drawImage(canvas, canvas.width * .15, canvas.height * .2, canvas.width * .7, canvas.height * .6, 0, 0, 16, 22);
  const d = c.getImageData(0, 0, 16, 22).data, g = [];
  for (let i = 0; i < d.length; i += 4) g.push(d[i], d[i + 1], d[i + 2]);
  const m = g.reduce((a, b) => a + b) / g.length;
  return g.map(v => v - m);
}
const change = (a, b) => (a && b ? a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length : 999);

const timeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('tiempo')), ms))]);
const same = (a, b) => !!a && !!b && a.nombre === b.nombre && a.numero === b.numero;

async function identify(canvas) {
  if (busy) return;
  const url = canvas.toDataURL('image/jpeg', .85);
  const media = $('photo').hidden ? $('video') : $('photo');
  const mini = thumb(canvas, quad, canvas.width / (media.videoWidth || media.naturalWidth));
  if (!$('gkey').value) { say('Para escanear falta la clave de Gemini'); return; }
  busy = true; say('Identificando carta…', true);
  let wait = 2500;
  try {
    const r = await timeout(Data.recognize(url, $('gkey').value, $('model').value), 20000);
    if (!r.es_carta || !r.nombre) { clearInfo(); fill({}); say('No veo una carta. Acércala un poco'); return; }
    if (store.get('fixed')) r.set = store.get('fixed');
    scanning();
    if (same(r, card)) return;
    clearInfo(); fill(r); lookup(r, { url, thumb: mini });
  } catch (e) { say('No pude leerla. ' + why(e)); prevSig = sig = null; wait = e.status === 429 ? 30000 : 6000; }
  finally { busy = false; nextAt = Date.now() + wait; }
}

function tick() {
  const v = $('video');
  if (!v.videoWidth || document.querySelector('.page:not([hidden])')) return;
  const w = 240, h = Math.round(w * v.videoHeight / v.videoWidth), k = v.videoWidth / w;
  const c = tick.canvas || (tick.canvas = document.createElement('canvas'));
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(v, 0, 0, w, h);
  // Los bordes solo sirven para que el marco siga la carta; no son necesarios para leerla
  const found = detectCard(ctx.getImageData(0, 0, w, h).data, w, h)?.map(p => ({ x: p.x * k, y: p.y * k }));
  if (found) {
    lost = 0;
    const move = prevQuad ? Math.max(...found.map((p, i) => dist(p, prevQuad[i]))) : 1e9;
    prevQuad = found;
    quad = quad && move < v.videoWidth * .12 ? quad.map((p, i) => ({ x: p.x * .4 + found[i].x * .6, y: p.y * .4 + found[i].y * .6 })) : found;
    place();
  } else if (++lost === 4) { quad = prevQuad = null; place(); }

  const s = signature(c);
  stable = change(prevSig, s) < 14 ? stable + 1 : 0;
  prevSig = s;
  if (stable >= 3 && !busy && Date.now() > nextAt && change(sig, s) > 17) {
    // Si es claramente otra cosa, se quita la carta anterior de inmediato
    if (change(sig, s) > 32 && card) { clearInfo(); fill({}); }
    sig = s; stable = 0;
    identify(snapshot(v, v.videoWidth, v.videoHeight));
  }
}

function release() { clearInterval(timer); stream?.getTracks().forEach(t => t.stop()); stream = null; torchOn = false; }
async function startCamera() {
  if (starting) return;
  starting = true;
  try {
    release(); quad = prevQuad = sig = prevSig = null; nextAt = 0;
    const size = { width: { ideal: 1920 }, height: { ideal: 1080 } };
    const id = store.get('camid'), back = { facingMode: { ideal: 'environment' }, ...size };
    try { stream = await navigator.mediaDevices.getUserMedia({ video: id ? { deviceId: { exact: id }, ...size } : back }); }
    catch (e) { if (!id) throw e; store.set('camid', ''); stream = await navigator.mediaDevices.getUserMedia({ video: back }); }
    $('photo').hidden = true; $('video').hidden = false;
    $('video').srcObject = stream; await $('video').play();
    const track = stream.getVideoTracks()[0], cap = track.getCapabilities?.() || {};
    $('torch').hidden = !cap.torch;
    $('zoom').hidden = !cap.zoom;
    if (cap.zoom) Object.assign($('zoom'), { min: cap.zoom.min, max: Math.min(cap.zoom.max, 6), step: .1, value: track.getSettings().zoom || cap.zoom.min });
    if (cap.focusMode?.includes('continuous')) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {});
    scanning(); place();
    timer = setInterval(tick, 150);
  } catch { say('No pude abrir la cámara. Revisa el permiso y toca Escanear'); }
  finally { starting = false; }
}

function capture() {
  const v = $('video');
  if (busy || !v.videoWidth) return;
  const shot = snapshot(v, v.videoWidth, v.videoHeight);
  sig = prevSig; clearInfo(); identify(shot);
}

async function fromFile(ev) {
  const file = ev.target.files[0]; ev.target.value = '';
  if (!file) return;
  release(); quad = null;
  const img = $('photo'); img.src = URL.createObjectURL(file); await img.decode();
  img.hidden = false; $('video').hidden = true; $('zoom').hidden = $('torch').hidden = true;
  const w = 240, h = Math.round(w * img.naturalHeight / img.naturalWidth), k = img.naturalWidth / w;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
  const nw = img.naturalWidth, nh = img.naturalHeight;
  quad = detectCard(ctx.getImageData(0, 0, w, h).data, w, h)?.map(p => ({ x: p.x * k, y: p.y * k })) || null;
  place();
  clearInfo(); await identify(snapshot(img, nw, nh));
}

const keyOf = c => [c.nombre, c.numero, c.set].join('|');
function remember(k, c, max) {
  const list = store.list(k), old = list.find(x => keyOf(x) === keyOf(c));
  const item = { ...c, img: c.img || old?.img, foto: c.foto || old?.foto };
  store.set(k, JSON.stringify([item, ...list.filter(x => x !== old)].slice(0, max)));
}

// Cartas guardadas sin imagen: se busca la oficial de a una y se recuerda
const missing = new Set();
let queue = Promise.resolve();
function findImage(c, k, tile) {
  queue = queue.then(async () => {
    if (!tile.isConnected || missing.has(keyOf(c))) return;
    const found = await timeout(Data.image(c), 8000).catch(() => null);
    if (!found) { missing.add(keyOf(c)); return; }
    store.set(k, JSON.stringify(store.list(k).map(x => keyOf(x) === keyOf(c) ? { ...x, img: found.url } : x)));
    c.img = found.url; paintTile(tile, c);
  });
}
function paintTile(tile, c) {
  const sources = [c.img?.replace('/high.webp', '/low.webp'), c.foto].filter(Boolean);
  const next = () => {
    const src = sources.shift();
    if (!src) { tile.replaceChildren(el('b', c.nombre), el('span', [c.numero, c.set].filter(Boolean).join(' · '))); return; }
    const img = el('img'); img.alt = [c.nombre, c.numero].filter(Boolean).join(' '); img.loading = 'lazy';
    img.onerror = next; img.src = src; tile.replaceChildren(img);
  };
  next();
}

function open(name) {
  document.querySelectorAll('.page').forEach(p => { p.hidden = p.id !== 'p-' + name; });
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', name ? b.dataset.go === name : b.id === 'scan'));
  const box = document.querySelector(`#p-${name} .list`);
  if (!box) return;
  box.textContent = '';
  const k = name === 'mine' ? 'mine' : 'hist';
  const items = store.list(k);
  const grid = cards => {
    const g = el('div', null, 'grid');
    box.append(g);
    for (const c of cards) {
      const b = el('button', null, 'tile');
      b.onclick = () => { open(''); fill(c); lookup(c); };
      g.append(b); paintTile(b, c);
      if (!c.img) findImage(c, k, b);
    }
  };
  if (name === 'sets') for (const set of [...new Set(items.map(c => c.set || 'Sin set'))]) { box.append(el('h3', set)); grid(items.filter(c => (c.set || 'Sin set') === set)); }
  else if (items.length) grid(items);
  if (!items.length) box.append(el('p', name === 'mine' ? 'Toca la ficha de una carta y luego «Guardar».' : 'Las cartas que escanees aparecerán aquí.'));
}

function fromForm() {
  const c = {}; F.forEach(k => { c[k] = $(k).value.trim(); });
  if (!c.nombre) { $('formmsg').textContent = 'Escribe al menos el nombre.'; $('nombre').focus(); return null; }
  c.nombre_en = card && card.nombre === c.nombre ? card.nombre_en : c.nombre;
  c.tipo = card?.tipo; c.especial = $('tipo').value;
  if (card && card.nombre === c.nombre && card.numero === c.numero) { c.img = card.img; c.foto = card.foto; }
  return c;
}

$('go').onclick = () => {
  const c = fromForm(); if (!c) return;
  if (!c.numero) { $('formmsg').textContent = 'Escribe el número de la carta para ver precio e imagen.'; return; }
  open(''); lookup(c);
};
$('save').onclick = () => { const c = fromForm(); if (c) { remember('mine', c, 500); $('formmsg').textContent = 'Guardada ★'; } };
$('edit').onclick = () => { open('card'); $('formmsg').textContent = ''; };
document.querySelectorAll('nav [data-go]').forEach(b => { b.onclick = () => open(b.dataset.go); });
$('scan').onclick = () => {
  const onCamera = !document.querySelector('.page:not([hidden])');
  open('');
  if (!stream) { clearInfo(); startCamera(); } else if (onCamera) capture();
};
$('setup').onclick = () => open('settings');
$('gal').onchange = fromFile;
const paintSet = () => { $('setlabel').textContent = store.get('fixed') || 'Cambiar set'; };
$('setbtn').onclick = () => { $('fixed').value = store.get('fixed'); $('setdlg').hidden = false; };
$('setform').onsubmit = e => { e.preventDefault(); store.set('fixed', $('fixed').value.trim()); $('setdlg').hidden = true; sig = null; paintSet(); };
$('flip').onclick = async () => {
  const cams = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
  if (cams.length < 2) { say('El teléfono entrega una sola cámara'); return; }
  const now = stream?.getVideoTracks()[0].getSettings().deviceId;
  store.set('camid', cams[(cams.findIndex(d => d.deviceId === now) + 1) % cams.length].deviceId);
  await startCamera();
};
$('torch').onclick = async () => {
  torchOn = !torchOn;
  try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: torchOn }] }); } catch { say('No pude encender la linterna'); }
};
$('zoom').oninput = () => stream?.getVideoTracks()[0].applyConstraints({ advanced: [{ zoom: +$('zoom').value }] }).catch(() => {});
document.addEventListener('visibilitychange', () => { if (document.hidden) release(); else if (!stream && $('photo').hidden) startCamera(); });
addEventListener('resize', place);
const enter = () => { if ($('intro').hidden) return; $('intro').hidden = true; place(); };
$('intro').onclick = enter; setTimeout(enter, 2200);
paintSet(); clearInfo(); needKeys(); place(); startCamera();
