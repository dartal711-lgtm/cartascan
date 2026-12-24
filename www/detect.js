// Detección de la carta y geometría (sin librerías).
(function (root) {
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const area = q => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p.x * n.y - n.x * p.y; }, 0)) / 2;

  // Devuelve [arribaIzq, arribaDer, abajoDer, abajoIzq] o null
  function detectCard(rgba, w, h) {
    const n = w * h, g = new Float32Array(n), m = new Float32Array(n);
    for (let i = 0; i < n; i++) g[i] = rgba[i * 4] * .3 + rgba[i * 4 + 1] * .59 + rgba[i * 4 + 2] * .11;
    let sum = 0;
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1];
      const gy = g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1];
      m[i] = Math.abs(gx) + Math.abs(gy); sum += m[i];
    }
    const th = Math.max(60, (sum / n) * 2), edge = new Uint8Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (m[i] > th) for (const d of [0, 1, -1, w, -w]) edge[i + d] = 1;
    }
    // Lo que se alcanza desde el borde de la imagen es fondo
    const seen = new Uint8Array(n), stack = [];
    const push = i => { if (!seen[i] && !edge[i]) { seen[i] = 1; stack.push(i); } };
    for (let x = 0; x < w; x++) { push(x); push(n - w + x); }
    for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
    const walk = (fn) => { while (stack.length) { const i = stack.pop(), x = i % w; if (x) fn(i - 1); if (x < w - 1) fn(i + 1); if (i >= w) fn(i - w); if (i < n - w) fn(i + w); } };
    walk(push);
    // Mayor zona encerrada
    let best = null;
    for (let s = 0; s < n; s++) {
      if (seen[s]) continue;
      const pts = [], add = i => { if (!seen[i]) { seen[i] = 1; stack.push(i); pts.push(i); } };
      add(s); walk(add);
      if (!best || pts.length > best.length) best = pts;
    }
    if (!best || best.length < n * .07) return null;
    const P = best.map(i => ({ x: i % w, y: (i / w) | 0 }));
    const c = P.reduce((a, p) => ({ x: a.x + p.x / P.length, y: a.y + p.y / P.length }), { x: 0, y: 0 });
    const far = f => P.reduce((b, p) => (f(p) > f(b) ? p : b), P[0]);
    const a = far(p => dist(p, c)), b = far(p => dist(p, a));
    const side = p => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    let q = [a, far(side), b, far(p => -side(p))];
    const ar = area(q);
    if (ar < n * .08 || ar > n * .9 || Math.abs(best.length / ar - 1) > .2) return null;
    // Orden horario desde arriba-izquierda, con el lado corto arriba
    q.sort((p, r) => Math.atan2(p.y - c.y, p.x - c.x) - Math.atan2(r.y - c.y, r.x - c.x));
    const tops = [0, 1, 2, 3].map(i => q.slice(i).concat(q.slice(0, i)))
      .filter(o => dist(o[0], o[1]) + dist(o[2], o[3]) < dist(o[1], o[2]) + dist(o[3], o[0]))
      .sort((o, r) => (o[0].y + o[1].y) - (r[0].y + r[1].y));
    q = tops[0];
    if (!q) return null;
    const ratio = (dist(q[0], q[1]) + dist(q[2], q[3])) / (dist(q[1], q[2]) + dist(q[3], q[0]));
    return ratio > .55 && ratio < .9 ? q : null;
  }

  // Homografía: rectángulo W x H -> cuadrilátero q
  function homography(W, H, q) {
    const src = [[0, 0], [W, 0], [W, H], [0, H]], A = [];
    src.forEach(([x, y], i) => {
      const { x: u, y: v } = q[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
    });
    for (let c = 0; c < 8; c++) {
      let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]];
      for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k]; }
    }
    return A.map((r, i) => r[8] / r[i]);
  }
  const project = (h, x, y) => { const z = h[6] * x + h[7] * y + 1; return { x: (h[0] * x + h[1] * y + h[2]) / z, y: (h[3] * x + h[4] * y + h[5]) / z }; };
  const css = h => `matrix3d(${h[0]},${h[3]},0,${h[6]},${h[1]},${h[4]},0,${h[7]},0,0,1,0,${h[2]},${h[5]},0,1)`;
  root.Detect = { detectCard, homography, project, css, dist };
})(typeof module === 'object' ? module.exports : window);
