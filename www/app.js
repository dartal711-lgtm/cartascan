const $ = id => document.getElementById(id);
const { detectCard, homography, project, css, dist } = Detect;
const F = ['nombre', 'numero', 'set', 'rareza', 'idioma', 'variante'];
const TYPES = { planta: '#4caf50', agua: '#29a3ee', fuego: '#e8402a', electrico: '#f2cd13', psiquico: '#9b4de0', lucha: '#e0742a', oscuridad: '#34406a', metal: '#b9bec6', hada: '#f47fbd', dragon: '#2448b8', normal: '#c9ccd3' };
const STYLES = [...Object.keys(TYPES), 'arcoiris', 'dorado', 'hielo', 'sombra'];
const W = 500, H = 700, BT = W * 128 / 728, BB = W * 120 / 728;

let stream = null, timer = null, quad = null, prevQuad = null, sig = null, lost = 0, stable = 0;
let token = 0, busy = false, retryAt = 0, card = null, priceInfo = null, usdInfo = null;
const say = t => { $('status').textContent = t; };
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const store = {
  get(k, d = '') { try { return localStorage.getItem(k) || d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} }
};
const why = e => e.status === 429 ? 'Se acabó la cuota gratuita por ahora.' : [400, 401, 403].includes(e.status) ? 'Revisa la clave en Ajustes.' : e.status === 404 ? 'Revisa el modelo en Ajustes.' : 'Revisa tu conexión.';

for (const s of ['', ...STYLES]) $('tipo').append(new Option(s || 'Sin barras', s));
for (const k of ['gkey', 'pkey', 'model']) {
  $(k).value = store.get(k, k === 'model' ? 'gemini-3.5-flash-lite' : '');
  $(k).onchange = () => store.set(k, $(k).value.trim());
}
STYLES.forEach(t => ['arriba', 'abajo'].forEach(s => { new Image().src = `overlays/${t}-${s}.webp`; }));

function setStyle(t) {
  if (!STYLES.includes(t)) t = '';
  $('tipo').value = t;
  for (const [id, part] of [['barTop', 'arriba'], ['barBot', 'abajo']]) {
    $(id).hidden = !t;
    if (t) $(id).src = `overlays/${t}-${part}.webp`;
  }
  $('ref').style.setProperty('--type', TYPES[card?.tipo] || TYPES[t] || '#8ea2ff');
}

// Coloca barras, precios e imagen según las 4 esquinas reales de la carta
function place() {
  const media = $('photo').hidden ? $('video') : $('photo');
  const vw = media.videoWidth || media.naturalWidth, view = $('view');
  $('layer').hidden = !quad || !vw;
  if (!quad || !vw) return;
  const s = view.clientWidth / vw, q = quad.map(p => ({ x: p.x * s, y: p.y * s }));
  const h = homography(W, H, q), at = (x, y) => project(h, x, y);
  const bar = (id, y0, bh) => {
    $(id).style.width = W + 'px'; $(id).style.height = bh + 'px';
    $(id).style.transform = css(homography(W, bh, [at(0, y0), at(W, y0), at(W, y0 + bh), at(0, y0 + bh)]));
  };
  bar('barTop', -BT, BT);
  bar('barBot', H, BB);
  const top = [at(0, -BT), at(W, -BT)], bot = [at(W, H + BB), at(0, H + BB)];
  const minY = Math.min(...top.map(p => p.y)), maxY = Math.max(...bot.map(p => p.y));
  const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4, tag = $('tag'), ref = $('ref');
  const half = tag.offsetWidth / 2, above = minY - tag.offsetHeight - 6;
  const tagY = above >= 0 ? above : maxY + 6;
  tag.style.left = Math.min(Math.max(cx, half), view.clientWidth - half) + 'px';
  tag.style.top = Math.min(tagY, view.clientHeight - tag.offsetHeight) + 'px';
  // Imagen: debajo y a la derecha; si no cabe, al costado. Nunca sobre la carta.
  const right = Math.max(...q.map(p => p.x)), rw = ref.offsetWidth, rh = ref.offsetHeight || rw * 1.4;
  const below = maxY + (above >= 0 ? 6 : tag.offsetHeight + 12);
  let x = Math.min(right - rw / 2, view.clientWidth - rw), y = below;
  ref.style.visibility = 'visible';
  if (below + rh > view.clientHeight) {
    x = right + 6; y = Math.min(Math.max(...q.map(p => p.y)) - rh, view.clientHeight - rh);
    if (x + rw > view.clientWidth) ref.style.visibility = 'hidden';
  }
  ref.style.left = Math.max(0, x) + 'px'; ref.style.top = Math.max(0, y) + 'px';
}

function paintTag() {
  const tag = $('tag'); tag.textContent = '';
  for (const g of [8, 9, 10]) {
    const v = priceInfo?.psa?.[g], row = el('div', null, 'g' + g);
    row.append(el('b', 'PSA ' + g), v && usdInfo ? ' $' + Math.round(v * usdInfo.valor).toLocaleString('es-CL') + ' CLP' : priceInfo ? ' Sin datos' : ' Buscando…');
    tag.append(row);
  }
  if (priceInfo) tag.append(el('small', 'Actualizado ' + new Date(priceInfo.date).toLocaleDateString('es-CL') + (usdInfo ? ` · dólar ${usdInfo.fecha}` : '')));
  place();
}

function clearInfo() {
  card = null; priceInfo = null; token++;
  setStyle(''); $('tag').textContent = ''; $('tag').hidden = true;
  $('refimg').hidden = true; $('refimg').removeAttribute('src'); $('refmsg').textContent = ''; $('ref').hidden = true;
  $('result').textContent = ''; $('links').textContent = '';
}

async function lookup(c) {
  const t = ++token;
  card = c; priceInfo = null; $('tag').hidden = false; $('ref').hidden = false;
  $('refimg').hidden = true; $('refmsg').textContent = 'Buscando imagen…';
  setStyle(c.especial || c.tipo); paintTag();
  Data.image(c).catch(() => null).then(url => {
    if (t !== token) return;
    $('refmsg').textContent = url ? '' : 'Imagen no disponible';
    if (url) { $('refimg').onload = place; $('refimg').onerror = () => { $('refimg').hidden = true; $('refmsg').textContent = 'Imagen no disponible'; }; $('refimg').src = url; $('refimg').hidden = false; }
    place();
  });
  let p;
  try {
    usdInfo = await Data.dollar();
    p = $('pkey').value ? await Data.prices(c, $('pkey').value) : { psa: {}, note: 'Falta la clave de precios en Ajustes', date: Date.now() };
  } catch (e) { p = { psa: {}, note: 'No se pudo consultar el precio. ' + why(e), date: Date.now() }; }
  if (t !== token) return;
  priceInfo = p; paintTag();
  $('result').textContent = p.note + '. Precios de ventas graduadas (eBay y Fanatics) vía PokemonPriceTracker. Confírmalos antes de comprar o vender.';
  const name = [c.nombre_en || c.nombre, c.numero, c.set].filter(Boolean).join(' ');
  $('links').textContent = '';
  for (const [text, url] of [['Ver ventas en eBay', 'https://www.ebay.com/sch/i.html?LH_Sold=1&LH_Complete=1&_nkw=' + encodeURIComponent('pokemon ' + name + ' PSA')], ['Auction Prices de PSA', 'https://www.psacard.com/auctionprices']]) {
    const a = el('a', text); a.href = url; a.target = '_blank'; $('links').append(a);
  }
  saveHistory(c);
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
  $('thumbimg').src = url; $('thumb').hidden = false; $('thumb').classList.remove('big');
  clearInfo(); fill({});
  if (!$('gkey').value) { say('Falta la clave de Gemini en Ajustes. Puedes escribir los datos a mano.'); $('settings').open = true; return; }
  const t = token; busy = true; say('Identificando la carta…');
  try {
    const r = await Data.recognize(url, $('gkey').value, $('model').value);
    if (t !== token) return;
    if (!r.es_carta) { say('No parece una carta Pokémon.'); return; }
    fill(r); say('Carta: ' + r.nombre);
    lookup(r);
  } catch (e) { if (t === token) { say('No pude identificarla. ' + why(e)); sig = null; retryAt = Date.now() + 15000; } }
  finally { busy = false; }
}

function loseCard() { quad = prevQuad = sig = null; stable = 0; clearInfo(); place(); }

function tick() {
  const v = $('video');
  if (!v.videoWidth) return;
  const w = 240, h = Math.round(w * v.videoHeight / v.videoWidth), k = v.videoWidth / w;
  const c = tick.canvas || (tick.canvas = document.createElement('canvas'));
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(v, 0, 0, w, h);
  const found = detectCard(ctx.getImageData(0, 0, w, h).data, w, h)?.map(p => ({ x: p.x * k, y: p.y * k }));
  if (!found) { if (++lost === 5) loseCard(); return; }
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

function stop() {
  clearInterval(timer); stream?.getTracks().forEach(t => t.stop()); stream = null;
  loseCard(); $('view').hidden = true; $('live').textContent = 'Escanear en vivo';
}
let starting = false;
$('live').onclick = async () => {
  if (stream) { stop(); say('Cámara apagada.'); return; }
  if (starting) return;
  starting = true;
  try {
    stop();
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    $('photo').hidden = true; $('video').hidden = false; $('view').hidden = false;
    $('video').srcObject = stream; await $('video').play();
    $('live').textContent = 'Apagar cámara'; say('Muestra la carta completa sobre un fondo liso.');
    timer = setInterval(tick, 150);
  } catch { stop(); say('No pude abrir la cámara. Revisa el permiso en los ajustes del teléfono.'); }
  finally { starting = false; }
};

async function fromFile(ev) {
  const file = ev.target.files[0]; ev.target.value = '';
  if (!file) return;
  stop();
  const img = $('photo'); img.src = URL.createObjectURL(file); await img.decode();
  img.hidden = false; $('video').hidden = true; $('view').hidden = false;
  const w = 240, h = Math.round(w * img.naturalHeight / img.naturalWidth), k = img.naturalWidth / w;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); ctx.drawImage(img, 0, 0, w, h);
  const nw = img.naturalWidth, nh = img.naturalHeight;
  quad = detectCard(ctx.getImageData(0, 0, w, h).data, w, h)?.map(p => ({ x: p.x * k, y: p.y * k })) || null;
  const q = quad || [{ x: 0, y: 0 }, { x: nw, y: 0 }, { x: nw, y: nh }, { x: 0, y: nh }];
  await identify(rectify(img, nw, nh, q));
  place();
}
$('cam').onchange = fromFile; $('gal').onchange = fromFile;

$('go').onclick = () => {
  const c = {}; F.forEach(k => { c[k] = $(k).value.trim(); });
  if (!c.nombre) { say('Escribe al menos el nombre.'); return; }
  c.nombre_en = card && card.nombre === c.nombre ? card.nombre_en : c.nombre;
  c.tipo = card?.tipo; c.especial = $('tipo').value;
  lookup(c);
};
$('tipo').onchange = () => { setStyle($('tipo').value); place(); };

const history_ = () => { try { return JSON.parse(store.get('hist', '[]')); } catch { return []; } };
function saveHistory(c) {
  const key = x => [x.nombre, x.numero, x.set].join('|');
  store.set('hist', JSON.stringify([c, ...history_().filter(x => key(x) !== key(c))].slice(0, 10)));
  renderHistory();
}
function renderHistory() {
  const h = history_(); $('histbox').hidden = !h.length; $('hist').textContent = '';
  for (const c of h) {
    const b = el('button', [c.nombre, c.numero].filter(Boolean).join(' · '), 'btn sec');
    b.onclick = () => { stop(); fill(c); lookup(c); };
    $('hist').append(b);
  }
}
renderHistory(); clearInfo();
document.addEventListener('visibilitychange', () => { if (document.hidden && stream) stop(); });
addEventListener('resize', place);
$('thumb').onclick = () => $('thumb').classList.toggle('big');
const enter = () => { $('intro').hidden = true; };
$('intro').onclick = enter; setTimeout(enter, 2200);
