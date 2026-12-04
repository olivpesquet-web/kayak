/* global L */
// Version des fichiers (?v=N) : à changer partout en même temps (index.html et tous les imports). Un nouveau fichier js s'ajoute aussi à la liste MODULES de index.html.
import { distKm, cap, card, cardDe, longueurKm, fmt, esc, load, save, ymd, pad, hhmm, decale, soleil } from './util.js?v=17';
import { vent, mer, extremes, NOMS, marnageVives } from './meteo.js?v=17';
import { COURANT, courantPassage, decritPassage } from './courant.js?v=17';
import { cote, tempsVoiture } from './osm.js?v=17';
import { chercheur, resumeOption } from './options.js?v=17';
import { grille, grilleTuiles, propositions, trajet } from './route.js?v=17';
import { zoneMer } from './tuiles.js?v=17';
import { goulets } from './goulets.js?v=17';
import { evalue, meilleur, conditions, niveau, deJour, NIV, COUL, PAUSE } from './analyse.js?v=17';
const suivi = t => { $('etat').textContent = t; };
import { editeur } from './editeur.js?v=17';
import { boussole } from './boussole.js?v=17';
import { versGPX, envoyer } from './gpx.js?v=17';

const $ = id => document.getElementById(id);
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
const etat = t => { $('etat').textContent = t || ''; };
// Données chargées pour l'analyse en cours
const D = { hChoix: null, met: null, mar: null, G: null, cote: null, grilleVent: null, grillePts: [], merPts: [], merSeries: [], res: null };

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
for (const [id, k] of Object.entries(LIM)) $(id).addEventListener('change', e => {
  const v = parseFloat(e.target.value); if (!isNaN(v)) { lim()[k] = v; save('kayak.limites', S.lim); reanalyse(); }
});
$('resetLim').addEventListener('click', () => { S.lim[S.profil] = JSON.parse(JSON.stringify(DEF[S.profil])); save('kayak.limites', S.lim); montreLim(); reanalyse(); });
seg('profil', 'profil', () => { montreLim(); reanalyse(); });
seg('eau', 'eau');
const peintMode = seg('mode', 'mode', () => { majAuto(); $('kmBox').hidden = S.mode === 'ab'; peintPlacer(); dessinePoints(); });
const peintPlacer0 = seg('placer', 'placer', () => peintBase());
const peintBase = () => $('bBase').setAttribute('aria-pressed', String(S.placer === 'home'));
const peintPlacer = () => { peintPlacer0(); peintBase(); };
const peintRayon = seg('rayon', 'rayon');
$('bBase').addEventListener('click', () => { S.placer = S.placer === 'home' ? 'rien' : 'home'; peintPlacer(); if (S.placer === 'home') etat('Touche la carte à l\'endroit où tu dors.'); });
$('km').value = S.km ?? '';
$('km').addEventListener('change', e => { S.km = parseFloat(e.target.value) || null; garde(); majAuto(); });
// Heure et distance : facultatives. Vides, l'application choisit au mieux.
function majAuto() {
  const fx = [];
  fx.push($('heure').value ? `départ fixé à ${$('heure').value}` : 'heure de départ choisie selon la météo');
  if (S.mode !== 'ab') fx.push(S.km ? `distance fixée à ${fmt(S.km, 1)} km` : `distance proposée entre ${lim().dmin} et ${lim().dmax} km`);
  $('autoTxt').textContent = 'Facultatif. Actuellement : ' + fx.join(', ') + '.';
  $('bAuto').hidden = !$('heure').value && !S.km;
}
$('bAuto').addEventListener('click', () => { $('heure').value = ''; S.km = null; $('km').value = ''; D.hChoix = null; garde(); majAuto(); reanalyse(); });
{ const d = new Date(); d.setDate(d.getDate() + 1); $('jour').value = ymd(d); $('heure').value = ''; }
$('jour').addEventListener('change', () => { D.met = null; if (S.trace) chargeEtAnalyse(); });
$('heure').addEventListener('change', () => { D.hChoix = null; majAuto(); reanalyse(); });
const kmVise = () => S.km || (lim().dmin + lim().dmax) / 2;
const heureFixe = () => { if (!$('heure').value) return null; const [h, m] = $('heure').value.split(':').map(Number); return h + m / 60; };
const hDep = () => heureFixe() ?? D.hChoix ?? 10;
const hTxt = h => { const m = Math.round(h * 60); return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };

// ---------- Carte ----------
const map = L.map('carte', { zoomControl: false }).setView([S.view[0], S.view[1]], S.view[2]);
window.__carte = map; // pour les tests
L.control.zoom({ position: 'bottomright' }).addTo(map);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
map.on('moveend', () => { const c = map.getCenter(); S.view = [c.lat, c.lng, map.getZoom()]; garde(); placeSoleil(); });
const cPass = L.layerGroup().addTo(map), cPoints = L.layerGroup().addTo(map), cSpots = L.layerGroup().addTo(map), cTrace = L.layerGroup().addTo(map), cMeteo = L.layerGroup().addTo(map);
const pin = (txt, col) => L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 15], html: `<div class="pin" style="background:${col}">${txt}</div>` });
function dessinePoints() {
  cPoints.clearLayers();
  if (S.home) L.marker(S.home, { icon: pin('⌂', '#4d6470'), title: 'Camp de base' }).addTo(cPoints);
  if (S.A) L.marker(S.A, { icon: pin('A', '#13242e'), title: 'Mise à l\'eau' }).addTo(cPoints);
  if (S.B && S.mode === 'ab') L.marker(S.B, { icon: pin('B', '#d6127e'), title: 'Arrivée' }).addTo(cPoints);
  let t = S.A ? `Mise à l'eau placée` : 'Place la mise à l\'eau sur la carte, ou cherche depuis la maison.';
  if (S.mode === 'ab' && S.A && S.B) t += ` · A → B : ${fmt(distKm(S.A, S.B), 1)} km à vol d'oiseau`;
  $('infoLieu').textContent = t;
  $('infoBase').textContent = S.home ? 'Camp de base placé (⌂ sur la carte). Pour le déplacer : « Placer sur la carte », puis touche la carte.' : 'Touche « Placer sur la carte » puis l\'endroit où tu dors (location, camping…), ou utilise ta position.';
}
map.on('click', e => {
  if (ed.enDessin) return;
  const p = [+e.latlng.lat.toFixed(5), +e.latlng.lng.toFixed(5)];
  if (S.placer === 'P1') { nouveau = { p }; S.placer = 'P2'; aidePass('Touche maintenant un peu plus loin, dans la direction où porte le courant quand la mer monte (flot).'); dessinePassages(); return; }
  if (S.placer === 'P2') { nouveau.flot = Math.round(cap(nouveau.p, p)); S.placer = 'A'; peintPlacer(); aidePass(''); $('formPass').hidden = false; $('pNom').focus(); dessinePassages(); return; }
  if (S.placer === 'home') { S.home = p; S.placer = 'rien'; etat(''); }
  else if (S.placer === 'B') { S.B = p; if (S.mode !== 'ab') { S.mode = 'ab'; peintMode(); $('kmBox').hidden = true; } }
  else if (S.placer === 'A') { S.A = p; D.met = null; if (S.mode === 'ab' && !S.B) S.placer = 'B'; }
  else return;
  peintPlacer(); garde(); dessinePoints();
});
$('geo').addEventListener('click', () => {
  if (!navigator.geolocation) { etat('Position indisponible sur cet appareil.'); return; }
  navigator.geolocation.getCurrentPosition(pos => {
    const p = [+pos.coords.latitude.toFixed(5), +pos.coords.longitude.toFixed(5)];
    if (S.placer === 'A') S.A = p; else if (S.placer === 'B') S.B = p; else { S.home = p; S.placer = 'rien'; peintPlacer(); }
    map.setView(p, 12); garde(); dessinePoints();
  }, () => etat('Position refusée ou indisponible.'));
});

// ---------- Trois options autour du camp de base ----------
const COUL_OPT = ['#d6127e', '#1b6fa8', '#7a4fc4'];
const coulVent = (v, raf) => COUL[niveau(Math.max(v / lim().vent, (raf ?? 0) / lim().raf))];
const coulVag = vag => COUL[niveau(vag / lim().vag)];
const cOpts = L.layerGroup().addTo(map);
let OPT = { ch: null, liste: [], choisie: null, cle: '' };
window.__opt = OPT; // pour les tests
const ctxOptions = () => ({ home: S.home, minutes: +S.rayon, jour: $('jour').value, lim: lim(), mode: S.mode, km: S.mode === 'ab' ? null : S.km, hFixe: heureFixe(),
  passages: auto => [...PASS.man, ...auto.filter(a => !PASS.man.some(m => proche(m, a)) && !PASS.masques.some(m => proche(m, a, 0.3)))] });
$('bOptions').addEventListener('click', () => lanceOptions(false));
$('bAutres').addEventListener('click', () => lanceOptions(true));
async function lanceOptions(autres) {
  if (!S.home) { etat('Place d\'abord ton camp de base.'); S.placer = 'home'; peintPlacer(); window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
  const ctx = ctxOptions(), cle = JSON.stringify([ctx.home, ctx.minutes, ctx.jour, ctx.lim, ctx.mode, ctx.km, ctx.hFixe]);
  if (!autres || !OPT.ch || OPT.cle !== cle) OPT.ch = chercheur(ctx, suivi);
  OPT.cle = cle; OPT.liste = []; OPT.choisie = null; PAUSE.km = null;
  $('bOptions').disabled = $('bAutres').disabled = true;
  $('comparer').hidden = false; afficheCmp(true);
  $('comparer').scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    const n = await OPT.ch.suivantes(3, o => { o.num = OPT.liste.length + 1; OPT.liste.push(o); afficheCmp(true); dessineOpts(); });
    etat(n ? '' : OPT.liste.length ? '' : 'Pas d\'autre option trouvée dans ce rayon. Essaie plus loin ou un autre jour.');
    if (OPT.liste.length) meteoZone();
    if (!OPT.liste.length) $('tCmp').innerHTML = '<tbody><tr><td>Aucune option trouvée : pas de mise à l\'eau avec parking repérée, ou pas de côte à portée. Essaie un rayon plus grand.</td></tr></tbody>';
    afficheCmp(false);
  } catch (e) { etat(`Recherche impossible : ${e.message}`); }
  finally { $('bOptions').disabled = $('bAutres').disabled = false; }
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
// Tableau : une colonne par option, une ligne par critère ; la meilleure case de chaque ligne en vert
function afficheCmp(enCours) {
  const l = lim(), os = OPT.liste, R = os.map(o => resumeOption(o, l));
  const pas = n => `<span class="p ${n}"></span>`;
  const meil = (vals, plusGrand) => { const v = vals.filter(x => x != null); if (os.length < 2 || !v.length) return -1; const m = plusGrand ? Math.max(...v) : Math.min(...v); return v.filter(x => x === m).length === v.length ? -1 : vals.indexOf(m); };
  const lignes = [
    ['Verdict', os.map(o => { const n = niveau(o.best.max); return `${pas(n)}<b>${NIV[n]}</b>`; }), meil(os.map(o => o.best.max))],
    ['Beauté', os.map(o => `<span class="etoiles" aria-label="${o.beaute.etoiles} sur 5">${'★'.repeat(o.beaute.etoiles)}${'☆'.repeat(5 - o.beaute.etoiles)}</span><small>${esc(o.beaute.texte)}</small>${o.beaute.coin ? `<small class="coin">${esc(o.beaute.coin)}</small>` : ''}`), meil(os.map(o => o.beaute.etoiles), true)],
    ['Voiture', os.map(o => `${o.voiture} min`), meil(os.map(o => o.voiture))],
    ['Parcours', os.map((o, i) => `${fmt(o.km, 1)} km<small>${R[i].dMin != null ? hhmm(R[i].dMin) : '?'} – ${R[i].dMax != null ? hhmm(R[i].dMax) : '?'}${o.ile ? ' · tour d\'île' : o.ar ? ' · aller-retour' : ' · aller simple'}</small>`), -1],
    ['Départ', os.map(o => `${hTxt(o.best.hDep)}<small>retour ${hTxt(o.best.hFin)}</small>`), -1],
    ['Vent', os.map((o, i) => { const r = R[i]; return `${pas(niveau(r.ventRatio))}${fmt(r.vmax)} nd<small>${r.abri >= 50 ? `abrité ${r.abri} %` : r.dos >= r.face ? `dans le dos ${r.dos} %` : `de face ${r.face} %`}</small>`; }), meil(R.map(r => r.ventRatio + (r.face - r.dos) / 200))],
    ['Mer', os.map((o, i) => R[i].vag == null ? '–' : `${pas(niveau(R[i].vag / l.vag))}${R[i].vag < 0.2 ? 'plate' : fmt(R[i].vag, 1) + ' m'}`), meil(R.map(r => r.vag))],
    ['Courant', os.map((o, i) => { const r = R[i], p = r.passages[0];
      if (r.infr) { const m = r.passages.find(x => x.infranchissable); return `${pas('bad')}infranchissable<small>${esc(m.passage)} vers ${hTxt(m.t)}</small>`; }
      if (p) return `${pas(p.axial < -0.5 * l.vit ? 'warn' : 'ok')}${fmt(p.cv / 1.852, 1)} nd ${p.axial >= 0 ? 'porteur' : 'contre'}<small>${esc(p.passage)} vers ${hTxt(p.t)}</small>`;
      return r.contre >= 25 ? `${pas('warn')}contre<small>${r.contre} % du parcours</small>` : r.porteur >= 25 ? `${pas('ok')}porteur<small>${r.porteur} % du parcours</small>` : `${pas('ok')}faible`; }), meil(R.map(r => r.infr ? 99 : r.pireContre))],
    ['Soleil', os.map((o, i) => `${pas(R[i].sol >= 30 ? 'warn' : 'ok')}${R[i].sol >= 15 ? `de face ${R[i].sol} %` : 'pas gênant'}<small>${R[i].nuages != null ? 'nuages ' + fmt(R[i].nuages) + ' %' : ''}</small>`), meil(R.map(r => r.sol))],
    ['Marche parking → eau', os.map(o => `${pas(o.lance.marche <= 500 ? 'ok' : 'warn')}${o.lance.marche} m<small>${o.lance.type === 'bord' ? 'mise à l\'eau depuis le bord' : o.lance.type === 'crique' ? 'depuis une crique' : 'depuis la plage'}</small>`), meil(os.map(o => o.lance.marche))],
    ['Pauses', os.map(o => { const b = o.beaute, t = [b.plages ? `${b.plages} plage${b.plages > 1 ? 's' : ''}` : '', b.criques ? `${b.criques} crique${b.criques > 1 ? 's' : ''}` : ''].filter(Boolean); return t.length ? t.join(', ') : 'aucune repérée'; }), meil(os.map(o => o.beaute.plages + o.beaute.criques), true)]
  ];
  const vides = enCours ? Math.max(0, 3 - os.length) : 0;
  const tete = os.map((o, i) => `<th><button class="optBtn" data-i="${i}"><span class="opt" style="background:${COUL_OPT[i % 3]}">${o.num}</span><span class="nomOpt">${esc(o.nomZone)}</span><small>${esc(o.lance.nom)}</small></button></th>`).join('')
    + '<th class="attente"><span class="spin"></span><small>recherche…</small></th>'.repeat(vides);
  $('tCmp').innerHTML = `<colgroup><col>${os.map((o, i) => `<col${OPT.choisie === i ? ' class="sel"' : ''}>`).join('')}${'<col>'.repeat(vides)}</colgroup>
    <thead><tr><th></th>${tete}</tr></thead><tbody>${lignes.map(([nom, cells, b]) => `<tr><td>${nom}</td>${cells.map((c, i) => `<td${i === b ? ' class="best"' : ''}>${c}</td>`).join('')}${'<td></td>'.repeat(vides)}</tr>`).join('')}</tbody>
    <tfoot><tr><td></td>${os.map((o, i) => `<td><button class="btn2" data-i="${i}" aria-pressed="${OPT.choisie === i}">${OPT.choisie === i ? 'Choisie' : 'Choisir'}</button></td>`).join('')}${'<td></td>'.repeat(vides)}</tr></tfoot>`;
}
$('tCmp').addEventListener('click', e => { const b = e.target.closest('button[data-i]'); if (b) choisitOption(+b.dataset.i); });
async function choisitOption(i) {
  const o = OPT.liste[i]; if (!o) return;
  OPT.choisie = i; afficheCmp(false); dessineOpts(); cZone.clearLayers();
  S.mode = o.arrivee ? 'ab' : 'ar'; peintMode(); $('kmBox').hidden = S.mode === 'ab';
  S.A = o.lance.p; S.B = o.arrivee ? o.arrivee.p : null; S.nom = `${o.nomZone} · ${o.nom}`;
  D.G = o.G; D.cote = { plages: o.z.plages, iles: o.z.iles, ways: [] };
  majGoulets(o.courant.auto, o.c, 9000);
  S.logi = { cle: cleLogi(), voiture: o.voiture, marcheA: o.lance.marche, marcheB: o.arrivee?.marche ?? null, tAB: null, nomA: o.lance.nom, nomB: o.arrivee?.nom ?? null };
  try { etat('Prévisions…'); await chargeMeteo(o.c); etat(''); } catch (e) { etat(`Météo indisponible : ${e.message}`); return; }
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
  window.scrollTo({ top: 0, behavior: 'smooth' });
});
$('pAnn').addEventListener('click', () => { nouveau = null; S.placer = 'A'; peintPlacer(); $('formPass').hidden = true; aidePass(''); dessinePassages(); });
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

// ---------- Propositions d'itinéraires ----------
let props = [];
$('bProp').addEventListener('click', propose);
async function chargeMeteo(centre) {
  const jour = $('jour').value;
  // Une grille de 4 x 4 points autour du parcours pour les flèches de vent sur la carte
  const r = Math.max(2, kmVise() / 2.5), pts = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) pts.push(decale(decale(centre, 0, (i - 1.5) * r * 1000 / 1.5), 90, (j - 1.5) * r * 1000 / 1.5));
  const tout = await vent([S.A, ...pts], jour);
  D.met = tout[0]; D.grilleVent = tout.slice(1); D.grillePts = pts;
  D.mar = null; D.merPts = []; D.merSeries = [];
  if (S.eau === 'mer') { try { D.mar = (await mer([S.A], jour))[0]; } catch { D.mar = null; } }
  // Pour les passages à fort courant : niveau de la mer du jour et marnage de grande marée
  COURANT.niv = D.mar?.niv || null; COURANT.vives = null;
  if (S.eau === 'mer') { try { COURANT.vives = await marnageVives(S.A); } catch { COURANT.vives = null; } }
}
async function propose() {
  if (!S.A) { etat('Place d\'abord la mise à l\'eau.'); return; }
  if (S.mode === 'ab' && !S.B) { etat('Place aussi l\'arrivée B.'); return; }
  $('bProp').disabled = true;
  try {
    etat('Prévisions AROME…');
    const centre = S.mode === 'ab' ? [(S.A[0] + S.B[0]) / 2, (S.A[1] + S.B[1]) / 2] : S.A;
    await chargeMeteo(centre);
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
      $('listeProp').innerHTML = `<p class="aide">${pourquoi} En attendant, la météo est sur la carte, et tu peux dessiner ton parcours : touche « Dessiner », puis touche la carte point par point.</p>`;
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
  $('synthese').innerHTML = `<p class="titre">${NIV[n]}</p><p>Conditions à la mise à l'eau pour ${hhmm(dur)} de navigation, départ ${hf == null ? 'conseillé ' : ''}à ${hTxt(best.h0)}.</p>
    <div class="chiffres"><div><b>${fmt(r.v)} nd</b><span>vent ${r.dir != null ? cardDe(r.dir) : ''}, rafales ${fmt(r.raf)}</span></div>
    <div><b>${r.vag != null ? fmt(r.vag, 1) + ' m' : '–'}</b><span>vagues</span></div><div><b>${fmt(r.nuage)} %</b><span>nuages</span></div></div>`;
  $('barre').hidden = false; $('hSlide').min = 6; $('hSlide').max = 21; $('hSlide').value = best.h0;
  map.setView(S.A, Math.max(map.getZoom(), 12));
  meteoCarte(best.h0); liens();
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
$('bGPX').addEventListener('click', async () => {
  if (ed.pts.length < 2) return;
  const tout = complet(ed.pts);
  const pauses = (D.cote?.plages || []).filter(b => tout.some(p => distKm(p, b.p) < 0.4)).slice(0, 10);
  const nom = `${S.nom} ${$('jour').value}`;
  const r = await envoyer(nom, versGPX(nom, tout, pauses));
  etat(r === 'partage' ? 'GPX partagé.' : r === 'telechargement' ? 'GPX enregistré dans tes téléchargements.' : '');
});

// ---------- Programme de la journée ----------
const PROG = Object.assign({ gonflage: 20, rangement: 20, pause: 0 }, load('kayak.prog', {}));
PAUSE.h = PROG.pause / 60;
const cleLogi = () => JSON.stringify([S.home, S.A, S.mode === 'ab' ? S.B : null]);
function montreProgReglages() {
  $('pGonf').value = PROG.gonflage; $('pRang').value = PROG.rangement; $('pPause').value = PROG.pause || '';
  $('pauseSeg').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(+b.dataset.v === PROG.pause)));
}
function majProg(k, v) { PROG[k] = Math.max(0, Math.round(v) || 0); save('kayak.prog', PROG); PAUSE.h = PROG.pause / 60; montreProgReglages(); if (k === 'pause') { D.hChoix = null; reanalyse(); } else if (D.res) programme(D.res); }
$('pauseSeg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) majProg('pause', +b.dataset.v); });
$('pPause').addEventListener('change', e => majProg('pause', +e.target.value));
$('pGonf').addEventListener('change', e => majProg('gonflage', +e.target.value));
$('pRang').addEventListener('change', e => majProg('rangement', +e.target.value));
// Temps de route camp de base → mise à l'eau, et entre A et B pour la navette (calculés une fois par trajet)
async function logistique() {
  const cle = cleLogi(); if (!S.home || !S.A) return;
  const L0 = S.logi && S.logi.cle === cle ? S.logi : { cle, voiture: null, marcheA: null, marcheB: null, tAB: null };
  let change = false;
  if (L0.voiture == null) { L0.voiture = Math.round((await tempsVoiture(S.home, [S.A]))[0]); change = true; }
  if (S.mode === 'ab' && S.B && L0.tAB == null) { L0.tAB = Math.round((await tempsVoiture(S.A, [S.B]))[0]); change = true; }
  S.logi = L0; if (change) { garde(); if (D.res) programme(D.res); }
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
function programme(e) {
  $('programme').hidden = false; montreProgReglages();
  const lo = S.logi && S.logi.cle === cleLogi() ? S.logi : {}, ab = S.mode === 'ab' && S.B;
  const estime = (a, b) => Math.round(distKm(a, b) * 1.3 / 40 * 60);
  const voit = lo.voiture ?? (S.home ? estime(S.home, S.A) : null), tAB = ab ? lo.tAB ?? estime(S.A, S.B) : 0;
  const porte = m => Math.max(5, Math.ceil(2 * (m ?? 100) / 60)); // deux trajets, chargé puis à vide, ~60 m/min
  const mA = lo.marcheA, mB = ab ? lo.marcheB : lo.marcheA, pA = porte(mA), pB = porte(mB), g = PROG.gonflage, r = PROG.rangement;
  const navette = ab ? 2 * tAB : 0, prep = ab ? (S.profil === 'famille' ? Math.max(g, navette) : g + navette) : g;
  const tEau = e.hDep, tPark = tEau - (pA + prep) / 60, items = [];
  const it = (t, titre, detail, cls = '') => items.push({ t, titre, detail, cls });
  if (voit != null) it(tPark - voit / 60, 'Départ du camp de base', `${voit} min de route${lo.nomA ? ` jusqu'à ${['Plage', 'Crique'].includes(lo.nomA) ? 'la ' + lo.nomA.toLowerCase() : lo.nomA === 'Bord de l\'eau' ? 'la mise à l\'eau' : esc(lo.nomA)}` : ''}${lo.voiture == null ? ' (estimation)' : ''}`);
  it(tPark, 'Arrivée au parking de la mise à l\'eau', ab ? 'Déchargez les kayaks et paddles.' : '');
  if (ab) it(tPark, 'Navette des voitures', `Une voiture va se garer à l'arrivée (${tAB} min) puis revient (${tAB} min).${S.profil === 'famille' ? ' Pendant ce temps, les autres gonflent.' : ''}`);
  it(ab && S.profil === 'famille' ? tPark : tPark + navette / 60, 'Gonflage des kayaks et paddles', `${g} min`);
  it(tEau - pA / 60, 'Portage jusqu\'à l\'eau', `${mA != null ? mA + ' m' : 'distance inconnue'}, environ ${pA} min (deux trajets)`);
  it(tEau, 'Mise à l\'eau', `${fmt(e.km, 1)} km, ${hhmm(e.hFin - e.hDep - e.pauseH)} de navigation prévue`, 'eau');
  const duree = h => h < 1 ? `${Math.round(h * 60)} min` : hhmm(h);
  if (e.pause) it(e.pause.t, `Pause de ${duree(e.pause.h)}`, `${D.lieuPause ? 'à ' + esc(D.lieuPause) : 'à mi-parcours'} (km ${fmt(e.pause.km, 1)}) · reprise à ${hTxt(e.pause.t + e.pause.h)}`, 'pause');
  it(e.hFin, ab ? 'Arrivée au point B, sortie de l\'eau' : 'Retour à la mise à l\'eau, sortie de l\'eau', '', 'eau');
  let t = e.hFin + pB / 60;
  it(e.hFin, 'Portage jusqu\'à la voiture', `environ ${pB} min`);
  it(t, 'Dégonflage et rangement', `${r} min`); t += r / 60;
  if (ab) { it(t, 'Récupérer l\'autre voiture à la mise à l\'eau', `${tAB} min de route`); t += tAB / 60; }
  if (voit != null) { it(t, 'Route du retour', `${voit} min`); t += voit / 60; it(t, 'Retour au camp de base', ''); }
  // repères : coucher du soleil
  const cs = [...Array(48)].map((_, k) => 12 + k / 4).find(h => soleil(D.met.t0 + h * 36e5, S.A[0], S.A[1]).alt < 0);
  $('prog').innerHTML = items.map(x => `<li class="${x.cls}"><span class="h">${hTxt(x.t)}</span>${x.titre}${x.detail ? `<small>${x.detail}</small>` : ''}</li>`).join('')
    + (cs ? `<li><small>Coucher du soleil vers ${hTxt(cs)}${e.hFin > cs - 0.25 ? ' : <b>retour trop tard</b>, avance le départ.' : '.'}</small></li>` : '');
}

// ---------- Analyse et synthèse ----------
async function chargeEtAnalyse() { if (!S.A) return; try { etat('Prévisions…'); await chargeMeteo(S.A); etat(''); analyse(); } catch (e) { etat(`Météo indisponible : ${e.message}`); } }
function reanalyse() { if (D.met && ed.pts.length > 1) analyse(); }
function analyse() {
  const pts = complet(ed.pts);
  if (!D.met || pts.length < 2) { dessineTrace(); return; }
  placePause(pts);
  if (heureFixe() == null && D.hChoix == null) D.hChoix = meilleur(pts, D.met, D.mar, lim(), D.G, false)[0]?.hDep ?? 10;
  const e = evalue(pts, hDep(), D.met, D.mar, lim(), D.G);
  D.res = e;
  dessineTrace();
  if (!e) {
    $('synthese').hidden = false; $('synthese').className = 'card verdict warn';
    $('synthese').innerHTML = '<p class="titre">Hors créneau</p><p>La sortie déborde de la journée prévue. Avance l\'heure de départ ou raccourcis le tracé.</p>';
    return;
  }
  const l = lim(), n = niveau(e.max), T = e.tot, pc = x => Math.round(100 * x / T.km);
  const ab = S.mode === 'ab';
  const best = meilleur(pts, D.met, D.mar, l, D.G, !ab).filter((o, i, a) => a.findIndex(x => Math.abs(x.hDep - o.hDep) < 1 && x.inverse === o.inverse) === i).slice(0, 3);
  const vs = e.morceaux.map(m => m.v ?? 0), rs = e.morceaux.map(m => m.raf ?? 0), vg = e.morceaux.map(m => m.vag).filter(x => x != null);
  const nu = e.morceaux.map(m => m.nuage).filter(x => x != null);
  const raisons = [];
  if (Math.max(...vs) > l.vent) raisons.push(`Vent moyen jusqu'à ${fmt(Math.max(...vs))} nœuds (ta limite : ${l.vent}).`);
  if (Math.max(...rs) > l.raf) raisons.push(`Rafales jusqu'à ${fmt(Math.max(...rs))} nœuds (ta limite : ${l.raf}).`);
  if (vg.length && Math.max(...vg) > l.vag) raisons.push(`Vagues jusqu'à ${fmt(Math.max(...vg), 1)} m (ta limite : ${fmt(l.vag, 1)}).`);
  if (pc(T.face) >= 15) raisons.push(`${pc(T.face)} % du parcours vent de face${T.faceAbri ? `, dont ${pc(T.faceAbri)} % à l'abri de la côte` : ''}.`);
  if (pc(T.sol) >= 15) raisons.push(`${pc(T.sol)} % du parcours avec le soleil de face (nébulosité prise en compte).`);
  if (pc(T.contre) >= 15) raisons.push(`${pc(T.contre)} % du parcours avec le courant contre toi.`);
  const terre = e.morceaux.filter(m => m.abri && (m.v ?? 0) >= 10);
  if (terre.length) raisons.push('Vent de terre soutenu par endroits : mer plate près du bord, mais il pousse vers le large. Reste près de la côte.');
  if (!deJour(D.met, pts[0], e.hDep) || !deJour(D.met, pts[0], e.hFin)) raisons.push('Départ ou retour de nuit : décale l\'heure.');
  // Passages à fort courant traversés : heure de passage et courant rencontré
  // Un message par traversée (un aller-retour passe deux fois)
  e.morceaux.forEach((m, i) => {
    if (!m.passage || e.morceaux[i - 1]?.passage === m.passage) return;
    const nd = fmt(m.cv / 1.852, 1);
    raisons.push(m.infranchissable ? `<b>${esc(m.passage)} vers ${hTxt(m.t)} : courant contraire de ${nd} nœuds, infranchissable.</b> Change l'heure ou le sens.`
      : m.cv < 0.9 ? `${esc(m.passage)} vers ${hTxt(m.t)} : proche de l'étale (${nd} nd).`
      : Math.abs(m.axial) < 0.5 * m.cv ? `${esc(m.passage)} vers ${hTxt(m.t)} : courant de ${nd} nœuds de travers, il te fait dériver.`
      : `${esc(m.passage)} vers ${hTxt(m.t)} : courant ${m.axial >= 0 ? 'porteur' : 'contraire'} de ${nd} nœuds (${fmt(Math.abs(m.axial) / 1.852, 1)} dans ton axe).`);
  });
  if (COURANT.passages.length && !COURANT.vives && S.eau === 'mer') raisons.push('Marée indisponible ici : le courant des passages n\'est pas pris en compte.');
  if (e.morceaux.some(m => m.pluie > 0.5)) raisons.push('Averses possibles.');
  if (S.eau === 'mer' && !D.mar) raisons.push('Pas de données de mer ici : vérifie l\'état de mer sur Ifremer.');
  const src = [...new Set(e.morceaux.map(m => m.src).filter(Boolean))];
  if (src.includes('meteofrance_seamless')) raisons.push('Au-delà de la portée d\'AROME : prévision ARPEGE, moins précise. Refais l\'analyse 2 jours avant.');
  if (e.km < l.dmin || e.km > l.dmax) raisons.push(`${fmt(e.km, 1)} km : hors de ta fourchette ${S.profil} (${l.dmin}–${l.dmax} km).`);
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
        <button class="choix" data-h="${inv.hDep}" data-inv="true"><b>Faire B → A à ${hTxt(inv.hDep)}</b><span class="tag ${niveau(inv.max)}">${NIV[niveau(inv.max)]}</span></button>`;
    }
  }
  const conseil = mieux ? `Mieux : départ à ${hTxt(b0.hDep)}${b0.inverse ? ', dans l\'autre sens' : ''}.`
    : heureFixe() == null ? `Départ conseillé à ${hTxt(e.hDep)}, dans le sens des flèches.` : 'Bon choix d\'heure et de sens.';
  const eauT = D.mar?.eauT?.find(x => x != null);
  $('synthese').hidden = false;
  $('synthese').className = `card verdict ${n}`;
  $('synthese').innerHTML = `<p class="titre">${NIV[n]}</p>
    <p>${esc(S.nom)} · ${fmt(e.km, 1)} km · départ ${hTxt(e.hDep)}, arrivée vers ${hTxt(e.hFin)} (${hhmm(e.hFin - e.hDep - e.pauseH)} de navigation${e.pauseH ? `, plus ${hhmm(e.pauseH)} de pause` : ', sans pause'})</p>
    <p class="conseil">${conseil}</p>
    <div class="chiffres">
      <div><b>${fmt(Math.min(...vs))}–${fmt(Math.max(...vs))} nd</b><span>vent ${e.morceaux[0].dir != null ? cardDe(e.morceaux[0].dir) : ''}, rafales ${fmt(Math.max(...rs))}</span></div>
      <div><b>${pc(T.dos)} %</b><span>vent dans le dos</span></div>
      <div><b>${vg.length ? fmt(Math.max(...vg), 1) + ' m' : '–'}</b><span>vagues max</span></div>
      <div><b>${nu.length ? fmt(nu.reduce((a, b) => a + b, 0) / nu.length) + ' %' : '–'}</b><span>nuages${eauT != null ? ` · eau ${fmt(eauT)} °C` : ''}</span></div>
    </div>
    ${raisons.length ? `<ul>${raisons.map(r => `<li>${r}</li>`).join('')}</ul>` : '<p>Rien à signaler.</p>'}
    ${suggestion}
    ${best.length ? `<p class="groupe">Meilleurs départs</p>${best.map(o => `<button class="choix" data-h="${o.hDep}" data-inv="${o.inverse}"><b>${hTxt(o.hDep)}${o.inverse ? ' · autre sens' : ''}</b><span class="tag ${niveau(o.max)}">${NIV[niveau(o.max)]}</span></button>`).join('')}` : ''}`;
  $('infoTrace').textContent = `${fmt(e.km, 1)} km${S.ar ? ' aller-retour' : ''} · ${ed.pts.length} points à déplacer`;
  bandeau(pts, e);
  tables(e);
  programme(e); logistique();
  // Curseur d'heure
  $('barre').hidden = false;
  $('hSlide').min = Math.max(0, Math.floor(e.hDep) - 1); $('hSlide').max = Math.min(23, Math.ceil(e.hFin) + 1);
  $('hSlide').value = e.hDep; meteoCarte(+e.hDep);
  liens();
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
    : ecart > 0 ? `vent et courant ajoutent environ ${hhmm(ecart)}` : `vent et courant font gagner environ ${hhmm(-ecart)}`;
  $('bandeau').hidden = false;
  $('bandeau').innerHTML = `<b>${fmt(e.km, 1)} km</b><span class="sep">·</span><b>${dMin != null ? hhmm(dMin) : '?'} à ${dMax != null ? hhmm(dMax) : 'plus de ' + hhmm(24 - e.hDep)}</b> de navigation
    <span class="sep">·</span>arrivée ${hTxt(e.hFin)}${p ? ' (au plus tard ' + hTxt(p.hFin) + ')' : ''}
    <small>${hhmm(calme)} par mer calme à ${fmt(l.vit, 1)} km/h ; ${effet}.${e.pauseH ? ` Retour calculé avec ${hhmm(e.pauseH)} de pause.` : ' Sans pause.'}</small>`;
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
  const pauses = (D.cote?.plages || []).filter(b => pts.some(p => distKm(p, b.p) < 0.4)).slice(0, 10);
  for (const b of pauses) L.marker(b.p, { title: b.nom, icon: L.divIcon({ className: '', iconSize: [60, 18], iconAnchor: [30, 9], html: `<span class="chip" style="color:#a86200">${esc(b.nom.slice(0, 18))}</span>` }) }).addTo(cTrace);
}

// ---------- Météo sur la carte, à l'heure choisie ----------
$('hSlide').addEventListener('input', e => (OPT.choisie == null && Z.pts.length ? dessineZone : meteoCarte)(+e.target.value));

// ---------- Météo de la zone (écran de comparaison) : état de mer surtout, vent et courant ----------
const cZone = L.layerGroup().addTo(map), Z = { pts: [], met: [], mar: [] };
async function meteoZone() {
  // Une dizaine de points de côte bien répartis : ceux des options, puis les autres bouts de côte étudiés
  // espacement selon la taille de la zone affichée, pour rester lisible
  const B = L.latLngBounds([S.home, ...OPT.liste.flatMap(o => o.pts)]), diag = distKm([B.getSouth(), B.getWest()], [B.getNorth(), B.getEast()]);
  const ecart = Math.max(3, diag / 3), pts = [];
  for (const p of [...OPT.liste.map(o => o.c), ...(OPT.ch?.points || [])]) {
    if (pts.length >= 9) break;
    if (B.pad(0.15).contains(p) && !pts.some(q => distKm(q, p) < ecart)) pts.push(p);
  }
  const jour = $('jour').value;
  try {
    const met = [], mar = [];
    for (let k = 0; k < pts.length; k += 30) {
      const lot = pts.slice(k, k + 30);
      met.push(...await vent(lot, jour));
      try { mar.push(...await mer(lot, jour)); } catch { mar.push(...lot.map(() => null)); }
    }
    Object.assign(Z, { pts, met, mar });
  } catch { Z.pts = []; return; }
  if (OPT.choisie != null) return;
  const h0 = OPT.liste[0]?.best.hDep ?? 12;
  $('barre').hidden = false; $('bandeau').hidden = true;
  $('hSlide').min = 7; $('hSlide').max = 20; $('hSlide').value = h0;
  dessineZone(h0);
}
function dessineZone(h) {
  cZone.clearLayers(); cMeteo.clearLayers();
  $('hLabel').textContent = hTxt(h);
  const hi = Math.min(23, Math.floor(h)), l = lim();
  let vagMax = null, vMax = null;
  Z.pts.forEach((p, k) => {
    const m = Z.met[k], s = Z.mar[k];
    const v = m?.v[hi], d = m?.dir[hi], raf = m?.raf[hi], vag = s?.vag?.[hi], vd = s?.vagDir?.[hi], cv = s?.cv?.[hi], cd = s?.cd?.[hi];
    if (vag != null) vagMax = Math.max(vagMax ?? 0, vag); if (v != null) vMax = Math.max(vMax ?? 0, v);
    L.marker(p, { interactive: false, icon: L.divIcon({ className: '', iconSize: [140, 140], iconAnchor: [70, 70],
      html: boussole({ v, raf, dir: d, vag, vagDir: vd, cv, cd }, coulVent, coulVag) }) }).addTo(cZone);
  });
  dessinePassages(h);
  $('legende').innerHTML = `Sur la zone à ${hTxt(h)} : ${vagMax != null ? `vagues jusqu'à <b>${fmt(vagMax, 1)} m</b> · ` : ''}${vMax != null ? `vent jusqu'à <b>${fmt(vMax)} nd</b>` : ''}<br>
    Boussole : la flèche <b>épaisse</b> montre d'où viennent les vagues (hauteur), la flèche <b>fine</b> d'où vient le vent (force, rafales entre parenthèses, en nœuds), la flèche <b style="color:#1b6fa8">bleue</b> où va le courant. Couleurs selon tes limites.`;
}
const fleche = (deg, col, taille, txt) => L.divIcon({ className: '', iconSize: [44, 52], iconAnchor: [22, 22],
  html: `<div class="wx"><svg width="44" height="44" viewBox="-22 -22 44 44" style="transform:rotate(${deg}deg)"><path d="M0 -${taille} L${taille * 0.55} ${taille * 0.35} L0 ${taille * 0.1} L-${taille * 0.55} ${taille * 0.35}Z" fill="${col}" stroke="#fff" stroke-width="1.5"/></svg><div>${txt}</div></div>` });
let soleilM = null, solH = null;
function meteoCarte(h) {
  cMeteo.clearLayers();
  $('hLabel').textContent = hTxt(h);
  const hi = Math.min(23, Math.floor(h)), l = lim();
  // Vent : flèche dans le sens où il souffle, couleur selon ta limite
  D.grilleVent?.forEach((s, k) => {
    const v = s.v[hi], d = s.dir[hi]; if (v == null || d == null) return;
    const col = COUL[niveau(Math.max(v / l.vent, (s.raf[hi] ?? 0) / l.raf))];
    L.marker(D.grillePts[k], { interactive: false, icon: fleche(d + 180, col, 8 + Math.min(10, v / 2), `${fmt(v)}<small> nd</small>`) }).addTo(cMeteo);
  });
  // Mer près de la mise à l'eau : vagues et courant
  if (D.mar && S.A) {
    const vag = D.mar.vag?.[hi], cv = D.mar.cv?.[hi], cd = D.mar.cd?.[hi];
    const p = decale(S.A, 135, 450), m0 = D.met;
    L.marker(p, { interactive: false, icon: L.divIcon({ className: '', iconSize: [140, 140], iconAnchor: [70, 70],
      html: boussole({ v: m0?.v[hi], raf: m0?.raf[hi], dir: m0?.dir[hi], vag, vagDir: D.mar.vagDir?.[hi], cv, cd }, coulVent, coulVag) }) }).addTo(cMeteo);
  }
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
  // Légende de l'heure
  const met = D.met; if (!met) return;
  const s = soleil(met.t0 + h * 36e5, S.A[0], S.A[1]);
  const mm = D.mar;
  $('legende').innerHTML = [
    met.v[hi] != null ? `Vent <b>${fmt(met.v[hi])} nd</b> ${cardDe(met.dir[hi])} (rafales ${fmt(met.raf[hi])})` : '',
    mm?.vag?.[hi] != null ? `Vagues <b>${fmt(mm.vag[hi], 1)} m</b>` : '',
    mm?.cv?.[hi] != null ? `Courant <b>${fmt(mm.cv[hi], 1)} km/h</b> vers ${card(mm.cd[hi])}` : '',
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
    grp.map(g => `<tr><td>${fmt(g.debut, 1)} → ${fmt(g.debut + g.km, 1)}</td><td>${hTxt(g.m.t)}</td><td>${card(g.caps[0])}</td>
      <td>${fmt(g.m.v)} nd ${VT[g.m.vent] || ''}${g.m.abri ? ', abrité' : ''}</td><td>${g.m.passage ? esc(g.m.passage) + ' ' + fmt(g.m.cv / 1.852, 1) + ' nd ' : ''}${g.m.cour ? (g.m.cour === 'contre' ? 'contre' : 'porteur') : g.m.passage ? '' : '–'}</td>
      <td>${g.m.solFace ? 'de face' : g.m.solGene > 0 ? 'voilé' : '–'}</td><td><span class="tag ${niveau(g.m.ratio)}">${NIV[niveau(g.m.ratio)]}</span></td></tr>`).join('') + '</tbody>';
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
}
function liens() {
  const [la, lo] = S.A || [S.view[0], S.view[1]];
  $('liens').innerHTML = [
    ['Windguru', 'https://www.windguru.cz/'], ['Ifremer (état de mer)', 'https://marc.ifremer.fr/'],
    ['Windy à cet endroit', `https://www.windy.com/?${la},${lo},11`], ['Marées SHOM', 'https://maree.shom.fr/'],
    ['Kayakalo (mises à l\'eau)', 'https://www.kayakalo.fr/interface/accueil.php'], ['Météo marine', 'https://meteofrance.com/meteo-marine']
  ].map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`).join('');
}

// ---------- Démarrage ----------
montreLim(); $('kmBox').hidden = S.mode === 'ab'; dessinePoints(); peintRayon(); peintBase(); liens(); listePass(); dessinePassages();
majAR();
if (S.trace && S.trace.length > 1) { ed.set(S.trace); $('outils').hidden = false; dessineTrace(); chargeEtAnalyse(); }
window.__pret = true; sessionStorage.removeItem('kayak.relance');
