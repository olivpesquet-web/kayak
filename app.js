{
// ---------- Réglages et mémoire ----------
const DEF = {
  famille: { vent: 10, raf: 15, vag: 0.5, vit: 3.5, dmin: 6, dmax: 10 },
  solo:    { vent: 15, raf: 22, vag: 1.0, vit: 4.5, dmin: 8, dmax: 20 }
};
const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };

const st = load('kayak.etat', {});
const S = {
  profil: st.profil || 'famille', eau: st.eau || 'mer', mode: st.mode || 'boucle',
  A: st.A || null, B: st.B || null, placer: 'A', dist: st.dist || null,
  lim: load('kayak.limites', structuredClone(DEF)), view: st.view || [46.6, 2.5, 5]
};
const persist = () => save('kayak.etat', { profil: S.profil, eau: S.eau, mode: S.mode, A: S.A, B: S.B, dist: S.dist, view: S.view });
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- Outils géographiques ----------
const RAD = Math.PI / 180;
const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const DIRS_LONG = ['le nord', 'le nord-est', "l'est", 'le sud-est', 'le sud', 'le sud-ouest', "l'ouest", 'le nord-ouest'];
const card = a => DIRS[Math.round(((a % 360) + 360) % 360 / 45) % 8];
const cardL = a => DIRS_LONG[Math.round(((a % 360) + 360) % 360 / 45) % 8];
const DIRS_DE = ['du nord', 'du nord-est', "de l'est", 'du sud-est', 'du sud', 'du sud-ouest', "de l'ouest", 'du nord-ouest'];
const cardDe = a => DIRS_DE[Math.round(((a % 360) + 360) % 360 / 45) % 8];
const diff = (a, b) => Math.abs(((a - b) % 360 + 540) % 360 - 180);
function distKm(p, q) {
  const dLat = (q[0] - p[0]) * RAD, dLon = (q[1] - p[1]) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(p[0] * RAD) * Math.cos(q[0] * RAD) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
function cap(p, q) {
  const y = Math.sin((q[1] - p[1]) * RAD) * Math.cos(q[0] * RAD);
  const x = Math.cos(p[0] * RAD) * Math.sin(q[0] * RAD) - Math.sin(p[0] * RAD) * Math.cos(q[0] * RAD) * Math.cos((q[1] - p[1]) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
// Position du soleil (azimut depuis le nord, hauteur en degrés)
function soleil(ms, lat, lon) {
  const d = ms / 864e5 - 0.5 + 2440588 - 2451545;
  const M = RAD * (357.5291 + 0.98560028 * d);
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI, e = RAD * 23.4397;
  const dec = Math.asin(Math.sin(e) * Math.sin(L));
  const ra = Math.atan2(Math.sin(L) * Math.cos(e), Math.cos(L));
  const H = RAD * (280.16 + 360.9856235 * d) + RAD * lon - ra, phi = RAD * lat;
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
  const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H));
  return { az: (az / RAD + 180) % 360, alt: alt / RAD };
}

// ---------- Interface : boutons segmentés ----------
function seg(id, key, after) {
  const el = $(id);
  const paint = () => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === S[key]));
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S[key] = b.dataset.v; paint(); persist(); after && after(); });
  paint();
}
const LIM = { lVent: 'vent', lRaf: 'raf', lVag: 'vag', lVit: 'vit', lDmin: 'dmin', lDmax: 'dmax' };
function showLim() { for (const [id, k] of Object.entries(LIM)) $(id).value = S.lim[S.profil][k]; majDuree(); }
for (const [id, k] of Object.entries(LIM)) $(id).addEventListener('change', e => {
  const v = parseFloat(e.target.value); if (!isNaN(v)) { S.lim[S.profil][k] = v; save('kayak.limites', S.lim); majDuree(); }
});
$('resetLim').addEventListener('click', () => { S.lim[S.profil] = structuredClone(DEF[S.profil]); save('kayak.limites', S.lim); showLim(); });
seg('profil', 'profil', showLim);
seg('eau', 'eau');
seg('mode', 'mode', majMode);
seg('placer', 'placer');

// ---------- Carte ----------
const map = L.map('carte', { zoomControl: true }).setView([S.view[0], S.view[1]], S.view[2]);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap' }).addTo(map);
const pin = (txt, col) => L.divIcon({ className: '', iconSize: [30, 30], iconAnchor: [15, 15],
  html: `<div style="width:30px;height:30px;border-radius:50%;background:${col};color:#fff;font:800 15px Overpass,sans-serif;display:grid;place-items:center;border:2px solid #fff;box-shadow:0 1px 4px #0006">${txt}</div>` });
let mA = null, mB = null, ligne = null;
function dessine() {
  [mA, mB, ligne].forEach(x => x && map.removeLayer(x)); mA = mB = ligne = null;
  if (S.A) mA = L.marker(S.A, { icon: pin('A', '#13242e') }).addTo(map);
  if (S.mode === 'trajet' && S.B) {
    mB = L.marker(S.B, { icon: pin('B', '#d6127e') }).addTo(map);
    if (S.A) ligne = L.polyline([S.A, S.B], { color: '#d6127e', weight: 3, dashArray: '6 6' }).addTo(map);
  }
  majInfo();
}
map.on('click', e => {
  const p = [+e.latlng.lat.toFixed(5), +e.latlng.lng.toFixed(5)];
  if (S.mode === 'trajet' && S.placer === 'B') { S.B = p; } else { S.A = p; if (S.mode === 'trajet' && !S.B) { S.placer = 'B'; seg('placer', 'placer'); } }
  persist(); dessine();
});
map.on('moveend', () => { const c = map.getCenter(); S.view = [c.lat, c.lng, map.getZoom()]; persist(); });
$('geo').addEventListener('click', () => {
  if (!navigator.geolocation) return;
  navigator.geolocation.getCurrentPosition(p => map.setView([p.coords.latitude, p.coords.longitude], 12),
    () => { $('infoLieu').textContent = 'Position indisponible.'; });
});
function majMode() {
  const t = S.mode === 'trajet';
  $('placer').hidden = !t; $('distBox').hidden = t;
  $('aideCarte').textContent = t ? 'Place A (mise à l\'eau) puis B (sortie de l\'eau).' : 'Touche la carte pour placer la mise à l\'eau.';
  dessine();
}
function majInfo() {
  let t = S.A ? `A : ${S.A[0].toFixed(3)}, ${S.A[1].toFixed(3)}` : 'Aucun point placé.';
  if (S.mode === 'trajet' && S.A && S.B) t += ` · A → B : ${distKm(S.A, S.B).toFixed(1)} km à vol d'oiseau, cap ${card(cap(S.A, S.B))}`;
  $('infoLieu').textContent = t; majDuree();
}
$('dist').addEventListener('input', e => { S.dist = parseFloat(e.target.value) || null; persist(); majDuree(); });

// ---------- Date, heure, durée ----------
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
{ const d = new Date(); d.setDate(d.getDate() + 1); $('jour').value = ymd(d); $('heure').value = '10:00'; }
function distanceKm() {
  if (S.mode === 'trajet') return S.A && S.B ? distKm(S.A, S.B) * 1.15 : null; // +15 % : on ne pagaie jamais tout droit
  return S.dist;
}
function dureeH() { const d = distanceKm(); return d ? d / S.lim[S.profil].vit : null; }
function majDuree() {
  const d = distanceKm(), h = dureeH(), l = S.lim[S.profil];
  if (!d) { $('duree').textContent = S.mode === 'trajet' ? 'Place A et B pour estimer la durée.' : 'Indique la distance prévue pour estimer la durée.'; return; }
  let t = `Environ ${d.toFixed(1)} km, soit ${Math.floor(h)} h ${pad(Math.round((h % 1) * 60))} de navigation à ${l.vit} km/h (sans les pauses).`;
  if (d < l.dmin || d > l.dmax) t += ` Hors de ta fourchette ${S.profil} (${l.dmin}–${l.dmax} km).`;
  $('duree').textContent = t;
}
['jour', 'heure'].forEach(id => $(id).addEventListener('change', () => { if (DATA) analyse(); }));

// ---------- Récupération des données ----------
const MODELES = ['meteofrance_arome_france_hd', 'meteofrance_arome_france', 'meteofrance_seamless'];
const NOMS = { meteofrance_arome_france_hd: 'AROME HD 1,3 km', meteofrance_arome_france: 'AROME 2,5 km', meteofrance_seamless: 'Météo-France (ARPEGE)' };
const VARS = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'temperature_2m', 'precipitation', 'cloud_cover'];
const MER = ['wave_height', 'wave_direction', 'wave_period', 'sea_level_height_msl', 'ocean_current_velocity', 'ocean_current_direction', 'sea_surface_temperature'];
async function getJSON(url) {
  const r = await fetch(url); const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.reason || `Erreur ${r.status}`);
  return j;
}
async function charge(lat, lon, jour) {
  const base = `latitude=${lat}&longitude=${lon}&timezone=auto&start_date=${jour}&end_date=${jour}`;
  const vent = await getJSON(`https://api.open-meteo.com/v1/forecast?${base}&hourly=${VARS.join(',')}&models=${MODELES.join(',')}&wind_speed_unit=kn`);
  const h = vent.hourly, n = h.time.length, out = { time: h.time, off: vent.utc_offset_seconds, src: [] };
  for (const v of VARS) out[v] = [];
  for (let i = 0; i < n; i++) {
    let src = null;
    for (const v of VARS) {
      let val = null;
      for (const m of MODELES) { const a = h[`${v}_${m}`]; if (a && a[i] != null) { val = a[i]; if (v === 'wind_speed_10m') src = m; break; } }
      out[v].push(val);
    }
    out.src.push(src);
  }
  let mer = null, merErr = null;
  if (S.eau === 'mer') {
    try { mer = (await getJSON(`https://marine-api.open-meteo.com/v1/marine?${base}&hourly=${MER.join(',')}&cell_selection=sea`)).hourly; }
    catch (e) { merErr = e.message; }
  }
  return { out, mer, merErr };
}

// ---------- Analyse ----------
let DATA = null;
$('go').addEventListener('click', async () => {
  if (!S.A) { $('etat').textContent = 'Place d\'abord la mise à l\'eau sur la carte.'; return; }
  if (S.mode === 'trajet' && !S.B) { $('etat').textContent = 'Place aussi le point de sortie B.'; return; }
  if (!dureeH()) { $('etat').textContent = 'Indique la distance prévue.'; $('dist').focus(); return; }
  $('go').disabled = true; $('etat').textContent = 'Récupération des prévisions AROME et marines…';
  try {
    DATA = await charge(S.A[0], S.A[1], $('jour').value);
    $('etat').textContent = ''; analyse();
    $('res').hidden = false; $('verdict').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (e) { $('etat').textContent = `Impossible d'obtenir la météo : ${e.message}`; }
  $('go').disabled = false;
});

// Note d'une heure : 0 = parfait, 1 = à la limite, >1 = au-delà
function heureInfo(i, capH) {
  const o = DATA.out, m = DATA.mer, l = S.lim[S.profil];
  const ms = Date.parse(o.time[i] + ':00Z') - o.off * 1000;
  const r = {
    t: o.time[i].slice(11, 16), v: o.wind_speed_10m[i], dir: o.wind_direction_10m[i], raf: o.wind_gusts_10m[i],
    temp: o.temperature_2m[i], pluie: o.precipitation[i], nuage: o.cloud_cover[i], src: o.src[i],
    vag: m?.wave_height?.[i] ?? null, per: m?.wave_period?.[i] ?? null, niv: m?.sea_level_height_msl?.[i] ?? null,
    cv: m?.ocean_current_velocity?.[i] ?? null, cd: m?.ocean_current_direction?.[i] ?? null,
    eauT: m?.sea_surface_temperature?.[i] ?? null, sol: soleil(ms, S.A[0], S.A[1])
  };
  r.ratio = Math.max(r.v != null ? r.v / l.vent : 0, r.raf != null ? r.raf / l.raf : 0, r.vag != null ? r.vag / l.vag : 0);
  if (capH != null) {
    r.ventRel = r.dir == null ? null : diff(capH, r.dir) <= 60 ? 'face' : diff(capH, r.dir + 180) <= 60 ? 'dos' : 'travers';
    r.courRel = r.cv == null || r.cv < 0.5 ? null : diff(capH, r.cd) <= 60 ? 'porteur' : diff(capH, r.cd + 180) <= 60 ? 'contre' : null;
    r.solFace = r.sol.alt > 0 && r.sol.alt < 50 && diff(capH, r.sol.az) <= 45;
  }
  return r;
}
// Pénalité d'un départ à l'heure i0 pour les caps donnés (1 ou 2 segments)
function penalite(i0, caps) {
  const n = Math.max(1, Math.ceil(dureeH())); let p = 0, max = 0;
  for (let k = 0; k < n; k++) {
    const i = i0 + k; if (i >= DATA.out.time.length) return null;
    const capH = caps[Math.min(caps.length - 1, Math.floor(k * caps.length / n))];
    const r = heureInfo(i, capH);
    if (r.v == null) return null;
    max = Math.max(max, r.ratio);
    p += r.ratio ** 2 * 3;
    if (r.ventRel === 'face') p += (r.v || 0) / 8;
    if (r.ventRel === 'dos') p -= 0.3;
    if (r.courRel === 'contre') p += 1.2;
    if (r.courRel === 'porteur') p -= 0.4;
    if (r.solFace) p += 0.6;
    if (r.pluie > 0.5) p += 0.5;
  }
  return { p: p + (max > 1 ? 50 : 0), max };
}
const niveau = x => x > 1 ? 'bad' : x > 0.8 ? 'warn' : 'ok';
const NIV_TXT = { ok: 'Favorable', warn: 'À surveiller', bad: 'Déconseillé' };
const fmt = (x, d = 0) => x == null ? '–' : Number(x).toFixed(d).replace('.', ',');
const fleche = a => a == null ? '' : `<span class="fl" style="transform:rotate(${a + 180}deg)">↑</span>`;

function analyse() {
  const o = DATA.out, l = S.lim[S.profil], jour = $('jour').value;
  const hDep = $('heure').value || '10:00';
  let i0 = o.time.findIndex(t => t.slice(11, 13) === hDep.slice(0, 2)); if (i0 < 0) i0 = 10;
  const n = Math.max(1, Math.ceil(dureeH()));
  // Cap(s) de la sortie
  let caps, sensTxt = '';
  if (S.mode === 'trajet') {
    const ab = cap(S.A, S.B), ba = (ab + 180) % 360;
    const pAB = penalite(i0, [ab]), pBA = penalite(i0, [ba]);
    caps = [ab];
    if (pAB && pBA) {
      const mieux = pBA.p < pAB.p - 0.5;
      sensTxt = mieux
        ? `<p><b>Inverse le trajet : pars de B vers A</b> (cap ${card(ba)}). Tu auras de meilleures conditions que dans le sens A → B.</p>`
        : `<p><b>Le sens A → B est le bon</b> (cap ${card(ab)}).</p>`;
      if (mieux) caps = [ba];
    }
  } else {
    // Aller-retour : on teste les 8 directions pour l'aller, retour à l'opposé
    let best = null;
    for (let k = 0; k < 8; k++) {
      const a = k * 45, p = penalite(i0, [a, (a + 180) % 360]);
      if (p && (!best || p.p < best.p)) best = { a, p: p.p };
    }
    caps = best ? [best.a, (best.a + 180) % 360] : [0, 180];
    const r0 = heureInfo(i0, null);
    sensTxt = `<p><b>Pour un aller-retour, pars vers ${cardL(caps[0])}</b> et reviens vers ${cardL(caps[1])}.` +
      ` Le vent vient ${r0.dir != null ? cardDe(r0.dir) : 'd\'une direction inconnue'} : la partie face au vent se fait au début, quand tu es frais, et le retour se fait vent dans le dos.</p>` +
      `<p class="aide">La côte limite les directions possibles : si ce cap est impossible depuis ton point, choisis le plus proche, et cherche les zones abritées pour la partie face au vent.</p>`;
  }
  if (i0 + n > o.time.length - 2) {
    $('verdict').className = 'card verdict warn';
    $('verdict').innerHTML = `<p class="titre">Sortie trop longue</p><p>Avec ${distanceKm().toFixed(1)} km à ${l.vit} km/h, la sortie déborde après 22 h. Avance l'heure de départ ou raccourcis le parcours.</p>`;
    ['sens', 'creneaux', 'tab', 'maree', 'sources', 'liens'].forEach(id => $(id).innerHTML = ''); $('rose').innerHTML = '';
    return;
  }
  const heures = []; for (let k = 0; k < n && i0 + k < o.time.length; k++) {
    const capH = caps[Math.min(caps.length - 1, Math.floor(k * caps.length / n))];
    heures.push(heureInfo(i0 + k, capH));
  }
  // Verdict
  const worst = Math.max(...heures.map(h => h.ratio));
  const niv = niveau(worst), raisons = [];
  const vMax = Math.max(...heures.map(h => h.v ?? 0)), rMax = Math.max(...heures.map(h => h.raf ?? 0));
  const vagMax = heures.some(h => h.vag != null) ? Math.max(...heures.map(h => h.vag ?? 0)) : null;
  if (vMax > l.vent) raisons.push(`Vent moyen jusqu'à ${fmt(vMax)} nœuds (ta limite : ${l.vent}).`);
  if (rMax > l.raf) raisons.push(`Rafales jusqu'à ${fmt(rMax)} nœuds (ta limite : ${l.raf}).`);
  if (vagMax != null && vagMax > l.vag) raisons.push(`Vagues jusqu'à ${fmt(vagMax, 1)} m (ta limite : ${fmt(l.vag, 1)}).`);
  const nFace = heures.filter(h => h.ventRel === 'face' && h.v > 6).length;
  if (nFace) raisons.push(`${nFace} h avec le vent de face : vise les zones abritées.`);
  const nSol = heures.filter(h => h.solFace).length;
  if (nSol) raisons.push(`${nSol} h avec le soleil de face.`);
  const nCour = heures.filter(h => h.courRel === 'contre').length;
  if (nCour) raisons.push(`${nCour} h avec le courant contre toi.`);
  if (heures.some(h => h.pluie > 0.5)) raisons.push('Averses possibles.');
  if (S.eau === 'mer' && !DATA.mer) raisons.push(`Pas de données de mer pour ce point${DATA.merErr ? ' (' + esc(DATA.merErr) + ')' : ''} : vérifie l'état de mer sur Ifremer.`);
  if (heures[0].src && heures[0].src !== MODELES[0] && heures[0].src !== MODELES[1]) raisons.push('Ce jour est au-delà de la portée d\'AROME : prévision ARPEGE, moins précise. Refais l\'analyse à 2 jours de la sortie.');
  const fin = o.time[Math.min(o.time.length - 1, i0 + n)].slice(11, 16);
  const tm = heures.map(h => h.temp).filter(x => x != null), eauT = heures.find(h => h.eauT != null)?.eauT;
  $('verdict').className = `card verdict ${niv}`;
  $('verdict').innerHTML = `<p class="titre">${NIV_TXT[niv]}</p>
    <p>${S.profil === 'famille' ? 'Sortie en famille' : 'Sortie solo'} le ${new Date(jour + 'T12:00').toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}, de ${heures[0].t} à ${fin}.</p>
    <div class="chiffres">
      <div><b>${fmt(Math.min(...heures.map(h => h.v ?? 99)))}–${fmt(vMax)} nd</b><span>vent moyen, ${heures[0].dir != null ? cardDe(heures[0].dir) : ''}</span></div>
      <div><b>${fmt(rMax)} nd</b><span>rafales max</span></div>
      <div><b>${vagMax == null ? '–' : fmt(vagMax, 1) + ' m'}</b><span>vagues max</span></div>
      <div><b>${tm.length ? fmt(Math.max(...tm)) + ' °C' : '–'}</b><span>air${eauT != null ? ` · eau ${fmt(eauT)} °C` : ''}</span></div>
    </div>
    ${raisons.length ? `<ul>${raisons.map(x => `<li>${x}</li>`).join('')}</ul>` : '<p>Rien à signaler sur ce créneau.</p>'}`;
  $('sens').innerHTML = sensTxt;
  rose(heures, caps);
  // Meilleurs créneaux
  const cands = [];
  for (let i = 0; i < o.time.length; i++) {
    const hh = +o.time[i].slice(11, 13); if (hh < 7 || hh + n > 21) continue;
    let p;
    if (S.mode === 'trajet') { const ab = cap(S.A, S.B); const a = penalite(i, [ab]), b = penalite(i, [(ab + 180) % 360]); p = a && b ? (a.p <= b.p ? { ...a, s: 'A → B' } : { ...b, s: 'B → A' }) : null; }
    else { p = null; for (let k = 0; k < 8; k++) { const q = penalite(i, [k * 45, (k * 45 + 180) % 360]); if (q && (!p || q.p < p.p)) p = { ...q, s: 'aller vers ' + DIRS[k] }; } }
    if (p) cands.push({ i, ...p });
  }
  cands.sort((a, b) => a.p - b.p);
  $('creneaux').innerHTML = cands.length ? cands.slice(0, 3).map(c => `<button class="cren" data-h="${o.time[c.i].slice(11, 16)}">
      <b>${o.time[c.i].slice(11, 16)}</b><span>${esc(c.s)}</span><span class="tag ${niveau(c.max)}">${NIV_TXT[niveau(c.max)]}</span></button>`).join('')
    : '<p class="aide">Pas assez de prévisions pour ce jour.</p>';
  // Tableau heure par heure (toute la journée utile, créneau surligné)
  const rows = [];
  for (let i = 6; i < Math.min(o.time.length, 22); i++) {
    const k = i - i0, inW = k >= 0 && k < n;
    const r = inW ? heures[k] : heureInfo(i, null);
    rows.push(`<tr class="${inW ? 'in' : ''}"><td>${r.t}</td><td>${fleche(r.dir)} ${fmt(r.v)} <small>(${fmt(r.raf)})</small></td>
      <td>${r.vag == null ? '–' : fmt(r.vag, 1) + ' m'}</td><td>${r.cv == null ? '–' : fleche(r.cd == null ? null : r.cd + 180) + ' ' + fmt(r.cv, 1)}</td>
      <td>${r.sol.alt > 0 ? card(r.sol.az) + ' ' + fmt(r.sol.alt) + '°' : 'nuit'}</td>
      <td><span class="tag ${niveau(r.ratio)}">${inW ? (r.ventRel === 'dos' ? 'vent dos' : r.ventRel === 'face' ? 'vent face' : 'travers') : NIV_TXT[niveau(r.ratio)]}</span></td></tr>`);
  }
  $('tab').innerHTML = `<thead><tr><th>Heure</th><th>Vent (rafales) nd</th><th>Vagues</th><th>Courant km/h</th><th>Soleil</th><th>État</th></tr></thead><tbody>${rows.join('')}</tbody>`;
  // Marée (indicative)
  const niv2 = DATA.mer?.sea_level_height_msl;
  if (niv2 && niv2.some(x => x != null)) {
    const ext = [];
    for (let i = 1; i < niv2.length - 1; i++) {
      if (niv2[i] == null || niv2[i - 1] == null || niv2[i + 1] == null) continue;
      if (niv2[i] >= niv2[i - 1] && niv2[i] > niv2[i + 1]) ext.push(`pleine mer vers ${o.time[i].slice(11, 16)}`);
      if (niv2[i] <= niv2[i - 1] && niv2[i] < niv2[i + 1]) ext.push(`basse mer vers ${o.time[i].slice(11, 16)}`);
    }
    const vals = niv2.filter(x => x != null), mar = Math.max(...vals) - Math.min(...vals);
    $('maree').textContent = `Marée (modèle, indicatif à ±1 h) : ${ext.join(', ') || 'pas d\'extrême ce jour'} · marnage ≈ ${fmt(mar, 1)} m. Confirme les horaires avec le SHOM pour le port le plus proche.`;
  } else $('maree').textContent = S.eau === 'mer' ? 'Marée : pas de donnée pour ce point.' : '';
  const srcs = [...new Set(heures.map(h => h.src).filter(Boolean))].map(m => NOMS[m]);
  $('sources').textContent = `Vent : ${srcs.join(', ') || '–'} (Météo-France, via Open-Meteo). Mer et courants : Open-Meteo Marine.`;
  // Liens externes
  const [la, lo] = S.A;
  $('liens').innerHTML = [
    ['Windguru', 'https://www.windguru.cz/'],
    ['Ifremer (état de mer)', 'https://marc.ifremer.fr/'],
    ['Windy à cet endroit', `https://www.windy.com/?${la},${lo},11`],
    ['Marées SHOM', 'https://maree.shom.fr/'],
    ['Météo marine Météo-France', 'https://meteofrance.com/meteo-marine']
  ].map(([t, u]) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`).join('');
}
$('creneaux').addEventListener('click', e => { const b = e.target.closest('.cren'); if (b) { $('heure').value = b.dataset.h; analyse(); $('verdict').scrollIntoView({ behavior: 'smooth' }); } });

// ---------- Rose : vent, courant, soleil, cap ----------
function rose(heures, caps) {
  const R = 95, pt = (a, r) => [Math.sin(a * RAD) * r, -Math.cos(a * RAD) * r];
  let s = `<circle r="${R}" fill="var(--sea)" stroke="var(--line)"/><circle r="${R * 0.55}" fill="none" stroke="var(--line)" stroke-dasharray="3 4"/>`;
  DIRS.forEach((d, k) => { const [x, y] = pt(k * 45, R + 16); s += `<text x="${x}" y="${y + 5}" text-anchor="middle" font-size="${k % 2 ? 11 : 14}" font-weight="700" fill="var(--mute)">${d}</text>`; });
  // Soleil : un point par heure
  heures.forEach(h => { if (h.sol.alt > 0) { const [x, y] = pt(h.sol.az, R * (1 - h.sol.alt / 120)); s += `<circle cx="${x}" cy="${y}" r="6" fill="var(--sol)"/>`; } });
  const arrow = (a, col, w, from) => { // from=true : la flèche vient de l'extérieur vers le centre
    const [x1, y1] = pt(a, from ? R - 4 : 8), [x2, y2] = pt(a, from ? 14 : R - 10);
    const [hx, hy] = [x2 - x1, y2 - y1], L2 = Math.hypot(hx, hy), ux = hx / L2, uy = hy / L2;
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${w}" stroke-linecap="round"/>
      <path d="M${x2 + ux * 6} ${y2 + uy * 6} L${x2 - uy * 7 - ux * 6} ${y2 + ux * 7 - uy * 6} L${x2 + uy * 7 - ux * 6} ${y2 - ux * 7 - uy * 6}Z" fill="${col}"/>`;
  };
  caps.forEach((c, k) => s += arrow(c, 'var(--route)', k ? 3 : 5, false));
  const h0 = heures.find(h => h.dir != null); if (h0) s += arrow(h0.dir, 'var(--vent)', 4, true);
  const hc = heures.find(h => h.cv != null && h.cv >= 0.3); if (hc) s += arrow(hc.cd, 'var(--cour)', 3, false);
  $('rose').innerHTML = s;
}

// ---------- Démarrage ----------
$('dist').value = S.dist ?? '';
showLim(); majMode();
}
