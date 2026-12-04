// Recherche de 3 options de sortie autour du camp de base.
// 1. On repère tous les bouts de côte à portée de voiture (carte peu détaillée, un point tous les 3 km).
// 2. Pré-tri rapide : météo du jour sur chaque point (vent, vagues, abri), potentiel de beauté, temps de route.
// 3. Zone par zone, dans l'ordre : mise à l'eau (plage ou bord de l'eau avec parking proche), itinéraires,
//    meilleure heure, beauté du parcours. On garde la meilleure option de chaque zone, zones éloignées entre elles.
import { distKm, cap, decale, longueurKm } from './util.js?v=19';
import { zoneMer, parkings } from './tuiles.js?v=19';
import { grilleTuiles, propositions, trajet, accroche } from './route.js?v=19';
import { vent, mer, marnageVives } from './meteo.js?v=19';
import { tempsVoiture, trajets, minutesRoute } from './osm.js?v=19';
import { goulets } from './goulets.js?v=19';
import { COURANT } from './courant.js?v=19';
import { evalue, meilleur, conditions, deJour } from './calcul.js?v=19';
import { COINS } from './beaux.js?v=19';

const RAYON = { 20: 18, 40: 38, 60: 60 };   // km à vol d'oiseau couverts selon le temps de route
const pause = () => new Promise(r => setTimeout(r, 20));
const morceaux = (l, k) => { const o = []; for (let i = 0; i < l.length; i += k) o.push(l.slice(i, i + k)); return o; };

// ---------- 1. Points de côte à portée ----------
async function pointsDeCote(home, rKm, suivi) {
  suivi('Repérage des côtes autour du camp de base…');
  const z = await zoneMer(home, rKm * 1050, () => {}, rKm > 30 ? 10 : 11);
  const G = grilleTuiles(z, home, rKm * 1000, 30);
  if (!G) return { G: null, pts: [] };
  const { n, terre, cs } = G, pas = 3000, blocs = new Map();
  for (let i = 0; i < G.N; i++) {
    if (terre[i]) continue;
    const X = i % n, Y = (i / n) | 0;
    if (!(terre[i - 1] || terre[i + 1] || terre[i - n] || terre[i + n])) continue; // case d'eau au bord
    const x = X * cs, y = Y * cs, cle = `${Math.floor(x / pas)},${Math.floor(y / pas)}`;
    const dc = Math.hypot(x % pas - pas / 2, y % pas - pas / 2);
    if (!blocs.has(cle) || dc < blocs.get(cle).dc) blocs.set(cle, { i, dc });
  }
  const pts = [...blocs.values()].map(b => ({ p: G.ll(b.i), i: b.i })).filter(o => distKm(home, o.p) <= rKm);
  return { G, pts };
}

// Ce que la carte peu détaillée dit d'un point : abri selon la direction du vent, découpage de la côte, îlots
function profilPoint(G, o) {
  const terreA = p => { const j = G.idx(p); return j < 0 ? null : G.terre[j] === 1; };
  const fetch = [];
  for (let k = 0; k < 16; k++) { let d = 0; for (; d < 8000; d += G.cs) if (terreA(decale(o.p, k * 22.5, d + G.cs))) break; fetch.push(d); }
  let trans = 0, eau = 0, tot = 0, prev = null;
  for (let k = 0; k <= 32; k++) { const t = terreA(decale(o.p, k * 11.25, 1500)); if (t == null) continue; if (k < 32) { tot++; if (!t) eau++; } if (prev != null && t !== prev) trans++; prev = t; }
  const ilots = (G.ilots || []).filter(il => distKm(il.c, o.p) < 3).length;
  const coin = COINS.find(c => distKm(c.p, o.p) < c.r);
  return { fetch, trans, frac: tot ? eau / tot : 1, ilots, coin };
}

// ---------- 2. Pré-tri ----------
function preScore(o, met, mar, lim, dur, hFixe) {
  let best = null;
  for (const h0 of hFixe != null ? [hFixe] : [8, 9, 10, 11, 12, 13, 14, 15, 16]) {
    if (hFixe == null && (!deJour(met, o.p, h0) || !deJour(met, o.p, h0 + dur))) continue;
    let max = 0;
    for (let h = Math.floor(h0); h <= Math.min(23, Math.ceil(h0 + dur)); h++) {
      const v = met.v[h], d = met.dir[h], raf = met.raf[h]; if (v == null) continue;
      const fe = d == null ? 9000 : o.fetch[Math.round(d / 22.5) % 16], abri = fe < 1500;
      const vag = mar?.vag?.[h];
      max = Math.max(max, v * (abri ? 0.7 : 1) / lim.vent, (raf ?? 0) / lim.raf, vag != null && !abri ? vag / lim.vag : 0);
    }
    if (!best || max < best) best = max;
  }
  return best ?? 9;
}
const potentiel = o => 0.4 * Math.min(3, o.ilots) + 0.15 * Math.min(8, o.trans) + (o.frac > 0.15 && o.frac < 0.6 ? 0.5 : 0) + (o.coin ? 1 : 0);

// ---------- Beauté d'un parcours ----------
const PHRASE = { estuaire: 'ria abritée', large: 'passage au large', ilots: 'îlots', plage: 'plages de sable',
  rochers: 'côte rocheuse', falaise: 'falaises', cote: 'côte basse' };
export function beaute(pts, G, z, ar, ile) {
  const aller = ar ? pts : pts, ech = [];
  // un point tous les 250 m
  for (let i = 0; i < aller.length - 1; i++) {
    const L = distKm(aller[i], aller[i + 1]), k = Math.max(1, Math.round(L / 0.25));
    for (let j = 0; j < k; j++) { const f = j / k; ech.push([aller[i][0] + (aller[i + 1][0] - aller[i][0]) * f, aller[i][1] + (aller[i + 1][1] - aller[i][1]) * f]); }
  }
  const terreA = p => { const j = G.idx(p); return j >= 0 && G.terre[j] === 1; };
  const seq = ech.map(s => {
    const i = G.idx(s), d = i >= 0 ? G.dist[i] : 0;
    if (d > 500) return 'large';
    if ((G.ilots || []).some(o => distKm(o.c, s) < 0.25 + Math.sqrt(o.aire / Math.PI) / 1000)) return 'ilots';
    let eau = 0, tot = 0; for (const r of [600, 1200]) for (let k = 0; k < 16; k++) { tot++; if (!terreA(decale(s, k * 22.5, r))) eau++; }
    if (eau / tot < 0.45) return 'estuaire';
    if ((z.plages || []).some(b => !b.crique && distKm(b.p, s) < 0.2)) return 'plage';
    let tr = 0, prev = null; for (let k = 0; k <= 24; k++) { const t = terreA(decale(s, k * 15, 250)); if (prev != null && t !== prev) tr++; prev = t; }
    return tr >= 6 || (z.plages || []).some(b => b.crique && distKm(b.p, s) < 0.2) ? 'rochers' : 'cote';
  });
  return resume(seq, ech, pts, z, ile);
}
function resume(seq, ech, pts, z, ile) {
  const nb = {}; seq.forEach(c => { nb[c] = (nb[c] || 0) + 1; });
  const part = c => (nb[c] || 0) / Math.max(1, seq.length);
  const presents = [...new Set(seq)].filter(c => part(c) >= (c === 'ilots' || c === 'falaise' ? 0.04 : 0.08));
  // alternances : changements d'ambiance (en ignorant les passages d'un seul point)
  const runs = []; for (const c of seq) { if (runs.length && runs[runs.length - 1].c === c) runs[runs.length - 1].n++; else runs.push({ c, n: 1 }); }
  const fermes = runs.filter(r => r.n >= 2); let alt = 0; for (let i = 1; i < fermes.length; i++) if (fermes[i].c !== fermes[i - 1].c) alt++;
  const distincts = presents.reduce((s, c) => s + (c === 'cote' ? 0.4 : 1), 0);
  const coin = COINS.find(c => pts.some(p => distKm(c.p, p) < c.r));
  const etoiles = Math.max(1, Math.min(5, Math.round(1 + 0.8 * Math.max(0, distincts - 0.4) + Math.min(1, alt / 5) + (coin ? 0.7 : 0) + (ile ? 0.3 : 0))));
  // les 3 ambiances les plus marquantes, dans l'ordre du parcours (la côte basse seulement s'il n'y a rien d'autre)
  const forts = presents.filter(c => c !== 'cote' || presents.length === 1).sort((a, b) => part(b) - part(a)).slice(0, 3);
  const mots = presents.filter(c => forts.includes(c)).map(c => c === 'ilots' && ile ? 'tour d\'îlot' : PHRASE[c]);
  const texte = mots.length ? (mots.length > 1 ? mots.slice(0, -1).join(', ') + ' puis ' + mots[mots.length - 1] : mots[0]) : 'côte basse';
  const proches = (z.plages || []).filter(b => pts.some(p => distKm(b.p, p) < 0.3));
  return { seq, ech, etoiles, texte: texte[0].toUpperCase() + texte.slice(1), coin: coin?.nom || null,
    plages: proches.filter(b => !b.crique).length, criques: proches.filter(b => b.crique).length };
}
// Falaises : altitude de la terre juste derrière le bord (Open-Meteo, données d'altitude gratuites)
async function ajouteFalaises(b, G, z, pts, ile) {
  const idx = [], q = [];
  b.seq.forEach((c, k) => {
    if (!(c === 'rochers' || c === 'cote') || q.length >= 90 || k % 2) return;
    const s = b.ech[k];
    for (let a = 0; a < 360; a += 30) { const t = decale(s, a, 150), j = G.idx(t); if (j >= 0 && G.terre[j]) { q.push(decale(s, a, 230)); idx.push(k); break; } }
  });
  if (!q.length) return b;
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${q.map(p => p[0].toFixed(4)).join(',')}&longitude=${q.map(p => p[1].toFixed(4)).join(',')}`);
    const j = await r.json(); if (!Array.isArray(j.elevation)) return b;
    const seq = b.seq.slice();
    j.elevation.forEach((h, n) => { if (h >= 25) { const k = idx[n]; seq[k] = 'falaise'; if (k + 1 < seq.length && (seq[k + 1] === 'rochers' || seq[k + 1] === 'cote')) seq[k + 1] = 'falaise'; } });
    return resume(seq, b.ech, pts, z, ile);
  } catch { return b; }
}

// ---------- 3. Une zone en détail ----------
async function detailZone(c, ctx, suivi, nomZone) {
  const { lim, mode, jour, hFixe } = ctx, ab = mode === 'ab';
  const dists = ctx.km ? [ctx.km] : [...new Set([lim.dmin, (lim.dmin + lim.dmax) / 2, lim.dmax].map(Math.round))];
  const demi = ab ? Math.min(9000, lim.dmax * 450 + 1500) : Math.min(9000, Math.max(...dists) * 400 + 1500);
  suivi(`${nomZone} : carte de la côte…`);
  const z = await zoneMer(c, demi * 1.05, () => {});
  await pause();
  const G = grilleTuiles(z, c, demi); if (!G) return null;
  // Mises à l'eau : plage (ou crique) avec un parking à moins de 1 km ; sinon parking au bord de l'eau
  suivi(`${nomZone} : mises à l'eau et parkings…`);
  const rayon = ab ? Math.min(demi, 6000) : 3500;
  const parks = await parkings(c, rayon);
  const marche = p => { let m = Infinity; for (const k of parks) m = Math.min(m, distKm(k, p) * 1000 * 1.25); return m; };
  let lances = (z.plages || []).filter(b => distKm(b.p, c) < rayon / 1000 && accroche(G, b.p, 400) >= 0)
    .map(b => ({ p: b.p, nom: b.nomme ? b.nom : (b.crique ? 'Crique' : 'Plage'), type: b.crique ? 'crique' : 'plage', marche: Math.round(marche(b.p) / 10) * 10 }));
  for (const k of parks) {
    if (distKm(k, c) > rayon / 1000) continue;
    const j = accroche(G, k, 300); if (j < 0) continue;
    const m = Math.max(30, (distKm(k, G.ll(j)) * 1000 - 50) * 1.25);
    if (m <= 300) lances.push({ p: k, nom: 'Bord de l\'eau', type: 'bord', marche: Math.round(m / 10) * 10 });
  }
  lances = lances.filter(l => l.marche <= 1000).sort((a, b) => (a.marche + (a.type === 'bord' ? 250 : 0) - (a.nom !== 'Plage' && a.type !== 'bord' ? 100 : 0)) - (b.marche + (b.type === 'bord' ? 250 : 0) - (b.nom !== 'Plage' && b.type !== 'bord' ? 100 : 0)));
  const choisies = [];
  for (const l of lances) { if (choisies.length >= 2) break; if (!choisies.some(x => distKm(x.p, l.p) < 1)) choisies.push(l); }
  if (!choisies.length) return null;
  // Météo et marée sur place
  suivi(`${nomZone} : météo et marée…`);
  const A0 = choisies[0].p;
  const met = (await vent([A0], jour))[0];
  let mar = null; try { mar = (await mer([A0], jour))[0]; } catch { mar = null; }
  COURANT.niv = mar?.niv || null; COURANT.vives = null;
  try { COURANT.vives = await marnageVives(A0); } catch { COURANT.vives = null; }
  let auto = [];
  if (COURANT.vives) { suivi(`${nomZone} : courants dans les goulets…`); await pause(); try { auto = await goulets(G, z, c, COURANT.vives); } catch { auto = []; } }
  COURANT.passages = ctx.passages(auto);
  // Itinéraires
  suivi(`${nomZone} : itinéraires…`); await pause();
  let routes = [];
  for (const l of choisies) {
    if (!ab) {
      const vus = new Set();
      for (const k of dists) for (const r of propositions(G, l.p, k, { plages: z.plages }, z.iles)) {
        const cle = r.nom + Math.round(longueurKm(r.pts)); if (vus.has(cle)) continue; vus.add(cle);
        routes.push({ ...r, lance: l });
      }
    } else {
      for (const m of lances) {
        const d = distKm(l.p, m.p); if (d < lim.dmin * 0.4 || d > lim.dmax) continue;
        const p = trajet(G, l.p, m.p); if (!p) continue;
        const km = longueurKm(p); if (km < lim.dmin * 0.8 || km > lim.dmax * 1.15) continue;
        routes.push({ nom: `Vers ${m.nom === 'Bord de l\'eau' ? 'l\'arrivée' : m.nom}`, pts: p, lance: l, arrivee: m });
        if (routes.filter(r => r.lance === l).length >= 4) break;
      }
    }
  }
  // Aller simple : la navette en voiture entre les deux bouts. Une traversée courte peut cacher un grand détour
  // par la route (entrée de golfe, ria sans pont) : au-delà d'une demi-heure environ de navette, on écarte.
  if (ab && routes.length) {
    suivi(`${nomZone} : navettes en voiture…`);
    for (const l of choisies) {
      const rs = routes.filter(r => r.lance === l); if (!rs.length) continue;
      const t = await trajets(l.p, rs.map(r => r.arrivee.p));
      rs.forEach((r, i) => { r.navette = t[i]; r.navMin = minutesRoute(t[i]); });
    }
    const maxNav = Math.max(20, ctx.minutes * 0.75);
    routes = routes.filter(r => !(r.navMin > maxNav));
  }
  if (!routes.length) return null;
  const mil = ctx.km || (lim.dmin + lim.dmax) / 2, bas = ctx.km ? ctx.km * 0.8 : lim.dmin, haut = ctx.km ? ctx.km * 1.2 : lim.dmax;
  let top = null;
  for (const r of routes) {
    const tout = r.ar ? [...r.pts, ...r.pts.slice(0, -1).reverse()] : r.pts;
    const b = meilleur(tout, met, mar, lim, G, true, hFixe)[0]; if (!b) continue;
    const km = longueurKm(tout), be = beaute(r.pts, G, z, r.ar, r.ile);
    const score = b.p + 0.03 * Math.abs(km - mil) + 0.3 * Math.max(0, bas - km, km - haut) - 0.15 * be.etoiles + r.lance.marche / 3000 + (r.navMin ? r.navMin / 100 : 0);
    if (!top || score < top.score) top = { r, b, tout, km, be, score };
  }
  if (!top) return null;
  // On affine la beauté de l'option retenue (falaises)
  top.be = await ajouteFalaises(top.be, G, z, top.r.pts, top.r.ile);
  const { r, b } = top;
  // Sens : en aller simple, l'appli peut proposer de partir de l'autre bout
  const inverse = !r.ar && b.inverse;
  // un tour d'île peut se faire dans l'autre sens : même mise à l'eau
  const lance = b.inverse && r.arrivee ? r.arrivee : r.lance, arrivee = b.inverse && r.arrivee ? r.lance : r.arrivee;
  const pts = inverse ? r.pts.slice().reverse() : r.pts, tout = inverse ? top.tout.slice().reverse() : top.tout;
  const eR = evalue(tout, b.hDep, met, mar, lim, G, 'rapide'), eL = evalue(tout, b.hDep, met, mar, lim, G, 'lent');
  // Aller simple : on nomme l'arrivée (plage nommée, sinon le lieu-dit le plus proche)
  let nom = r.nom;
  if (arrivee) {
    const lieu = (z.lieux || []).slice().sort((a, b) => distKm(a.p, arrivee.p) - distKm(b.p, arrivee.p))[0];
    nom = `Aller simple jusqu'à ${!['Plage', 'Crique', 'Bord de l\'eau'].includes(arrivee.nom) ? arrivee.nom : lieu ? lieu.nom : 'l\'arrivée'}`;
  }
  return { c, nomZone, nom, pts, tout, ar: !!r.ar, ile: !!r.ile, km: top.km, best: b, eR, eL, beaute: top.be, lance, arrivee,
    G, z, met, mar, courant: { niv: COURANT.niv, vives: COURANT.vives, auto }, score: top.score, navette: r.navette || null };
}

// Nom de la zone : le lieu habité le plus proche
async function nomDe(c) {
  try { const z = await zoneMer(c, 1500, () => {}, 13); const l = (z.lieux || []).sort((a, b) => distKm(a.p, c) - distKm(b.p, c))[0]; return l?.nom || null; } catch { return null; }
}

// ---------- Le chercheur : donne les options 3 par 3 ----------
export function chercheur(ctx, suivi) {
  let zones = null, k = 0; const retenues = [], ratees = [];
  async function prepare() {
    const rKm = RAYON[ctx.minutes] || 38;
    const { G, pts } = await pointsDeCote(ctx.home, rKm, suivi);
    if (!G || !pts.length) { zones = []; return; }
    suivi('Temps de route…');
    let cands = pts.map(o => ({ ...o, ...profilPoint(G, o) }));
    const tps = [];
    for (const lot of morceaux(cands, 90)) tps.push(...await tempsVoiture(ctx.home, lot.map(o => o.p)));
    cands.forEach((o, i) => { o.min = tps[i]; });
    cands = cands.filter(o => o.min <= ctx.minutes + 3);
    // On ne garde que les 60 plus prometteurs pour la météo (le potentiel de beauté départage)
    cands.sort((a, b) => potentiel(b) - potentiel(a)); cands = cands.slice(0, 60);
    suivi('Météo du jour sur chaque bout de côte…');
    const dur = (ctx.km || (ctx.lim.dmin + ctx.lim.dmax) / 2) / ctx.lim.vit;
    for (const lot of morceaux(cands, 30)) {
      const mets = await vent(lot.map(o => o.p), ctx.jour);
      let mars = []; try { mars = await mer(lot.map(o => o.p), ctx.jour); } catch { mars = []; }
      lot.forEach((o, i) => { o.ratio = preScore(o, mets[i], mars[i], ctx.lim, dur, ctx.hFixe); });
    }
    cands.forEach(o => { o.pre = 3 * Math.max(0, o.ratio - 0.6) + (o.ratio > 1 ? 5 : 0) - 0.5 * potentiel(o) + 0.01 * o.min; });
    zones = cands.sort((a, b) => a.pre - b.pre);
  }
  return {
    // Cherche n nouvelles options ; appelle surOption à chaque option trouvée
    async suivantes(n, surOption) {
      if (!zones) await prepare();
      let trouvees = 0;
      while (trouvees < n && k < zones.length) {
        const o = zones[k++];
        if (retenues.some(r => distKm(r.c, o.p) < 7) || ratees.some(p => distKm(p, o.p) < 2.5)) continue;
        const nom = await nomDe(o.p) || 'Zone';
        let opt = null;
        try { opt = await detailZone(o.p, ctx, suivi, nom); } catch (e) { console.warn('zone', nom, e); }
        if (!opt) { ratees.push(o.p); continue; }
        // Temps de route jusqu'à la vraie mise à l'eau (et entre les deux bouts pour la navette d'un aller simple)
        suivi(`${nom} : temps de route…`);
        const [route] = await trajets(ctx.home, [opt.lance.p]);
        const voiture = minutesRoute(route);
        if (route.injoignable || voiture > ctx.minutes * 1.25 + 5) { ratees.push(o.p); continue; }
        const navette = !opt.arrivee ? null : opt.navette && !opt.navette.estime ? opt.navette : (await trajets(opt.lance.p, [opt.arrivee.p]))[0];
        Object.assign(opt, { route, navette, voiture, num: retenues.length + 1 });
        retenues.push(opt); trouvees++;
        surOption(opt);
      }
      return trouvees;
    },
    get restantes() { return zones ? zones.length - k : null; },
    // Points de côte étudiés (pour la carte météo de la zone)
    get points() { return (zones || []).map(z => z.p); }
  };
}

// Conditions résumées d'une option, pour le tableau
export function resumeOption(o, lim) {
  const e = o.best, M = e.morceaux, T = e.tot, pc = x => Math.round(100 * x / Math.max(0.01, T.km));
  const vs = M.map(m => m.v ?? 0), rs = M.map(m => m.raf ?? 0), vg = M.map(m => m.vag).filter(x => x != null);
  const passages = []; M.forEach((m, i) => { if (m.passage && M[i - 1]?.passage !== m.passage) passages.push(m); });
  const nu = M.map(m => m.nuage).filter(x => x != null);
  return {
    vmax: Math.max(...vs), raf: Math.max(...rs), dos: pc(T.dos), face: pc(T.face), abri: pc(T.abri), vag: vg.length ? Math.max(...vg) : null,
    contre: pc(T.contre), porteur: pc(T.porteur), sol: pc(T.sol), nuages: nu.length ? nu.reduce((a, b) => a + b, 0) / nu.length : null,
    passages, infr: passages.some(m => m.infranchissable), dMin: o.eR ? o.eR.hFin - e.hDep - o.eR.pauseH : null, dMax: o.eL ? o.eL.hFin - e.hDep - o.eL.pauseH : null,
    // Courant rencontré : le pire courant contraire et le meilleur courant porteur (modèle et goulets)
    pireContre: Math.max(0, ...M.map(m => m.cv != null && m.cd != null ? -m.cv * Math.cos((m.cap - m.cd) * Math.PI / 180) : 0)) / 1.852,
    ventRatio: Math.max(...vs) / lim.vent
  };
}
export { conditions };
