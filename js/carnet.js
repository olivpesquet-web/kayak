// Carnet de la journée : courbe de marée, liste à emporter, agenda, partage et guidage jusqu'à la mise à l'eau.
import { fmt, pad, esc } from './util.js?v=19';

const hm = h => { const m = Math.round(h * 60); return `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`; };

// ---------- Marée ----------
// Pleines et basses mers, à la minute près (parabole passant par les trois heures autour de l'extrême)
export function extremesFins(niv) {
  const out = [];
  if (!niv) return out;
  for (let i = 1; i < niv.length - 1; i++) {
    const a = niv[i - 1], b = niv[i], c = niv[i + 1];
    if (a == null || b == null || c == null) continue;
    const haut = b >= a && b > c, bas = b <= a && b < c;
    if (!haut && !bas) continue;
    const den = a - 2 * b + c, dx = den ? 0.5 * (a - c) / den : 0;
    out.push({ t: i + Math.max(-0.5, Math.min(0.5, dx)), v: b - 0.25 * (a - c) * dx, type: haut ? 'PM' : 'BM' });
  }
  return out;
}
// Courbe de marée du jour (5 h – 22 h), avec la fenêtre de la sortie et l'heure du curseur
export function courbeMaree(el) {
  let D = null;
  const dessine = () => {
    if (!D || !D.niv || D.niv.every(v => v == null)) { el.innerHTML = '<p class="aide">Pas de données de marée ici.</p>'; return; }
    const W = Math.max(280, el.clientWidth), H = 196, ml = 34, mr = 12, mt = 42, mb = 24, h0 = 5, h1 = 22;
    const pts = []; for (let h = h0; h <= h1; h++) if (D.niv[h] != null) pts.push([h, D.niv[h]]);
    if (pts.length < 3) { el.innerHTML = ''; return; }
    const vs = pts.map(p => p[1]), vmin = Math.min(...vs), vmax = Math.max(...vs), amp = Math.max(0.3, vmax - vmin);
    const x = h => ml + (h - h0) / (h1 - h0) * (W - ml - mr), y = v => mt + (vmax + amp * 0.06 - v) / (amp * 1.36) * (H - mt - mb);
    // courbe lisse (Catmull-Rom) à travers les points horaires
    let d = `M${x(pts[0][0])},${y(pts[0][1])}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
      const c1 = [x(p1[0]) + (x(p2[0]) - x(p0[0])) / 6, y(p1[1]) + (y(p2[1]) - y(p0[1])) / 6];
      const c2 = [x(p2[0]) - (x(p3[0]) - x(p1[0])) / 6, y(p2[1]) - (y(p3[1]) - y(p1[1])) / 6];
      d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${x(p2[0])},${y(p2[1])}`;
    }
    const aire = `${d} L${x(pts[pts.length - 1][0])},${H - mb} L${x(pts[0][0])},${H - mb}Z`;
    const ex = extremesFins(D.niv).filter(e => e.t >= h0 && e.t <= h1);
    const val = h => { const i = Math.floor(h), f = h - i; const a = D.niv[i], b = D.niv[Math.min(23, i + 1)]; return a == null ? b : b == null ? a : a + (b - a) * f; };
    const fen = D.fen && D.fen[1] > D.fen[0] ? `<rect x="${x(Math.max(h0, D.fen[0]))}" y="22" width="${Math.max(2, x(Math.min(h1, D.fen[1])) - x(Math.max(h0, D.fen[0])))}" height="${H - mb - 22}" rx="6" class="mfen"/>
      <text x="${Math.min(W - mr - 26, Math.max(ml + 26, (x(Math.max(h0, D.fen[0])) + x(Math.min(h1, D.fen[1]))) / 2))}" y="15" text-anchor="middle" class="mfenT">sur l'eau</text>` : '';
    const cur = D.h != null && D.h >= h0 && D.h <= h1 && val(D.h) != null
      ? `<line x1="${x(D.h)}" x2="${x(D.h)}" y1="22" y2="${H - mb}" class="mcur"/><circle cx="${x(D.h)}" cy="${y(val(D.h))}" r="4.5" class="mcurP"/>
         <text x="${Math.min(W - mr - 30, Math.max(ml + 30, x(D.h)))}" y="${H - mb - 8}" text-anchor="middle" class="mval">${fmt(val(D.h), 1)} m</text>` : '';
    const ticks = []; for (let h = 6; h <= 21; h += 3) ticks.push(`<text x="${x(h)}" y="${H - 6}" text-anchor="middle">${h}h</text><line x1="${x(h)}" x2="${x(h)}" y1="${H - mb}" y2="${H - mb + 4}" class="mtick"/>`);
    el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Marée du jour">
      <defs><linearGradient id="gMar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" class="mg1"/><stop offset="1" class="mg2"/></linearGradient></defs>
      ${fen}
      <path d="${aire}" fill="url(#gMar)"/><path d="${d}" class="mcourbe"/>
      <line x1="${ml}" x2="${W - mr}" y1="${H - mb}" y2="${H - mb}" class="maxe"/>
      <text x="${ml - 6}" y="${y(vmax) + 4}" text-anchor="end">${fmt(vmax, 1)}</text><text x="${ml - 6}" y="${y(vmin) + 4}" text-anchor="end">${fmt(vmin, 1)}</text>
      ${ticks.join('')}
      ${ex.map(e => `<circle cx="${x(e.t)}" cy="${y(e.v)}" r="3.5" class="mext"/><text x="${Math.min(W - mr - 24, Math.max(ml + 24, x(e.t)))}" y="${e.type === 'PM' ? y(e.v) - 9 : y(e.v) + 17}" text-anchor="middle" class="mextT">${e.type} ${hm(e.t)}</text>`).join('')}
      ${cur}
    </svg>`;
  };
  const ro = new ResizeObserver(() => dessine()); ro.observe(el);
  return { maj(donnees) { D = { ...D, ...donnees }; dessine(); } };
}

// ---------- Liste à emporter, selon la sortie et la météo ----------
// c : { profil, ab, eauT, airMin, vMax, pluie, soleil, dureeH, pauseMin, nuitProche, gpx }
export function listeSac(c) {
  const L = [];
  const a = (id, txt, pourquoi = '') => L.push({ id, txt, pourquoi });
  a('gilets', 'Gilets (aides à la flottabilité), un par personne, bien ajustés');
  a('pagaies', c.profil === 'famille' ? 'Pagaies, et une de secours' : 'Pagaie');
  a('pompe', 'Pompe, valves et kit de réparation');
  a('leash', 'Leash pour chaque paddle');
  a('tel', 'Téléphone chargé dans une pochette étanche');
  a('eau', 'Eau (au moins 1 L par personne) et en-cas');
  a('rechange', 'Vêtements secs de rechange dans un sac étanche');
  a('sifflet', 'Sifflet accroché à chaque gilet');
  if (c.eauT != null && c.eauT < 15) a('neo', 'Combinaison ou shorty néoprène', `eau à ${fmt(c.eauT)} °C : un dessalage refroidit très vite`);
  else if (c.eauT != null && c.eauT < 18) a('lycra', 'Haut néoprène ou lycra', `eau à ${fmt(c.eauT)} °C`);
  if (c.airMin != null && c.airMin < 10) a('bonnet', 'Bonnet et gants', `${fmt(c.airMin)} °C au plus frais`);
  if (c.vMax >= 10) a('coupevent', 'Coupe-vent', `vent jusqu'à ${fmt(c.vMax)} nœuds`);
  if (c.pluie) a('pluie', 'Veste de pluie', 'averses possibles');
  if (c.soleil) a('soleil', 'Crème solaire, lunettes et casquette', 'grand soleil sur l\'eau');
  if (c.dureeH >= 3 || c.pauseMin >= 30) a('piquenique', 'Pique-nique', c.pauseMin >= 30 ? `pause de ${c.pauseMin} min prévue` : 'sortie de plus de 3 h');
  if (c.nuitProche) a('frontale', 'Lampe frontale', 'retour proche du coucher du soleil');
  if (c.profil === 'famille') a('secours', 'Trousse de premiers secours');
  if (c.ab) a('cles', 'Clés des deux voitures', 'garde sur toi celles de la voiture laissée à l\'arrivée');
  if (c.gpx) a('montre', 'Parcours chargé sur la montre (GPX)');
  return L;
}

// ---------- Agenda (.ics), partage et fichiers ----------
const icsTexte = s => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
const icsDate = (jour, h) => { const m = Math.round(h * 60); return `${jour.replace(/-/g, '')}T${pad(Math.floor(m / 60))}${pad(m % 60)}00`; };
export function ics({ jour, debut, fin, titre, lieu, p, description }) {
  const now = new Date(), stamp = `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}T${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}00Z`;
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Sortie kayak//FR', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT',
    `UID:kayak-${jour}-${Math.round(debut * 60)}-${Math.random().toString(36).slice(2, 8)}@sortie-kayak`, `DTSTAMP:${stamp}`,
    `DTSTART:${icsDate(jour, debut)}`, `DTEND:${icsDate(jour, fin)}`, `SUMMARY:${icsTexte(titre)}`,
    `LOCATION:${icsTexte(lieu)}`, p ? `GEO:${p[0].toFixed(5)};${p[1].toFixed(5)}` : '', `DESCRIPTION:${icsTexte(description)}`,
    'BEGIN:VALARM', 'TRIGGER:-PT60M', 'ACTION:DISPLAY', 'DESCRIPTION:Sortie kayak : vérifie la météo avant de partir', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].filter(Boolean).join('\r\n');
}
export async function partageFichier(nom, texte, type) {
  try {
    const f = new File([texte], nom, { type });
    if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f], title: nom }); return 'partage'; }
  } catch (e) { if (e.name === 'AbortError') return 'annule'; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([texte], { type })); a.download = nom;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  return 'telechargement';
}
export async function partageTexte(titre, texte) {
  try { if (navigator.share) { await navigator.share({ title: titre, text: texte }); return 'partage'; } } catch (e) { if (e.name === 'AbortError') return 'annule'; }
  try { await navigator.clipboard.writeText(texte); return 'copie'; } catch { return 'echec'; }
}
// Liens de guidage en voiture jusqu'à un point
export const liensGuidage = p => ({
  google: `https://www.google.com/maps/dir/?api=1&destination=${p[0].toFixed(5)},${p[1].toFixed(5)}&travelmode=driving`,
  waze: `https://waze.com/ul?ll=${p[0].toFixed(5)},${p[1].toFixed(5)}&navigate=yes`,
  carte: `https://www.google.com/maps/search/?api=1&query=${p[0].toFixed(5)},${p[1].toFixed(5)}`
});
export { hm, esc };
