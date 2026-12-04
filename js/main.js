/* global L */
// Version des fichiers (?v=N) : à changer partout en même temps (index.html et tous les imports). Un nouveau fichier js s'ajoute aussi à la liste MODULES de index.html.
import { distKm, cap, card, cardDe, longueurKm, fmt, esc, load, save, ymd, pad, decale, soleil } from './util.js?v=19';
import { vent, mer, extremes, NOMS, marnageVives } from './meteo.js?v=19';
import { COURANT, courantPassage, decritPassage } from './courant.js?v=19';
import { cote, trajets, minutesRoute, cinq, ROUTE, CIRCULATION } from './osm.js?v=19';
import { chercheur, resumeOption } from './options.js?v=19';
import { grille, grilleTuiles, propositions, trajet } from './route.js?v=19';
import { zoneMer } from './tuiles.js?v=19';
import { goulets } from './goulets.js?v=19';
import { evalue, meilleur, conditions, niveau, deJour, NIV, COUL, PAUSE } from './calcul.js?v=19';
import { editeur } from './editeur.js?v=19';
import { versGPX, envoyer } from './gpx.js?v=19';
import { carteMeteo } from './meteocarte.js?v=19';
import { jours } from './jours.js?v=19';
import { courbeMaree, listeSac, ics, partageFichier, partageTexte, liensGuidage, extremesFins } from './carnet.js?v=19';

const $ = id => document.getElementById(id);
const suivi = t => { $('etat').textContent = t; };
const etat = t => { $('etat').textContent = t || ''; };
let minuteurToast = 0;
// Message qui s'efface tout seul au bout de quelques secondes
const toast = (t, ms = 5000) => { etat(t); clearTimeout(minuteurToast); if (t) minuteurToast = setTimeout(() => { if ($('etat').textContent === t) etat(''); }, ms); };
const ic = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`;

const DEF = {
  famille: { vent: 10, raf: 15, vag: 0.5, vit: 3.5, dmin: 6, dmax: 10 },
  solo: { vent: 15, raf: 22, vag: 1.0, vit: 4.5, dmin: 8, dmax: 20 }
};
const st = load('kayak.v2', {});
const S = {
  profil: st.profil || 'famille', eau: st.eau || 'mer', mode: st.mode || 'ar', placer: st.home ? 'rien' : 'home',
  home: st.home || null, A: st.A || null, B: st.B || null, km: st.km || null, trace: st.trace || null, ar: !!st.ar, nom: st.nom || 'Ma sortie',
  rayon: st.rayon || '40', logi: st.logi || null, view: st.view || [47.2, -1.5, 6], lim: load('kayak.limites', JSON.parse(JSON.stringify(DEF)))
};
const garde = () => save('kayak.v2', { profil: S.profil, eau: S.eau, mode: S.mode, home: S.home, A: S.A, B: S.B, km: S.km, trace: S.trace, ar: S.ar, nom: S.nom, view: S.view, rayon: S.rayon, logi: S.logi });
const lim = () => S.lim[S.profil];
// Tracé complet : en aller-retour, on n'édite que l'aller ; le retour suit le même chemin
const complet = p => S.ar && p.length > 1 ? [...p, ...p.slice(0, -1).reverse()] : p;
// Données chargées pour l'analyse en cours
const D = { hChoix: null, met: null, mar: null, G: null, cote: null, res: null, lieuPause: null, prog: null, verdict: '' };

// ---------- Heures et durées ----------
// Le programme est donné à 10 minutes près : ce qui précède la mise à l'eau est arrondi vers le plus tôt
// (mieux vaut être en avance), ce qui suit la sortie de l'eau vers le plus tard.
const hTxt = h => { const m = Math.round(h * 60); return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`; };
const bas10 = h => Math.floor(h * 6 + 1e-6) / 6, haut10 = h => Math.ceil(h * 6 - 1e-6) / 6, pres10 = h => Math.round(h * 6) / 6;
const minTxt = m => m == null ? '?' : !isFinite(m) ? 'pas de route' : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h${Math.round(m % 60) ? ' ' + pad(Math.round(m % 60)) : ''}`;
const dureeH = h => minTxt(Math.max(5, Math.round(h * 12) * 5)); // une durée en heures, arrondie à 5 min
const jourTxt = (j, long) => new Date(`${j}T12:00:00`).toLocaleDateString('fr-FR', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });

// ---------- Réglages ----------
function seg(id, key, apres) {
  const el = $(id);
  const peint = () => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === String(S[key]))));
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S[key] = b.dataset.v; peint(); garde(); apres && apres(b.dataset.v); });
  peint(); return peint;
}
const LIM = { lVent: 'vent', lRaf: 'raf', lVag: 'vag', lVit: 'vit', lDmin: 'dmin', lDmax: 'dmax' };
function montreLim() {
  for (const [id, k] of Object.entries(LIM)) $(id).value = lim()[k];
  majAuto();
}
// Tes limites changent : verdicts, couleurs de la carte météo, jours favorables
function apresLimites() { reanalyse(); majJours(); MC.redessine(); if (OPT.liste.length) afficheCmp(false); }
for (const [id, k] of Object.entries(LIM)) $(id).addEventListener('change', e => {
  const v = parseFloat(String(e.target.value).replace(',', '.')); if (!isNaN(v)) { lim()[k] = v; save('kayak.limites', S.lim); apresLimites(); }
});
$('resetLim').addEventListener('click', () => { S.lim[S.profil] = JSON.parse(JSON.stringify(DEF[S.profil])); save('kayak.limites', S.lim); montreLim(); apresLimites(); });
seg('profil', 'profil', () => { montreLim(); apresLimites(); if (D.res) majSac(D.res); });
seg('eau', 'eau');
const peintMode = seg('mode', 'mode', () => { majAuto(); $('kmBox').hidden = S.mode === 'ab'; peintPlacer(); dessinePoints(); });
const peintPlacer0 = seg('placer', 'placer', () => { peintBase(); majAstuce(); });
const peintBase = () => $('bBase').setAttribute('aria-pressed', String(S.placer === 'home'));
const peintPlacer = () => { peintPlacer0(); peintBase(); majAstuce(); };
const peintRayon = seg('rayon', 'rayon', () => majCarteMeteo());
const versCarte = () => { if (innerWidth < 1024) $('carte').scrollIntoView({ behavior: 'smooth', block: 'start' }); };
$('bBase').addEventListener('click', () => { S.placer = S.placer === 'home' ? 'rien' : 'home'; peintPlacer(); if (S.placer === 'home') versCarte(); });
$('km').value = S.km ?? '';
$('km').addEventListener('change', e => { S.km = parseFloat(String(e.target.value).replace(',', '.')) || null; garde(); majAuto(); majJours(); });
// Heure et distance : facultatives. Vides, l'application choisit au mieux.
function majAuto() {
  const fx = [];
  fx.push($('heure').value ? `départ fixé à ${$('heure').value}` : 'heure de départ choisie selon la météo');
  if (S.mode !== 'ab') fx.push(S.km ? `distance fixée à ${fmt(S.km, 1)} km` : `distance proposée entre ${lim().dmin} et ${lim().dmax} km`);
  $('autoTxt').textContent = 'Actuellement : ' + fx.join(', ') + '.';
  $('bAuto').hidden = !$('heure').value && !S.km;
}
$('bAuto').addEventListener('click', () => { $('heure').value = ''; S.km = null; $('km').value = ''; D.hChoix = null; garde(); majAuto(); reanalyse(); majJours(); });
{
  const d = new Date(); d.setDate(d.getDate() + 1); $('jour').value = ymd(d); $('heure').value = '';
  const m = new Date(); $('jour').min = ymd(m); m.setDate(m.getDate() + 6); $('jour').max = ymd(m);
}
$('jour').addEventListener('change', () => {
  D.met = null; J.choisi($('jour').value); majSousTitre();
  if (OPT.liste.length && OPT.choisie == null && !S.trace) lanceOptions(false); // la comparaison suit le jour choisi
  else if (OPT.liste.length) perime(OPT.jour !== $('jour').value);
  if (S.trace) chargeEtAnalyse(); else majCarteMeteo();
});
$('heure').addEventListener('change', () => { D.hChoix = null; majAuto(); reanalyse(); });
const kmVise = () => S.km || (lim().dmin + lim().dmax) / 2;
const heureFixe = () => { if (!$('heure').value) return null; const [h, m] = $('heure').value.split(':').map(Number); return h + m / 60; };
const hDep = () => heureFixe() ?? D.hChoix ?? 10;
function majSousTitre() { $('sousTitre').textContent = `${jourTxt($('jour').value)} · ${S.trace ? S.nom : 'mer, kayak et paddle'}`; }

// ---------- Carte ----------
const map = L.map('carte', { zoomControl: false }).setView([S.view[0], S.view[1]], S.view[2]);
window.__carte = map; // pour les tests
L.control.zoom({ position: 'bottomright' }).addTo(map);
// Fonds de carte : plan clair, vue satellite (pour voir les rochers, les plages, les cales), OpenStreetMap
const FONDS = {
  Plan: L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', { subdomains: 'abcd', maxZoom: 19,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © <a href="https://carto.com/attributions">CARTO</a>' }),
  Satellite: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 18,
    attribution: 'Images © Esri, Maxar, Earthstar Geographics' }),
  OpenStreetMap: L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' })
};
(FONDS[load('kayak.fond', 'Plan')] || FONDS.Plan).addTo(map);
L.control.layers(FONDS, null, { position: 'topright' }).addTo(map);
map.on('baselayerchange', e => save('kayak.fond', e.name));
map.on('moveend', () => { const c = map.getCenter(); S.view = [c.lat, c.lng, map.getZoom()]; garde(); placeSoleil(); });
const cPass = L.layerGroup().addTo(map), cPoints = L.layerGroup().addTo(map), cTrace = L.layerGroup().addTo(map), cMeteo = L.layerGroup().addTo(map);
// Bulle d'aide en haut de la carte, quand elle attend que tu la touches
const astuce = L.DomUtil.create('p', 'astuce', map.getContainer()); astuce.hidden = true;
function majAstuce() {
  const t = S.placer === 'home' ? (S.home ? 'Touche la carte pour déplacer ton camp de base' : 'Touche la carte là où tu dors')
    : S.placer === 'A' && !S.A ? 'Touche la carte : mise à l\'eau' : S.placer === 'B' && !S.B ? 'Touche la carte : arrivée B'
    : S.placer === 'P1' ? 'Touche le passage (pont, goulet…)' : S.placer === 'P2' ? 'Touche un peu plus loin, dans le sens du flot' : '';
  astuce.hidden = !t; astuce.innerHTML = t ? `${ic('pin')}<span>${t}</span>` : '';
}
const pin = (html, cls = '', col = '') => L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 15], html: `<div class="pin ${cls}"${col ? ` style="background:${col}"` : ''}>${html}</div>` });
function dessinePoints() {
  cPoints.clearLayers();
  if (S.home) L.marker(S.home, { icon: pin('<svg><use href="#i-home"/></svg>', 'camp'), title: 'Camp de base', zIndexOffset: 500 }).addTo(cPoints);
  if (S.A) L.marker(S.A, { icon: pin('A', '', '#0b2433'), title: 'Mise à l\'eau', zIndexOffset: 600 }).addTo(cPoints);
  if (S.B && S.mode === 'ab') L.marker(S.B, { icon: pin('B', '', '#d6127e'), title: 'Arrivée', zIndexOffset: 600 }).addTo(cPoints);
  let t = S.A ? 'Mise à l\'eau placée (A sur la carte).' : 'Choisis « Mise à l\'eau », puis touche la carte.';
  if (S.mode === 'ab' && S.A && S.B) t += ` A → B : ${fmt(distKm(S.A, S.B), 1)} km à vol d'oiseau.`;
  $('infoLieu').textContent = t;
  $('infoBase').textContent = S.home ? 'Camp de base placé (maison sur la carte). Pour le déplacer : « Placer sur la carte », puis touche la carte.' : 'Touche « Placer sur la carte » puis l\'endroit où tu dors (location, camping…), ou utilise ta position.';
  $('etapeBase').classList.toggle('fait', !!S.home);
  majAstuce();
}
// Le camp de base vient d'être placé ou déplacé
function apresCamp(premier) {
  majJours(); majCarteMeteo();
  toast(premier ? 'Camp de base placé. Choisis le jour, puis « Trouver 3 options ».' : 'Camp de base déplacé.');
}
map.on('click', e => {
  if (ed.enDessin) return;
  const p = [+e.latlng.lat.toFixed(5), +e.latlng.lng.toFixed(5)];
  if (S.placer === 'P1') { nouveau = { p }; S.placer = 'P2'; aidePass('Touche maintenant un peu plus loin, dans la direction où porte le courant quand la mer monte (flot).'); dessinePassages(); majAstuce(); return; }
  if (S.placer === 'P2') { nouveau.flot = Math.round(cap(nouveau.p, p)); S.placer = 'rien'; peintPlacer(); aidePass(''); $('formPass').hidden = false; $('pNom').focus(); dessinePassages(); return; }
  if (S.placer === 'home') { const premier = !S.home; S.home = p; S.placer = 'rien'; etat(''); garde(); apresCamp(premier); }
  else if (S.placer === 'B') { S.B = p; if (S.mode !== 'ab') { S.mode = 'ab'; peintMode(); $('kmBox').hidden = true; } }
  else if (S.placer === 'A') { S.A = p; D.met = null; if (S.mode === 'ab' && !S.B) S.placer = 'B'; majJours(); }
  else return;
  peintPlacer(); garde(); dessinePoints();
});
$('geo').addEventListener('click', () => {
  if (!navigator.geolocation) { toast('Position indisponible sur cet appareil.'); return; }
  navigator.geolocation.getCurrentPosition(pos => {
    const p = [+pos.coords.latitude.toFixed(5), +pos.coords.longitude.toFixed(5)];
    if (S.placer === 'A') S.A = p; else if (S.placer === 'B') S.B = p;
    else { const premier = !S.home; S.home = p; S.placer = 'rien'; peintPlacer(); garde(); apresCamp(premier); }
    map.setView(p, 12); garde(); dessinePoints();
  }, () => toast('Position refusée ou indisponible.'));
});

// ---------- Trois options autour du camp de base ----------
const COUL_OPT = ['#d6127e', '#1b6fa8', '#7a4fc4'];
const cOpts = L.layerGroup().addTo(map);
const OPT = { ch: null, liste: [], choisie: null, cle: '', jour: null };
window.__opt = OPT; // pour les tests
const ctxOptions = () => ({ home: S.home, minutes: +S.rayon, jour: $('jour').value, lim: lim(), mode: S.mode, km: S.mode === 'ab' ? null : S.km, hFixe: heureFixe(),
  passages: auto => [...PASS.man, ...auto.filter(a => !PASS.man.some(m => proche(m, a)) && !PASS.masques.some(m => proche(m, a, 0.3)))] });
$('bOptions').addEventListener('click', () => lanceOptions(false));
$('bAutres').addEventListener('click', () => lanceOptions(true));
// Nouvelle recherche : on repart d'une page blanche (l'ancien parcours et son analyse disparaissent)
function oublieParcours() {
  ed.set([]); S.trace = null; D.res = null; D.prog = null; garde(); cTrace.clearLayers(); cMeteo.clearLayers();
  for (const id of ['synthese', 'programme', 'sacCard', 'outils', 'propos', 'barre']) $(id).hidden = true;
  solH = null; placeSoleil(); majSousTitre();
}
async function lanceOptions(autres) {
  if (!S.home) { toast('Place d\'abord ton camp de base (étape 1).'); S.placer = 'home'; peintPlacer(); if (innerWidth < 1024) versCarte(); else $('carteSortie').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  const ctx = ctxOptions(), cle = JSON.stringify([ctx.home, ctx.minutes, ctx.jour, ctx.lim, ctx.mode, ctx.km, ctx.hFixe]);
  if (!autres || !OPT.ch || OPT.cle !== cle) OPT.ch = chercheur(ctx, suivi);
  OPT.cle = cle; OPT.jour = ctx.jour; OPT.liste = []; OPT.choisie = null; PAUSE.km = null;
  oublieParcours(); perime(false); dessineOpts();
  $('bOptions').disabled = $('bAutres').disabled = true;
  $('comparer').hidden = false; afficheCmp(true);
  $('comparer').scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    const n = await OPT.ch.suivantes(3, o => { o.num = OPT.liste.length + 1; OPT.liste.push(o); afficheCmp(true); dessineOpts(); });
    etat(n ? '' : OPT.liste.length ? '' : 'Pas d\'autre option trouvée dans ce rayon. Essaie plus loin ou un autre jour.');
    if (!OPT.liste.length) $('tCmp').innerHTML = '<tbody><tr><td>Aucune option trouvée : pas de mise à l\'eau avec parking repérée, ou pas de côte à portée. Essaie un rayon plus grand.</td></tr></tbody>';
    else { afficheCmp(false); majCarteMeteo(); }
  } catch (e) { etat(`Recherche impossible : ${e.message}`); }
  finally { $('bOptions').disabled = $('bAutres').disabled = false; }
}
// Les options affichées ont été calculées pour un autre jour que celui choisi
function perime(oui) {
  let p = $('cmpPerime');
  if (!p) { p = document.createElement('div'); p.id = 'cmpPerime'; p.className = 'perime'; $('tCmp').parentNode.before(p); p.addEventListener('click', e => { if (e.target.closest('button')) lanceOptions(false); }); }
  p.hidden = !oui;
  if (oui) p.innerHTML = `<p>${ic('info')}<span>Ces options ont été calculées pour <b>${jourTxt(OPT.jour, true)}</b>.</span></p><button class="btn2" type="button">${ic('loop')}Refaire pour ${jourTxt($('jour').value, true)}</button>`;
}
function fleches(pts, col) {
  const L0 = longueurKm(pts), pas = Math.max(0.6, Math.min(1.5, L0 / 3)), out = [];
  let acc = pas / 2;
  for (let i = 0; i < pts.length - 1; i++) {
    const l = distKm(pts[i], pts[i + 1]);
    while (acc <= l && l > 0) {
      const f = acc / l, p = [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f];
      out.push(L.marker(p, { interactive: false, icon: L.divIcon({ className: '', iconSize: [18, 18], iconAnchor: [9, 9],
        html: `<svg width="18" height="18" viewBox="-9 -9 18 18" style="transform:rotate(${cap(pts[i], pts[i + 1])}deg)"><path d="M0 -7 L6 6 L0 2.5 L-6 6Z" fill="${col}" stroke="#fff" stroke-width="1.5"/></svg>` }) }));
      acc += pas;
    }
    acc -= l;
  }
  return out;
}
function dessineOpts() {
  cOpts.clearLayers();
  OPT.liste.forEach((o, i) => {
    const col = COUL_OPT[i % 3], pts = o.ar ? [...o.pts, ...o.pts.slice(0, -1).reverse()] : o.pts, sel = OPT.choisie === i;
    if (OPT.choisie != null && sel) return; // l'option choisie est dessinée en détail
    const faible = OPT.choisie != null;
    L.polyline(pts, { color: '#fff', weight: faible ? 5 : 8, opacity: 0.9 }).addTo(cOpts);
    L.polyline(pts, { color: col, weight: faible ? 3 : 5, opacity: faible ? 0.6 : 1 }).on('click', () => choisitOption(i)).addTo(cOpts);
    L.marker(o.lance.p, { icon: L.divIcon({ className: '', iconSize: [26, 26], iconAnchor: [13, 13], html: `<div class="num" style="background:${col}">${o.num}</div>` }), title: o.nomZone, zIndexOffset: 1000 })
      .on('click', () => choisitOption(i)).addTo(cOpts);
    if (S.home) L.polyline([S.home, o.lance.p], { color: col, weight: 2, dashArray: '4 6', opacity: 0.7, interactive: false }).addTo(cOpts);
    // Flèches de sens : sur l'aller (et tout le tour pour une boucle), environ une par kilomètre, au moins deux
    if (!faible) fleches(o.pts, col).forEach(m => m.addTo(cOpts));
  });
  if (OPT.choisie == null && OPT.liste.length) map.fitBounds(L.latLngBounds([S.home, ...OPT.liste.flatMap(o => o.pts)]).pad(0.06), { animate: false });
}
const logiOpt = o => ({ route: o.route, navette: o.navette, marcheA: o.lance.marche, marcheB: o.arrivee?.marche ?? null, ab: !!o.arrivee });
// Tableau : une colonne par option, une ligne par critère ; la meilleure case de chaque ligne en vert
function afficheCmp(enCours) {
  const l = lim(), os = OPT.liste, R = os.map(o => resumeOption(o, l)), P = os.map(o => planJournee(o.best, logiOpt(o))), voit = os.map(o => minutesRoute(o.route));
  const pas = n => `<span class="p ${n}"></span>`;
  const meil = (vals, plusGrand) => { const v = vals.filter(x => x != null); if (os.length < 2 || !v.length) return -1; const m = plusGrand ? Math.max(...v) : Math.min(...v); return v.filter(x => x === m).length === v.length ? -1 : vals.indexOf(m); };
  const lignes = [
    ['check', 'Verdict', os.map(o => { const n = niveau(o.best.max); return `<span class="tag ${n}">${NIV[n]}</span>`; }), meil(os.map(o => o.best.max))],
    ['star', 'Beauté', os.map(o => `<span class="etoiles" aria-label="${o.beaute.etoiles} sur 5">${'★'.repeat(o.beaute.etoiles)}${'☆'.repeat(5 - o.beaute.etoiles)}</span><small>${esc(o.beaute.texte)}</small>${o.beaute.coin ? `<small class="coin">${esc(o.beaute.coin)}</small>` : ''}`), meil(os.map(o => o.beaute.etoiles), true)],
    ['car', 'Voiture', os.map((o, i) => {
      const m = cinq(voit[i]), nav = o.navette ? cinq(minutesRoute(o.navette)) : null;
      return `${pas(m <= +S.rayon ? 'ok' : 'warn')}<b>${minTxt(m)}</b><small>${o.route?.km != null && !o.route.injoignable ? `${fmt(o.route.km)} km par la route` : ''}${o.route?.estime ? ' (estimé)' : ''}${nav != null ? `<br>navette A → B : ${minTxt(nav)}` : ''}</small>`;
    }), meil(voit)],
    ['route', 'Parcours', os.map((o, i) => `<b>${fmt(o.km, 1)} km</b><small>${R[i].dMin != null ? dureeH(R[i].dMin) : '?'} à ${R[i].dMax != null ? dureeH(R[i].dMax) : '?'}${o.ile ? ' · tour d\'île' : o.ar ? ' · aller-retour' : ' · aller simple'}</small>`), -1],
    ['clock', 'Horaires', os.map((o, i) => `<b>${hTxt(o.best.hDep)}</b><small>sur l'eau jusqu'à ${hTxt(haut10(o.best.hFin))}${P[i].maison != null ? `<br>quitter le camp à ${hTxt(bas10(P[i].maison))}` : ''}</small>`), -1],
    ['wind', 'Vent', os.map((o, i) => { const r = R[i]; return `${pas(niveau(r.ventRatio))}<b>${fmt(r.vmax)} nd</b><small>${r.abri >= 50 ? `abrité ${r.abri} %` : r.dos >= r.face ? `dans le dos ${r.dos} %` : `de face ${r.face} %`}</small>`; }), meil(R.map(r => r.ventRatio + (r.face - r.dos) / 200))],
    ['wave', 'Mer', os.map((o, i) => R[i].vag == null ? '–' : `${pas(niveau(R[i].vag / l.vag))}<b>${R[i].vag < 0.2 ? 'plate' : fmt(R[i].vag, 1) + ' m'}</b>`), meil(R.map(r => r.vag))],
    ['current', 'Courant', os.map((o, i) => { const r = R[i], p = r.passages[0];
      if (r.infr) { const m = r.passages.find(x => x.infranchissable); return `${pas('bad')}infranchissable<small>${esc(m.passage)} vers ${hTxt(m.t)}</small>`; }
      if (p) return `${pas(p.axial < -0.5 * l.vit ? 'warn' : 'ok')}${fmt(p.cv / 1.852, 1)} nd ${p.axial >= 0 ? 'porteur' : 'contre'}<small>${esc(p.passage)} vers ${hTxt(p.t)}</small>`;
      return r.contre >= 25 ? `${pas('warn')}contre<small>${r.contre} % du parcours</small>` : r.porteur >= 25 ? `${pas('ok')}porteur<small>${r.porteur} % du parcours</small>` : `${pas('ok')}faible`; }), meil(R.map(r => r.infr ? 99 : r.pireContre))],
    ['sun', 'Soleil', os.map((o, i) => `${pas(R[i].sol >= 30 ? 'warn' : 'ok')}${R[i].sol >= 15 ? `de face ${R[i].sol} %` : 'pas gênant'}<small>${R[i].nuages != null ? 'nuages ' + fmt(R[i].nuages) + ' %' : ''}</small>`), meil(R.map(r => r.sol))],
    ['walk', 'Marche', os.map(o => `${pas(o.lance.marche <= 500 ? 'ok' : 'warn')}${o.lance.marche} m<small>${o.lance.type === 'bord' ? 'mise à l\'eau depuis le bord' : o.lance.type === 'crique' ? 'depuis une crique' : 'depuis la plage'}</small>`), meil(os.map(o => o.lance.marche))],
    ['pause', 'Pauses', os.map(o => { const b = o.beaute, t = [b.plages ? `${b.plages} plage${b.plages > 1 ? 's' : ''}` : '', b.criques ? `${b.criques} crique${b.criques > 1 ? 's' : ''}` : ''].filter(Boolean); return t.length ? t.join(', ') : 'aucune repérée'; }), meil(os.map(o => o.beaute.plages + o.beaute.criques), true)]
  ];
  const vides = enCours ? Math.max(0, 3 - os.length) : 0;
  const tete = os.map((o, i) => `<th><button class="optBtn" data-i="${i}"><span class="opt" style="background:${COUL_OPT[i % 3]}">${o.num}</span><span class="nomOpt">${esc(o.nomZone)}</span><small>${esc(o.lance.nom)}</small></button></th>`).join('')
    + '<th class="attente"><span class="spin"></span><small>recherche…</small></th>'.repeat(vides);
  $('tCmp').innerHTML = `<colgroup><col>${os.map((o, i) => `<col${OPT.choisie === i ? ' class="sel"' : ''}>`).join('')}${'<col>'.repeat(vides)}</colgroup>
    <thead><tr><th></th>${tete}</tr></thead><tbody>${lignes.map(([icn, nom, cells, b]) => `<tr><td><span class="ligneIc">${ic(icn)}${nom}</span></td>${cells.map((c, i) => `<td${i === b ? ' class="best"' : ''}>${c}</td>`).join('')}${'<td></td>'.repeat(vides)}</tr>`).join('')}</tbody>
    <tfoot><tr><td></td>${os.map((o, i) => `<td><button class="btn2" data-i="${i}" aria-pressed="${OPT.choisie === i}">${OPT.choisie === i ? 'Choisie' : 'Choisir'}</button></td>`).join('')}${'<td></td>'.repeat(vides)}</tr></tfoot>`;
}
$('tCmp').addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (b) choisitOption(+b.dataset.i); });
async function choisitOption(i) {
  const o = OPT.liste[i]; if (!o) return;
  OPT.choisie = i; afficheCmp(false); dessineOpts();
  S.mode = o.arrivee ? 'ab' : 'ar'; peintMode(); $('kmBox').hidden = S.mode === 'ab';
  S.A = o.lance.p; S.B = o.arrivee ? o.arrivee.p : null; S.nom = `${o.nomZone} · ${o.nom}`;
  D.G = o.G; D.cote = { plages: o.z.plages, iles: o.z.iles, ways: [] };
  majGoulets(o.courant.auto, o.c, 9000);
  S.logi = { cle: cleLogi(), route: o.route ?? null, navette: o.navette ?? null, marcheA: o.lance.marche, marcheB: o.arrivee?.marche ?? null, nomA: o.lance.nom, nomB: o.arrivee?.nom ?? null };
  // Même météo que pour la comparaison (même jour) : le départ conseillé reste celui du tableau
  if (o.met && OPT.jour === $('jour').value) { D.met = o.met; D.mar = o.mar; COURANT.niv = o.courant.niv; COURANT.vives = o.courant.vives; }
  else try { etat('Prévisions…'); await chargeMeteo(); etat(''); } catch (e) { etat(`Météo indisponible : ${e.message}`); return; }
  S.ar = o.ar; majAR(); D.hChoix = heureFixe() == null ? o.best.hDep : null;
  ed.set(o.pts); S.trace = o.pts.map(q => q.map(x => +x.toFixed(5))); garde();
  $('propos').hidden = true; $('outils').hidden = false; modeEdition(false, false); dessinePoints();
  map.fitBounds(L.latLngBounds(o.ar ? o.pts : o.tout).pad(0.15), { animate: false });
  analyse();
  $('synthese').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- Passages à fort courant ----------
// Repérés automatiquement sur la carte (goulets.js) ; tu peux corriger une vitesse, en masquer un, ou en ajouter un.
const PASS = { man: load('kayak.passages', []), auto: load('kayak.passagesAuto', []), masques: load('kayak.passagesMasques', []) };
const proche = (a, b, km = 0.5) => distKm(a.p || a, b.p || b) < km;
function composePassages() {
  COURANT.passages = [...PASS.man, ...PASS.auto.filter(a => !PASS.man.some(m => proche(m, a)) && !PASS.masques.some(m => proche(m, a, 0.3)))];
}
function gardePass() { save('kayak.passages', PASS.man); save('kayak.passagesAuto', PASS.auto); save('kayak.passagesMasques', PASS.masques); composePassages(); }
// Nouveaux goulets calculés pour le carré autour de centre : ils remplacent les anciens de ce carré
function majGoulets(liste, centre, demiM) {
  PASS.auto = [...PASS.auto.filter(a => distKm(a.p, centre) > demiM / 1000), ...liste].slice(-60);
  gardePass(); listePass(); dessinePassages();
}
composePassages();
let nouveau = null;
const aidePass = t => { $('aidePass').textContent = t; $('aidePass').hidden = !t; };
function listePass() {
  $('listePass').innerHTML = COURANT.passages.length ? COURANT.passages.map((ps, i) => `<div class="pass"><div><b>${esc(ps.nom)}</b>
    <small>${esc(decritPassage(ps))}${ps.auto ? ` · calculé : goulet de ${ps.W} m, bassin de ${fmt(ps.A, 1)} km²` : ' · ta valeur'}</small></div>
    <div class="ligne"><label class="mini">nd<input type="number" min="0" step="0.5" inputmode="decimal" value="${ps.vmax}" data-v="${i}" aria-label="Vitesse max par grande marée, en nœuds"></label>
    <button class="btn2" data-i="${i}">${ps.auto ? 'Masquer' : 'Supprimer'}</button></div></div>`).join('')
    : '<p class="aide">Aucun passage à fort courant repéré pour l\'instant. Ils sont cherchés quand tu demandes des itinéraires.</p>';
}
$('listePass').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const ps = COURANT.passages[+b.dataset.i]; if (!ps) return;
  if (ps.auto) PASS.masques.push({ p: ps.p }); else PASS.man.splice(PASS.man.indexOf(ps), 1);
  gardePass(); listePass(); dessinePassages(); chargeEtAnalyse();
});
// Corriger une vitesse : un passage calculé devient « ta valeur »
$('listePass').addEventListener('change', e => {
  const inp = e.target.closest('input[data-v]'); if (!inp) return;
  const ps = COURANT.passages[+inp.dataset.v], v = parseFloat(String(inp.value).replace(',', '.')); if (!ps || !(v >= 0)) return;
  if (ps.auto) { const { auto, A, W, ...rest } = ps; PASS.man.push({ ...rest, vmax: v }); } else ps.vmax = v;
  gardePass(); listePass(); dessinePassages(); chargeEtAnalyse();
});
$('bPass').addEventListener('click', () => {
  nouveau = null; S.placer = 'P1'; peintPlacer(); $('formPass').hidden = true;
  aidePass('Touche le passage sur la carte (pont, goulet, entrée de rade…).');
  if (innerWidth < 1024) window.scrollTo({ top: 0, behavior: 'smooth' });
});
$('pAnn').addEventListener('click', () => { nouveau = null; S.placer = 'rien'; peintPlacer(); $('formPass').hidden = true; aidePass(''); dessinePassages(); });
$('pOk').addEventListener('click', () => {
  const v = parseFloat(String($('pV').value).replace(',', '.'));
  if (!nouveau?.flot && nouveau?.flot !== 0 || !(v > 0)) { aidePass('Indique la vitesse maximale du courant, en nœuds.'); return; }
  PASS.man.push({ p: nouveau.p, flot: nouveau.flot, vmax: v, nom: $('pNom').value.trim() || 'Passage' });
  gardePass(); nouveau = null; $('formPass').hidden = true; $('pNom').value = ''; $('pV').value = '';
  listePass(); dessinePassages(); chargeEtAnalyse();
});
// Passages sur la carte : flèche du courant à l'heure du curseur (ou sens du flot si pas encore de marée)
function dessinePassages(h) {
  cPass.clearLayers();
  const tous = [...COURANT.passages, ...(nouveau ? [{ ...nouveau, nom: 'Nouveau passage', vmax: 0 }] : [])];
  for (const ps of tous) {
    const c = h != null ? courantPassage(ps, h) : null;
    const dir = c ? c.cd : ps.flot, nd = c ? c.cv / 1.852 : null;
    const txt = `${esc(ps.nom)}${nd != null ? ` · <b>${fmt(nd, 1)} nd</b> ${nd < 0.5 ? '(étale)' : c.flot ? '(flot)' : '(jusant)'}` : ''}`;
    L.marker(ps.p, { interactive: false, icon: L.divIcon({ className: '', iconSize: [150, 60], iconAnchor: [75, 22],
      html: `<div class="wx">${dir != null ? `<svg width="44" height="44" viewBox="-22 -22 44 44" style="transform:rotate(${dir}deg)"><path d="M0 -16 L9 6 L0 1 L-9 6Z" fill="#1b6fa8" stroke="#fff" stroke-width="2"/></svg>` : '<svg width="44" height="44"><circle cx="22" cy="22" r="8" fill="#1b6fa8" stroke="#fff" stroke-width="2"/></svg>'}<div><span class="chip" style="color:#1b6fa8">${txt}</span></div></div>` }) }).addTo(cPass);
  }
}

// ---------- Propositions d'itinéraires depuis une mise à l'eau connue ----------
let props = [];
$('bProp').addEventListener('click', propose);
async function chargeMeteo() {
  const jour = $('jour').value;
  D.met = (await vent([S.A], jour))[0];
  D.mar = null;
  if (S.eau === 'mer') { try { D.mar = (await mer([S.A], jour))[0]; } catch { D.mar = null; } }
  // Pour les passages à fort courant : niveau de la mer du jour et marnage de grande marée
  COURANT.niv = D.mar?.niv || null; COURANT.vives = null;
  if (S.eau === 'mer') { try { COURANT.vives = await marnageVives(S.A); } catch { COURANT.vives = null; } }
}
async function propose() {
  if (!S.A) { toast('Place d\'abord la mise à l\'eau.'); return; }
  if (S.mode === 'ab' && !S.B) { toast('Place aussi l\'arrivée B.'); return; }
  $('bProp').disabled = true;
  try {
    etat('Prévisions AROME…');
    const centre = S.mode === 'ab' ? [(S.A[0] + S.B[0]) / 2, (S.A[1] + S.B[1]) / 2] : S.A;
    await chargeMeteo();
    montreMeteo();
    props = [];
    let pbCote = null;
    if (S.eau === 'mer') try {
      etat('Trait de côte (OpenStreetMap)…');
      const dists = S.km ? [S.km] : [...new Set([lim().dmin, (lim().dmin + lim().dmax) / 2, lim().dmax].map(x => Math.round(x)))];
      const demi = S.mode === 'ab' ? distKm(S.A, S.B) * 500 + 2000 : Math.min(9000, Math.max(...dists) * 400 + 1500);
      // Source principale : tuiles OpenFreeMap (rapides). En secours : serveur OpenStreetMap.
      try {
        const z = await zoneMer(centre, demi * 1.05, suivi);
        etat('Calcul des itinéraires…'); await new Promise(r => setTimeout(r, 30));
        D.cote = { plages: z.plages, iles: z.iles, ways: [] };
        D.G = grilleTuiles(z, centre, demi);
        // Goulets à fort courant (entrées de ria, dessous de pont…) : calculés avant d'évaluer les itinéraires
        if (D.G && COURANT.vives) {
          etat('Courants dans les goulets…'); await new Promise(r => setTimeout(r, 30));
          try { majGoulets(await goulets(D.G, z, centre, COURANT.vives, suivi), centre, demi); } catch (e) { console.warn('goulets', e); }
        }
      } catch (e1) {
        suivi('Tuiles indisponibles, essai avec OpenStreetMap…');
        D.cote = await cote(centre, demi / 1000 * 1.2, suivi);
        etat('Calcul des itinéraires…'); await new Promise(r => setTimeout(r, 30));
        D.G = grille(D.cote.ways, centre, demi);
      }
      if (D.G) {
        if (S.mode === 'ab') { const p = trajet(D.G, S.A, S.B); if (p) props.push({ nom: 'Trajet le long de la côte', pts: p }); }
        else {
          const vus = new Set();
          for (const k of dists) for (const p of propositions(D.G, S.A, k, D.cote, D.cote.iles)) {
            const cle = p.nom + Math.round(longueurKm(p.pts)); if (vus.has(cle)) continue; vus.add(cle);
            props.push(p);
          }
        }
      }
    } catch (e) { pbCote = e.message; D.G = null; D.cote = null; } else { D.G = null; D.cote = null; }
    if (!props.length) {
      etat('');
      $('propos').hidden = false;
      const pourquoi = pbCote ? `Le trait de côte n'a pas pu être chargé : ${esc(pbCote)}. Les serveurs OpenStreetMap sont parfois saturés : réessaie dans quelques minutes.`
        : S.eau === 'mer' ? 'Je n\'ai pas trouvé d\'itinéraire automatique ici.' : 'En rivière et sur lac, je ne trace pas encore automatiquement.';
      $('listeProp').innerHTML = `<p class="aide">${pourquoi} En attendant, tu peux dessiner ton parcours : touche « Dessiner », puis touche la carte point par point.</p>`;
      $('outils').hidden = false; modeEdition(true, true);
      S.ar = false; majAR(); if (S.mode === 'ab') ed.set([S.A, S.B]); else ed.set([S.A]);
      return;
    }
    // Meilleur départ et meilleur sens pour chaque itinéraire
    // Trajet A → B : le sens reste celui que tu as choisi ; l'autre sens n'est qu'une suggestion
    const libre = S.mode !== 'ab';
    for (const p of props) {
      // Aller-retour : on évalue l'aller ET le retour (le tracé ne garde que l'aller)
      const tout = p.ar ? [...p.pts, ...p.pts.slice(0, -1).reverse()] : p.pts;
      p.km = longueurKm(tout); p.best = meilleur(tout, D.met, D.mar, lim(), D.G, libre, heureFixe())[0] || null;
      if (!libre) { const r = meilleur(tout.slice().reverse(), D.met, D.mar, lim(), D.G, false, heureFixe())[0]; p.alt = r ? { ...r, inverse: true } : null; }
    }
    // À conditions égales, on préfère une distance au milieu de ta fourchette
    const mil = S.km || (lim().dmin + lim().dmax) / 2;
    // Hors de la fourchette : pénalité ; tour d'île : petit bonus (c'est souvent le plus joli)
    const bas = S.km ? S.km * 0.8 : lim().dmin, haut = S.km ? S.km * 1.2 : lim().dmax;
    const ord = p => p.best ? p.best.p + 0.03 * Math.abs(p.km - mil) + 0.3 * Math.max(0, bas - p.km, p.km - haut) - (p.ile ? 0.1 : 0) : 1e9;
    props.sort((a, b) => ord(a) - ord(b));
    props = props.slice(0, 6);
    afficheProps(0);
    choisitProp(0);
    etat('');
  } catch (e) { etat(`Problème : ${e.message}`); } finally { $('bProp').disabled = false; }
}
// Météo à la mise à l'eau, affichée dès qu'elle arrive (même sans tracé)
function montreMeteo() {
  const l = lim(), dur = kmVise() / l.vit, hf = heureFixe();
  let best = null;
  for (const h0 of hf != null ? [hf] : [8, 9, 10, 11, 12, 13, 14, 15, 16, 17]) {
    if (hf == null && (!deJour(D.met, S.A, h0) || !deJour(D.met, S.A, h0 + dur))) continue;
    let max = 0;
    for (let h = Math.floor(h0); h <= Math.min(23, Math.ceil(h0 + dur)); h++) max = Math.max(max, conditions(D.met, D.mar, h, null, l, S.A, null).ratio);
    if (!best || max < best.max) best = { h0, max };
  }
  if (!best) return;
  if (hf == null && D.hChoix == null) D.hChoix = best.h0;
  const r = conditions(D.met, D.mar, Math.floor(best.h0), null, l, S.A, null), n = niveau(best.max);
  $('synthese').hidden = false; $('synthese').className = `card verdict ${n}`;
  $('synthese').innerHTML = `<div class="vhead"><div class="vtitre"><span class="vpast">${ic(n === 'ok' ? 'check' : 'warn')}</span><p class="titre">${NIV[n]}</p></div>
    <p class="vsous">À la mise à l'eau · ${jourTxt($('jour').value, true)}</p></div>
    <div class="vcorps"><p class="conseil">Pour ${dureeH(dur)} de navigation, départ ${hf == null ? 'conseillé ' : ''}à ${hTxt(best.h0)}.</p>
    <div class="chiffres"><div><b>${fmt(r.v)} nd</b><span>vent ${r.dir != null ? cardDe(r.dir) : ''}, rafales ${fmt(r.raf)}</span></div>
    <div><b>${r.vag != null ? fmt(r.vag, 1) + ' m' : '–'}</b><span>vagues</span></div><div><b>${fmt(r.nuage)} %</b><span>nuages</span></div></div></div>`;
  $('barre').hidden = false; $('hSlide').min = 6; $('hSlide').max = 21; $('hSlide').value = best.h0;
  $('hSlide').style.setProperty('--piste', piste(6, 21, best.h0, best.h0 + dur));
  map.setView(S.A, Math.max(map.getZoom(), 12));
  heureCarte(best.h0); liens();
}
function afficheProps(sel) {
  $('propos').hidden = false;
  $('listeProp').innerHTML = props.map((p, i) => {
    const b = p.best, n = b ? niveau(b.max) : 'bad';
    return `<button class="choix" data-i="${i}" aria-pressed="${i === sel}"><b>${esc(p.nom)}</b><span class="tag ${n}">${b ? NIV[n] : 'Hors créneau'}</span>
      <small>${fmt(p.km, 1)} km · ${b ? 'départ conseillé ' + hTxt(b.hDep) + (b.inverse ? ' · dans l\'autre sens' : '') : 'trop long pour la journée'}${p.alt && b && p.alt.p < b.p - 0.05 ? ' · le sens B → A serait plus favorable' : ''}</small></button>`;
  }).join('');
}
$('listeProp').addEventListener('click', e => { const b = e.target.closest('.choix'); if (b && props.length) { choisitProp(+b.dataset.i); afficheProps(+b.dataset.i); } });
function choisitProp(i) {
  const p = props[i]; if (!p) return;
  S.ar = !!p.ar; majAR();
  const pts = p.best?.inverse && !p.ar ? p.pts.slice().reverse() : p.pts;
  D.hChoix = p.best ? p.best.hDep : null;
  S.nom = p.nom; ed.set(pts); S.trace = pts.map(q => q.map(x => +x.toFixed(5))); garde();
  $('outils').hidden = false; modeEdition(false, false);
  map.fitBounds(L.latLngBounds(pts).pad(0.15));
  analyse();
}

// ---------- Édition du tracé ----------
const ed = editeur(map, pts => { D.hChoix = null; S.trace = pts.map(q => q.map(x => +x.toFixed(5))); garde(); analyse(); },
  pts => { // pendant le déplacement : le tracé suit le doigt, l'analyse se refait au lâcher
    cTrace.clearLayers(); L.polyline(complet(pts), { color: '#d6127e', weight: 4, opacity: 0.8, interactive: false }).addTo(cTrace);
  });
function majAR() { $('bAR').setAttribute('aria-pressed', String(S.ar)); }
$('bAR').addEventListener('click', () => { S.ar = !S.ar; majAR(); garde(); D.hChoix = null; analyse(); });
function modeEdition(modif, dessin) {
  ed.actif(modif); ed.dessin(dessin);
  $('bModif').setAttribute('aria-pressed', String(modif && !dessin));
  $('bDessin').setAttribute('aria-pressed', String(dessin));
  dessineTrace();
}
$('bModif').addEventListener('click', () => modeEdition($('bModif').getAttribute('aria-pressed') !== 'true', false));
$('bDessin').addEventListener('click', () => { const on = $('bDessin').getAttribute('aria-pressed') !== 'true'; modeEdition(true, on); if (on && !ed.pts.length && S.A) ed.set([S.A]); });
$('bAnnul').addEventListener('click', () => ed.annuler());
$('bVider').addEventListener('click', () => { ed.vider(); modeEdition(true, true); if (S.A) ed.set([S.A]); });
async function envoieGPX() {
  if (ed.pts.length < 2) return;
  const tout = complet(ed.pts);
  const pauses = (D.cote?.plages || []).filter(b => tout.some(p => distKm(p, b.p) < 0.4)).slice(0, 10);
  const nom = `${S.nom} ${$('jour').value}`;
  const r = await envoyer(nom, versGPX(nom, tout, pauses));
  toast(r === 'partage' ? 'GPX partagé.' : r === 'telechargement' ? 'GPX enregistré dans tes téléchargements.' : '');
}
$('bGPX').addEventListener('click', envoieGPX);

// ---------- Programme de la journée ----------
const PROG = Object.assign({ gonflage: 20, rangement: 20, pause: 0, circ: 'normale' }, load('kayak.prog', {}));
const appliqueCirc = () => Object.assign(ROUTE, CIRCULATION[PROG.circ] || CIRCULATION.normale);
appliqueCirc();
PAUSE.h = PROG.pause / 60;
// Clé des temps de route mémorisés (r3 : nouvelle méthode de calcul, les anciens temps sont recalculés)
const cleLogi = () => JSON.stringify(['r3', S.home, S.A, S.mode === 'ab' ? S.B : null]);
const CIRC_AIDE = {
  fluide: 'Fluide (hors saison, tôt le matin) : temps du calcul d\'itinéraire + 10 %, plus 2 min pour se garer.',
  normale: 'Normale : temps du calcul d\'itinéraire + 20 % (bourgs, petites routes, kayaks sur le toit), plus 3 min pour se garer.',
  chargee: 'Chargée (été, week-end, entrées de presqu\'île) : temps du calcul d\'itinéraire + 45 %, plus 5 min pour se garer.'
};
function montreProgReglages() {
  $('pGonf').value = PROG.gonflage; $('pRang').value = PROG.rangement; $('pPause').value = PROG.pause || '';
  $('pauseSeg').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === PROG.pause)));
  $('pCirc').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === PROG.circ)));
  $('circAide').textContent = CIRC_AIDE[PROG.circ] || '';
}
function majProg(k, v) {
  PROG[k] = k === 'circ' ? v : Math.max(0, Math.round(v) || 0); save('kayak.prog', PROG);
  PAUSE.h = PROG.pause / 60; appliqueCirc(); montreProgReglages();
  if (k === 'pause') { D.hChoix = null; reanalyse(); majJours(); }
  else { if (D.res) afficheJournee(D.res); if (OPT.liste.length) afficheCmp(false); }
}
$('pauseSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) majProg('pause', +b.dataset.v); });
$('pPause').addEventListener('change', e => majProg('pause', +e.target.value));
$('pGonf').addEventListener('change', e => majProg('gonflage', +e.target.value));
$('pRang').addEventListener('change', e => majProg('rangement', +e.target.value));
$('pCirc').addEventListener('click', e => { const b = e.target.closest('button'); if (b) majProg('circ', b.dataset.v); });
// Temps de route camp de base → mise à l'eau, et entre A et B pour la navette (calculés une fois par trajet)
async function logistique() {
  const cle = cleLogi(); if (!S.home || !S.A) return;
  const L0 = S.logi && S.logi.cle === cle ? S.logi : { cle, route: null, navette: null, marcheA: null, marcheB: null };
  let change = false;
  try {
    // une estimation (serveur muet la dernière fois) est redemandée à chaque analyse
    if (!L0.route || L0.route.estime) { const r = (await trajets(S.home, [S.A]))[0]; if (!r.estime || !L0.route) { L0.route = r; change = true; } }
    if (S.mode === 'ab' && S.B && (!L0.navette || L0.navette.estime)) { const n = (await trajets(S.A, [S.B]))[0]; if (!n.estime || !L0.navette) { L0.navette = n; change = true; } }
  } catch { return; }
  if (cleLogi() !== cle) return; // le départ a changé pendant le calcul
  S.logi = L0;
  if (change) { garde(); if (D.res) afficheJournee(D.res); }
}
// Ce qu'on sait du trajet : calcul d'itinéraire, sinon estimation à vol d'oiseau (signalée)
function logi() {
  const ab = S.mode === 'ab' && !!S.B, lo = S.logi && S.logi.cle === cleLogi() ? S.logi : {};
  const est = (a, b) => { const d = distKm(a, b) * 1.5; return { s: d / 45 * 3600, km: d, estime: true }; };
  return { ...lo, ab, route: lo.route || (S.home && S.A ? est(S.home, S.A) : null), navette: lo.navette || (ab ? est(S.A, S.B) : null) };
}
// Toutes les heures de la journée, à la minute (on arrondit seulement à l'affichage)
const portage = m => Math.max(5, Math.ceil(2 * (m ?? 100) / 60)); // deux trajets (chargé puis à vide), ~60 m/min
function planJournee(e, lo) {
  const ab = !!lo.ab, g = PROG.gonflage, r = PROG.rangement;
  const v0 = minutesRoute(lo.route), voit = v0 != null && isFinite(v0) ? v0 : null;
  const n0 = ab ? minutesRoute(lo.navette) : 0, tAB = ab ? (n0 != null && isFinite(n0) ? n0 : 15) : 0;
  const pA = portage(lo.marcheA), pB = portage(ab ? lo.marcheB : lo.marcheA);
  const navette = 2 * tAB, prep = ab ? (S.profil === 'famille' ? Math.max(g, navette) : g + navette) : g;
  const tEau = e.hDep, tPark = tEau - (pA + prep) / 60, maison = voit != null ? tPark - voit / 60 : null;
  const tSortie = e.hFin, tRange = tSortie + pB / 60, tFinRange = tRange + r / 60, tDepRetour = tFinRange + tAB / 60;
  return { ab, g, r, voit, tAB, pA, pB, navette, tEau, tPark, maison, tSortie, tRange, tFinRange, tDepRetour,
    retour: voit != null ? tDepRetour + voit / 60 : null, injoignable: !!lo.route?.injoignable };
}
// Pause : sur une plage ou une crique proche du milieu du parcours, sinon à mi-parcours
function placePause(pts) {
  const tot = longueurKm(pts); let best = null, acc = 0;
  const cum = pts.map((p, i) => (acc += i ? distKm(pts[i - 1], p) : 0));
  for (const b of D.cote?.plages || []) {
    let k = -1, dm = 0.4; pts.forEach((p, i) => { const d = distKm(p, b.p); if (d < dm) { dm = d; k = i; } });
    if (k < 0 || cum[k] < tot * 0.25 || cum[k] > tot * 0.75) continue;
    const ecart = Math.abs(cum[k] - tot / 2) - (b.nomme ? 0.3 : 0);
    if (!best || ecart < best.ecart) best = { ecart, km: cum[k], nom: b.nomme ? b.nom : b.crique ? 'une crique' : 'une plage' };
  }
  PAUSE.km = best ? best.km : null; D.lieuPause = best ? best.nom : null;
}
// Lever et coucher du soleil à la mise à l'eau (à 5 minutes près)
const altSoleil = h => soleil(D.met.t0 + h * 36e5, S.A[0], S.A[1]).alt;
const coucher = () => { if (!D.met || !S.A) return null; for (let h = 12; h < 24; h += 1 / 12) if (altSoleil(h) < -0.83) return h; return null; };
const lever = () => { if (!D.met || !S.A) return null; for (let h = 12; h > 0; h -= 1 / 12) if (altSoleil(h) < -0.83) return h + 1 / 12; return null; };
const lieuNom = n => !n ? '' : ['Plage', 'Crique'].includes(n) ? 'la ' + n.toLowerCase() : n === 'Bord de l\'eau' ? 'la mise à l\'eau' : n;
function programme(e) {
  $('programme').hidden = false; montreProgReglages();
  const lo = logi(), P = planJournee(e, lo), items = [];
  const it = (t, icn, titre, detail = '', cls = '') => items.push({ t, icn, titre, detail, cls });
  const nomA = lieuNom(lo.nomA), ab = P.ab;
  if (P.injoignable) it(null, 'warn', 'Pas de route trouvée jusqu\'à la mise à l\'eau', 'Île sans pont, bac ou chemin privé ? Vérifie l\'accès avant de partir.', 'alerte');
  else if (P.maison != null) it(bas10(P.maison), 'home', 'Départ du camp de base', `${minTxt(cinq(P.voit))} de route${lo.route?.km != null ? ` (${fmt(lo.route.km)} km)` : ''}${nomA ? ` jusqu'à ${nomA}` : ''}${lo.route?.estime ? ' : estimation, le calcul d\'itinéraire n\'a pas répondu' : ''}`, 'camp');
  it(bas10(P.tPark), 'parking', 'Arrivée au parking', 'Déchargez les kayaks et paddles.');
  if (ab) it(bas10(P.tPark), 'swap', 'Navette des voitures', `Une voiture va se garer à l'arrivée B (${minTxt(cinq(P.tAB))}), l'autre la suit pour ramener le conducteur.${S.profil === 'famille' ? ' Pendant ce temps, les autres gonflent.' : ''}`);
  it(bas10(ab && S.profil !== 'famille' ? P.tPark + P.navette / 60 : P.tPark), 'pump', 'Gonflage et préparation', minTxt(P.g));
  it(bas10(P.tEau - P.pA / 60), 'walk', 'Portage jusqu\'à l\'eau', `${lo.marcheA != null ? lo.marcheA + ' m' : 'distance inconnue'}, environ ${P.pA} min (deux trajets)`);
  it(P.tEau, 'kayak', 'Mise à l\'eau', `${fmt(e.km, 1)} km, ${dureeH(e.hFin - e.hDep - e.pauseH)} de navigation prévue`, 'eau');
  if (e.pause) it(pres10(e.pause.t), 'pause', `Pause de ${dureeH(e.pause.h)}`, `${D.lieuPause ? 'à ' + D.lieuPause : 'à mi-parcours'} (km ${fmt(e.pause.km, 1)}), reprise vers ${hTxt(pres10(e.pause.t + e.pause.h))}`, 'pause');
  it(haut10(P.tSortie), 'flag', ab ? 'Arrivée à B, sortie de l\'eau' : 'Retour à la mise à l\'eau', '', 'but');
  it(haut10(P.tSortie), 'walk', 'Portage jusqu\'à la voiture', `environ ${P.pB} min`);
  it(haut10(P.tRange), 'bag', 'Dégonflage et rangement', minTxt(P.r));
  if (ab) it(haut10(P.tFinRange), 'car', 'Récupérer l\'autre voiture à A', `${minTxt(cinq(P.tAB))} de route`);
  if (P.retour != null) { it(haut10(P.tDepRetour), 'car', 'Route du retour', minTxt(cinq(P.voit))); it(haut10(P.retour), 'home', 'Retour au camp de base', '', 'camp'); }
  // Repère : le coucher du soleil, à sa place dans la journée
  const cs = coucher();
  if (cs != null) {
    const tard = P.tSortie > cs - 0.25, k = items.findIndex(x => x.t != null && x.t > cs);
    const x = { t: cs, icn: 'sunset', titre: 'Coucher du soleil', detail: tard ? 'Retour trop tard : avance le départ.' : `${dureeH(cs - P.tSortie)} de marge après la sortie de l'eau`, cls: tard ? 'note alerte' : 'note' };
    if (k < 0) items.push(x); else items.splice(k, 0, x);
  }
  $('prog').innerHTML = items.map(x => `<li class="${x.cls}"><span class="h">${x.t != null ? hTxt(x.t) : ''}</span><span class="pi">${ic(x.icn)}</span><div class="pt2"><b>${esc(x.titre)}</b>${x.detail ? `<small>${esc(x.detail)}</small>` : ''}</div></li>`).join('');
  D.prog = { items, P };
  ruban(P, e);
  actions();
}
// La journée d'un coup d'œil : route, préparation, navigation, pause, nuit
function ruban(P, e) {
  const t0 = Math.floor(((P.maison ?? P.tPark) - 0.25) * 2) / 2, t1 = Math.ceil(((P.retour ?? P.tFinRange) + 0.25) * 2) / 2, Lh = t1 - t0;
  const x = h => (h - t0) / Lh * 100;
  const sp = (cls, a, b) => b > a ? `<span class="${cls}" style="left:${x(a).toFixed(2)}%;width:${(x(b) - x(a)).toFixed(2)}%"></span>` : '';
  const parts = [];
  if (P.maison != null) parts.push(sp('r-route', P.maison, P.tPark));
  parts.push(sp('r-prep', P.tPark, P.tEau));
  if (e.pause) parts.push(sp('r-eau', P.tEau, e.pause.t), sp('r-pause', e.pause.t, e.pause.t + e.pause.h), sp('r-eau', e.pause.t + e.pause.h, P.tSortie));
  else parts.push(sp('r-eau', P.tEau, P.tSortie));
  parts.push(sp('r-prep', P.tSortie, P.tDepRetour));
  if (P.retour != null) parts.push(sp('r-route', P.tDepRetour, P.retour));
  const lv = lever(), cs = coucher();
  if (lv != null && lv > t0) parts.push(sp('r-nuit', t0, Math.min(lv, t1)));
  if (cs != null && cs < t1) parts.push(sp('r-nuit', Math.max(cs, t0), t1));
  // Repères horaires, sans chevauchement (le premier et le dernier passent avant les autres)
  const reps = [[bas10(P.maison ?? P.tPark), 'g', 3], [P.tEau, '', 2], [haut10(P.tSortie), '', 2], [haut10(P.retour ?? P.tFinRange), 'd', 3]];
  const gardes = [];
  for (const r of [...reps].sort((a, b) => b[2] - a[2])) if (!gardes.some(g => Math.abs(x(g[0]) - x(r[0])) < 15)) gardes.push(r);
  const nuit = (lv != null && lv > t0) || (cs != null && cs < t1);
  const leg = [...(P.maison != null ? [['r-route', 'Route']] : []), ['r-prep', 'Préparation'], ['r-eau', 'Sur l\'eau'], ...(e.pause ? [['r-pause', 'Pause']] : []), ...(nuit ? [['r-nuit', 'Nuit']] : [])];
  $('ruban').innerHTML = `<div class="rub" role="img" aria-label="Journée de ${hTxt(reps[0][0])} à ${hTxt(reps[3][0])}">${parts.join('')}</div>
    <div class="rubT">${gardes.map(([h, c]) => `<span class="${c}" style="left:${x(h).toFixed(2)}%">${hTxt(h)}</span>`).join('')}</div>
    <div class="rubL">${leg.map(([c, t]) => `<span><i class="${c}"></i>${t}</span>`).join('')}</div>`;
}
// Raccourcis : guidage jusqu'au parking, agenda, partage, montre
function actions() {
  const g = liensGuidage(S.A), b = S.mode === 'ab' && S.B ? liensGuidage(S.B) : null;
  $('actions').innerHTML = `<a class="fort" href="${g.google}" target="_blank" rel="noopener">${ic('nav')}Y aller avec Google Maps</a>
    <a href="${g.waze}" target="_blank" rel="noopener">${ic('car')}Waze</a>
    ${b ? `<a href="${b.google}" target="_blank" rel="noopener">${ic('flag')}Aller à B</a>` : ''}
    <button type="button" data-a="ics">${ic('cal')}Agenda</button>
    <button type="button" data-a="partage">${ic('share')}Partager</button>
    <button type="button" data-a="gpx">${ic('gpx')}Montre (GPX)</button>`;
}
$('actions').addEventListener('click', async ev => {
  const b = ev.target.closest('button[data-a]'); if (!b || !D.prog || !D.res) return;
  const { items, P } = D.prog, jour = $('jour').value;
  const lignes = items.filter(x => x.t != null).map(x => `${hTxt(x.t)}  ${x.titre}${x.detail ? ` : ${x.detail}` : ''}`);
  const lienA = liensGuidage(S.A).carte;
  if (b.dataset.a === 'ics') {
    const txt = ics({ jour, debut: bas10(P.maison ?? P.tPark), fin: haut10(P.retour ?? P.tFinRange), titre: `Kayak : ${S.nom}`, lieu: S.nom, p: S.A,
      description: [`${D.verdict} · ${fmt(D.res.km, 1)} km`, '', ...lignes, '', `Mise à l'eau : ${lienA}`].join('\n') });
    const r = await partageFichier(`sortie-kayak-${jour}.ics`, txt, 'text/calendar');
    toast(r === 'telechargement' ? 'Fichier agenda enregistré : ouvre-le pour l\'ajouter à ton agenda.' : r === 'partage' ? 'Envoyé.' : '');
  } else if (b.dataset.a === 'partage') {
    const txt = [`Sortie kayak · ${jourTxt(jour, true)}`, `${S.nom} · ${fmt(D.res.km, 1)} km · ${D.verdict}`, '', ...lignes, '', `Mise à l'eau : ${lienA}`].join('\n');
    const r = await partageTexte(`Sortie kayak · ${jourTxt(jour, true)}`, txt);
    toast(r === 'copie' ? 'Programme copié : colle-le dans un message.' : r === 'echec' ? 'Partage impossible sur cet appareil.' : '');
  } else if (b.dataset.a === 'gpx') envoieGPX();
});

// ---------- À emporter ----------
function majSac(e) {
  if (!e) { $('sacCard').hidden = true; return; }
  const M = e.morceaux, tA = M.map(m => m.temp).filter(x => x != null), nu = M.map(m => m.nuage).filter(x => x != null), cs = coucher();
  const liste = listeSac({ profil: S.profil, ab: S.mode === 'ab' && !!S.B, eauT: D.mar?.eauT?.find(x => x != null) ?? null,
    airMin: tA.length ? Math.min(...tA) : null, vMax: Math.max(...M.map(m => m.v ?? 0)), pluie: M.some(m => (m.pluie ?? 0) > 0.3),
    soleil: nu.length ? nu.reduce((a, b) => a + b, 0) / nu.length < 60 : false, dureeH: e.hFin - e.hDep, pauseMin: PROG.pause,
    nuitProche: cs != null && e.hFin > cs - 0.75, gpx: true });
  const mem = load('kayak.sac', {}), faits = mem.jour === $('jour').value ? mem.faits || [] : [];
  $('sacCard').hidden = false;
  $('sac').innerHTML = liste.map(x => `<li><label><input type="checkbox" data-id="${x.id}"${faits.includes(x.id) ? ' checked' : ''}><span>${esc(x.txt)}${x.pourquoi ? `<small>${esc(x.pourquoi)}</small>` : ''}</span></label></li>`).join('');
  sacCompte();
}
function sacCompte() {
  const b = [...$('sac').querySelectorAll('input')], n = b.filter(x => x.checked).length;
  $('sacAide').textContent = n && n === b.length ? 'Tout est prêt. Bonne sortie !' : `Selon la météo et ta sortie. ${n} sur ${b.length} prêts.`;
}
$('sac').addEventListener('change', () => { save('kayak.sac', { jour: $('jour').value, faits: [...$('sac').querySelectorAll('input:checked')].map(x => x.dataset.id) }); sacCompte(); });
$('sacRaz').addEventListener('click', () => { $('sac').querySelectorAll('input').forEach(x => { x.checked = false; }); save('kayak.sac', { jour: $('jour').value, faits: [] }); sacCompte(); });

// ---------- Analyse et synthèse ----------
async function chargeEtAnalyse() { if (!S.A) return; try { etat('Prévisions…'); await chargeMeteo(); etat(''); analyse(); } catch (e) { etat(`Météo indisponible : ${e.message}`); } }
function reanalyse() { if (D.met && ed.pts.length > 1) analyse(); }
// Points de vigilance : du plus grave au plus rassurant
function vigilance(e) {
  const l = lim(), M = e.morceaux, T = e.tot, pc = x => Math.round(100 * x / Math.max(0.01, T.km)), V = [];
  const vig = (niv, icn, titre, txt = '') => V.push({ niv, icn, titre, txt });
  const pire = (arr, f) => arr.reduce((a, b) => (f(b) > f(a) ? b : a), arr[0]);
  const mV = pire(M, m => m.v ?? 0), mR = pire(M, m => m.raf ?? 0), vMax = mV.v ?? 0, rMax = mR.raf ?? 0;
  if (vMax > l.vent) vig('bad', 'wind', `Vent jusqu'à ${fmt(vMax)} nœuds`, `Au-dessus de ta limite (${l.vent} nœuds), vers ${hTxt(mV.t)}.`);
  else if (vMax > 0.8 * l.vent) vig('warn', 'wind', `Vent soutenu : ${fmt(vMax)} nœuds`, `Proche de ta limite (${l.vent} nœuds), vers ${hTxt(mV.t)}.`);
  if (rMax > l.raf) vig('bad', 'wind', `Rafales jusqu'à ${fmt(rMax)} nœuds`, `Ta limite : ${l.raf} nœuds.`);
  else if (rMax - vMax >= 10) vig('warn', 'wind', 'Vent irrégulier', `Rafales jusqu'à ${fmt(rMax)} nœuds pour ${fmt(vMax)} de vent moyen : garde de la marge.`);
  const W = M.filter(m => m.vag != null), mG = W.length ? pire(W, m => m.vag) : null;
  if (mG && mG.vag > l.vag) vig('bad', 'wave', `Vagues jusqu'à ${fmt(mG.vag, 1)} m`, `Ta limite : ${fmt(l.vag, 1)} m.`);
  else if (mG && mG.vag > 0.8 * l.vag) vig('warn', 'wave', `Vagues de ${fmt(mG.vag, 1)} m`, `Proche de ta limite (${fmt(l.vag, 1)} m).`);
  const terre = M.filter(m => m.abri && (m.v ?? 0) >= 8);
  if (terre.length) {
    const v = Math.max(...terre.map(m => m.v));
    vig(v >= 12 ? 'bad' : 'warn', 'warn', 'Vent de terre', `${fmt(v)} nœuds par endroits : mer plate près du bord, mais le vent pousse vers le large. Reste près de la côte${S.profil === 'famille' ? ', surtout en paddle' : ''}.`);
  }
  if (pc(T.face) >= 15) vig(pc(T.face) >= 40 ? 'warn' : 'info', 'wind', `Vent de face sur ${pc(T.face)} % du parcours`, T.faceAbri ? `Dont ${pc(T.faceAbri)} % à l'abri de la côte.` : 'Compte un peu plus de temps et d\'effort.');
  if (pc(T.contre) >= 15) vig(pc(T.contre) >= 30 ? 'warn' : 'info', 'current', `Courant contre toi sur ${pc(T.contre)} % du parcours`);
  if (pc(T.sol) >= 15) vig('info', 'sun', `Soleil de face sur ${pc(T.sol)} % du parcours`, 'Lunettes de soleil et casquette (nébulosité prise en compte).');
  // Passages à fort courant traversés : un message par traversée (un aller-retour passe deux fois)
  M.forEach((m, i) => {
    if (!m.passage || M[i - 1]?.passage === m.passage) return;
    const nd = fmt(m.cv / 1.852, 1), t = hTxt(m.t);
    if (m.infranchissable) vig('bad', 'current', `${m.passage} vers ${t} : infranchissable`, `Courant contraire de ${nd} nœuds. Change l'heure ou le sens.`);
    else if (m.cv < 0.9) vig('ok', 'current', `${m.passage} vers ${t} : proche de l'étale`, `${nd} nœud de courant.`);
    else if (Math.abs(m.axial) < 0.5 * m.cv) vig('warn', 'current', `${m.passage} vers ${t} : courant de travers`, `${nd} nœuds : il te fait dériver, vise en amont.`);
    else vig(m.axial >= 0 ? 'ok' : 'warn', 'current', `${m.passage} vers ${t} : courant ${m.axial >= 0 ? 'porteur' : 'contraire'}`, `${nd} nœuds (${fmt(Math.abs(m.axial) / 1.852, 1)} dans ton axe).`);
  });
  if (M.some(m => m.passage) && COURANT.niv) {
    const ex = extremesFins(COURANT.niv).filter(x => x.t >= 6 && x.t <= 21);
    if (ex.length) vig('info', 'tide', 'Étales : le courant le plus faible', `Vers ${ex.map(x => hTxt(pres10(x.t))).join(', ')} (pleines et basses mers) : le bon moment pour franchir un passage.`);
  }
  if (COURANT.passages.length && !COURANT.vives && S.eau === 'mer') vig('warn', 'tide', 'Marée indisponible ici', 'Le courant des passages n\'est pas pris en compte.');
  // Mer basse au départ ou au retour, là où la marée découvre beaucoup
  const niv = D.mar?.niv;
  if (niv && S.eau === 'mer') {
    const vals = niv.slice(5, 22).filter(x => x != null);
    const a = h => { const i = Math.floor(h), f = h - i; return niv[i] == null ? null : niv[i] + ((niv[i + 1] ?? niv[i]) - niv[i]) * f; };
    if (vals.length > 5) {
      const mn = Math.min(...vals), amp = Math.max(...vals) - mn, bas = [];
      if (amp > 2) {
        if (a(e.hDep) != null && a(e.hDep) < mn + 0.2 * amp) bas.push(`au départ (${hTxt(e.hDep)})`);
        if (a(e.hFin) != null && a(e.hFin) < mn + 0.2 * amp) bas.push(`au retour (${hTxt(haut10(e.hFin))})`);
        if (bas.length) vig('warn', 'tide', `Mer basse ${bas.join(' et ')}`, `${fmt(amp, 1)} m de marnage aujourd'hui : l'eau peut être loin, après de l'estran (vase, rochers). Prévois du portage, ou décale l'heure.`);
      }
    }
  }
  const cs = coucher(), lv = lever();
  if (cs != null && e.hFin > cs) vig('bad', 'sunset', 'Retour après le coucher du soleil', `Coucher à ${hTxt(cs)} : avance le départ ou raccourcis.`);
  else if (cs != null && e.hFin > cs - 0.75) vig('warn', 'sunset', 'Retour proche du coucher du soleil', `Coucher à ${hTxt(cs)} : prends une lampe frontale et ne traîne pas.`);
  if (lv != null && e.hDep < lv) vig('bad', 'sunset', 'Départ avant le lever du soleil', `Lever à ${hTxt(lv)}.`);
  const eauT = D.mar?.eauT?.find(x => x != null);
  if (eauT != null && eauT < 15) vig('warn', 'therm', `Eau froide : ${fmt(eauT)} °C`, 'Combinaison ou shorty néoprène : un dessalage refroidit très vite.');
  else if (eauT != null && eauT < 18) vig('info', 'therm', `Eau fraîche : ${fmt(eauT)} °C`, 'Un haut néoprène ou un lycra est le bienvenu.');
  const tA = M.map(m => m.temp).filter(x => x != null);
  if (tA.length && Math.min(...tA) < 8) vig('info', 'therm', `Air frais : ${fmt(Math.min(...tA))} °C`, 'Bonnet, gants et coupe-vent.');
  const pl = Math.max(0, ...M.map(m => m.pluie ?? 0));
  if (pl > 0.5) vig('info', 'rain', 'Averses possibles', `Jusqu'à ${fmt(pl, 1)} mm par heure.`);
  if (S.eau === 'mer' && !D.mar) vig('info', 'info', 'Pas de données de mer ici', 'Vérifie l\'état de mer sur Ifremer.');
  if (M.some(m => m.src === 'meteofrance_seamless')) vig('info', 'info', 'Prévision ARPEGE, moins précise', 'Au-delà de la portée d\'AROME : refais le point 2 jours avant.');
  if (e.km < l.dmin || e.km > l.dmax) vig('info', 'route', `${fmt(e.km, 1)} km : hors de ta fourchette`, `Profil ${S.profil} : ${l.dmin} à ${l.dmax} km.`);
  // et ce qui va bien
  if (pc(T.dos) >= 40) vig('ok', 'wind', `Vent dans le dos sur ${pc(T.dos)} % du parcours`);
  if (pc(T.abri) >= 50 && !terre.length) vig('ok', 'check', `Parcours à l'abri du vent à ${pc(T.abri)} %`);
  if (pc(T.porteur) >= 30) vig('ok', 'current', `Courant porteur sur ${pc(T.porteur)} % du parcours`);
  const ordre = { bad: 0, warn: 1, info: 2, ok: 3 };
  V.sort((a, b) => ordre[a.niv] - ordre[b.niv]);
  if (!V.some(v => v.niv !== 'ok')) V.unshift({ niv: 'ok', icn: 'check', titre: 'Rien de particulier à signaler', txt: 'Bonne sortie !' });
  return V;
}
// Jauge : la valeur par rapport à ta limite (le trait noir), la piste allant jusqu'à 1,5 fois la limite
function jauge(icn, nom, val, limite, unite, d = 0) {
  if (val == null) return `<div class="jauge"><span>${ic(icn)}${nom}</span><span class="jpiste"></span><b>–</b></div>`;
  return `<div class="jauge"><span>${ic(icn)}${nom}</span><span class="jpiste" title="Ta limite : ${fmt(limite, d)} ${unite}"><i class="${niveau(val / limite)}" style="width:${Math.max(3, Math.min(100, val / (limite * 1.5) * 100)).toFixed(1)}%"></i><em style="left:66.7%"></em></span><b>${fmt(val, d)}<small>${unite}</small></b></div>`;
}
function analyse() {
  const pts = complet(ed.pts);
  if (!D.met || pts.length < 2) { dessineTrace(); return; }
  placePause(pts);
  if (heureFixe() == null && D.hChoix == null) D.hChoix = meilleur(pts, D.met, D.mar, lim(), D.G, false)[0]?.hDep ?? 10;
  const e = evalue(pts, hDep(), D.met, D.mar, lim(), D.G);
  D.res = e;
  dessineTrace();
  majSousTitre();
  if (!e) {
    $('synthese').hidden = false; $('synthese').className = 'card verdict warn';
    $('synthese').innerHTML = `<div class="vhead"><div class="vtitre"><span class="vpast">${ic('clock')}</span><p class="titre">Hors créneau</p></div></div>
      <div class="vcorps"><p class="conseil">La sortie déborde de la journée prévue.</p><p>Avance l'heure de départ ou raccourcis le tracé.</p></div>`;
    $('programme').hidden = true; $('sacCard').hidden = true;
    return;
  }
  const l = lim(), n = niveau(e.max), T = e.tot, M = e.morceaux, pc = x => Math.round(100 * x / Math.max(0.01, T.km));
  const ab = S.mode === 'ab';
  const best = meilleur(pts, D.met, D.mar, l, D.G, !ab).filter((o, i, a) => a.findIndex(x => Math.abs(x.hDep - o.hDep) < 1 && x.inverse === o.inverse) === i).slice(0, 3);
  const vg = M.map(m => m.vag).filter(x => x != null);
  const b0 = best[0];
  const mieux = b0 && (Math.abs(b0.hDep - hDep()) >= 0.5 || b0.inverse) && b0.p < e.p - 0.05;
  // Trajet A → B : on signale si le sens B → A serait plus favorable, et pourquoi
  let suggestion = '';
  if (ab) {
    const inv = meilleur(pts.slice().reverse(), D.met, D.mar, l, D.G, false, heureFixe())[0], ref = b0 || e;
    if (inv && inv.p < ref.p - 0.05) {
      const pc2 = (o, k) => o.tot[k] / Math.max(0.01, o.tot.km) * 100, pq = [];
      if (pc2(inv, 'porteur') - pc2(ref, 'porteur') >= 10 || pc2(ref, 'contre') - pc2(inv, 'contre') >= 10) pq.push('courant de marée avec toi');
      if (pc2(inv, 'dos') - pc2(ref, 'dos') >= 10) pq.push('plus de vent dans le dos');
      if (pc2(ref, 'sol') - pc2(inv, 'sol') >= 10) pq.push('moins de soleil de face');
      suggestion = `<p class="aide">Le sens <b>B → A</b> serait plus favorable${pq.length ? ' (' + pq.join(', ') + ')' : ''}, avec un départ de B à ${hTxt(inv.hDep)}.</p>
        <button class="choix" data-h="${inv.hDep}" data-inv="true"><b>${ic('swap')} Faire B → A à ${hTxt(inv.hDep)}</b><span class="tag ${niveau(inv.max)}">${NIV[niveau(inv.max)]}</span></button>`;
    }
  }
  const conseil = n === 'bad' && !mieux ? 'Pas ce jour-là avec tes limites : regarde les 7 prochains jours, ou un autre départ.'
    : mieux ? `Mieux : départ à ${hTxt(b0.hDep)}${b0.inverse ? ', dans l\'autre sens' : ''}.`
    : heureFixe() == null ? `Départ conseillé à ${hTxt(e.hDep)}, dans le sens des flèches.` : 'Bon choix d\'heure et de sens.';
  D.verdict = NIV[n];
  const V = vigilance(e);
  $('synthese').hidden = false;
  $('synthese').className = `card verdict ${n}`;
  $('synthese').innerHTML = `<div class="vhead">
      <div class="vtitre"><span class="vpast">${ic(n === 'ok' ? 'check' : 'warn')}</span><p class="titre">${NIV[n]}</p></div>
      <p class="vsous">${esc(S.nom)} · ${fmt(e.km, 1)} km${S.ar ? ' aller-retour' : ''} · ${jourTxt($('jour').value, true)}</p>
    </div>
    <div class="vcorps">
      <p class="conseil">${conseil}</p>
      <div class="horaire" id="vHoraire"></div>
      <div class="jauges">
        ${jauge('wind', 'Vent', Math.max(...M.map(m => m.v ?? 0)), l.vent, 'nd')}
        ${jauge('wind', 'Rafales', Math.max(...M.map(m => m.raf ?? 0)), l.raf, 'nd')}
        ${jauge('wave', 'Vagues', vg.length ? Math.max(...vg) : null, l.vag, 'm', 1)}
        <div class="jauge"><span>${ic('kayak')}De face</span><span class="jpiste"><i class="${pc(T.face) >= 40 ? 'warn' : 'neutre'}" style="width:${Math.max(3, pc(T.face))}%"></i></span><b>${pc(T.face)}<small>%</small></b></div>
      </div>
      <p class="groupe">À savoir</p>
      <ul class="vigil">${V.map(v => `<li class="${v.niv}"><span class="vi">${ic(v.icn)}</span><div><b>${esc(v.titre)}</b>${v.txt ? `<p>${esc(v.txt)}</p>` : ''}</div></li>`).join('')}</ul>
      ${suggestion}
      ${best.length ? `<p class="groupe">Meilleurs départs</p>${best.map(o => `<button class="choix" data-h="${o.hDep}" data-inv="${o.inverse}" aria-pressed="${Math.abs(o.hDep - e.hDep) < 0.01 && !o.inverse}"><b>${hTxt(o.hDep)}${o.inverse ? ' · autre sens' : ''}</b><span class="tag ${niveau(o.max)}">${NIV[niveau(o.max)]}</span><small>retour vers ${hTxt(haut10(o.hFin))}</small></button>`).join('')}` : ''}
    </div>`;
  $('infoTrace').textContent = `${fmt(e.km, 1)} km${S.ar ? ' aller-retour' : ''} · ${ed.pts.length} points à déplacer`;
  bandeau(pts, e);
  tables(e);
  afficheJournee(e); logistique();
  majSac(e);
  // Curseur d'heure : jour, nuit et sortie dessinés sur la piste
  $('barre').hidden = false;
  const mn = Math.max(0, Math.floor(e.hDep) - 1), mx = Math.min(23, Math.ceil(e.hFin) + 1);
  $('hSlide').min = mn; $('hSlide').max = mx; $('hSlide').value = e.hDep;
  $('hSlide').style.setProperty('--piste', piste(mn, mx, e.hDep, e.hFin));
  majCarteMeteo();
  heureCarte(+e.hDep);
  liens();
}
// Ce qui dépend des temps de route : les horaires de la synthèse et le programme
function afficheJournee(e) {
  const P = planJournee(e, logi()), el = $('vHoraire');
  if (el) el.innerHTML = `<div><b>${hTxt(bas10(P.maison ?? P.tPark))}</b><span>${P.maison != null ? `départ du camp · ${minTxt(cinq(P.voit))} de route` : 'arrivée au parking'}</span></div>
    <div><b>${hTxt(e.hDep)}</b><span>sur l'eau · ${dureeH(e.hFin - e.hDep - e.pauseH)}${e.pauseH ? ` + ${dureeH(e.pauseH)} de pause` : ''}</span></div>
    <div><b>${hTxt(haut10(P.retour ?? P.tSortie))}</b><span>${P.retour != null ? 'retour au camp' : 'sortie de l\'eau'}</span></div>`;
  programme(e);
}
// Piste du curseur d'heure : jour (sable), nuit (sombre), sortie (bleu)
function piste(mn, mx, a, b) {
  if (!D.met || !S.A || mx <= mn) return '';
  const st = [], pc = h => `${((h - mn) / (mx - mn) * 100).toFixed(1)}%`;
  let prev = null;
  for (let h = mn; h <= mx + 1e-9; h += 1 / 12) {
    const c = a != null && h >= a && h < b ? 'var(--mer)' : altSoleil(h) < -0.83 ? '#41586a' : 'var(--sable)';
    if (c !== prev) { if (prev) st.push(`${prev} ${pc(h)}`); st.push(`${c} ${pc(h)}`); prev = c; }
  }
  st.push(`${prev} 100%`);
  return `linear-gradient(90deg,${st.join(',')})`;
}
$('synthese').addEventListener('click', ev => {
  const b = ev.target.closest('.choix'); if (!b) return;
  if (b.dataset.inv === 'true' && !S.ar) {
    ed.set(ed.pts.slice().reverse());
    if (S.mode === 'ab') { [S.A, S.B] = [S.B, S.A]; dessinePoints(); } // la mise à l'eau devient l'autre point
  }
  if (heureFixe() != null) $('heure').value = hTxt(+b.dataset.h); else D.hChoix = +b.dataset.h;
  majAuto(); S.trace = ed.pts; garde(); analyse();
});

// Bandeau sous la carte : distance et fourchette de durée selon la météo
function bandeau(pts, e) {
  const l = lim(), r = evalue(pts, e.hDep, D.met, D.mar, l, D.G, 'rapide'), p = evalue(pts, e.hDep, D.met, D.mar, l, D.G, 'lent');
  const calme = e.km / l.vit, dMin = r ? r.hFin - e.hDep - r.pauseH : null, dMax = p ? p.hFin - e.hDep - p.pauseH : null;
  const ecart = (e.hFin - e.hDep - e.pauseH) - calme;
  const effet = Math.abs(ecart) < 5 / 60 ? 'la météo change peu la durée'
    : ecart > 0 ? `vent et courant ajoutent environ ${dureeH(ecart)}` : `vent et courant font gagner environ ${dureeH(-ecart)}`;
  $('bandeau').hidden = false;
  $('bandeau').innerHTML = `<b>${fmt(e.km, 1)} km</b><span class="sep">·</span><b>${dMin != null ? dureeH(dMin) : '?'} à ${dMax != null ? dureeH(dMax) : 'plus de ' + dureeH(24 - e.hDep)}</b> de navigation
    <span class="sep">·</span>retour vers ${hTxt(haut10(e.hFin))}${p ? ` (au plus tard ${hTxt(haut10(p.hFin))})` : ''}
    <small>${dureeH(calme)} par mer calme à ${fmt(l.vit, 1)} km/h ; ${effet}.${e.pauseH ? ` Avec ${dureeH(e.pauseH)} de pause.` : ' Sans pause.'}</small>`;
}

// Tracé coloré selon les conditions, avec des flèches de sens
function dessineTrace() {
  cTrace.clearLayers();
  const e = D.res, pts = complet(ed.pts);
  if (pts.length < 2) return;
  if (!e) { L.polyline(pts, { color: '#d6127e', weight: 4 }).addTo(cTrace); return; }
  L.polyline(pts, { color: '#fff', weight: 9, opacity: 0.9, interactive: false }).addTo(cTrace);
  for (const m of e.morceaux) {
    L.polyline([m.a, m.b], { color: COUL[niveau(m.ratio)], weight: 5, interactive: false }).addTo(cTrace);
  }
  // Flèches de sens tous les ~800 m
  let acc = 0;
  for (const m of e.morceaux) {
    acc += m.km;
    if (acc >= 0.8) {
      acc = 0;
      const mid = [(m.a[0] + m.b[0]) / 2, (m.a[1] + m.b[1]) / 2];
      L.marker(mid, { interactive: false, icon: L.divIcon({ className: '', iconSize: [16, 16], iconAnchor: [8, 8],
        html: `<svg width="16" height="16" viewBox="-8 -8 16 16" style="transform:rotate(${m.cap}deg)"><path d="M0 -6 L5 5 L0 2 L-5 5Z" fill="#13242e" stroke="#fff" stroke-width="1.2"/></svg>` }) }).addTo(cTrace);
    }
  }
  // Plages et criques le long du parcours (sauf celle de la mise à l'eau, déjà marquée)
  const pauses = (D.cote?.plages || []).filter(b => pts.some(p => distKm(p, b.p) < 0.4) && ![S.A, S.mode === 'ab' ? S.B : null].some(q => q && distKm(q, b.p) < 0.2)).slice(0, 10);
  for (const b of pauses) L.marker(b.p, { title: b.nom, icon: L.divIcon({ className: '', iconSize: [60, 18], iconAnchor: [30, 9], html: `<span class="chip" style="color:#a86200">${esc(b.nom.slice(0, 18))}</span>` }) }).addTo(cTrace);
}

// ---------- L'heure choisie sur la carte : où tu es, le soleil, le courant des passages ----------
$('hSlide').addEventListener('input', e => heureCarte(+e.target.value));
let soleilM = null, solH = null;
function heureCarte(h) {
  cMeteo.clearLayers();
  $('hLabel').textContent = hTxt(h);
  const hi = Math.min(23, Math.floor(h));
  // Bateau : où tu es à cette heure-là
  const e = D.res;
  if (e) {
    const m = e.morceaux.find(x => h >= x.t && h < x.t + x.dt) || (h >= e.hFin ? e.morceaux[e.morceaux.length - 1] : null);
    if (m) {
      const f = Math.max(0, Math.min(1, (h - m.t) / m.dt));
      const p = [m.a[0] + (m.b[0] - m.a[0]) * f, m.a[1] + (m.b[1] - m.a[1]) * f];
      L.circleMarker(p, { radius: 9, color: '#fff', weight: 3, fillColor: '#d6127e', fillOpacity: 1, interactive: false }).addTo(cMeteo);
    }
  }
  solH = h; placeSoleil(); dessinePassages(h);
  MC.heure(h); MAREE.maj({ h });
  // Légende de l'heure, à la mise à l'eau
  const met = D.met; if (!met || !S.A) return;
  const s = soleil(met.t0 + h * 36e5, S.A[0], S.A[1]), mm = D.mar;
  $('legende').innerHTML = [
    met.v[hi] != null ? `Vent <b>${fmt(met.v[hi])} nd</b> ${cardDe(met.dir[hi])} (rafales ${fmt(met.raf[hi])})` : '',
    mm?.vag?.[hi] != null ? `Vagues <b>${fmt(mm.vag[hi], 1)} m</b>` : '',
    mm?.cv?.[hi] != null ? `Courant <b>${fmt(mm.cv[hi] / 1.852, 1)} nd</b> vers ${card(mm.cd[hi])}` : '',
    s.alt > 0 ? `Soleil <b>${card(s.az)}</b> à ${fmt(s.alt)}°` : s.alt > -6 ? 'Soleil sous l\'horizon (aube ou crépuscule)' : 'Nuit',
    met.nuage[hi] != null ? `Nuages <b>${fmt(met.nuage[hi])} %</b>` : ''
  ].filter(Boolean).join(' · ');
}
// Soleil : placé au bord de la carte, dans sa direction, plus pâle s'il y a des nuages
function placeSoleil() {
  if (soleilM) { map.removeLayer(soleilM); soleilM = null; }
  if (solH == null || !D.met || !S.A) return;
  const s = soleil(D.met.t0 + solH * 36e5, S.A[0], S.A[1]); if (s.alt <= 0) return;
  const nu = D.met.nuage[Math.min(23, Math.floor(solH))] ?? 0, sz = map.getSize();
  const r = Math.min(sz.x, sz.y) / 2 - 28, c = map.latLngToContainerPoint(map.getCenter());
  const pt = L.point(c.x + Math.sin(s.az * Math.PI / 180) * r, c.y - Math.cos(s.az * Math.PI / 180) * r);
  soleilM = L.marker(map.containerPointToLatLng(pt), { interactive: false, icon: L.divIcon({ className: '', iconSize: [40, 40], iconAnchor: [20, 20],
    html: `<svg width="40" height="40" viewBox="-20 -20 40 40" style="opacity:${1 - nu / 130}"><g stroke="#e8a300" stroke-width="3" stroke-linecap="round">${[0, 45, 90, 135, 180, 225, 270, 315].map(a => `<line x1="0" y1="-13" x2="0" y2="-18" transform="rotate(${a})"/>`).join('')}</g><circle r="9" fill="#ffc94d" stroke="#e8a300" stroke-width="2"/></svg>` }) }).addTo(map);
}

// ---------- Tableaux détaillés ----------
function tables(e) {
  // Regroupe les morceaux consécutifs aux conditions identiques
  const grp = [];
  for (const m of e.morceaux) {
    const cle = `${m.vent}|${m.abri}|${m.cour}|${m.solFace}|${niveau(m.ratio)}|${m.passage || ''}`, g = grp[grp.length - 1];
    if (g && g.cle === cle) { g.km += m.km; g.caps.push(m.cap); } else grp.push({ cle, m, km: m.km, caps: [m.cap], debut: m.debutKm });
  }
  const VT = { face: 'de face', dos: 'dans le dos', travers: 'de travers' };
  $('tMorceaux').innerHTML = `<thead><tr><th>Du km</th><th>Heure</th><th>Cap</th><th>Vent</th><th>Courant</th><th>Soleil</th><th>État</th></tr></thead><tbody>` +
    grp.map(g => `<tr><td data-l="Du km">${fmt(g.debut, 1)} → ${fmt(g.debut + g.km, 1)}</td><td data-l="Heure">${hTxt(g.m.t)}</td><td data-l="Cap">${card(g.caps[0])}</td>
      <td data-l="Vent">${fmt(g.m.v)} nd ${VT[g.m.vent] || ''}${g.m.abri ? ', abrité' : ''}</td><td data-l="Courant">${g.m.passage ? esc(g.m.passage) + ' ' + fmt(g.m.cv / 1.852, 1) + ' nd ' : ''}${g.m.cour ? (g.m.cour === 'contre' ? 'contre' : 'porteur') : g.m.passage ? '' : '–'}</td>
      <td data-l="Soleil">${g.m.solFace ? 'de face' : g.m.solGene > 0 ? 'voilé' : '–'}</td><td data-l="État"><span class="tag ${niveau(g.m.ratio)}">${NIV[niveau(g.m.ratio)]}</span></td></tr>`).join('') + '</tbody>';
  const met = D.met, mm = D.mar, rows = [];
  for (let h = 6; h < Math.min(22, met.time.length); h++) {
    const r = conditions(met, mm, h, null, lim(), S.A, D.G);
    rows.push(`<tr><td>${met.time[h].slice(11, 16)}</td><td>${fmt(r.v)} (${fmt(r.raf)}) ${r.dir != null ? card(r.dir) : ''}</td><td>${fmt(r.nuage)} %</td>
      <td>${r.vag == null ? '–' : fmt(r.vag, 1) + ' m'}</td><td>${r.cv == null ? '–' : fmt(r.cv, 1) + ' → ' + card(r.cd)}</td><td>${r.sol.alt > 0 ? card(r.sol.az) + ' ' + fmt(r.sol.alt) + '°' : 'nuit'}</td></tr>`);
  }
  $('tHeures').innerHTML = `<thead><tr><th>Heure</th><th>Vent nd (rafales)</th><th>Nuages</th><th>Vagues</th><th>Courant km/h</th><th>Soleil</th></tr></thead><tbody>${rows.join('')}</tbody>`;
  const ex = extremes(met, mm?.niv);
  const srcs = [...new Set(met.src.filter(Boolean))].map(m => NOMS[m]).join(', ');
  $('maree').textContent = (ex.length ? `Marée (modèle, indicatif à ±1 h) : ${ex.map(x => `${x.type} vers ${x.t}`).join(', ')}. Confirme sur le SHOM. ` : '') + `Vent : ${srcs || '–'}.`;
  // Courbe de marée du jour, avec la fenêtre de la sortie
  const avecMaree = S.eau === 'mer' && mm?.niv?.some(x => x != null);
  document.querySelector('.mareeBloc').hidden = !avecMaree;
  if (avecMaree) MAREE.maj({ niv: mm.niv, fen: [e.hDep, e.hFin], h: e.hDep });
}
function liens() {
  const [la, lo] = S.A || S.home || [S.view[0], S.view[1]];
  $('liens').innerHTML = [
    ['Windguru', 'https://www.windguru.cz/'], ['Ifremer (état de mer)', 'https://marc.ifremer.fr/'],
    ['Windy à cet endroit', `https://www.windy.com/?${la.toFixed(3)},${lo.toFixed(3)},11`], ['Marées SHOM', 'https://maree.shom.fr/'],
    ['Kayakalo (mises à l\'eau)', 'https://www.kayakalo.fr/interface/accueil.php'], ['Météo marine', 'https://meteofrance.com/meteo-marine']
  ].map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`).join('');
}

// ---------- Carte météo de la zone (vent et vagues sur toute l'eau) ----------
const MC = carteMeteo({ lim, courants: h => COURANT.passages.map(ps => { const c = courantPassage(ps, h); return c && { p: ps.p, cv: c.cv, cd: c.cd, nom: ps.nom }; }).filter(Boolean) });
window.__mc = MC; // pour les tests
// La zone suit ce que tu regardes : ton parcours, sinon les options, sinon les environs du camp de base
function majCarteMeteo() {
  const j = jourTxt($('jour').value);
  if (ed.pts.length > 1 && D.res) {
    const pts = complet(ed.pts);
    MC.zone({ pts, traces: [{ pts, col: '#d6127e' }], home: S.home, point: S.A, h: D.res.hDep, titre: `${S.nom} · ${j}` });
  } else if (OPT.liste.length) {
    MC.zone({ pts: OPT.liste.flatMap(o => o.pts), traces: OPT.liste.map((o, i) => ({ pts: o.pts, col: COUL_OPT[i % 3], num: o.num })), home: S.home,
      point: OPT.liste[0].lance.p, h: OPT.liste[0].best.hDep, titre: `Les ${OPT.liste.length} options · ${j}` });
  } else if (S.home) {
    const d = { 20: 12000, 40: 18000, 60: 25000 }[S.rayon] || 18000;
    MC.zone({ pts: [0, 90, 180, 270].map(a => decale(S.home, a, d)), traces: [], home: S.home, point: null, h: 12, titre: `Autour du camp de base · ${j}` });
  }
}

// ---------- Quel jour sortir ? ----------
const J = jours($('jours'), d => { if ($('jour').value === d) return; $('jour').value = d; $('jour').dispatchEvent(new Event('change')); });
function majJours() { J.maj(S.A || S.home, lim(), kmVise() / lim().vit + PROG.pause / 60, $('jour').value); }
const MAREE = courbeMaree($('mareeFig'));

// ---------- Onglets ----------
const ONGLETS = [...$('nav').querySelectorAll('a')];
const RIEN = { comparer: 'Les options apparaissent quand tu touches « Trouver 3 options ».', meteoCard: 'La météo de la zone apparaît dès que ton camp de base est placé.', synthese: 'Choisis d\'abord une option : ta journée apparaîtra ici.' };
function majNav() {
  const seuil = innerWidth >= 1024 ? 160 : innerHeight * 0.4;
  let actif = null;
  for (const a of ONGLETS) {
    const s = $(a.dataset.c), vide = !s || s.hidden;
    a.classList.toggle('vide', vide);
    if (!vide && s.getBoundingClientRect().top <= seuil) actif = a;
  }
  actif = actif || ONGLETS[0];
  for (const a of ONGLETS) { a.classList.toggle('actif', a === actif); if (a === actif) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }
}
let navRaf = 0;
addEventListener('scroll', () => { if (!navRaf) navRaf = requestAnimationFrame(() => { navRaf = 0; majNav(); }); }, { passive: true });
addEventListener('resize', majNav);
new MutationObserver(majNav).observe(document.querySelector('.panneau'), { attributes: true, attributeFilter: ['hidden'], subtree: true });
$('nav').addEventListener('click', e => {
  const a = e.target.closest('a'); if (!a) return;
  if (a.classList.contains('vide')) { e.preventDefault(); toast(RIEN[a.dataset.c] || ''); return; }
  e.preventDefault(); $(a.dataset.c).scrollIntoView({ behavior: 'smooth', block: 'start' });
});

// ---------- Démarrage ----------
montreLim(); $('kmBox').hidden = S.mode === 'ab'; dessinePoints(); peintRayon(); peintBase(); liens(); listePass(); dessinePassages();
majAR(); montreProgReglages(); majSousTitre(); majJours();
if (S.trace && S.trace.length > 1) { ed.set(S.trace); $('outils').hidden = false; dessineTrace(); chargeEtAnalyse(); } else majCarteMeteo();
majNav();
window.__pret = true; sessionStorage.removeItem('kayak.relance');
