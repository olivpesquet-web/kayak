// Analyse d'un tracé : pour chaque morceau, l'heure de passage et les conditions rencontrées
import { distKm, cap, diff, soleil, decale, RAD, longueurKm } from './util.js?v=19';
import { passageSur, courantPassage } from './courant.js?v=19';

// Conditions à une heure donnée (index dans la journée), pour un cap donné
export function conditions(met, mar, h, capH, lim, lieu, G) {
  const r = {
    v: met.v[h], dir: met.dir[h], raf: met.raf[h], temp: met.temp[h], pluie: met.pluie[h], nuage: met.nuage[h], src: met.src[h],
    vag: mar?.vag?.[h] ?? null, cv: mar?.cv?.[h] ?? null, cd: mar?.cd?.[h] ?? null, niv: mar?.niv?.[h] ?? null,
    sol: soleil(met.t0 + h * 36e5 + 18e5, lieu[0], lieu[1])
  };
  // Abri : si la terre est juste au vent (300 m), la mer reste plate près du bord
  r.abri = !!(G && r.dir != null && G.estTerre(decale(lieu, r.dir, 300)));
  const fv = r.abri ? 0.7 : 1;
  r.ratio = Math.max(r.v != null ? (r.v * fv) / lim.vent : 0, r.raf != null ? r.raf / lim.raf : 0, r.vag != null && !r.abri ? r.vag / lim.vag : 0);
  if (capH != null) {
    r.vent = r.dir == null ? null : diff(capH, r.dir) <= 60 ? 'face' : diff(capH, r.dir + 180) <= 60 ? 'dos' : 'travers';
    r.cour = r.cv == null || r.cv < 0.5 ? null : diff(capH, r.cd) <= 60 ? 'porteur' : diff(capH, r.cd + 180) <= 60 ? 'contre' : null;
    // Soleil gênant : bas (< 50°), devant (± 45°) et ciel peu couvert. La gêne diminue avec les nuages.
    const gene = r.sol.alt > 0 && r.sol.alt < 50 && diff(capH, r.sol.az) <= 45 ? 1 - (r.nuage ?? 0) / 100 : 0;
    r.solGene = gene; r.solFace = gene >= 0.4;
  }
  return r;
}

// Vitesse sur le fond (km/h) selon le vent et le courant. Modèle simplifié, calé sur les repères publiés :
// - vent de face de 15 nœuds : environ 1 nœud perdu en kayak rigide, environ le double en gonflable ou paddle
//   (prise au vent plus forte) ; au-delà de 20 nœuds on n'avance presque plus ;
// - vent arrière : petit gain, plafonné à 1 km/h ; vent de travers : léger ralentissement (cap à tenir) ;
// - courant : s'ajoute ou se retranche directement (composante dans l'axe de la route).
// Scénarios : « rapide » (en forme, moins sensible au vent) et « lent » (prudent, avec une part des rafales).
const SC = { rapide: { k: 0.75, db: 0.4, raf: 0 }, moyen: { k: 1, db: 0, raf: 0 }, lent: { k: 1.25, db: -0.3, raf: 0.3 } };
export function vitesse(base, r, capH, sc = 'moyen') {
  const o = SC[sc], C = 0.009 * o.k; // km/h perdus par nœud² de vent de face
  let s = base + o.db;
  if (r.v != null && r.dir != null) {
    const v = r.v + o.raf * Math.max(0, (r.raf ?? r.v) - r.v) * (r.abri ? 0.5 : 1);
    const ang = diff(capH, r.dir + 180) * RAD, axial = v * Math.cos(ang), trav = v * Math.sin(ang);
    if (axial < 0) s -= C * axial * axial * (r.abri ? 0.6 : 1); else s += Math.min(1, 0.4 * C * axial * axial);
    s -= 0.2 * C * trav * trav;
  }
  s = Math.max(0.8, s);
  if (r.cv != null && r.cd != null) s += r.cv * Math.cos(diff(capH, r.cd) * RAD);
  return Math.max(0.5, s);
}

// Pause pendant la navigation : h heures, au kilomètre km (null : à mi-parcours). Réglée par l'écran principal.
export const PAUSE = { h: 0, km: null };

// Évalue tout le tracé pour un départ à l'heure hDep (nombre d'heures décimal depuis minuit)
export function evalue(pts, hDep, met, mar, lim, G, sc = 'moyen') {
  const morceaux = []; let t = hDep, km = 0, p = 0, max = 0;
  const tot = { km: 0, dos: 0, face: 0, travers: 0, abri: 0, sol: 0, contre: 0, porteur: 0, faceAbri: 0 };
  const kmPause = PAUSE.h > 0 ? PAUSE.km ?? longueurKm(pts) / 2 : null; let pause = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const L = distKm(pts[i], pts[i + 1]); if (L < 0.005) continue;
    const mid = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2], c = cap(pts[i], pts[i + 1]);
    const tMid = t + L / lim.vit / 2, h = Math.floor(tMid);
    if (h >= met.v.length || met.v[h] == null) return null;
    const r = conditions(met, mar, h, c, lim, mid, G);
    let vit = vitesse(lim.vit, r, c, sc), dt = L / vit;
    // Passage à fort courant : sur ~700 m autour, le courant local remplace celui du modèle
    const ps = passageSur(pts[i], pts[i + 1]), cp = ps && courantPassage(ps, tMid);
    if (cp) {
      Object.assign(r, { cv: cp.cv, cd: cp.cd, passage: ps.nom, flot: cp.flot });
      r.cour = cp.cv < 0.5 ? null : diff(c, cp.cd) <= 60 ? 'porteur' : diff(c, cp.cd + 180) <= 60 ? 'contre' : null;
      const axial = cp.cv * Math.cos(diff(c, cp.cd) * RAD), Lp = Math.min(L, 0.7);
      const vp = vitesse(lim.vit, r, c, sc);
      dt = (L - Lp) / vit + Lp / vp; vit = L / dt;
      r.axial = axial;
      // Courant contraire plus fort que toi : infranchissable ; proche de ta vitesse : très difficile
      if (-axial > 0.8 * lim.vit) { r.infranchissable = true; r.ratio = Math.max(r.ratio, 1.5); }
      else if (-axial > 0.5 * lim.vit) r.ratio = Math.max(r.ratio, 0.9);
    }
    if (t + dt > met.v.length) return null;
    morceaux.push({ a: pts[i], b: pts[i + 1], km: L, cap: c, t, dt, vit, debutKm: km, ...r });
    tot.km += L; tot[r.vent || 'travers'] += L; if (r.abri) tot.abri += L; if (r.solFace) tot.sol += L;
    if (r.cour) tot[r.cour] += L; if (r.vent === 'face' && r.abri) tot.faceAbri += L;
    max = Math.max(max, r.ratio);
    if (r.passage && r.axial < 0) p += Math.min(L, 0.7) * (-r.axial / lim.vit) * 4;
    p += L * (r.ratio ** 2 * 3 + (r.vent === 'face' ? (r.v || 0) / (r.abri ? 16 : 8) : 0) - (r.vent === 'dos' ? 0.3 : 0) +
      (r.cour === 'contre' ? 1.2 : 0) - (r.cour === 'porteur' ? 0.4 : 0) + r.solGene * 0.6 + (r.pluie > 0.5 ? 0.5 : 0));
    t += dt; km += L;
    // la pause se fait à la fin du morceau où l'on atteint son kilomètre
    if (kmPause != null && !pause && km >= kmPause - 0.01) { pause = { t, km, h: PAUSE.h }; t += PAUSE.h; }
  }
  if (!morceaux.length) return null;
  return { morceaux, km, hDep, hFin: t, pause, pauseH: pause ? pause.h : 0, p: p / Math.max(1, km) + (max > 1 ? 50 : 0), max, tot };
}

// Meilleure heure de départ et meilleur sens pour un tracé
export function meilleur(pts, met, mar, lim, G, sensLibre = true, hFixe = null) {
  const opts = [];
  const sens = sensLibre ? [pts, pts.slice().reverse()] : [pts];
  sens.forEach((s, k) => {
    for (let h = hFixe ?? 7; h <= (hFixe ?? 20); h += 0.5) {
      const e = evalue(s, h, met, mar, lim, G);
      if (!e || e.hFin > 21 || !deJour(met, s[0], h) || !deJour(met, s[0], e.hFin)) continue;
      // Retour moins d'une demi-heure avant le coucher du soleil : possible, mais sans marge en cas de retard
      const tard = soleil(met.t0 + (e.hFin + 0.5) * 36e5, s[0][0], s[0][1]).alt < -0.83 ? 0.4 : 0;
      opts.push({ ...e, p: e.p + tard, inverse: k === 1 });
    }
  });
  return opts.sort((x, y) => x.p - y.p);
}

// Il fait jour (soleil au-dessus de l'horizon, avec une petite marge pour l'aube et le crépuscule)
export const deJour = (met, p, h) => soleil(met.t0 + h * 36e5, p[0], p[1]).alt > -3;
export const niveau = x => x > 1 ? 'bad' : x > 0.8 ? 'warn' : 'ok';
export const NIV = { ok: 'Favorable', warn: 'À surveiller', bad: 'Déconseillé' };
export const COUL = { ok: '#1f9d63', warn: '#e08a00', bad: '#d33a2c' };
