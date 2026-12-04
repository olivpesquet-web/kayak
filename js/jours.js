// « Quel jour sortir ? » : les 7 prochains jours d'un coup d'œil, avec le meilleur créneau de chaque jour
// pour tes limites (vent, rafales, vagues), la pluie et l'orage. Un seul point : la mer la plus proche du lieu.
import { fmt, pad, ymd, soleil, cardDe } from './util.js?v=19';

const cache = new Map();
async function getJSON(url) {
  if (!cache.has(url)) cache.set(url, (async () => {
    const r = await fetch(url), j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.reason || `erreur ${r.status}`);
    return j;
  })().catch(e => { cache.delete(url); throw e; }));
  return cache.get(url);
}
const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
const NIV = { ok: 'Favorable', warn: 'À surveiller', bad: 'Déconseillé' };
const niveau = x => x > 1 ? 'bad' : x > 0.8 ? 'warn' : 'ok';

export function jours(el, onChoix) {
  let donnees = null, cle = '', derniers = null;
  async function charge(p) {
    const base = `latitude=${p[0].toFixed(3)}&longitude=${p[1].toFixed(3)}&timezone=auto&forecast_days=7&cell_selection=sea`;
    const met = await getJSON(`https://api.open-meteo.com/v1/forecast?${base}&hourly=wind_speed_10m,wind_gusts_10m,wind_direction_10m,precipitation,weather_code,temperature_2m,cloud_cover&wind_speed_unit=kn`);
    let mar = null; try { mar = await getJSON(`https://marine-api.open-meteo.com/v1/marine?${base}&hourly=wave_height`); } catch { mar = null; }
    return { met, mar, p };
  }
  // Meilleur créneau d'un jour : fenêtre de « dur » heures en plein jour où le pire moment est le moins mauvais
  function analyseJour(d, lim, dur) {
    const h = d.met.hourly, off = d.met.utc_offset_seconds || 0, out = [];
    const t0 = Date.parse(h.time[0] + ':00Z') - off * 1000;
    const maintenant = Date.now();
    for (let j = 0; j < 7; j++) {
      const i0 = j * 24; if (!h.time[i0]) break;
      const date = h.time[i0].slice(0, 10), n = Math.max(1, Math.ceil(dur));
      const jourH = []; for (let k = 0; k < 24; k++) {
        const ms = t0 + (i0 + k) * 36e5;
        jourH.push(soleil(ms + 18e5, d.p[0], d.p[1]).alt > 1 && ms + 36e5 > maintenant);
      }
      let best = null;
      for (let s = 0; s + n <= 24; s++) {
        let ok = true; for (let k = s; k < s + n; k++) if (!jourH[k]) { ok = false; break; }
        if (!ok) continue;
        let pire = 0, pluie = 0, orage = false, vmax = 0, rmax = 0, vg = null, tmin = 99, nu = 0;
        for (let k = s; k < s + n; k++) {
          const i = i0 + k, v = h.wind_speed_10m[i] ?? 0, r = h.wind_gusts_10m[i] ?? v, w = d.mar?.hourly?.wave_height?.[i];
          pire = Math.max(pire, v / lim.vent, r / lim.raf, w != null ? w / lim.vag : 0);
          vmax = Math.max(vmax, v); rmax = Math.max(rmax, r); if (w != null) vg = Math.max(vg ?? 0, w);
          pluie += h.precipitation[i] ?? 0; if ((h.weather_code[i] ?? 0) >= 95) orage = true;
          tmin = Math.min(tmin, h.temperature_2m[i] ?? 99); nu += (h.cloud_cover[i] ?? 0) / n;
        }
        const score = pire + (pluie > 1 ? 0.15 : pluie > 0.3 ? 0.07 : 0) + (orage ? 1 : 0) + (tmin < 5 ? 0.1 : 0);
        if (!best || score < best.score - 1e-6) best = { s, score, vmax, rmax, vg, pluie, orage, tmin, nu, dir: h.wind_direction_10m[i0 + s + Math.floor(n / 2)] };
      }
      out.push({ date, j: new Date(date + 'T12:00:00'), best, n });
    }
    return out;
  }
  function rendu(liste, choisi) {
    const meilleurs = liste.filter(x => x.best).sort((a, b) => a.best.score - b.best.score);
    const top = meilleurs[0] && meilleurs[0].best.score <= 1 ? meilleurs[0].date : null;
    el.innerHTML = `<div class="jours" role="group" aria-label="Choisir le jour">${liste.map(x => {
      const b = x.best, n = b ? niveau(b.score) : 'nuit';
      const fl = b && b.dir != null ? `<svg class="jfl" viewBox="-6 -6 12 12" style="transform:rotate(${b.dir + 180}deg)" aria-hidden="true"><path d="M0 -5 L3.5 3 L0 1.2 L-3.5 3Z"/></svg>` : '';
      return `<button type="button" class="jour ${n}" data-d="${x.date}" aria-pressed="${x.date === choisi}" title="${b ? `${NIV[n]} · vent ${fmt(b.vmax)} nd ${cardDe(b.dir)}, rafales ${fmt(b.rmax)}` : 'Pas de créneau de jour restant'}">
        <span class="jnom">${JOURS[x.j.getDay()]} ${x.j.getDate()}</span>
        <span class="jbarre"></span>
        ${b ? `<span class="jvent">${fl}<b>${fmt(b.vmax)}</b><small>nd</small></span>
        <span class="jvag">${b.vg != null ? `${fmt(b.vg, 1)} m` : '–'}</span>
        <span class="jcre">${pad(b.s)}h–${pad(b.s + x.n)}h</span>
        ${b.orage ? '<span class="jmeteo">orage</span>' : b.pluie > 0.3 ? '<span class="jmeteo">pluie</span>' : ''}
        ${x.date === top ? '<span class="jtop">le meilleur</span>' : ''}` : '<span class="jcre">trop tard</span>'}
      </button>`;
    }).join('')}</div>`;
    montre();
  }
  // Fait défiler la bande jusqu'au jour choisi (sans faire bouger la page)
  function montre() {
    const box = el.querySelector('.jours'), b = box?.querySelector('[aria-pressed="true"]'); if (!b) return;
    const r = b.getBoundingClientRect(), rb = box.getBoundingClientRect();
    if (r.left < rb.left || r.right > rb.right) box.scrollLeft += r.left - rb.left - (rb.width - r.width) / 2;
  }
  el.addEventListener('click', e => { const b = e.target.closest('.jour'); if (b) onChoix(b.dataset.d); });
  return {
    // p : lieu (mer la plus proche), lim : limites du profil, dur : durée prévue (h), choisi : jour sélectionné
    async maj(p, lim, dur, choisi) {
      if (!p) { el.hidden = true; return; }
      el.hidden = false;
      const c = `${p[0].toFixed(2)},${p[1].toFixed(2)},${ymd(new Date())}`;
      try {
        if (c !== cle || !donnees) {
          el.innerHTML = '<p class="aide"><span class="spin petit"></span> Les 7 prochains jours…</p>';
          donnees = await charge(p); cle = c;
        }
        derniers = analyseJour(donnees, lim, dur);
        rendu(derniers, choisi);
      } catch (e) { el.innerHTML = `<p class="aide">Prévisions à 7 jours indisponibles (${e.message}).</p>`; }
    },
    choisi(d) { el.querySelectorAll('.jour').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.d === d))); montre(); }
  };
}
