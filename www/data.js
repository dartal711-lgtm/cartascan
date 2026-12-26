// Fuentes de datos reales. Ningún precio se inventa: si no hay coincidencia segura, es null.
(function (root) {
  const DAY = 864e5;
  const cache = {
    get(k, max) { try { const v = JSON.parse(localStorage.getItem('c:' + k)); return v && Date.now() - v.t < max ? v : null; } catch { return null; } },
    set(k, d, life = DAY * 30) { try { localStorage.setItem('c:' + k, JSON.stringify({ t: Date.now(), until: Date.now() + life, d })); } catch {} }
  };
  async function getJSON(url, opts) {
    const r = await fetch(url, opts);
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
    return r.json();
  }
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9\u3040-\u9fff]/g, '');
  const num = s => String(s || '').split('/')[0].trim().toLowerCase().replace(/^0+(?=.)/, '');
  const total = s => (String(s || '').split('/')[1] || '').trim().replace(/^0+/, '');
  const setMatches = (a, b) => !!norm(a) && !!norm(b) && (norm(a).includes(norm(b)) || norm(b).includes(norm(a)));

  async function recognize(dataUrl, key, model) {
    const prompt = 'Identifica la carta Pokémon de la imagen por su texto, ilustración y símbolos, no por su color. No inventes: deja "" en lo que no se lea. Responde solo JSON: {"es_carta":true,"nombre":"nombre tal como está impreso","nombre_en":"nombre en inglés","numero":"como está impreso, ej 4/102","set":"nombre del set en inglés","rareza":"","idioma":"código de dos letras","variante":"ej holo, reverse, 1st Edition","tipo":"planta|agua|fuego|electrico|psiquico|lucha|oscuridad|metal|hada|dragon|normal o vacío","especial":"arcoiris|dorado|hielo|sombra o vacío, solo si el acabado de la carta lo es"}';
    const r = await getJSON(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: 'image/jpeg', data: dataUrl.split(',')[1] } }] }], generationConfig: { responseMimeType: 'application/json' } })
    });
    return JSON.parse(r.candidates[0].content.parts[0].text);
  }

  const amount = v => {
    if (v && typeof v === 'object') v = v.price ?? v.value ?? v.amount;
    const n = Number(v);
    return n > 0 ? n : null;
  };
  const usd = g => {
    if (!g) return null;
    for (const k of ['smartMarketPrice', 'medianPrice', 'marketPrice7Day', 'averagePrice', 'avg']) if (amount(g[k])) return amount(g[k]);
    return null;
  };
  // El servicio puede nombrar los campos de distintas formas
  const numberOf = x => x.cardNumber ?? x.number ?? x.localId ?? '';
  const setOf = x => x.setName ?? (x.set && x.set.name) ?? x.set ?? '';
  function pickPriced(list, card) {
    let m = list.filter(x => num(numberOf(x)) === num(card.numero) && (!total(card.numero) || !total(numberOf(x)) || total(numberOf(x)) === total(card.numero)));
    if (m.length > 1) m = m.filter(x => setMatches(setOf(x), card.set));
    return m.length === 1 ? m[0] : null;
  }
  function grades(hit) {
    const by = hit?.ebay?.salesByGrade || hit?.ebay?.grades || hit?.ebay || {};
    const flat = Object.fromEntries(Object.entries(by).map(([k, v]) => [k.toLowerCase().replace(/[\s_-]/g, ''), v]));
    return { 8: usd(flat.psa8), 9: usd(flat.psa9), 10: usd(flat.psa10) };
  }
  async function prices(card, key) {
    const id = 'p3:' + [card.nombre_en || card.nombre, card.numero, card.set, card.idioma, card.variante].map(norm).join('|');
    const c = cache.get(id, DAY);
    if (c && Date.now() < c.until) return { ...c.d, date: c.t };
    if (!card.numero) return { psa: {}, note: 'Falta el número de la carta', date: Date.now() };
    // Cada carta pedida cuesta créditos (se cobra el "limit"), así que se pide lo mínimo
    const name = card.nombre_en || card.nombre;
    let hit = null, received = 0;
    for (const [search, limit] of [[name + ' ' + card.numero, '3'], [(name + ' ' + (card.set || '')).trim(), '5']]) {
      const q = new URLSearchParams({ search, includeEbay: 'true', limit });
      if (card.idioma === 'ja') q.set('language', 'japanese');
      const r = await getJSON('https://www.pokemonpricetracker.com/api/v2/cards?' + q, { headers: { Authorization: 'Bearer ' + key } });
      const list = [].concat(r.data || r.cards || []);
      received = Math.max(received, list.length);
      hit = pickPriced(list, card);
      if (hit) break;
    }
    const psa = grades(hit), any = psa[8] || psa[9] || psa[10];
    const note = !hit ? (received ? `El servicio devolvió ${received} cartas y ninguna es la ${card.numero}` : 'El servicio de precios no encontró esta carta')
      : any ? `${hit.name} · ${setOf(hit)} · ${numberOf(hit)}`
      : `Carta encontrada, sin ventas PSA (campos: ${Object.keys(hit.ebay || {}).join(', ') || 'sin datos de eBay'})`;
    // Imagen de respaldo, por si no hay imagen oficial
    const img = [hit?.imageCdnUrl800, hit?.imageCdnUrl, hit?.imageUrl].find(u => typeof u === 'string' && u.startsWith('https://')) || '';
    cache.set(id, { psa, note, img }, any ? DAY : DAY / 24);
    return { psa, note, img, date: Date.now() };
  }

  async function image(card) {
    const lang = ['en', 'es', 'ja', 'fr', 'de', 'it', 'pt'].includes(card.idioma) ? card.idioma : 'en';
    const name = lang === 'en' ? card.nombre_en || card.nombre : card.nombre;
    if (!name || !card.numero) return null;
    const id = 'i2:' + [lang, name, card.numero, card.set].map(norm).join('|');
    const c = cache.get(id, DAY * 30);
    if (c) return c.d;
    const base = `https://api.tcgdex.net/v2/${lang}/cards`;
    // A veces el catálogo escribe "Hoopa GX" sin guion
    let list = [];
    for (const n of new Set([name, name.replace(/-(GX|EX|V)\b/i, ' $1')])) {
      list = (await getJSON(base + '?name=' + encodeURIComponent(n))).filter(x => num(x.localId) === num(card.numero) && x.image);
      if (list.length) break;
    }
    if (!list.length) return null;
    const full = await Promise.all(list.slice(0, 8).map(x => getJSON(`${base}/${encodeURIComponent(x.id)}`)));
    let m = full.filter(x => !total(card.numero) || String(x.set?.cardCount?.official) === total(card.numero));
    if (m.length > 1) m = m.filter(x => setMatches(x.set?.name, card.set));
    if (m.length !== 1) return null;
    const found = { url: m[0].image + '/high.webp', set: m[0].set?.name || '' };
    cache.set(id, found);
    return found;
  }
  root.Data = { recognize, prices, image, pickPriced, num };
})(typeof module === 'object' ? module.exports : window);
