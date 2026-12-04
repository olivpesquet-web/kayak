// Outils communs : géographie, soleil, formats, mémoire du téléphone
export const RAD = Math.PI / 180;
const D8 = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];
const D8L = ['le nord', 'le nord-est', "l'est", 'le sud-est', 'le sud', 'le sud-ouest', "l'ouest", 'le nord-ouest'];
const D8DE = ['du nord', 'du nord-est', "de l'est", 'du sud-est', 'du sud', 'du sud-ouest', "de l'ouest", 'du nord-ouest'];
const i8 = a => Math.round((((a % 360) + 360) % 360) / 45) % 8;
export const card = a => D8[i8(a)];
export const cardL = a => D8L[i8(a)];
export const cardDe = a => D8DE[i8(a)];
export const diff = (a, b) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

export function distKm(p, q) {
  const dLat = (q[0] - p[0]) * RAD, dLon = (q[1] - p[1]) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(p[0] * RAD) * Math.cos(q[0] * RAD) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
export function cap(p, q) {
  const y = Math.sin((q[1] - p[1]) * RAD) * Math.cos(q[0] * RAD);
  const x = Math.cos(p[0] * RAD) * Math.sin(q[0] * RAD) - Math.sin(p[0] * RAD) * Math.cos(q[0] * RAD) * Math.cos((q[1] - p[1]) * RAD);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}
export const longueurKm = pts => pts.reduce((s, p, i) => i ? s + distKm(pts[i - 1], p) : 0, 0);
// Point situé à d mètres dans la direction a (degrés)
export function decale(p, a, d) {
  return [p[0] + Math.cos(a * RAD) * d / 110540, p[1] + Math.sin(a * RAD) * d / (111320 * Math.cos(p[0] * RAD))];
}
// Projection locale en mètres autour d'un centre
export function projection(c) {
  const kx = 111320 * Math.cos(c[0] * RAD), ky = 110540;
  return { xy: p => [(p[1] - c[1]) * kx, (p[0] - c[0]) * ky], ll: (x, y) => [c[0] + y / ky, c[1] + x / kx] };
}
// Position du soleil : azimut depuis le nord et hauteur, en degrés
export function soleil(ms, lat, lon) {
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
// Simplification d'un tracé (Douglas-Peucker), tolérance en mètres
export function simplifie(pts, tol) {
  if (pts.length < 3) return pts.slice();
  // Tracé qui revient à son départ : on le coupe au point le plus éloigné et on simplifie chaque moitié
  if (distKm(pts[0], pts[pts.length - 1]) * 1000 < tol) {
    let k = 1; pts.forEach((p, i) => { if (distKm(pts[0], p) > distKm(pts[0], pts[k])) k = i; });
    if (k > 0 && k < pts.length - 1) return [...simplifie(pts.slice(0, k + 1), tol).slice(0, -1), ...simplifie(pts.slice(k), tol)];
  }
  const P = projection(pts[0]), xy = pts.map(P.xy), keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const pile = [[0, pts.length - 1]];
  while (pile.length) {
    const [a, b] = pile.pop(); let m = -1, dm = tol;
    const [ax, ay] = xy[a], [bx, by] = xy[b], L = Math.hypot(bx - ax, by - ay) || 1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - xy[i][1]) - (ax - xy[i][0]) * (by - ay)) / L;
      if (d > dm) { dm = d; m = i; }
    }
    if (m > 0) { keep[m] = 1; pile.push([a, m], [m, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

export const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fmt = (x, d = 0) => x == null || isNaN(x) ? '–' : Number(x).toFixed(d).replace('.', ',');
export const hhmm = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)} h ${pad(m % 60)}`; };
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const load = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? d; } catch { return d; } };
export const save = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* mémoire indisponible */ } };
