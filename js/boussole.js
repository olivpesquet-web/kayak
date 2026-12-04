// Petite boussole météo, comme sur les cartes de prévision :
// - vent : flèche qui arrive du côté d'où il souffle, avec sa force et ses rafales (nœuds) ;
// - état de mer : flèche épaisse qui arrive du côté d'où viennent les vagues, avec leur hauteur ;
// - courant : flèche bleue qui traverse le centre vers où il porte, avec sa vitesse (nœuds).
import { fmt } from './util.js?v=17';

const RAD = Math.PI / 180;
const pt = (deg, r) => [Math.sin(deg * RAD) * r, -Math.cos(deg * RAD) * r];
// Flèche du bord (r1) vers l'intérieur (r2), dans la direction « depuis » deg
function fleche(deg, r1, r2, col, ep) {
  const [x1, y1] = pt(deg, r1), [x2, y2] = pt(deg, r2), a = (deg + 180) * RAD, t = 3 + ep;
  const pa = [x2 + Math.sin(a) * t, y2 - Math.cos(a) * t], g = [x2 + Math.sin(a + 2.5) * t, y2 - Math.cos(a + 2.5) * t], d = [x2 + Math.sin(a - 2.5) * t, y2 - Math.cos(a - 2.5) * t];
  return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#fff" stroke-width="${ep + 3}" stroke-linecap="round"/>
    <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${ep}" stroke-linecap="round"/>
    <path d="M${pa[0]} ${pa[1]} L${g[0]} ${g[1]} L${d[0]} ${d[1]}Z" fill="${col}" stroke="#fff" stroke-width="1"/>`;
}
const etiq = (deg, r, txt, col) => { const [x, y] = pt(deg, r); return `<text x="${x}" y="${y + 4}" text-anchor="middle" fill="${col}" stroke="#fff" stroke-width="3" paint-order="stroke" font-weight="800" font-size="12">${txt}</text>`; };

// m : { v, raf, dir, vag, vagDir, cv (km/h), cd } ; coul : fonctions de couleur pour le vent et les vagues
export function boussole(m, coulVent, coulVag) {
  const R = 17, parts = [`<circle r="${R}" fill="#ffffffcc" stroke="#13242e55" stroke-width="1.5"/>`,
    `<path d="M0 ${-R - 1} L-3 ${-R + 5} L3 ${-R + 5}Z" fill="#13242e"/>`, `<text y="${-R - 4}" text-anchor="middle" font-size="9" font-weight="800" fill="#13242e">N</text>`];
  // courant au centre (vers où il va)
  if (m.cv != null && m.cv >= 0.5 && m.cd != null) {
    const [xb, yb] = pt(m.cd + 180, 11), [xt, yt] = pt(m.cd, 14), g = pt(m.cd + 150, 6), d = pt(m.cd - 150, 6);
    parts.push(`<line x1="${xb}" y1="${yb}" x2="${xt}" y2="${yt}" stroke="#1b6fa8" stroke-width="3" stroke-linecap="round"/>`,
      `<path d="M${xt} ${yt} L${xt + g[0]} ${yt + g[1]} L${xt + d[0]} ${yt + d[1]}Z" fill="#1b6fa8"/>`);
  }
  // vagues (flèche épaisse) puis vent (flèche fine) : elles arrivent de l'extérieur vers le cercle
  if (m.vag != null && m.vagDir != null) parts.push(fleche(m.vagDir, R + 20, R + 2, coulVag(m.vag), 5), etiq(m.vagDir, m.dir != null && Math.abs(((m.dir - m.vagDir + 540) % 360) - 180) < 40 ? R + 47 : R + 30, m.vag < 0.15 ? 'plate' : `${fmt(m.vag, 1)} m`, coulVag(m.vag)));
  if (m.v != null && m.dir != null) {
    const rafales = m.raf != null && m.raf - m.v >= 4 ? ` (${fmt(m.raf)})` : '';
    parts.push(fleche(m.dir, R + 20, R + 2, coulVent(m.v, m.raf), 2.5), etiq(m.dir, R + 30, `${fmt(m.v)}${rafales}`, coulVent(m.v, m.raf)));
  }
  const courant = m.cv != null && m.cv >= 0.5 ? `<div class="bcour">${fmt(m.cv / 1.852, 1)} nd</div>` : '';
  return `<div class="bous"><svg width="140" height="140" viewBox="-70 -70 140 140" aria-hidden="true">${parts.join('')}</svg>${courant}</div>`;
}
