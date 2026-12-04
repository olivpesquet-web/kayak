// Repérage automatique des passages à fort courant (goulets, entrées de ria, dessous de pont)
// et estimation de leur courant maximal par grande marée.
//
// Principe (volume oscillant de la marée) : tout le bassin situé derrière un goulet se remplit et se vide
// par lui. Débit = surface du bassin × vitesse de montée de la mer. Courant = débit ÷ section du goulet.
//   - surface du bassin et largeur du goulet : mesurées sur la carte (OpenStreetMap) ;
//   - profondeur : inconnue (pas de bathymétrie gratuite accessible), estimée d'après la largeur ;
//   - calage : Pont Lorois (ria d'Étel), environ 7 à 8 nœuds par grande marée d'après le SHOM.
// C'est un ordre de grandeur : l'appli affiche « estimé » et on peut corriger la valeur.
import { zoneMer } from './tuiles.js?v=18';
import { grilleTuiles } from './route.js?v=18';
import { distKm, cap, decale } from './util.js?v=18';

const T = 44712, NOEUD = 0.5144;     // période de la marée (s), 1 nœud en m/s
const REMPLI = 0.75;                 // part du bassin réellement couverte (vasières découvertes à marée basse)
const AXE = 1.3;                     // courant au milieu du chenal / courant moyen dans la section
export const profondeur = W => Math.max(2, Math.min(17, 0.3 * W)); // m, d'après la largeur W (m) ; calé pour retrouver ≈ 7 nd au Pont Lorois

// Vitesse max (nœuds) par grande marée de marnage R (m), pour un bassin A (m²) et un goulet de largeur W (m)
export function vitesseGoulet(A, W, R) {
  const Q = A * REMPLI * Math.PI * R / T;
  return AXE * Q / (W * profondeur(W)) / NOEUD;
}

// Coupe le chenal (disque « bloque ») et explore l'eau des deux côtés en même temps, à partir des cases a et b.
// On s'arrête dès qu'un côté est fermé (le bassin) : inutile de parcourir toute la mer de l'autre côté.
// Renvoie { relie } si l'eau fait le tour, { ouvert } si les deux côtés touchent le bord, sinon { bassin, aire }.
function coupe(G, a, b, bloque) {
  const { n, N, terre, cs } = G, lab = new Uint8Array(N), piles = [[a], [b]], aire = [1, 1], bord = [false, false];
  lab[a] = 1; lab[b] = 2;
  for (;;) {
    for (const k of [0, 1]) {
      const i = piles[k].pop(); if (i === undefined) continue;
      const X = i % n, Y = (i / n) | 0;
      if (X === 0 || Y === 0 || X === n - 1 || Y === n - 1) bord[k] = true;
      for (const j of [X > 0 ? i - 1 : -1, X < n - 1 ? i + 1 : -1, i - n, i + n]) {
        if (j < 0 || j >= N || terre[j] || bloque(j)) continue;
        if (lab[j] === 2 - k) return { relie: true };
        if (lab[j]) continue;
        lab[j] = k + 1; aire[k]++; piles[k].push(j);
      }
    }
    if (bord[0] && bord[1]) return { ouvert: true };
    for (const k of [0, 1]) if (!piles[k].length && !bord[k]) return { bassin: k, aire: aire[k] * cs * cs };
    if (!piles[0].length && !piles[1].length) return { ouvert: true };
  }
}
const disque = (G, c, r) => { const { n } = G, cX = c % n, cY = (c / n) | 0, rc = (r / G.cs) ** 2; return j => (j % n - cX) ** 2 + (((j / n) | 0) - cY) ** 2 <= rc; };
// Case d'eau la plus proche d'un point (dans un rayon de quelques cases)
function eauProche(G, p, rayon = 3) {
  const i = G.idx(p); if (i < 0) return -1;
  if (!G.terre[i]) return i;
  const { n } = G, X = i % n, Y = (i / n) | 0;
  let best = -1, bd = 1e9;
  for (let dy = -rayon; dy <= rayon; dy++) for (let dx = -rayon; dx <= rayon; dx++) {
    const x = X + dx, y = Y + dy; if (x < 0 || y < 0 || x >= n || y >= n) continue;
    const j = y * n + x; if (!G.terre[j] && dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = j; }
  }
  return best;
}

// Largeur au plus étroit du goulet, mesurée finement (cases de 5 m) : on cherche, entre un point de chaque côté,
// le chemin qui reste le plus loin possible des berges ; sa distance minimale aux berges donne la demi-largeur.
function largeur(zone, c, a, b, d) {
  const R = Math.max(1000, 2.5 * d);
  const L = grilleTuiles(zone, c, R + 100, 6);
  if (!L) return null;
  // de chaque côté : sur le cercle de rayon R, dans la direction du côté (± 60°), le point le plus au milieu du chenal
  const milieu = q => { const c0 = cap(c, q); let best = -1; for (let t = -60; t <= 60; t += 2) { const j = L.idx(decale(c, c0 + t, R)); if (j >= 0 && !L.terre[j] && (best < 0 || L.dist[j] > L.dist[best])) best = j; } return best; };
  const ia = milieu(a), ib = milieu(b);
  if (ia < 0 || ib < 0) return null;
  const { n, N, dist, terre, cs } = L, i0 = L.idx(c), X0 = i0 % n, Y0 = (i0 / n) | 0, r2 = ((R + 50) / cs) ** 2;
  const dedans = j => (j % n - X0) ** 2 + (((j / n) | 0) - Y0) ** 2 <= r2;
  const meil = new Float32Array(N).fill(-1), ou = new Int32Array(N), tas = [[dist[ia], ia]]; meil[ia] = dist[ia]; ou[ia] = ia;
  const monte = () => { let k = tas.length - 1; while (k) { const p = (k - 1) >> 1; if (tas[p][0] >= tas[k][0]) break; [tas[p], tas[k]] = [tas[k], tas[p]]; k = p; } };
  const sort = () => { const top = tas[0], fin = tas.pop(); if (tas.length) { tas[0] = fin; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < tas.length && tas[l][0] > tas[m][0]) m = l; if (r < tas.length && tas[r][0] > tas[m][0]) m = r; if (m === k) break; [tas[m], tas[k]] = [tas[k], tas[m]]; k = m; } } return top; };
  while (tas.length) {
    const [v, i] = sort(); if (v < meil[i]) continue;
    if (i === ib) return { W: 2 * v + cs, p: L.ll(ou[i]) };   // largeur et endroit le plus étroit
    const X = i % n;
    for (const j of [X > 0 ? i - 1 : -1, X < n - 1 ? i + 1 : -1, i - n, i + n]) {
      if (j < 0 || j >= N || terre[j] || !dedans(j)) continue;
      const w = Math.min(v, dist[j]); if (w > meil[j]) { meil[j] = w; ou[j] = dist[j] < v ? j : ou[i]; tas.push([w, j]); monte(); }
    }
  }
  return null;
}

// Goulets du carré de calcul G. R = marnage de grande marée (m). Renvoie [{p, flot, vmax, nom, auto, A, W}]
export async function goulets(G, zone, centre, R, suivi = () => {}) {
  if (!G || !R) return [];
  const { n, N, cs, terre, dist } = G, cand = [];
  // 1. Cases au milieu d'un chenal étroit (moins de 1,2 km de large), avec de la terre des deux côtés
  for (let i = 0; i < N; i++) {
    if (terre[i]) continue;
    const d = dist[i], X = i % n, Y = (i / n) | 0;
    if (d > 600 || d < cs * 0.4) continue;
    const Rc = Math.max((d > 200 ? 2.5 : 4) * (d + cs), 300), rc = Rc / cs;
    if (X < rc || Y < rc || X >= n - rc || Y >= n - rc) continue;
    let crete = false;
    for (const a of [1, n, n + 1, n - 1]) if (d >= dist[i - a] && d >= dist[i + a]) { crete = true; break; }
    if (!crete) continue;
    // Autour, sur un cercle : au moins deux étendues d'eau séparées par la terre
    const S = 36, eau = [];
    for (let k = 0; k < S; k++) { const t = 2 * Math.PI * k / S; eau.push(!terre[Math.round(Y + rc * Math.sin(t)) * n + Math.round(X + rc * Math.cos(t))]); }
    const arcs = []; let k0 = eau.findIndex(e => !e); if (k0 < 0) continue;
    for (let k = 0, deb = -1; k <= S; k++) {
      const e = eau[(k0 + k) % S];
      if (e && deb < 0) deb = k; if ((!e || k === S) && deb >= 0) { arcs.push([deb, k - 1]); deb = -1; }
    }
    if (arcs.length < 2) continue;
    arcs.sort((u, v) => (v[1] - v[0]) - (u[1] - u[0]));
    const mil = a => { const t = 2 * Math.PI * ((k0 + (a[0] + a[1]) / 2) % S) / S; return Math.round(Y + rc * Math.sin(t)) * n + Math.round(X + rc * Math.cos(t)); };
    cand.push({ i, d, cotes: [mil(arcs[0]), mil(arcs[1])] });
  }
  cand.sort((a, b) => a.d - b.d);
  // 2. Vrai goulet : le couper sépare l'eau en deux. Le côté fermé est le bassin qui se remplit par lui.
  const pris = [], ouverts = [], bloque = p => pris.some(q => distKm(q.p, p) < 0.4) || ouverts.some(q => distKm(q.p, p) < 0.3 + q.d / 250);
  // Essais répartis par classe de largeur : les nombreux petits chenaux ne doivent pas cacher les grands
  const classe = c => Math.min(4, Math.floor(Math.log2(c.d / cs * 2 + 1))), essais = [0, 0, 0, 0, 0];
  for (const c of cand) {
    if (pris.length >= 40) break;
    const k = classe(c); if (essais[k] >= 400) continue;
    const p = G.ll(c.i); if (bloque(p)) continue;
    essais[k]++;
    const r = coupe(G, c.cotes[0], c.cotes[1], disque(G, c.i, c.d + 1.5 * cs));
    if (r.relie) continue;
    const g = { p, d: c.d, cotes: [G.ll(c.cotes[0]), G.ll(c.cotes[1])] };
    if (r.ouvert) { ouverts.push(g); continue; }
    // Trop petit pour un courant notable (estimation grossière de la largeur) : on n'en tient pas compte
    if (vitesseGoulet(r.aire, 2 * c.d + cs, R) < 1) continue;
    Object.assign(g, { aire: r.aire, bassin: g.cotes[r.bassin], mer: g.cotes[1 - r.bassin] }); pris.push(g);
  }
  // 3. Bassin trop grand pour le carré : on regarde plus large, sur une carte moins détaillée
  if (ouverts.length) {
    suivi('Courants : taille des bassins…');
    try {
      const zc = await zoneMer(centre, 25000, () => {}, 11), C = grilleTuiles(zc, centre, 25000, 30);
      for (const g of ouverts.sort((a, b) => b.d - a.d).slice(0, 150)) {
        const c = C && C.idx(g.p); if (!C || c < 0) continue;
        // Sur la carte large, le goulet est dessiné plus grossièrement : on coupe plus large,
        // et on part du milieu du chenal, de part et d'autre, juste au-delà de la coupe
        const rCut = Math.max(2.5 * g.d + C.cs, 2 * C.cs), rr = rCut + 2 * C.cs;
        const milieu = q => { const c0 = cap(g.p, q); let best = -1; for (let t = -70; t <= 70; t += 5) for (const r of [rr, rr + C.cs, rr + 2 * C.cs]) { const j = C.idx(decale(g.p, c0 + t, r)); if (j >= 0 && !C.terre[j] && (best < 0 || C.dist[j] > C.dist[best])) best = j; } return best; };
        const ia = milieu(g.cotes[0]), ib = milieu(g.cotes[1]);
        if (ia < 0 || ib < 0 || ia === ib) continue;
        const r = coupe(C, ia, ib, disque(C, c, rCut));
        if (r.relie || r.ouvert) continue;     // l'eau fait le tour, ou détroit entre deux mers : pas un bassin
        Object.assign(g, { aire: r.aire, bassin: g.cotes[r.bassin], mer: g.cotes[1 - r.bassin] }); pris.push(g);
      }
    } catch { /* sans la carte large, on ignore ces goulets */ }
  }
  // 4. Courant maximal
  // Plusieurs coupes pour le même bassin (même surface, proches) : on garde la plus étroite
  for (const g of pris) { const m = largeur(zone, g.p, g.mer, g.bassin, g.d + cs); g.W = m?.W ?? 2 * g.d + cs; if (m) g.p = m.p; }
  const garde = pris.filter(g => !pris.some(h => h !== g && Math.abs(h.aire - g.aire) < 0.04 * g.aire && distKm(h.p, g.p) < 2 && (h.W < g.W || (h.W === g.W && (h.d < g.d || (h.d === g.d && h.aire > g.aire))))));
  const out = [];
  for (const g of garde) {
    const A = g.aire, { mer, bassin, W } = g;
    const vmax = vitesseGoulet(A, W, R);
    if (vmax < 1.5) continue;
    const lieu = (zone.lieux || []).filter(l => distKm(l.p, g.p) < 3).sort((u, v) => distKm(u.p, g.p) - distKm(v.p, g.p))[0];
    out.push({ p: g.p.map(x => +x.toFixed(5)), flot: Math.round(cap(mer, bassin)), vmax: Math.min(12, Math.round(vmax * 2) / 2),
      nom: lieu ? `Goulet près de ${lieu.nom}` : 'Goulet', auto: true, A: Math.round(A / 1e4) / 100, W: Math.round(W) });
  }
  // Deux résultats au même endroit : on garde le plus fort
  out.sort((a, b) => b.vmax - a.vmax);
  return out.filter((g, i) => !out.slice(0, i).some(h => distKm(h.p, g.p) < 0.4)).slice(0, 8);
}
