// Passages à fort courant (goulets, ponts, raz) que le modèle météo ne voit pas.
// Le courant y est estimé à partir de la marée du jour :
//   - il suit la vitesse de montée ou de descente de la mer (nul à l'étale, maximal à mi-marée) ;
//   - il vaut la vitesse maximale indiquée quand la mer monte aussi vite qu'en grande marée (vives-eaux) ;
//   - il porte dans le sens du flot quand la mer monte, dans le sens inverse quand elle descend.
// C'est une approximation : dans certains goulets, l'étale est décalée par rapport à la pleine ou basse mer.
import { projection, cardL } from './util.js?v=18';

export const COURANT = { passages: [], niv: null, vives: null };
const RAYON = 0.35; // km autour du passage

function distSegKm(p, a, b) {
  const P = projection(p), [ax, ay] = P.xy(a), [bx, by] = P.xy(b);
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2));
  return Math.hypot(ax + t * dx, ay + t * dy) / 1000;
}
// Le passage traversé par un morceau de tracé, s'il y en a un
export function passageSur(a, b) {
  return COURANT.passages.find(ps => distSegKm(ps.p, a, b) < RAYON) || null;
}
// Courant au passage à l'heure h (heures décimales) : vitesse en km/h et direction vers laquelle il porte
export function courantPassage(ps, h) {
  const niv = COURANT.niv, R = COURANT.vives;
  if (!niv || !R) return null;
  const i = Math.max(0, Math.min(niv.length - 2, Math.floor(h)));
  if (niv[i] == null || niv[i + 1] == null) return null;
  const montee = niv[i + 1] - niv[i];                       // mètres par heure
  const ref = Math.PI * R / 12.42;                          // montée la plus rapide en vives-eaux
  const ratio = Math.max(-1, Math.min(1, montee / ref));
  return { cv: Math.abs(ratio) * ps.vmax * 1.852, cd: ratio >= 0 ? ps.flot : (ps.flot + 180) % 360, flot: ratio >= 0 };
}
export const decritPassage = ps => `${ps.auto ? 'environ ' : ''}${String(ps.vmax).replace('.', ',')} nd max par grande marée${ps.auto ? ' (estimé)' : ''} · le flot porte vers ${cardL(ps.flot)}`;
