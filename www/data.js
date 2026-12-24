// Fuentes de datos reales. Ningún precio se inventa: si no hay coincidencia segura, es null.
(function (root) {
  const DAY = 864e5;
  const cache = {
    get(k, max) { try { const v = JSON.parse(localStorage.getItem('c:' + k)); return v && Date.now() - v.t < max ? v : null; } catch { return null; } },
    set(k, d) { try { localStorage.setItem('c:' + k, JSON.stringify({ t: Date.now(), d })); } catch {} }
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

  async function dollar() {
    const c = cache.get('usd', DAY / 4);
    if (c) return c.d;
    const r = await getJSON('https://mindicador.cl/api/dolar');
    const d = { valor: r.serie[0].valor, fecha: r.serie[0].fecha.slice(0, 10) };
    cache.set('usd', d);
    return d;
  }

  const usd = g => {
    if (!g) return null;
    for (const v of [g.smartMarketPrice && (g.smartMarketPrice.price ?? g.smartMarketPrice), g.medianPrice, g.averagePrice])
      if (typeof v === 'number' && v > 0) return v;
    return null;
  };
  function pickPriced(list, card) {
    let m = list.filter(x => num(x.cardNumber) === num(card.numero) && (!total(card.numero) || !total(x.cardNumber) || total(x.cardNumber) === total(card.numero)));
    if (m.length > 1) m = m.filter(x => setMatches(x.setName, card.set));
    return m.length === 1 ? m[0] : null;
  }
  async function prices(card, key) {
    const id = 'p:' + [card.nombre_en || card.nombre, card.numero, card.set, card.idioma, card.variante].map(norm).join('|');
    const c = cache.get(id, DAY);
    if (c) return { ...c.d, date: c.t };
    if (!card.numero) return { psa: {}, note: 'Falta el número de la carta', date: Date.now() };
    const q = new URLSearchParams({ search: card.nombre_en || card.nombre, includeEbay: 'true', limit: '20' });
    if (card.idioma === 'ja') q.set('language', 'japanese');
    if (card.set) q.set('set', card.set);
    const r = await getJSON('https://www.pokemonpricetracker.com/api/v2/cards?' + q, { headers: { Authorization: 'Bearer ' + key } });
    const hit = pickPriced([].concat(r.data || []), card);
    const by = hit?.ebay?.salesByGrade || {};
    const d = { psa: { 8: usd(by.psa8), 9: usd(by.psa9), 10: usd(by.psa10) }, note: hit ? `${hit.name} · ${hit.setName} · ${hit.cardNumber}` : 'Sin coincidencia segura' };
    if (hit) cache.set(id, d);
    return { ...d, date: Date.now() };
  }

  async function image(card) {
    const lang = ['en', 'es', 'ja', 'fr', 'de', 'it', 'pt'].includes(card.idioma) ? card.idioma : 'en';
    const name = lang === 'en' ? card.nombre_en || card.nombre : card.nombre;
    if (!name || !card.numero) return null;
    const id = 'i:' + [lang, name, card.numero, card.set].map(norm).join('|');
    const c = cache.get(id, DAY * 30);
    if (c) return c.d;
    const base = `https://api.tcgdex.net/v2/${lang}/cards`;
    let list = await getJSON(base + '?name=' + encodeURIComponent(name));
    list = list.filter(x => num(x.localId) === num(card.numero) && x.image);
    if (!list.length) return null;
    const full = await Promise.all(list.slice(0, 8).map(x => getJSON(`${base}/${encodeURIComponent(x.id)}`)));
    let m = full.filter(x => !total(card.numero) || String(x.set?.cardCount?.official) === total(card.numero));
    if (m.length > 1) m = m.filter(x => setMatches(x.set?.name, card.set));
    if (m.length !== 1) return null;
    const url = m[0].image + '/high.webp';
    cache.set(id, url);
    return url;
  }
  root.Data = { recognize, dollar, prices, image, pickPriced, num };
})(typeof module === 'object' ? module.exports : window);
