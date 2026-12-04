// Carte météo de la zone, façon Windguru : le vent (ou les vagues) sur toute l'eau, heure par heure,
// et le détail heure par heure du point touché sur la carte.
//
// 1. Le modèle AROME de Météo-France (1,3 km) donne le vent sur une grille de points, pris sur ses mailles de mer.
// 2. On l'affine avec le trait de côte, sur des cases de 30 à 180 m, avec des règles connues de météo marine :
//    - abri : derrière une terre (vent qui vient de la terre), le vent est freiné au ras du bord
//      et se rétablit sur 1 à 2 km d'eau libre, en devenant plus irrégulier (rafales) ;
//    - effet de pointe : le vent qui longe la côte accélère en contournant une pointe ou un cap ;
//    - goulet : entre deux terres proches, dans l'axe du vent, il s'engouffre et accélère ;
//    - convergence côtière : vent qui longe la côte avec la terre à droite (dos au vent), plus fort ;
//      terre à gauche, un peu plus faible (hémisphère nord) ;
//    - près du bord, le vent qui arrive vers la terre tend à suivre le trait de côte.
// 3. Vagues : la houle et la mer du large (modèle de vagues) n'entrent que là où l'eau est ouverte dans leur direction ;
//    ailleurs, il reste le clapot levé par le vent sur la distance d'eau libre devant soi (le fetch).
// Les coefficients sont des ordres de grandeur prudents : l'allure est juste, le chiffre exact ne l'est pas.
import { zoneMer } from './tuiles.js?v=19';
import { grilleTuiles } from './route.js?v=19';
import { projection, fmt, cardDe, esc, pad, RAD, distKm } from './util.js?v=19';

const $ = id => document.getElementById(id);
const MODELES = ['meteofrance_arome_france_hd', 'meteofrance_arome_france', 'meteofrance_seamless'];
const NOMS = { meteofrance_arome_france_hd: 'AROME HD 1,3 km', meteofrance_arome_france: 'AROME 2,5 km', meteofrance_seamless: 'ARPEGE' };

// ---------- Couleurs : échelles façon Windguru, resserrées sur ce qui compte en kayak ----------
const ECH = {
  vent: [[0, '#e6f5ff'], [4, '#a9dcf5'], [7, '#63c7d3'], [10, '#5cbf6a'], [13, '#b5d63e'], [16, '#ffd23c'], [19, '#ff9d30'], [22, '#f2552f'], [26, '#d42d7c'], [30, '#8f3cc0'], [36, '#4b2a8a']],
  vagues: [[0, '#e6f5ff'], [0.2, '#a9dcf5'], [0.4, '#63c7d3'], [0.6, '#5cbf6a'], [0.9, '#b5d63e'], [1.2, '#ffd23c'], [1.6, '#ff9d30'], [2.2, '#f2552f'], [3, '#d42d7c'], [4, '#8f3cc0']]
};
const rgbDe = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16));
const ECH_RGB = Object.fromEntries(Object.entries(ECH).map(([k, e]) => [k, e.map(([x, c]) => [x, rgbDe(c)])]));
function couleur(nom, x) {
  const e = ECH_RGB[nom];
  if (!(x > e[0][0])) return e[0][1];
  for (let k = 1; k < e.length; k++) if (x <= e[k][0]) {
    const [a, ca] = e[k - 1], [b, cb] = e[k], f = (x - a) / (b - a);
    return ca.map((v, j) => Math.round(v + (cb[j] - v) * f));
  }
  return e[e.length - 1][1];
}
const css = (c, a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
const texteSur = c => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2] < 150 ? '#fff' : '#13242e';

// ---------- Prévisions sur une grille de points (mailles de mer) ----------
const cache = new Map();
async function getJSON(url) {
  if (!cache.has(url)) cache.set(url, (async () => {
    const r = await fetch(url), j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.reason || `erreur ${r.status}`);
    return j;
  })().catch(e => { cache.delete(url); throw e; }));
  return cache.get(url);
}
const coords = pts => `latitude=${pts.map(p => p[0].toFixed(4)).join(',')}&longitude=${pts.map(p => p[1].toFixed(4)).join(',')}`;
async function ventGrille(pts, jour) {
  const url = `https://api.open-meteo.com/v1/forecast?${coords(pts)}&timezone=auto&start_date=${jour}&end_date=${jour}` +
    `&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&models=${MODELES.join(',')}&wind_speed_unit=kn&cell_selection=sea`;
  const rep = await getJSON(url);
  return (Array.isArray(rep) ? rep : [rep]).map(r => {
    const h = r.hourly, out = { v: [], d: [], g: [], src: [] };
    for (let i = 0; i < 24; i++) {
      let pris = false;
      for (const m of MODELES) {
        const v = h[`wind_speed_10m_${m}`]?.[i], d = h[`wind_direction_10m_${m}`]?.[i];
        if (v == null || d == null) continue;
        out.v.push(v); out.d.push(d); out.g.push(h[`wind_gusts_10m_${m}`]?.[i] ?? v * 1.4); out.src.push(m); pris = true; break;
      }
      if (!pris) { out.v.push(null); out.d.push(null); out.g.push(null); out.src.push(null); }
    }
    return out;
  });
}
async function merGrille(pts, jour) {
  const url = `https://marine-api.open-meteo.com/v1/marine?${coords(pts)}&timezone=auto&start_date=${jour}&end_date=${jour}` +
    `&hourly=wave_height,wave_direction,wave_period,sea_level_height_msl&cell_selection=sea`;
  const rep = await getJSON(url);
  return (Array.isArray(rep) ? rep : [rep]).map(r => {
    const h = r.hourly;
    if (!h || !h.wave_height || h.wave_height.every(x => x == null)) return null;
    return { hs: h.wave_height, d: h.wave_direction, t: h.wave_period, niv: h.sea_level_height_msl };
  });
}

// ---------- La carte ----------
// opts : lim() → limites du profil ; courants(h) → [{p, cv (km/h), cd, nom}] dans les passages à fort courant
export function carteMeteo(opts) {
  const carte = $('carteMeteo');
  const map = L.map(carte, { zoomControl: true, zoomSnap: 0.5, attributionControl: true });
  for (const [nom, z] of [['champ', 350], ['traits', 360], ['etiquettes', 380], ['fleches', 420]]) {
    map.createPane(nom); map.getPane(nom).style.zIndex = z; map.getPane(nom).style.pointerEvents = 'none';
  }
  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_nolabels/{z}/{x}/{y}{r}.png', { subdomains: 'abcd', maxZoom: 18,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://carto.com/attributions">CARTO</a> · Météo-France via Open-Meteo' }).addTo(map);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_only_labels/{z}/{x}/{y}{r}.png', { subdomains: 'abcd', maxZoom: 18, pane: 'etiquettes' }).addTo(map);
  const cTraits = L.layerGroup().addTo(map), cPoint = L.layerGroup().addTo(map), cCour = L.layerGroup().addTo(map);

  // Calques de dessin : le champ coloré, les traînées animées, les flèches et chiffres
  const calque = pane => {
    const cv = L.DomUtil.create('canvas', 'leaflet-zoom-hide', map.getPane(pane));
    cv.style.position = 'absolute'; cv.style.pointerEvents = 'none';
    return {
      cv, place() {
        const s = map.getSize(), r = window.devicePixelRatio || 1;
        cv.width = Math.round(s.x * r); cv.height = Math.round(s.y * r); cv.style.width = s.x + 'px'; cv.style.height = s.y + 'px';
        L.DomUtil.setPosition(cv, map.containerPointToLayerPoint([0, 0]));
        const ctx = cv.getContext('2d'); ctx.setTransform(r, 0, 0, r, 0, 0); return ctx;
      }
    };
  };
  const kChamp = calque('champ'), kAnim = calque('traits'), kFl = calque('fleches');

  // État
  const E = { cle: '', Z: null, h: 12, couche: 'vent', anim: true, point: null, visible: false, attente: null, champs: new Map(), fetchs: new Map() };

  // ---------- Chargement d'une zone ----------
  // demande : { pts (points à couvrir), traces [{pts, col, num}], home, point, h, titre }
  async function zone(dem) {
    const jour = $('jour').value;
    const la = dem.pts.map(p => p[0]), lo = dem.pts.map(p => p[1]);
    // centre calé sur une grille de ~2 km et taille par pas de 2 km : un petit changement du tracé ne relance rien
    const c = [Math.round((Math.min(...la) + Math.max(...la)) / 2 / 0.02) * 0.02, Math.round((Math.min(...lo) + Math.max(...lo)) / 2 / 0.03) * 0.03];
    const P0 = projection(c);
    let demi = 0; for (const p of dem.pts) { const [x, y] = P0.xy(p); demi = Math.max(demi, Math.abs(x), Math.abs(y)); }
    demi = Math.min(30000, Math.ceil(Math.max(5000, demi * 1.2 + 1500) / 2000) * 2000);
    const cle = JSON.stringify([c.map(x => x.toFixed(2)), demi, jour]);
    $('meteoCard').hidden = false; map.invalidateSize();
    $('mTitre').textContent = dem.titre || '';
    E.traces = dem.traces || []; E.home = dem.home || null;
    if (cle === E.cle) { dessineTraits(); return; }
    E.cle = cle; E.dem = { c, demi, jour, cle }; E.point = dem.point || null; E.h = Math.round(dem.h ?? E.h ?? 12);
    E.Z = null; E.champs.clear(); E.fetchs.clear(); efface();
    map.fitBounds(L.latLngBounds(dem.pts.map(p => [p[0], p[1]])).pad(0.08), { animate: false });
    dessineTraits();
    if (E.visible) charge(); else attente('La carte se prépare quand tu arrives dessus…');
  }
  async function charge() {
    const d = E.dem; if (!d || E.Z?.cle === d.cle || E.charge === d.cle) return;
    E.charge = d.cle;
    try {
      attente('Carte de la côte…');
      const z = d.demi <= 8000 ? 13 : d.demi <= 16000 ? 12 : 11;
      const zone = await zoneMer(d.c, d.demi * 1.02, t => attente(t.replace('Contour de la mer', 'Carte de la côte')), z);
      if (E.dem !== d) return;
      const G = grilleTuiles(zone, d.c, d.demi, 30);
      if (!G) { attente('Pas de mer dans cette zone.'); return; }
      attente('Prévisions vent et vagues…');
      // Grille de points du modèle : environ tous les 1,5 à 8 km (8 × 8 au plus), et 5 × 5 pour les vagues
      const k = Math.max(3, Math.min(8, Math.round(2 * d.demi / 1500) + 1)), kw = Math.min(5, k);
      const P = projection(d.c), grille = (kk) => {
        const pts = []; for (let j = 0; j < kk; j++) for (let i = 0; i < kk; i++) pts.push(P.ll(-d.demi + i * 2 * d.demi / (kk - 1), -d.demi + j * 2 * d.demi / (kk - 1)));
        return pts;
      };
      const [vents, mers] = await Promise.all([ventGrille(grille(k), d.jour), merGrille(grille(kw), d.jour).catch(() => [])]);
      if (E.dem !== d) return;
      E.Z = prepare(G, zone, P, d, k, vents, kw, mers);
      attente(null);
      if (!E.point) E.point = pointDeDepart();
      reglesHeures(); dessine(); table();
    } catch (e) {
      attente(`Météo indisponible : ${e.message}`);
    } finally { if (E.charge === d.cle) E.charge = null; }
  }
  function attente(t) {
    let b = $('mAttente');
    if (!t) { if (b) b.hidden = true; return; }
    b.hidden = false; b.textContent = t;
  }
  function efface() {
    for (const k of [kChamp, kAnim, kFl]) k.place();
    $('mTable').innerHTML = ''; $('mPointTxt').textContent = ''; cPoint.clearLayers(); cCour.clearLayers();
  }

  // ---------- Préparation : grille terre/mer, rayons vers la côte, modèle ----------
  function prepare(G, zone, P, d, k, vents, kw, mers) {
    const n = G.n, N = G.N, cs = G.cs, x0 = -d.demi, y0 = -d.demi;
    const mer = []; for (let i = 0; i < N; i++) if (!G.terre[i]) mer.push(i);
    // 16 rayons autour de chaque case proche de la côte : à quelle distance on touche la terre (proximité 1 → 0 à 1,5 km)
    const R = 1500, pasR = Math.max(cs, R / 20), nR = 16;
    const proche = new Int32Array(N).fill(-1), rays = [];
    let m = 0;
    for (const i of mer) {
      if (G.dist[i] >= R) continue;
      proche[i] = m++;
      for (let s = 0; s < nR; s++) { const dd = rayon(G, i, s * 22.5, R, pasR); rays.push(dd >= R ? 0 : 1 - dd / R); }
    }
    // Modèle de vent : composantes (vers où il souffle) et rapport rafale / vent, point par point et heure par heure
    const nM = k * k, U = [], V = [], GR = [], SRC = [];
    for (let h = 0; h < 24; h++) {
      const u = new Float32Array(nM), v = new Float32Array(nM), gr = new Float32Array(nM); let su = 0, sv = 0, sg = 0, nb = 0;
      vents.forEach((s, j) => {
        const sp = s.v[h], dir = s.d[h];
        if (sp == null || dir == null) { u[j] = NaN; return; }
        u[j] = -sp * Math.sin(dir * RAD); v[j] = -sp * Math.cos(dir * RAD); gr[j] = Math.max(1, (s.g[h] ?? sp * 1.4) / Math.max(1, sp));
        su += u[j]; sv += v[j]; sg += gr[j]; nb++;
      });
      for (let j = 0; j < nM; j++) if (isNaN(u[j])) { u[j] = nb ? su / nb : 0; v[j] = nb ? sv / nb : 0; gr[j] = nb ? sg / nb : 1.4; }
      U.push(u); V.push(v); GR.push(gr);
      SRC.push(vents.map(s => s.src[h]).find(Boolean) || null);
    }
    // Points de vagues valides (pour une moyenne pondérée par la distance)
    const ondes = []; const pasW = 2 * d.demi / (kw - 1);
    (mers || []).forEach((s, j) => { if (s) ondes.push({ x: -d.demi + (j % kw) * pasW, y: -d.demi + Math.floor(j / kw) * pasW, s }); });
    return { G, zone, P, n, N, cs, x0, y0, demi: d.demi, mer, proche, rays: Float32Array.from(rays), k, U, V, GR, SRC, ondes, cle: d.cle };
  }
  // Distance (m) jusqu'à la terre en partant de la case i dans la direction b (degrés), au plus cap mètres
  function rayon(G, i, b, cap, pas) {
    const n = G.n, sx = Math.sin(b * RAD) * pas / G.cs, sy = Math.cos(b * RAD) * pas / G.cs;
    let x = i % n + 0.5, y = Math.floor(i / n) + 0.5;
    for (let dd = pas; dd <= cap; dd += pas) {
      x += sx; y += sy;
      if (x < 0 || y < 0 || x >= n || y >= n) return cap;
      if (G.terre[Math.floor(y) * n + Math.floor(x)]) return dd;
    }
    return cap;
  }
  // Fetch : distance d'eau libre vers d'où vient le vent (ou la houle), lissée sur trois directions voisines
  const fetch1 = (Z, i, de, cap, pas) => (rayon(Z.G, i, de - 12, cap, pas) + rayon(Z.G, i, de, cap, pas) + rayon(Z.G, i, de + 12, cap, pas)) / 3;
  const FCOURT = 3000, FLONG = 30000;
  function fetchTab(Z, de, cap) {
    const b = Math.round(de / 5) * 5, cle = `${cap}|${(b + 360) % 360}`;
    if (!E.fetchs.has(cle)) {
      const pas = cap === FCOURT ? Math.max(Z.cs, 60) : Math.max(Z.cs, 300), t = new Float32Array(Z.N);
      for (const i of Z.mer) t[i] = fetch1(Z, i, b, cap, pas);
      E.fetchs.set(cle, t);
    }
    return E.fetchs.get(cle);
  }
  // Valeur du modèle en un point (mètres locaux), interpolée entre les quatre points de grille voisins
  function bilin(Z, arr, x, y) {
    const k = Z.k, fx = Math.max(0, Math.min(k - 1.0001, (x + Z.demi) / (2 * Z.demi) * (k - 1))), fy = Math.max(0, Math.min(k - 1.0001, (y + Z.demi) / (2 * Z.demi) * (k - 1)));
    const i = Math.floor(fx), j = Math.floor(fy), a = fx - i, b = fy - j;
    return arr[j * k + i] * (1 - a) * (1 - b) + arr[j * k + i + 1] * a * (1 - b) + arr[(j + 1) * k + i] * (1 - a) * b + arr[(j + 1) * k + i + 1] * a * b;
  }
  // Direction moyenne d'où vient le vent sur la zone à l'heure h
  function dirMoy(Z, h) {
    let su = 0, sv = 0; for (let j = 0; j < Z.U[h].length; j++) { su += Z.U[h][j]; sv += Z.V[h][j]; }
    return (Math.atan2(-su, -sv) / RAD + 360) % 360;
  }
  function vaguesModele(Z, h, x, y) {
    let sw = 0, hs = 0, t = 0, cx = 0, cy = 0, niv = 0, nn = 0;
    for (const o of Z.ondes) {
      const v = o.s.hs[h]; if (v == null) continue;
      const w = 1 / ((x - o.x) ** 2 + (y - o.y) ** 2 + 1e6);
      sw += w; hs += w * v; t += w * (o.s.t[h] ?? 0);
      const dd = o.s.d[h] ?? 0; cx += w * v * Math.sin(dd * RAD); cy += w * v * Math.cos(dd * RAD);
      if (o.s.niv?.[h] != null) { niv += w * o.s.niv[h]; nn += w; }
    }
    if (!sw) return null;
    return { hs: hs / sw, t: t / sw, de: (Math.atan2(cx, cy) / RAD + 360) % 360, niv: nn ? niv / nn : null };
  }

  // ---------- Le cœur : vent et vagues sur une case, avec les effets de la côte ----------
  // fc, fl : fetch court et long dans la direction du vent ; fw : fetch long dans la direction des vagues
  function cellule(Z, i, h, fc, fl, fwTab, wm) {
    const n = Z.n, x = Z.x0 + (i % n + 0.5) * Z.cs, y = Z.y0 + (Math.floor(i / n) + 0.5) * Z.cs;
    const u = bilin(Z, Z.U[h], x, y), v = bilin(Z, Z.V[h], x, y), gr = bilin(Z, Z.GR[h], x, y);
    const Um = Math.hypot(u, v);
    let ex = Um ? u / Um : 0, ey = Um ? v / Um : 1;
    // abri derrière la terre
    const abri = 1 - 0.45 * Math.exp(-fc / 700), ouvert = 1 - Math.exp(-fc / 500);
    let goulet = 0, pointe = 0, cote = 0;
    const r0 = Z.proche[i];
    if (r0 >= 0) {
      const r = Z.rays, o = r0 * 16, th = Math.atan2(ex, ey) / RAD;
      const sect = b => ((Math.round(b / 22.5) % 16) + 16) % 16;
      const trois = b => { const s = sect(b); return (r[o + (s + 15) % 16] + 2 * r[o + s] + r[o + (s + 1) % 16]) / 4; };
      const G0 = trois(th - 90), D0 = trois(th + 90); // terre à gauche, à droite (dos au vent)
      // goulet : de la terre des deux côtés, assez près
      goulet = 0.3 * Math.max(0, Math.min(1, (Math.min(G0, D0) - 0.1) / 0.9));
      // pointe : la terre occupe un angle plus petit que pour une côte droite à la même distance
      let touche = 0, pres = 0, nx = 0, ny = 0;
      for (let s = 0; s < 16; s++) {
        const c = r[o + s]; if (c > 0) touche++; pres = Math.max(pres, c);
        nx += c * Math.sin(s * 22.5 * RAD); ny += c * Math.cos(s * 22.5 * RAD);
      }
      const attendu = 2 * Math.acos(Math.min(1, 1 - pres)) / RAD, vu = touche * 22.5;
      const convexe = Math.max(0, Math.min(1, (attendu - vu) / 60));
      pointe = 0.22 * convexe * Math.abs(G0 - D0);
      cote = 0.08 * (D0 - G0);
      // le vent qui arrive vers la terre se couche le long du bord
      const nn = Math.hypot(nx, ny);
      if (nn > 0.01) {
        const ux = nx / nn, uy = ny / nn, dot = ex * ux + ey * uy;
        if (dot > 0) { const a = 0.45 * Math.min(1, nn / 3); ex -= a * dot * ux; ey -= a * dot * uy; const l = Math.hypot(ex, ey) || 1; ex /= l; ey /= l; }
      }
    }
    const acc = ouvert * (goulet + pointe + cote);
    const fac = Math.max(0.4, Math.min(1.35, abri * (1 + acc)));
    const spd = Um * fac, raf = spd * gr * (1 + 0.25 * Math.exp(-fc / 800));
    // ce qui joue le plus ici
    let eff = '';
    if (fac < 0.9 && 1 - abri > acc) eff = 'abri';
    else if (acc > 0.05) eff = ouvert * goulet >= ouvert * Math.max(pointe, cote) ? 'goulet' : pointe >= cote ? 'pointe' : 'côte';
    else if (cote < -0.03) eff = 'côte';
    // vagues
    let hs = null, hde = null, per = null, niv = null, clapot = false;
    if (wm) {
      const fw = fwTab(i), e = Math.max(0.03, Math.min(1, fw / 6000) ** 0.6);
      const Ums = spd * 0.5144, Fw = fl;
      const hsw = Math.min(0.0016 * Ums * Math.sqrt(Fw / 9.81), 0.0248 * Ums * Ums);
      const a = wm.hs * e, b = hsw * (1 - e);
      hs = Math.hypot(a, b);
      const vde = (Math.atan2(-ex, -ey) / RAD + 360) % 360; // d'où vient le vent (localement)
      const cx = a * a * Math.sin(wm.de * RAD) + b * b * Math.sin(vde * RAD), cy = a * a * Math.cos(wm.de * RAD) + b * b * Math.cos(vde * RAD);
      hde = (Math.atan2(cx, cy) / RAD + 360) % 360; per = wm.t; niv = wm.niv; clapot = b > a;
    }
    return { spd, raf, ex, ey, fac, eff, hs, hde, per, niv, clapot };
  }
  // Toute la grille à l'heure h (gardée en mémoire)
  function champ(h) {
    const Z = E.Z; if (!Z) return null;
    if (E.champs.has(h)) return E.champs.get(h);
    const de = dirMoy(Z, h), fcT = fetchTab(Z, de, FCOURT), flT = fetchTab(Z, de, FLONG);
    const wm0 = Z.ondes.length ? vaguesModele(Z, h, 0, 0) : null;
    const fwT = wm0 ? fetchTab(Z, wm0.de, FLONG) : null;
    const N = Z.N, F = { spd: new Float32Array(N), raf: new Float32Array(N), ex: new Float32Array(N), ey: new Float32Array(N), hs: new Float32Array(N), hx: new Float32Array(N), hy: new Float32Array(N), max: 0, hmax: 0 };
    const n = Z.n;
    for (const i of Z.mer) {
      const x = Z.x0 + (i % n + 0.5) * Z.cs, y = Z.y0 + (Math.floor(i / n) + 0.5) * Z.cs;
      const wm = wm0 ? vaguesModele(Z, h, x, y) : null;
      const c = cellule(Z, i, h, fcT[i], flT[i], () => fwT[i], wm);
      F.spd[i] = c.spd; F.raf[i] = c.raf; F.ex[i] = c.ex; F.ey[i] = c.ey;
      if (c.hs != null) { F.hs[i] = c.hs; F.hx[i] = -Math.sin(c.hde * RAD); F.hy[i] = -Math.cos(c.hde * RAD); F.hmax = Math.max(F.hmax, c.hs); }
      F.max = Math.max(F.max, c.spd);
    }
    F.vagues = !!wm0;
    E.champs.set(h, F); return F;
  }
  // Une seule case, toutes les heures (pour le tableau du point)
  function serie(i, heures) {
    const Z = E.Z;
    return heures.map(h => {
      const de = dirMoy(Z, h), b = Math.round(de / 5) * 5;
      const fc = fetch1(Z, i, b, FCOURT, Math.max(Z.cs, 60)), fl = fetch1(Z, i, b, FLONG, Math.max(Z.cs, 300));
      const x = Z.x0 + (i % Z.n + 0.5) * Z.cs, y = Z.y0 + (Math.floor(i / Z.n) + 0.5) * Z.cs;
      const wm = Z.ondes.length ? vaguesModele(Z, h, x, y) : null;
      const c = cellule(Z, i, h, fc, fl, () => fetch1(Z, i, Math.round((wm?.de ?? 0) / 5) * 5, FLONG, Math.max(Z.cs, 300)), wm);
      const u = bilin(Z, Z.U[h], x, y), v = bilin(Z, Z.V[h], x, y);
      return { h, ...c, de: (Math.atan2(-c.ex, -c.ey) / RAD + 360) % 360, brut: Math.hypot(u, v) };
    });
  }

  // ---------- Dessin ----------
  const bornes = Z => [Z.P.ll(Z.x0, Z.y0 + Z.n * Z.cs), Z.P.ll(Z.x0 + Z.n * Z.cs, Z.y0)]; // nord-ouest, sud-est
  let imgCle = '', img = null;
  function image(F, Z) {
    const cle = `${Z.cle}|${E.h}|${E.couche}`;
    if (cle === imgCle) return img;
    const n = Z.n, cv = document.createElement('canvas'); cv.width = n; cv.height = n;
    const ctx = cv.getContext('2d'), id = ctx.createImageData(n, n), px = id.data, val = E.couche === 'vent' ? F.spd : F.hs;
    // la valeur déborde de deux cases sur la terre : le découpage au trait de côte se fait ensuite, net
    const v2 = new Float32Array(Z.N).fill(-1); for (const i of Z.mer) v2[i] = val[i];
    for (let passe = 0; passe < 2; passe++) {
      const avant = v2.slice();
      for (let i = 0; i < Z.N; i++) {
        if (avant[i] >= 0) continue;
        let s = 0, c = 0; const X = i % n;
        for (const j of [i - 1, i + 1, i - n, i + n]) if (j >= 0 && j < Z.N && Math.abs(j % n - X) <= 1 && avant[j] >= 0) { s += avant[j]; c++; }
        if (c) v2[i] = s / c;
      }
    }
    for (let i = 0; i < Z.N; i++) {
      if (v2[i] < 0) continue;
      const X = i % n, Y = Math.floor(i / n), o = ((n - 1 - Y) * n + X) * 4, c = couleur(E.couche, v2[i]);
      px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; px[o + 3] = 255;
    }
    ctx.putImageData(id, 0, 0);
    imgCle = cle; img = cv; return cv;
  }
  function dessine() {
    const Z = E.Z, F = Z && champ(E.h);
    const ctx = kChamp.place();
    if (!F) { kFl.place(); return; }
    // champ coloré, découpé au trait de côte (polygones de mer d'OpenStreetMap)
    const [no, se] = bornes(Z), a = map.latLngToContainerPoint(no), b = map.latLngToContainerPoint(se);
    ctx.save();
    ctx.beginPath();
    for (const poly of Z.zone.mer) for (const ring of poly) {
      ring.forEach((p, j) => { const q = map.latLngToContainerPoint(p); j ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y); });
      ctx.closePath();
    }
    ctx.clip('nonzero');
    ctx.globalAlpha = E.couche === 'vent' ? 0.72 : 0.78;
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image(F, Z), a.x, a.y, b.x - a.x, b.y - a.y);
    ctx.restore();
    fleches(F, Z);
    courants();
    if (E.anim && E.couche === 'vent') anim.relance(); else anim.stop();
    legende(F);
  }
  // Flèches colorées (vers où va le vent ou la vague) et chiffres, sur un quadrillage régulier de l'écran
  function fleches(F, Z) {
    const ctx = kFl.place(), s = map.getSize(), pas = s.x < 520 ? 54 : 62, l = opts.lim();
    const vent = E.couche === 'vent';
    ctx.lineJoin = 'round';
    let rang = 0;
    for (let py = pas / 2; py < s.y; py += pas * 0.87, rang++) {
      for (let px = (rang % 2 ? pas : pas / 2); px < s.x; px += pas) {
        const ll = map.containerPointToLatLng([px, py]), i = Z.G.idx([ll.lat, ll.lng]);
        if (i < 0 || Z.G.terre[i]) continue;
        const v = vent ? F.spd[i] : F.hs[i]; if (!vent && !F.vagues) continue;
        const ux = vent ? F.ex[i] : F.hx[i], uy = vent ? F.ey[i] : F.hy[i];
        const c = couleur(E.couche, v), trop = vent ? v > l.vent || F.raf[i] > l.raf : v > l.vag;
        const len = vent ? 15 + Math.min(17, v * 0.75) : 15 + Math.min(17, v * 9);
        fleche(ctx, px, py, Math.atan2(ux, uy), len, css(c), trop);
        // chiffres sous la flèche : vent moyen (rafales) ou hauteur des vagues
        const txt = vent ? `${Math.round(v)}` : fmt(v, 1), raf = vent && F.raf[i] - v >= 5 ? ` (${Math.round(F.raf[i])})` : '';
        ctx.font = '800 12px Overpass, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
        const w1 = ctx.measureText(txt).width;
        ctx.font = '700 10px Overpass, system-ui, sans-serif';
        const w2 = raf ? ctx.measureText(raf).width : 0, x0 = px - (w1 + w2) / 2;
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.textAlign = 'left';
        ctx.font = '800 12px Overpass, system-ui, sans-serif'; ctx.strokeText(txt, x0, py + 15); ctx.fillStyle = trop ? '#b3261e' : '#13242e'; ctx.fillText(txt, x0, py + 15);
        if (raf) { ctx.font = '700 10px Overpass, system-ui, sans-serif'; ctx.strokeText(raf, x0 + w1, py + 16.5); ctx.fillStyle = '#5b6b73'; ctx.fillText(raf, x0 + w1, py + 16.5); }
      }
    }
  }
  function fleche(ctx, x, y, ang, len, fill, trop) {
    ctx.save(); ctx.translate(x, y - 4); ctx.rotate(ang);
    const t = len / 2, hw = 7, hl = 9, sw = 2.6;
    ctx.beginPath();
    ctx.moveTo(0, -t); ctx.lineTo(hw, -t + hl); ctx.lineTo(sw, -t + hl - 1.5); ctx.lineTo(sw, t); ctx.lineTo(-sw, t); ctx.lineTo(-sw, -t + hl - 1.5); ctx.lineTo(-hw, -t + hl); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.lineWidth = trop ? 2.2 : 1.3; ctx.strokeStyle = trop ? '#b3261e' : '#13242e'; ctx.stroke();
    ctx.restore();
  }
  // Courant dans les passages (ponts, goulets) à l'heure choisie
  function courants() {
    cCour.clearLayers();
    for (const c of (opts.courants?.(E.h) || [])) {
      if (!c || c.cv < 0.9) continue; // moins d'un demi-nœud : on n'affiche pas
      L.marker(c.p, { interactive: false, icon: L.divIcon({ className: '', iconSize: [60, 44], iconAnchor: [30, 16],
        html: `<div class="mcour"><svg width="32" height="32" viewBox="-16 -16 32 32" style="transform:rotate(${c.cd}deg)"><path d="M0 -13 L8 1 L3 0 L3 12 L-3 12 L-3 0 L-8 1Z" fill="#1b6fa8" stroke="#fff" stroke-width="1.5"/></svg><span>${fmt(c.cv / 1.852, 1)} nd</span></div>` }) }).addTo(cCour);
    }
  }

  // ---------- Traînées animées : le vent qui coule sur l'eau ----------
  const anim = (() => {
    let raf = null, parts = [], tf = null;
    function repere() {
      const Z = E.Z; if (!Z) return null;
      const [no, se] = bornes(Z), a = map.latLngToContainerPoint(no), b = map.latLngToContainerPoint(se);
      return { ax: a.x, ay: a.y, sx: Z.n / (b.x - a.x), sy: Z.n / (b.y - a.y) };
    }
    const caseA = (x, y) => {
      const Z = E.Z, X = Math.floor((x - tf.ax) * tf.sx), Yh = Math.floor((y - tf.ay) * tf.sy);
      if (X < 0 || Yh < 0 || X >= Z.n || Yh >= Z.n) return -1;
      const i = (Z.n - 1 - Yh) * Z.n + X; return Z.G.terre[i] ? -1 : i;
    };
    function nait(p, s) {
      for (let e = 0; e < 8; e++) { p.x = Math.random() * s.x; p.y = Math.random() * s.y; if (caseA(p.x, p.y) >= 0) break; }
      p.age = Math.floor(Math.random() * 80);
    }
    function boucle() {
      const F = E.champs.get(E.h), ctx = kAnim.cv.getContext('2d'), s = map.getSize();
      if (!F || !tf) { raf = null; return; }
      ctx.globalCompositeOperation = 'destination-in'; ctx.fillStyle = 'rgba(0,0,0,0.9)'; ctx.fillRect(0, 0, s.x, s.y);
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 1.4; ctx.lineCap = 'round'; ctx.beginPath();
      for (const p of parts) {
        const i = caseA(p.x, p.y);
        if (i < 0 || ++p.age > 90) { nait(p, s); continue; }
        const v = F.spd[i] * 0.085, dx = F.ex[i] * v, dy = -F.ey[i] * v;
        ctx.moveTo(p.x, p.y); p.x += dx; p.y += dy; ctx.lineTo(p.x, p.y);
      }
      ctx.stroke();
      raf = requestAnimationFrame(boucle);
    }
    return {
      relance() {
        this.stop(); kAnim.place();
        if (!E.visible || document.hidden || !E.Z) return;
        tf = repere(); const s = map.getSize();
        parts = Array.from({ length: Math.min(900, Math.round(s.x * s.y / 1500)) }, () => { const p = {}; nait(p, s); return p; });
        raf = requestAnimationFrame(boucle);
      },
      stop() { if (raf) cancelAnimationFrame(raf); raf = null; const s = map.getSize(); kAnim.cv.getContext('2d').clearRect(0, 0, s.x, s.y); }
    };
  })();

  // ---------- Légende : échelle de couleurs, avec ta limite ----------
  function legende(F) {
    const vent = E.couche === 'vent', e = ECH[E.couche], max = vent ? 32 : 3, l = opts.lim();
    const pos = x => `${Math.min(100, x / max * 100)}%`;
    const grad = e.filter(([x]) => x <= max).map(([x, c]) => `${c} ${pos(x)}`).join(',');
    const marques = vent ? [0, 5, 10, 15, 20, 25] : [0, 0.5, 1, 1.5, 2, 2.5];
    const lims = vent ? [[l.vent, 'ta limite'], [l.raf, 'rafales max']] : [[l.vag, 'ta limite']];
    $('mEchelle').innerHTML = `<div class="mbar" style="background:linear-gradient(90deg,${grad},${e.find(([x]) => x > max)?.[1] || e[e.length - 1][1]} 100%)">
      ${lims.filter(([x]) => x <= max).map(([x, t]) => `<span class="mlim" style="left:${pos(x)}" title="${t}"></span>`).join('')}</div>
      <div class="mgrad">${marques.map(x => `<span style="left:${pos(x)}">${fmt(x, vent || x % 1 === 0 ? 0 : 1)}</span>`).join('')}<span class="munit">${vent ? 'nœuds' : 'mètres'}</span></div>`;
    const Z = E.Z, src = Z.SRC[E.h];
    const maxTxt = vent ? `jusqu'à <b>${fmt(F.max)} nd</b> sur l'eau` : F.vagues ? `jusqu'à <b>${fmt(F.hmax, 1)} m</b>` : 'pas de données de vagues ici';
    $('mInfo').innerHTML = `${pad(E.h)}:00 · ${maxTxt}${src ? ` · modèle ${NOMS[src]}` : ''}. ${vent ? 'Flèches : vers où va le vent ; chiffre : vent moyen (rafales).' : 'Flèches : vers où vont les vagues ; chiffre : hauteur.'} Contour rouge : au-dessus de ta limite.`;
  }

  // ---------- Heure, couche, animation ----------
  function reglesHeures() { $('mH').value = E.h; $('mHLabel').textContent = `${pad(E.h)}:00`; }
  function heure(h) {
    E.h = Math.max(0, Math.min(23, Math.round(h))); reglesHeures();
    if (E.Z) { dessine(); marqueColonne(); point(false); }
  }
  $('mH').addEventListener('input', e => heure(+e.target.value));
  let lecture = null;
  $('mPlay').addEventListener('click', () => {
    const icone = n => `<svg class="ic"><use href="#i-${n}"/></svg>`;
    if (lecture) { clearInterval(lecture); lecture = null; $('mPlay').setAttribute('aria-pressed', 'false'); $('mPlay').innerHTML = icone('play'); return; }
    $('mPlay').setAttribute('aria-pressed', 'true'); $('mPlay').innerHTML = icone('stop');
    lecture = setInterval(() => heure(E.h >= +$('mH').max ? +$('mH').min : E.h + 1), 1100);
  });
  $('mCouche').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    E.couche = b.dataset.v; $('mCouche').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    if (E.Z) dessine();
  });
  $('mAnim').addEventListener('change', e => { E.anim = e.target.checked; if (E.Z) dessine(); });
  map.on('movestart zoomstart', () => anim.stop());
  map.on('moveend zoomend resize', () => { if (E.Z) dessine(); else { kChamp.place(); kFl.place(); } });
  document.addEventListener('visibilitychange', () => { if (document.hidden) anim.stop(); else if (E.Z && E.anim && E.couche === 'vent') anim.relance(); });
  new IntersectionObserver(es => {
    E.visible = es.some(x => x.isIntersecting);
    if (E.visible) { map.invalidateSize(); if (E.dem && !E.Z) charge(); else if (E.Z && E.anim && E.couche === 'vent') anim.relance(); }
    else anim.stop();
  }, { threshold: 0.1 }).observe(carte);
  // plein écran
  $('mPlein').addEventListener('click', () => {
    const on = !$('mBox').classList.contains('plein');
    $('mBox').classList.toggle('plein', on); document.body.classList.toggle('sansDefil', on);
    $('mPlein').setAttribute('aria-pressed', String(on)); $('mPlein').textContent = on ? 'Fermer' : 'Plein écran';
    setTimeout(() => { map.invalidateSize(); if (E.Z) dessine(); }, 50);
  });

  // ---------- Itinéraires et camp de base, pour se repérer ----------
  function dessineTraits() {
    cTraits.clearLayers();
    for (const t of E.traces || []) {
      L.polyline(t.pts, { color: '#fff', weight: 6, opacity: 0.85, interactive: false }).addTo(cTraits);
      L.polyline(t.pts, { color: t.col, weight: 3.5, interactive: false }).addTo(cTraits);
      if (t.num) L.marker(t.pts[0], { interactive: false, icon: L.divIcon({ className: '', iconSize: [24, 24], iconAnchor: [12, 12], html: `<div class="num" style="background:${t.col}">${t.num}</div>` }) }).addTo(cTraits);
    }
    if (E.home) L.marker(E.home, { interactive: false, icon: L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: '<div class="pin camp" style="width:26px;height:26px"><svg><use href="#i-home"/></svg></div>' }) }).addTo(cTraits);
  }

  // ---------- Le point touché : tableau heure par heure, façon Windguru ----------
  function pointDeDepart() {
    const Z = E.Z, c = E.traces?.[0]?.pts?.[0] || Z.P.ll(0, 0);
    return c;
  }
  function caseMer(p) {
    const Z = E.Z, G = Z.G; let i = G.idx(p); if (i >= 0 && !G.terre[i]) return i;
    // la case d'eau la plus proche (jusqu'à ~1 km)
    const n = G.n, [x, y] = Z.P.xy(p), X0 = Math.floor((x - Z.x0) / Z.cs), Y0 = Math.floor((y - Z.y0) / Z.cs);
    const lim = Math.ceil(1000 / Z.cs);
    for (let r = 1; r <= lim; r++) {
      let best = -1, bd = Infinity;
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const X = X0 + dx, Y = Y0 + dy; if (X < 0 || Y < 0 || X >= n || Y >= n) continue;
        const j = Y * n + X; if (!G.terre[j] && dx * dx + dy * dy < bd) { bd = dx * dx + dy * dy; best = j; }
      }
      if (best >= 0) return best;
    }
    return -1;
  }
  map.on('click', e => { if (!E.Z) return; E.point = [e.latlng.lat, e.latlng.lng]; table(); });
  let ligne = null;
  function table() {
    const Z = E.Z; if (!Z || !E.point) return;
    const i = caseMer(E.point);
    cPoint.clearLayers();
    if (i < 0) { $('mTable').innerHTML = ''; $('mPointTxt').textContent = 'Touche un endroit sur l\'eau pour voir le détail heure par heure.'; return; }
    const p = Z.G.ll(i);
    L.marker(p, { interactive: false, icon: L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: '<div class="mpt"></div>' }) }).addTo(cPoint);
    const heures = []; for (let h = 6; h <= 21; h++) heures.push(h);
    ligne = serie(i, heures);
    const l = opts.lim(), cell = (x, ech, lim, d = 0) => {
      if (x == null || isNaN(x)) return '<td>–</td>';
      const c = couleur(ech, x);
      return `<td style="background:${css(c)};color:${texteSur(c)}"${x > lim ? ' class="trop"' : ''}>${fmt(x, d)}</td>`;
    };
    const flech = (de, col = '#13242e') => de == null ? '<td>–</td>' : `<td><svg width="20" height="20" viewBox="-10 -10 20 20" style="transform:rotate(${de + 180}deg)" aria-label="${cardDe(de)}"><path d="M0 -8 L5 1 L1.5 0 L1.5 8 L-1.5 8 L-1.5 0 L-5 1Z" fill="${col}"/></svg></td>`;
    const effet = c => {
      const pc = Math.round((c.fac - 1) * 100);
      if (Math.abs(pc) < 5) return '<td class="meff">–</td>';
      return `<td class="meff ${pc < 0 ? 'moins' : 'plus'}">${pc > 0 ? '+' : '−'}${Math.abs(pc)} %<small>${c.eff || ''}</small></td>`;
    };
    // marée : montante ou descendante, pleine et basse mer
    const nivs = ligne.map(c => c.niv);
    const maree = ligne.map((c, k) => {
      if (c.niv == null) return '<td>–</td>';
      const a = nivs[k - 1], b = nivs[k + 1];
      const pm = a != null && b != null && c.niv >= a && c.niv > b, bm = a != null && b != null && c.niv <= a && c.niv < b;
      const sens = b != null ? (b > c.niv ? '↑' : '↓') : a != null ? (c.niv > a ? '↑' : '↓') : '';
      return `<td class="mmar">${pm ? '<b>PM</b>' : bm ? '<b>BM</b>' : sens}<small>${fmt(c.niv, 1)}</small></td>`;
    });
    const vag = ligne.some(c => c.hs != null);
    $('mTable').innerHTML = `<thead><tr><th></th>${heures.map(h => `<th data-h="${h}">${pad(h)}h</th>`).join('')}</tr></thead><tbody>
      <tr><th>Vent <small>nd</small></th>${ligne.map(c => cell(c.spd, 'vent', l.vent)).join('')}</tr>
      <tr><th>Rafales <small>nd</small></th>${ligne.map(c => cell(c.raf, 'vent', l.raf)).join('')}</tr>
      <tr><th>Direction</th>${ligne.map(c => flech(c.de)).join('')}</tr>
      <tr><th>Effet côte</th>${ligne.map(effet).join('')}</tr>
      ${vag ? `<tr><th>Vagues <small>m</small></th>${ligne.map(c => cell(c.hs, 'vagues', l.vag, 1)).join('')}</tr>
      <tr><th>Dir. vagues</th>${ligne.map(c => flech(c.hde, '#1b6fa8')).join('')}</tr>
      <tr><th>Période <small>s</small></th>${ligne.map(c => `<td class="mper">${c.per == null ? '–' : c.clapot ? '<small>clapot</small>' : fmt(c.per)}</td>`).join('')}</tr>
      <tr><th>Marée <small>m</small></th>${maree.join('')}</tr>` : ''}
    </tbody>`;
    marqueColonne(); point(true);
  }
  // Phrase du point à l'heure choisie
  function point(defile) {
    if (!ligne) return;
    const c = ligne.find(x => x.h === E.h);
    if (!c) { $('mPointTxt').textContent = ''; return; }
    const pc = Math.round((c.fac - 1) * 100);
    const eff = Math.abs(pc) < 5 ? 'pas d\'effet notable de la côte' :
      c.eff === 'abri' ? `abrité par la terre (${pc} % par rapport au large)` :
      c.eff === 'goulet' ? `accéléré dans le passage (+${pc} %)` : c.eff === 'pointe' ? `accéléré par la pointe (+${pc} %)` :
      `${pc > 0 ? 'renforcé' : 'affaibli'} le long de la côte (${pc > 0 ? '+' : ''}${pc} %)`;
    $('mPointTxt').innerHTML = `Au point choisi, à ${pad(c.h)}:00 : vent <b>${fmt(c.spd)} nd</b> ${cardDe(c.de)}, rafales ${fmt(c.raf)} nd, ${eff}${c.hs != null ? ` · vagues <b>${fmt(c.hs, 1)} m</b>${c.clapot ? ' (clapot)' : ''}` : ''}.<br><small>Touche un autre endroit de l'eau pour le comparer, ou une heure du tableau.</small>`;
    if (defile) { const th = $('mTable').querySelector(`th[data-h="${E.h}"]`); th?.scrollIntoView({ block: 'nearest', inline: 'center' }); }
  }
  function marqueColonne() {
    const t = $('mTable'); if (!t.rows.length) return;
    for (const r of t.rows) [...r.cells].forEach((c, k) => c.classList.toggle('now', k > 0 && +t.rows[0].cells[k].dataset.h === E.h));
  }
  $('mTable').addEventListener('click', e => {
    const cel = e.target.closest('td,th'); if (!cel || cel.cellIndex < 1) return;
    const h = +$('mTable').rows[0].cells[cel.cellIndex].dataset.h; if (!isNaN(h)) heure(h);
  });

  return {
    zone,
    // L'heure de la carte suit celle de la sortie choisie
    heure: h => { if (h != null && Math.round(h) !== E.h) heure(h); },
    // après un changement de tes limites : couleurs du tableau et contours rouges
    redessine() { if (E.Z) { dessine(); table(); } },
    // pour les tests
    get etat() { return E; }, map
  };
}
