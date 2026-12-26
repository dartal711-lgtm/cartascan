const $ = id => document.getElementById(id);
const { detectCard, homography, project, css, dist } = Detect;
const F = ['nombre', 'numero', 'set', 'rareza', 'idioma', 'variante'];
const STYLES = ['planta', 'agua', 'fuego', 'electrico', 'psiquico', 'lucha', 'oscuridad', 'metal', 'hada', 'dragon', 'normal', 'arcoiris', 'dorado', 'hielo', 'sombra'];
const LANGS = { en: 'Inglés', es: 'Español', ja: 'Japonés', fr: 'Francés', de: 'Alemán', it: 'Italiano', pt: 'Portugués' };
const W = 500, H = 700, BT = W * 128 / 728, BB = W * 120 / 728;

let stream = null, timer = null, quad = null, prevQuad = null, sig = null, lost = 0, stable = 0;
let token = 0, busy = false, retryAt = 0, card = null, torchOn = false, starting = false;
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
  const t = ++token;
  card = c; setStyle(c.especial || c.tipo); showInfo(c); paintPrices(null, true);
  if (snapshot) $('thumbimg').src = snapshot; else $('thumbimg').removeAttribute('src');
  $('result').textContent = 'Buscando…'; $('links').textContent = ''; place();
  // Primero la imagen: también entrega el nombre del set para buscar el precio
  const found = await Data.image(c).catch(() => null);
  if (t !== token) return;
  if (found) {
    const img = new Image();
    img.onload = () => { if (t === token) $('thumbimg').src = found.url; };
    img.src = found.url;
    if (!c.set && found.set) { c.set = found.set; $('set').value = found.set; showInfo(c); }
  }
  let p;
  try {
    p = $('pkey').value ? await Data.prices(c, $('pkey').value) : { psa: {}, note: 'Falta la clave de precios en Configuración', date: Date.now() };
  } catch (e) { p = { psa: {}, note: 'No se pudo consultar el precio. ' + why(e), date: Date.now() }; }
  if (t !== token) return;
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

// Recorta y endereza la carta antes de enviarla a reconocer
function rectify(source, sw, sh, q) {
  const src = document.createElement('canvas'); src.width = sw; src.height = sh;
  const sc = src.getContext('2d', { willReadFrequently: true }); sc.drawImage(source, 0, 0, sw, sh);
  const a = sc.getImageData(0, 0, sw, sh).data;
  const out = document.createElement('canvas'); out.width = W; out.height = H;
  const oc = out.getContext('2d'), img = oc.createImageData(W, H), h = homography(W, H, q);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = project(h, x, y), i = (y * W + x) * 4, j = (Math.min(sh - 1, Math.max(0, p.y | 0)) * sw + Math.min(sw - 1, Math.max(0, p.x | 0))) * 4;
    img.data[i] = a[j]; img.data[i + 1] = a[j + 1]; img.data[i + 2] = a[j + 2]; img.data[i + 3] = 255;
  }
  oc.putImageData(img, 0, 0);
  return out;
}
function signature(canvas) {
  const s = document.createElement('canvas'); s.width = 16; s.height = 22;
  const c = s.getContext('2d', { willReadFrequently: true }); c.drawImage(canvas, 0, 0, 16, 22);
  const d = c.getImageData(0, 0, 16, 22).data, g = [];
  for (let i = 0; i < d.length; i += 4) g.push((d[i] + d[i + 1] + d[i + 2]) / 3);
  const m = g.reduce((a, b) => a + b) / g.length;
  return g.map(v => v - m);
}
const differs = (a, b) => !a || a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length > 28;

async function identify(canvas) {
  const url = canvas.toDataURL('image/jpeg', .9);
  clearInfo(); fill({});
  if (!$('gkey').value) { say('Para escanear falta la clave de Gemini'); return; }
  const t = token; busy = true; say('Identificando carta…', true);
  try {
    const r = await Data.recognize(url, $('gkey').value, $('model').value);
    if (t !== token) return;
    if (!r.es_carta) { say('No veo una carta Pokémon'); return; }
    if (store.get('fixed')) r.set = store.get('fixed');
    fill(r); scanning();
    lookup(r, url);
  } catch (e) { if (t === token) { say('No pude leerla. ' + why(e)); sig = null; retryAt = Date.now() + 15000; } }
  finally { busy = false; }
}

// En serie: la última carta queda en pantalla hasta que aparece otra
function loseCard() { quad = prevQuad = null; stable = 0; if (!busy) sig = null; place(); }

function tick() {
  const v = $('video');
  if (!v.videoWidth || document.querySelector('.page:not([hidden])')) return;
  const w = 240, h = Math.round(w * v.videoHeight / v.videoWidth), k = v.videoWidth / w;
  const c = tick.canvas || (tick.canvas = document.createElement('canvas'));
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(v, 0, 0, w, h);
  const found = detectCard(ctx.getImageData(0, 0, w, h).data, w, h)?.map(p => ({ x: p.x * k, y: p.y * k }));
  if (!found) { if (++lost === 6) loseCard(); return; }
  lost = 0;
  const move = prevQuad ? Math.max(...found.map((p, i) => dist(p, prevQuad[i]))) : 1e9;
  prevQuad = found;
  stable = move < v.videoWidth * .02 ? stable + 1 : 0;
  quad = quad && move < v.videoWidth * .12 ? quad.map((p, i) => ({ x: p.x * .4 + found[i].x * .6, y: p.y * .4 + found[i].y * .6 })) : found;
  place();
  if (stable >= 4 && !busy && Date.now() > retryAt) {
    const flat = rectify(v, v.videoWidth, v.videoHeight, quad), s = signature(flat);
    stable = 0;
    if (differs(sig, s)) { sig = s; identify(flat); }
  }
}

function release() { clearInterval(timer); stream?.getTracks().forEach(t => t.stop()); stream = null; torchOn = false; }
async function startCamera() {
  if (starting) return;
  starting = true;
  try {
    release(); quad = prevQuad = sig = null;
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
  const v = $('video'), W0 = v.videoWidth, H0 = v.videoHeight;
  if (busy || !W0) return;
  // Sin bordes detectados se usa el recorte que muestra el marco
  const s = Math.max(innerWidth / W0, innerHeight / H0), f = $('frame').getBoundingClientRect();
  const P = (x, y) => ({ x: (x - (innerWidth - W0 * s) / 2) / s, y: (y - (innerHeight - H0 * s) / 2) / s });
  const q = quad || [P(f.left, f.top), P(f.right, f.top), P(f.right, f.bottom), P(f.left, f.bottom)];
  const flat = rectify(v, W0, H0, q); sig = signature(flat); retryAt = 0; identify(flat);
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
  await identify(rectify(img, nw, nh, quad || [{ x: 0, y: 0 }, { x: nw, y: 0 }, { x: nw, y: nh }, { x: 0, y: nh }]));
}

const keyOf = c => [c.nombre, c.numero, c.set].join('|');
function remember(k, c, max) { store.set(k, JSON.stringify([c, ...store.list(k).filter(x => keyOf(x) !== keyOf(c))].slice(0, max))); }

function open(name) {
  document.querySelectorAll('.page').forEach(p => { p.hidden = p.id !== 'p-' + name; });
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', name ? b.dataset.go === name : b.id === 'scan'));
  const box = document.querySelector(`#p-${name} .list`);
  if (!box) return;
  box.textContent = '';
  const items = store.list(name === 'mine' ? 'mine' : 'hist');
  const add = c => {
    const b = el('button', null, 'item');
    b.append(el('b', c.nombre), el('span', [c.numero, c.set].filter(Boolean).join(' · ')));
    b.onclick = () => { open(''); fill(c); lookup(c); };
    box.append(b);
  };
  if (name === 'sets') for (const set of [...new Set(items.map(c => c.set || 'Sin set'))]) { box.append(el('h3', set)); items.filter(c => (c.set || 'Sin set') === set).forEach(add); }
  else items.forEach(add);
  if (!items.length) box.append(el('p', name === 'mine' ? 'Toca la ficha de una carta y luego «Guardar».' : 'Las cartas que escanees aparecerán aquí.'));
}

function fromForm() {
  const c = {}; F.forEach(k => { c[k] = $(k).value.trim(); });
  if (!c.nombre) { $('formmsg').textContent = 'Escribe al menos el nombre.'; $('nombre').focus(); return null; }
  c.nombre_en = card && card.nombre === c.nombre ? card.nombre_en : c.nombre;
  c.tipo = card?.tipo; c.especial = $('tipo').value;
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
