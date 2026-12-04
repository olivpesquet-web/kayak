// Contour de la mer, îles, plages et rochers lus dans les tuiles vectorielles OpenFreeMap
// (données OpenStreetMap déjà découpées, servies vite et sans file d'attente).
import { VectorTile, Pbf } from './vendor/vt.js?v=18';

const Z = 13; // une tuile ≈ 3 km de côté en France : bon compromis entre précision et poids
let gabarit = null;
const cache = new Map();

async function modele() {
  if (!gabarit) {
    const r = await fetch('https://tiles.openfreemap.org/planet');
    if (!r.ok) throw new Error(`tuiles indisponibles (${r.status})`);
    gabarit = (await r.json()).tiles[0];
  }
  return gabarit;
}
const versTuile = (lat, lon, z) => {
  const n = 2 ** z;
  return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(lat * Math.PI / 180) + 1 / Math.cos(lat * Math.PI / 180)) / Math.PI) / 2 * n)];
};
async function tuile(z, x, y) {
  const cle = `${z}/${x}/${y}`;
  if (!cache.has(cle)) {
    cache.set(cle, (async () => {
      const url = (await modele()).replace('{z}', z).replace('{x}', x).replace('{y}', y);
      const r = await fetch(url);
      if (!r.ok) throw new Error(`tuile ${r.status}`);
      return new VectorTile(new Pbf(new Uint8Array(await r.arrayBuffer())));
    })().catch(e => { cache.delete(cle); throw e; }));
  }
  return cache.get(cle);
}

// Tout ce qu'il faut pour calculer un itinéraire dans un carré de côté 2 × demiM autour du centre
export async function zoneMer(centre, demiM, suivi = () => {}, z = Z) {
  const dLat = demiM / 110540, dLon = demiM / (111320 * Math.cos(centre[0] * Math.PI / 180));
  const [x0, y1] = versTuile(centre[0] - dLat, centre[1] - dLon, z), [x1, y0] = versTuile(centre[0] + dLat, centre[1] + dLon, z);
  const liste = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) liste.push([x, y]);
  const mer = [], rochers = [], plages = [], iles = [], lieux = [];
  let faites = 0;
  const n = 2 ** z;
  const ll = (x, y, px, py, E) => {
    const wx = (x + px / E) / n, wy = (y + py / E) / n;
    return [Math.atan(Math.sinh(Math.PI * (1 - 2 * wy))) * 180 / Math.PI, wx * 360 - 180];
  };
  // 6 tuiles à la fois pour ne pas saturer le téléphone
  for (let k = 0; k < liste.length; k += 6) {
    await Promise.all(liste.slice(k, k + 6).map(async ([x, y]) => {
      const t = await tuile(z, x, y);
      const W = t.layers.water;
      for (let i = 0; i < (W?.length || 0); i++) {
        const f = W.feature(i);
        if (f.type === 3 && f.properties.class === 'ocean') mer.push(f.loadGeometry().map(r => r.map(p => ll(x, y, p.x, p.y, W.extent))));
      }
      const C = t.layers.landcover;
      for (let i = 0; i < (C?.length || 0); i++) {
        const f = C.feature(i); if (f.type !== 3) continue;
        const pr = f.properties;
        if (pr.class === 'rock') rochers.push(f.loadGeometry().map(r => r.map(p => ll(x, y, p.x, p.y, C.extent))));
        else if (pr.subclass === 'beach') {
          const r = f.loadGeometry()[0]; if (!r?.length) continue;
          const c = r.reduce((s, p) => [s[0] + p.x / r.length, s[1] + p.y / r.length], [0, 0]);
          // surface en m² (pour distinguer une petite crique d'une grande plage)
          let a = 0; for (let k = 0; k < r.length; k++) { const p = r[k], q = r[(k + 1) % r.length]; a += p.x * q.y - q.x * p.y; }
          const cote = 40075016 * Math.cos(ll(x, y, c[0], c[1], C.extent)[0] * Math.PI / 180) / n / C.extent;
          const aire = Math.abs(a) / 2 * cote * cote, nom = pr.name || null;
          plages.push({ p: ll(x, y, c[0], c[1], C.extent), nom: nom || 'Plage', nomme: !!nom, aire,
            crique: aire < 4000 || /\b(anse|crique|porz|pors|cala|calanque|calanca|cove)\b/i.test(nom || '') });
        }
      }
      const P = t.layers.place;
      for (let i = 0; i < (P?.length || 0); i++) {
        const f = P.feature(i), pr = f.properties;
        if (!pr.name || f.type !== 1) continue;
        const g = f.loadGeometry()[0][0], q = ll(x, y, g.x, g.y, P.extent);
        if (/^(island|islet)$/.test(pr.class)) iles.push({ p: q, nom: pr.name });
        else if (/^(city|town|village|hamlet|suburb|quarter|neighbourhood|isolated_dwelling|locality)$/.test(pr.class)) lieux.push({ p: q, nom: pr.name });
      }
      suivi(`Contour de la mer : ${++faites}/${liste.length} tuiles`);
    }));
  }
  return { mer, rochers, plages, iles, lieux };
}

// Parkings (tuiles z14, couche « poi ») dans un carré de côté 2 × demiM autour du centre
export async function parkings(centre, demiM) {
  const z = 14, n = 2 ** z, dLat = demiM / 110540, dLon = demiM / (111320 * Math.cos(centre[0] * Math.PI / 180));
  const [x0, y1] = versTuile(centre[0] - dLat, centre[1] - dLon, z), [x1, y0] = versTuile(centre[0] + dLat, centre[1] + dLon, z);
  const out = [], liste = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) liste.push([x, y]);
  for (let k = 0; k < liste.length; k += 6) {
    await Promise.all(liste.slice(k, k + 6).map(async ([x, y]) => {
      let t; try { t = await tuile(z, x, y); } catch { return; }
      const P = t.layers.poi; if (!P) return;
      for (let i = 0; i < P.length; i++) {
        const f = P.feature(i); if (f.properties.class !== 'parking' || f.type !== 1) continue;
        const g = f.loadGeometry()[0][0], wx = (x + g.x / P.extent) / n, wy = (y + g.y / P.extent) / n;
        out.push([Math.atan(Math.sinh(Math.PI * (1 - 2 * wy))) * 180 / Math.PI, wx * 360 - 180]);
      }
    }));
  }
  return out;
}
