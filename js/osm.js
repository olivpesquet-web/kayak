// Données OpenStreetMap (trait de côte, mises à l'eau, parkings) et temps de trajet en voiture
import { distKm } from './util.js?v=19';

const SERVEURS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
];
const pause = ms => new Promise(r => setTimeout(r, ms));
// Interroge OpenStreetMap. Si un serveur est saturé (504, 429…), on réessaie puis on passe au suivant.
export async function overpass(q, suivi = () => {}) {
  let err;
  for (const u of SERVEURS) {
    for (let essai = 0; essai < 2; essai++) {
      const ctl = new AbortController(), minuteur = setTimeout(() => ctl.abort(), 45000);
      try {
        const r = await fetch(u, { method: 'POST', body: 'data=' + encodeURIComponent(q), signal: ctl.signal,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
        if (!r.ok) throw new Error(`erreur ${r.status}`);
        const txt = await r.text();
        if (txt[0] !== '{') throw new Error('réponse illisible');
        return JSON.parse(txt);
      } catch (e) {
        err = e.name === 'AbortError' ? new Error('trop lent') : e;
        if (!/(429|502|503|504|trop lent)/.test(err.message)) break; // autre problème : serveur suivant
        suivi(`OpenStreetMap saturé, nouvel essai…`); await pause(2500);
      } finally { clearTimeout(minuteur); }
    }
  }
  throw new Error(`OpenStreetMap ne répond pas (${err?.message || 'réseau'})`);
}
const boite = (c, rKm) => { const dLat = rKm / 110.54, dLon = rKm / (111.32 * Math.cos(c[0] * Math.PI / 180)); return `${(c[0] - dLat).toFixed(4)},${(c[1] - dLon).toFixed(4)},${(c[0] + dLat).toFixed(4)},${(c[1] + dLon).toFixed(4)}`; };

// Trait de côte autour d'un point (rayon en km) et noms des îles
export async function cote(c, rKm, suivi) {
  const b = boite(c, rKm);
  // 1. Le trait de côte seul (indispensable), dans un rectangle : c'est la requête la plus rapide
  const j = await overpass(`[out:json][timeout:50];way["natural"="coastline"](${b});out geom;`, suivi);
  // 2. Noms des îles et plages (facultatif : si ça échoue, on s'en passe)
  let j2 = { elements: [] };
  try { j2 = await overpass(`[out:json][timeout:25];(nwr["place"~"^(island|islet)$"]["name"](${b});nwr["natural"="beach"](${b}););out center tags;`, suivi); } catch { /* facultatif */ }
  const ways = [], iles = [], plages = [];
  for (const e of [...j.elements, ...j2.elements]) {
    if (e.type === 'way' && e.geometry && e.tags?.natural === 'coastline') {
      ways.push({ id: e.id, pts: e.geometry.map(g => [g.lat, g.lon]), closed: e.nodes[0] === e.nodes[e.nodes.length - 1] });
    } else {
      const p = e.center ? [e.center.lat, e.center.lon] : [e.lat, e.lon];
      if (e.tags?.natural === 'beach') plages.push({ p, nom: e.tags.name || 'Plage' });
      else if (e.tags?.name) iles.push({ p, nom: e.tags.name });
    }
  }
  return { ways, iles, plages };
}

// Mises à l'eau possibles autour de la maison : cales, points canoë, plages
export async function candidats(home, rKm, suivi) {
  const R = Math.round(rKm * 1000), a = `(around:${R},${home[0]},${home[1]})`;
  const j = await overpass(`[out:json][timeout:120];(nwr["leisure"="slipway"]${a};nwr["canoe"="put_in"]${a};nwr["natural"="beach"]["name"]${a};)->.c;` +
    `.c out center tags;nwr["amenity"="parking"](around.c:800);out center;`, suivi);
  const pts = [], parkings = [];
  for (const e of j.elements) {
    const p = e.center ? [e.center.lat, e.center.lon] : [e.lat, e.lon];
    if (p[0] == null) continue;
    const t = e.tags || {};
    if (t.amenity === 'parking') { parkings.push(p); continue; }
    const type = t.leisure === 'slipway' ? 'cale' : t.canoe === 'put_in' ? 'canoe' : 'plage';
    pts.push({ ref: `${e.type}/${e.id}`, osmType: e.type, id: e.id, p, type, nom: t.name || (type === 'cale' ? 'Cale' : type === 'canoe' ? 'Mise à l\'eau canoë' : 'Plage') });
  }
  // Une seule proposition par endroit (rayon 400 m), on garde la mieux renseignée
  const rang = c => (c.type === 'cale' ? 2 : c.type === 'canoe' ? 1 : 0) + (/^(Cale|Plage|Mise)/.test(c.nom) ? 0 : 1);
  pts.sort((x, y) => rang(y) - rang(x));
  const gardes = [];
  for (const c of pts) if (!gardes.some(g => distKm(g.p, c.p) < 0.4)) gardes.push(c);
  // Marche depuis le parking le plus proche (à vol d'oiseau, +25 % pour le chemin réel)
  for (const c of gardes) {
    let m = Infinity; for (const q of parkings) { const d = distKm(c.p, q); if (d < m) m = d; }
    c.marche = m === Infinity ? null : Math.round(m * 1250);
  }
  const plages = pts.filter(c => c.type === 'plage');
  for (const c of gardes) c.plages = plages.filter(b => b !== c && distKm(b.p, c.p) < 3).length;
  return gardes;
}

// Mer, rivière ou lac ? On regarde ce qu'il y a autour de chaque point.
export async function natureEau(liste) {
  if (!liste.length) return;
  const ids = t => liste.filter(c => c.osmType === t).map(c => c.id).join(',');
  const sel = ['node', 'way', 'relation'].filter(t => ids(t)).map(t => `${t}(id:${ids(t)});`).join('');
  const j = await overpass(`[out:json][timeout:90];(${sel})->.c;foreach.c->.p(.p out ids;` +
    `way(around.p:400)["natural"="coastline"];out count;way(around.p:250)["waterway"~"^(river|canal)$"];out count;` +
    `nwr(around.p:250)["natural"="water"];out count;);`, () => {});
  let cur = null, k = 0;
  const par = new Map(liste.map(c => [`${c.osmType}/${c.id}`, c]));
  for (const e of j.elements) {
    if (e.type === 'count') {
      if (!cur) continue;
      const n = +(e.tags?.total || 0);
      if (k === 0) cur.mer = n > 0; else if (k === 1) cur.riviere = n > 0; else cur.lac = n > 0;
      k++;
    } else { cur = par.get(`${e.type}/${e.id}`); k = 0; }
  }
}

// ---------- Temps de trajet en voiture ----------
// Le calcul d'itinéraire (OSRM, sur les routes d'OpenStreetMap) donne un temps « idéal » : vitesse limite partout,
// aucun ralentissement. En vrai, avec les kayaks sur le toit, les bourgs, les petites routes de bord de mer et la place
// à trouver au parking, c'est plus long : on ajoute une marge, réglable (circulation fluide, normale ou chargée).
export const ROUTE = { marge: 1.2, fixe: 3 };
export const CIRCULATION = { fluide: { marge: 1.1, fixe: 2 }, normale: { marge: 1.2, fixe: 3 }, chargee: { marge: 1.45, fixe: 5 } };
const brut = new Map(); // « départ>arrivée » → { s (secondes idéales), km, estime } ou { injoignable: true }
const cleP = p => `${p[0].toFixed(4)},${p[1].toFixed(4)}`;
async function osrm(dep, pts) {
  const all = [dep, ...pts].map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(';');
  const url = `https://router.project-osrm.org/table/v1/driving/${all}?sources=0&annotations=duration,distance`;
  let err;
  for (let essai = 0; essai < 3; essai++) {
    try {
      const r = await fetch(url), j = await r.json();
      if (j.code === 'Ok') return j;
      err = new Error(j.message || j.code);
    } catch (e) { err = e; }
    await pause(1200 * (essai + 1)); // serveur public : on patiente un peu avant de réessayer
  }
  throw err;
}
// Trajets de dep vers chaque point : temps idéal (secondes) et distance par la route.
// Sans réponse du serveur : estimation prudente (détours des rias et des estuaires compris), signalée comme telle.
export async function trajets(dep, pts) {
  const cle = p => `${cleP(dep)}>${cleP(p)}`;
  const manque = pts.filter((p, i) => !brut.has(cle(p)) && pts.findIndex(q => cle(q) === cle(p)) === i);
  for (let k = 0; k < manque.length; k += 90) {
    const lot = manque.slice(k, k + 90);
    try {
      const j = await osrm(dep, lot);
      lot.forEach((p, i) => {
        const s = j.durations?.[0]?.[i + 1], m = j.distances?.[0]?.[i + 1], snap = j.destinations?.[i + 1]?.distance ?? 0;
        // pas de route (île sans pont…) ; un point à plus d'1,5 km de toute route n'est pas atteignable non plus.
        // Entre la route connue et le point : chemin ou parking, au pas (environ 18 km/h).
        brut.set(cle(p), s == null || snap > 1500 ? { injoignable: true } : { s: s + snap / 5, km: (m ?? 0) / 1000 + snap / 1000 });
      });
    } catch { /* on estimera ces points */ }
  }
  return pts.map(p => {
    const b = brut.get(cle(p));
    if (b) return b;
    const d = distKm(dep, p) * 1.5;
    return { s: d / 45 * 3600, km: d, estime: true };
  });
}
// Minutes réelles à prévoir pour un trajet (marge de circulation comprise)
export const minutesRoute = t => !t ? null : t.injoignable ? Infinity : t.s / 60 * ROUTE.marge + ROUTE.fixe;
// Arrondi à 5 minutes, vers le haut
export const cinq = m => m == null ? null : Math.max(5, Math.ceil(m / 5) * 5);
export async function tempsVoiture(dep, pts) { return (await trajets(dep, pts)).map(minutesRoute); }
