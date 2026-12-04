// Calcul d'itinéraires sur l'eau, le long de la côte.
// Principe : on découpe la zone en petites cases, on repère la terre et la mer grâce au trait de côte
// (dans OpenStreetMap, la terre est toujours à gauche du trait), puis on cherche le chemin
// qui reste à bonne distance du bord : ni trop près (rochers, déferlantes), ni trop au large.
import { projection, simplifie, longueurKm, distKm, cap, cardL } from './util.js?v=19';

export function grille(ways, centre, demiM) {
  const P = projection(centre);
  const cs = Math.max(30, (2 * demiM) / 320), n = Math.ceil((2 * demiM) / cs), N = n * n;
  const x0 = -demiM, y0 = -demiM;
  // Segments du trait de côte, en mètres, avec leurs voisins pour les angles
  const S = [];
  for (const w of ways) {
    const xy = w.pts.map(P.xy), deb = S.length;
    for (let i = 0; i < xy.length - 1; i++) S.push({ a: xy[i], b: xy[i + 1], prev: i ? S.length - 1 : -1, next: -1 });
    for (let i = deb; i < S.length - 1; i++) S[i].next = i + 1;
    if (w.closed && S.length - deb > 1) { S[deb].prev = S.length - 1; S[S.length - 1].next = deb; }
  }
  if (!S.length) return null;
  const pied = (px, py, s) => {
    const [ax, ay] = s.a, [bx, by] = s.b, dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
    return { d: Math.hypot(px - ax - t * dx, py - ay - t * dy), t };
  };
  const near = new Int32Array(N).fill(-1), dist = new Float32Array(N).fill(1e9);
  const cx = i => x0 + (i % n + 0.5) * cs, cy = i => y0 + (Math.floor(i / n) + 0.5) * cs;
  const essaie = (i, s) => { const d = pied(cx(i), cy(i), S[s]).d; if (d < dist[i]) { dist[i] = d; near[i] = s; } };
  // 1. Les cases traversées par la côte
  S.forEach((s, k) => {
    const L = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]), pas = Math.max(1, Math.ceil(L / (cs / 2)));
    for (let j = 0; j <= pas; j++) {
      const x = s.a[0] + (s.b[0] - s.a[0]) * j / pas, y = s.a[1] + (s.b[1] - s.a[1]) * j / pas;
      const gx = Math.floor((x - x0) / cs), gy = Math.floor((y - y0) / cs);
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        const X = gx + ox, Y = gy + oy; if (X >= 0 && Y >= 0 && X < n && Y < n) essaie(Y * n + X, k);
      }
    }
  });
  // 2. Propagation : chaque case hérite du segment le plus proche de ses voisines
  const passe = (ordre) => {
    const V = ordre > 0 ? [[-1, 0], [-1, -1], [0, -1], [1, -1]] : [[1, 0], [1, 1], [0, 1], [-1, 1]];
    for (let k = 0; k < N; k++) {
      const i = ordre > 0 ? k : N - 1 - k, X = i % n, Y = (i / n) | 0;
      for (const [ox, oy] of V) {
        const X2 = X + ox, Y2 = Y + oy; if (X2 < 0 || Y2 < 0 || X2 >= n || Y2 >= n) continue;
        const s = near[Y2 * n + X2]; if (s >= 0 && s !== near[i]) essaie(i, s);
      }
    }
  };
  passe(1); passe(-1); passe(1);
  // 3. Terre ou mer : de quel côté du segment le plus proche se trouve la case
  const terre = new Uint8Array(N);
  const gauche = s => { const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], L = Math.hypot(dx, dy) || 1; return [-dy / L, dx / L]; };
  for (let i = 0; i < N; i++) {
    const s = S[near[i]]; if (!s) continue;
    const px = cx(i), py = cy(i), { t } = pied(px, py, s);
    let nx, ny, ox, oy;
    if (t <= 0 && s.prev >= 0) { const g1 = gauche(S[s.prev]), g2 = gauche(s); nx = g1[0] + g2[0]; ny = g1[1] + g2[1]; [ox, oy] = s.a; }
    else if (t >= 1 && s.next >= 0) { const g1 = gauche(s), g2 = gauche(S[s.next]); nx = g1[0] + g2[0]; ny = g1[1] + g2[1]; [ox, oy] = s.b; }
    else { [nx, ny] = gauche(s); ox = s.a[0]; oy = s.a[1]; }
    terre[i] = (px - ox) * nx + (py - oy) * ny > 0 ? 1 : 0;
  }
  const idx = p => { const [x, y] = P.xy(p), X = Math.floor((x - x0) / cs), Y = Math.floor((y - y0) / cs); return X < 0 || Y < 0 || X >= n || Y >= n ? -1 : Y * n + X; };
  const ll = i => P.ll(cx(i), cy(i));
  return { n, N, cs, terre, dist, idx, ll, estTerre: p => { const i = idx(p); return i >= 0 && terre[i] === 1; } };
}

// Coût d'une case : idéal entre 80 et 250 m du bord
function poids(d) {
  if (d < 40) return 8;
  if (d < 80) return 2;
  if (d <= 250) return 1;
  return Math.min(4, 1 + (d - 250) / 250);
}

// Case de mer la plus proche d'un point (à au moins 50 m du bord)
export function accroche(G, p, maxM = 1500) {
  const i0 = G.idx(p); if (i0 < 0) return -1;
  const X0 = i0 % G.n, Y0 = (i0 / G.n) | 0, R = Math.ceil(maxM / G.cs);
  let best = -1, bd = Infinity;
  for (let r = 0; r <= R; r++) {
    for (let Y = Y0 - r; Y <= Y0 + r; Y++) for (let X = X0 - r; X <= X0 + r; X++) {
      if (Math.max(Math.abs(X - X0), Math.abs(Y - Y0)) !== r || X < 0 || Y < 0 || X >= G.n || Y >= G.n) continue;
      const i = Y * G.n + X; if (G.terre[i] || G.dist[i] < 50) continue;
      const d = Math.hypot(X - X0, Y - Y0); if (d < bd) { bd = d; best = i; }
    }
    if (best >= 0 && r > bd + 1) break;
  }
  return best;
}

// Plus court chemin (au sens du coût) depuis une case, sur toute la zone
function dijkstra(G, src, stop = -1, malus = null) {
  const { N, n, cs, terre, dist } = G;
  const cout = new Float64Array(N).fill(Infinity), long = new Float32Array(N), prev = new Int32Array(N).fill(-1);
  const tas = [[0, src]]; cout[src] = 0;
  const push = (c, i) => { tas.push([c, i]); let k = tas.length - 1; while (k) { const p = (k - 1) >> 1; if (tas[p][0] <= tas[k][0]) break; [tas[p], tas[k]] = [tas[k], tas[p]]; k = p; } };
  const pop = () => { const top = tas[0], last = tas.pop(); if (tas.length) { tas[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < tas.length && tas[l][0] < tas[m][0]) m = l; if (r < tas.length && tas[r][0] < tas[m][0]) m = r; if (m === k) break; [tas[m], tas[k]] = [tas[k], tas[m]]; k = m; } } return top; };
  const V = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
  while (tas.length) {
    const [c, i] = pop(); if (c > cout[i]) continue; if (i === stop) break;
    const X = i % n, Y = (i / n) | 0;
    for (const [ox, oy, l] of V) {
      const X2 = X + ox, Y2 = Y + oy; if (X2 < 0 || Y2 < 0 || X2 >= n || Y2 >= n) continue;
      const j = Y2 * n + X2; if (terre[j]) continue;
      let w = (poids(dist[i]) + poids(dist[j])) / 2; if (malus && malus[j]) w *= 1.8;
      const nc = c + l * cs * w;
      if (nc < cout[j]) { cout[j] = nc; long[j] = long[i] + l * cs; prev[j] = i; push(nc, j); }
    }
  }
  return { cout, long, prev };
}
const chemin = (D, i) => { const out = []; for (; i >= 0; i = D.prev[i]) out.push(i); return out.reverse(); };

// Peu de points, faciles à déplacer au doigt : on simplifie jusqu'à 30 points au plus
export function pourEdition(pts) {
  let tol = 25, out = simplifie(pts, tol);
  while (out.length > 20 && tol < 400) { tol *= 1.4; out = simplifie(pts, tol); }
  // Pas deux points à moins de 150 m l'un de l'autre (sauf départ et arrivée)
  const garde = [out[0]];
  for (let i = 1; i < out.length - 1; i++) if (distKm(garde[garde.length - 1], out[i]) > 0.15) garde.push(out[i]);
  if (out.length > 1) garde.push(out[out.length - 1]);
  return garde;
}

// Trajet d'un point A à un point B
export function trajet(G, A, B) {
  const a = accroche(G, A), b = accroche(G, B);
  if (a < 0 || b < 0) return null;
  const D = dijkstra(G, a, b); if (D.prev[b] < 0 && a !== b) return null;
  return pourEdition([A, ...chemin(D, b).map(G.ll), B]);
}

// Passage par une suite de points (tour d'île)
function via(G, pts) {
  const out = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const a = accroche(G, pts[k]), b = accroche(G, pts[k + 1]); if (a < 0 || b < 0) return null;
    const D = dijkstra(G, a, b); if (a !== b && D.prev[b] < 0) return null;
    const seg = chemin(D, b).map(G.ll); out.push(...(k ? seg.slice(1) : seg));
  }
  return simplifie(out, 20);
}

// Propositions d'itinéraires depuis A pour une distance totale visée (km)
export function propositions(G, A, km, cote, iles = []) {
  const a = accroche(G, A); if (a < 0) return [];
  const D = dijkstra(G, a), cible = km * 500, res = [];
  // 1. Allers-retours le long de la côte : un point de demi-tour par grande direction
  const secteurs = new Map();
  for (let i = 0; i < G.N; i++) {
    if (G.terre[i] || G.dist[i] < 60 || G.dist[i] > 350 || Math.abs(D.long[i] - cible) > cible * 0.12) continue;
    const s = Math.round(cap(A, G.ll(i)) / 30) % 12, eff = D.cout[i] / D.long[i];
    if (!secteurs.has(s) || eff < secteurs.get(s).eff) secteurs.set(s, { i, eff, s });
  }
  const choix = [...secteurs.values()].sort((x, y) => x.eff - y.eff);
  const pris = [];
  for (const c of choix) {
    if (pris.length >= 2) break;
    if (pris.some(p => Math.min(Math.abs(p.s - c.s), 12 - Math.abs(p.s - c.s)) < 3)) continue;
    pris.push(c);
  }
  for (const c of pris) {
    // On ne garde que l'aller : le retour se fait par le même chemin (modifier l'un modifie l'autre)
    const pts = pourEdition([A, ...chemin(D, c.i).map(G.ll)]);
    res.push({ nom: `Aller-retour vers ${cardL(cap(A, G.ll(c.i)))}`, pts, ar: true });
  }
  // 2. Tours d'îles proches (petites îles, à portée de la distance visée)
  const ilots = (G.ilots || (cote?.ways || []).filter(w => w.closed && w.pts.length > 3).map(w => {
    const P = projection(w.pts[0]), xy = w.pts.map(P.xy);
    let aire = 0; for (let i = 0; i < xy.length - 1; i++) aire += xy[i][0] * xy[i + 1][1] - xy[i + 1][0] * xy[i][1];
    const c = [w.pts.reduce((s, p) => s + p[0], 0) / w.pts.length, w.pts.reduce((s, p) => s + p[1], 0) / w.pts.length];
    return { pts: w.pts, aire: Math.abs(aire) / 2, c, peri: longueurKm(w.pts) };
  })).filter(o => o.aire > 300 && o.aire < 4e6 && distKm(A, o.c) * 2 + o.peri < km * 1.3 && distKm(A, o.c) > 0.15)
    .sort((x, y) => distKm(A, x.c) - distKm(A, y.c)).slice(0, 3);
  for (const o of ilots) {
    // 8 points autour de l'île, à 120 m de son bord
    const tour = [];
    for (let k = 0; k < 8; k++) {
      const az = k * 45; let r = 0;
      for (const p of o.pts) { const b = cap(o.c, p); if (Math.abs(((b - az + 540) % 360) - 180) <= 25) r = Math.max(r, distKm(o.c, p)); }
      if (!r) r = Math.sqrt(o.aire / Math.PI) / 1000;
      const d = r * 1000 + 120;
      tour.push([o.c[0] + Math.cos(az * Math.PI / 180) * d / 110540, o.c[1] + Math.sin(az * Math.PI / 180) * d / (111320 * Math.cos(o.c[0] * Math.PI / 180))]);
    }
    let k0 = 0; tour.forEach((p, k) => { if (distKm(A, p) < distKm(A, tour[k0])) k0 = k; });
    const ordre = [...tour.slice(k0), ...tour.slice(0, k0), tour[k0]];
    const pts0 = via(G, [A, ...ordre, A]); const pts = pts0 && pourEdition(pts0);
    if (!pts) continue;
    const nomIle = iles.find(i => distKm(i.p, o.c) < Math.max(0.3, Math.sqrt(o.aire) / 1000))?.nom;
    res.push({ nom: nomIle ? `Tour de ${nomIle}` : `Tour de l'île à ${String(Math.round(distKm(A, o.c) * 10) / 10).replace('.', ',')} km`, pts, ile: true });
  }
  return res;
}

// Grille terre / mer à partir des polygones « mer » des tuiles (remplissage ligne par ligne),
// avec les rochers ajoutés à la terre, puis distance au bord par propagation.
export function grilleTuiles(zone, centre, demiM, cellMin = 30) {
  const P = projection(centre);
  const cs = Math.max(cellMin, (2 * demiM) / 320), n = Math.ceil((2 * demiM) / cs), N = n * n, x0 = -demiM, y0 = -demiM;
  const remplit = (anneaux, cible, val) => {
    const segs = [];
    for (const r of anneaux) {
      const g = r.map(p => { const [x, y] = P.xy(p); return [(x - x0) / cs - 0.5, (y - y0) / cs - 0.5]; });
      for (let i = 0; i < g.length; i++) { const a = g[i], b = g[(i + 1) % g.length]; if (a[1] !== b[1]) segs.push(a[1] < b[1] ? [a, b] : [b, a]); }
    }
    if (!segs.length) return;
    let ymin = Infinity, ymax = -Infinity; for (const [a, b] of segs) { ymin = Math.min(ymin, a[1]); ymax = Math.max(ymax, b[1]); }
    for (let Y = Math.max(0, Math.ceil(ymin)); Y <= Math.min(n - 1, Math.floor(ymax)); Y++) {
      const xs = [];
      for (const [a, b] of segs) if (Y >= a[1] && Y < b[1]) xs.push(a[0] + (Y - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      xs.sort((u, v) => u - v);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let X = Math.max(0, Math.ceil(xs[k])); X <= Math.min(n - 1, Math.floor(xs[k + 1])); X++) cible[Y * n + X] = val;
      }
    }
  };
  const mer = new Uint8Array(N);
  for (const f of zone.mer) remplit(f, mer, 1);
  for (const f of zone.rochers) remplit(f, mer, 0);
  if (!mer.some(v => v)) return null;
  const terre = new Uint8Array(N); for (let i = 0; i < N; i++) terre[i] = mer[i] ? 0 : 1;
  // Distance au bord (approximation par deux passes)
  const dist = new Float32Array(N); for (let i = 0; i < N; i++) dist[i] = terre[i] ? 0 : 1e9;
  const d2 = cs * Math.SQRT2;
  for (let Y = 0; Y < n; Y++) for (let X = 0; X < n; X++) {
    const i = Y * n + X; let d = dist[i];
    if (X > 0) d = Math.min(d, dist[i - 1] + cs);
    if (Y > 0) { d = Math.min(d, dist[i - n] + cs); if (X > 0) d = Math.min(d, dist[i - n - 1] + d2); if (X < n - 1) d = Math.min(d, dist[i - n + 1] + d2); }
    dist[i] = d;
  }
  for (let Y = n - 1; Y >= 0; Y--) for (let X = n - 1; X >= 0; X--) {
    const i = Y * n + X; let d = dist[i];
    if (X < n - 1) d = Math.min(d, dist[i + 1] + cs);
    if (Y < n - 1) { d = Math.min(d, dist[i + n] + cs); if (X < n - 1) d = Math.min(d, dist[i + n + 1] + d2); if (X > 0) d = Math.min(d, dist[i + n - 1] + d2); }
    dist[i] = d;
  }
  for (let i = 0; i < N; i++) if (!terre[i]) dist[i] = Math.max(0, dist[i] - cs / 2);
  const cx = i => x0 + (i % n + 0.5) * cs, cy = i => y0 + (Math.floor(i / n) + 0.5) * cs;
  const idx = p => { const [x, y] = P.xy(p), X = Math.floor((x - x0) / cs), Y = Math.floor((y - y0) / cs); return X < 0 || Y < 0 || X >= n || Y >= n ? -1 : Y * n + X; };
  const ll = i => P.ll(cx(i), cy(i));
  const G = { n, N, cs, terre, dist, idx, ll, estTerre: p => { const i = idx(p); return i >= 0 && terre[i] === 1; } };
  // Îles : morceaux de terre entourés d'eau (qui ne touchent pas le bord de la zone)
  const vu = new Uint8Array(N); G.ilots = [];
  for (let s = 0; s < N; s++) {
    if (!terre[s] || vu[s]) continue;
    const pile = [s], cells = []; vu[s] = 1; let bord = false;
    while (pile.length) {
      const i = pile.pop(); cells.push(i); const X = i % n, Y = (i / n) | 0;
      if (X === 0 || Y === 0 || X === n - 1 || Y === n - 1) bord = true;
      for (const j of [i - 1, i + 1, i - n, i + n]) {
        if (j < 0 || j >= N || vu[j] || !terre[j] || (Math.abs((j % n) - X) > 1)) continue;
        vu[j] = 1; pile.push(j);
      }
      if (cells.length > 5000) bord = true;
    }
    if (bord) continue;
    const aire = cells.length * cs * cs; if (aire < 300 || aire > 4e6) continue;
    const pts = cells.map(ll);
    const c = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];
    G.ilots.push({ c, aire, pts, peri: Math.max(0.3, 2 * Math.sqrt(Math.PI * aire) / 1000) });
  }
  return G;
}
