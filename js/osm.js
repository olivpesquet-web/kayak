// Données OpenStreetMap (trait de côte, mises à l'eau, parkings) et temps de trajet en voiture
import { distKm } from './util.js';

const SERVEURS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter'
];
export async function overpass(q) {
  let err;
  for (const u of SERVEURS) {
    try {
      const r = await fetch(u, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (!r.ok) throw new Error(`serveur ${r.status}`);
      return await r.json();
    } catch (e) { err = e; }
  }
  throw new Error(`OpenStreetMap ne répond pas (${err?.message || 'réseau'})`);
}

// Trait de côte autour d'un point (rayon en km) et noms des îles
export async function cote(c, rKm) {
  const R = Math.round(rKm * 1000);
  const j = await overpass(`[out:json][timeout:60];(way["natural"="coastline"](around:${R},${c[0]},${c[1]});)->.w;.w out geom;` +
    `nwr["place"~"^(island|islet)$"]["name"](around:${R},${c[0]},${c[1]});out center tags;` +
    `nwr["natural"="beach"](around:${R},${c[0]},${c[1]});out center tags;`);
  const ways = [], iles = [], plages = [];
  for (const e of j.elements) {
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
export async function candidats(home, rKm) {
  const R = Math.round(rKm * 1000), a = `(around:${R},${home[0]},${home[1]})`;
  const j = await overpass(`[out:json][timeout:120];(nwr["leisure"="slipway"]${a};nwr["canoe"="put_in"]${a};nwr["natural"="beach"]["name"]${a};)->.c;` +
    `.c out center tags;nwr["amenity"="parking"](around.c:800);out center;`);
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
    `nwr(around.p:250)["natural"="water"];out count;);`);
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

// Temps de trajet en voiture depuis la maison (minutes). Estimation si le service ne répond pas.
export async function tempsVoiture(home, pts) {
  const estime = p => { const d = distKm(home, p) * 1.3; return d / (d < 15 ? 45 : 65) * 60; };
  try {
    const all = [home, ...pts].map(p => `${p[1].toFixed(5)},${p[0].toFixed(5)}`).join(';');
    const r = await fetch(`https://router.project-osrm.org/table/v1/driving/${all}?sources=0&annotations=duration`);
    const j = await r.json();
    if (j.code !== 'Ok') throw new Error();
    return j.durations[0].slice(1).map((s, i) => s == null ? estime(pts[i]) : s / 60);
  } catch { return pts.map(estime); }
}
