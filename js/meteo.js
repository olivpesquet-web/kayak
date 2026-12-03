// Prévisions : vent Météo-France (AROME en priorité) et mer, via Open-Meteo
export const MODELES = ['meteofrance_arome_france_hd', 'meteofrance_arome_france', 'meteofrance_seamless'];
export const NOMS = { meteofrance_arome_france_hd: 'AROME HD 1,3 km', meteofrance_arome_france: 'AROME 2,5 km', meteofrance_seamless: 'ARPEGE (Météo-France)' };
const VARS = ['wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m', 'temperature_2m', 'precipitation', 'cloud_cover'];
const MER = ['wave_height', 'wave_direction', 'wave_period', 'sea_level_height_msl', 'ocean_current_velocity', 'ocean_current_direction', 'sea_surface_temperature'];

async function getJSON(url) {
  const r = await fetch(url);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.reason || `erreur ${r.status}`);
  return j;
}
const coords = pts => `latitude=${pts.map(p => p[0].toFixed(4)).join(',')}&longitude=${pts.map(p => p[1].toFixed(4)).join(',')}`;
const cache = new Map();

// Vent pour plusieurs points, un jour donné. Renvoie une série par point.
export async function vent(pts, jour) {
  const url = `https://api.open-meteo.com/v1/forecast?${coords(pts)}&timezone=auto&start_date=${jour}&end_date=${jour}` +
    `&hourly=${VARS.join(',')}&models=${MODELES.join(',')}&wind_speed_unit=kn`;
  if (!cache.has(url)) cache.set(url, getJSON(url).catch(e => { cache.delete(url); throw e; }));
  const rep = await cache.get(url);
  return (Array.isArray(rep) ? rep : [rep]).map(r => {
    const h = r.hourly, n = h.time.length;
    const s = { time: h.time, off: r.utc_offset_seconds, v: [], dir: [], raf: [], temp: [], pluie: [], nuage: [], src: [] };
    const cle = { wind_speed_10m: 'v', wind_direction_10m: 'dir', wind_gusts_10m: 'raf', temperature_2m: 'temp', precipitation: 'pluie', cloud_cover: 'nuage' };
    for (let i = 0; i < n; i++) {
      let src = null;
      for (const v of VARS) {
        let val = null;
        for (const m of MODELES) {
          const a = h[`${v}_${m}`] ?? (MODELES.length === 1 ? h[v] : undefined);
          if (a && a[i] != null) { val = a[i]; if (v === 'wind_speed_10m') src = m; break; }
        }
        s[cle[v]].push(val);
      }
      s.src.push(src);
    }
    s.t0 = Date.parse(h.time[0] + ':00Z') - r.utc_offset_seconds * 1000; // heure 0, en temps universel
    return s;
  });
}

// Mer (vagues, niveau, courants) pour plusieurs points. Renvoie null par point sans donnée.
export async function mer(pts, jour) {
  const url = `https://marine-api.open-meteo.com/v1/marine?${coords(pts)}&timezone=auto&start_date=${jour}&end_date=${jour}` +
    `&hourly=${MER.join(',')}&cell_selection=sea`;
  if (!cache.has(url)) cache.set(url, getJSON(url).catch(e => { cache.delete(url); throw e; }));
  const rep = await cache.get(url);
  return (Array.isArray(rep) ? rep : [rep]).map(r => {
    const h = r.hourly; if (!h || !h.wave_height || h.wave_height.every(x => x == null)) return null;
    return { vag: h.wave_height, vagDir: h.wave_direction, per: h.wave_period, niv: h.sea_level_height_msl,
      cv: h.ocean_current_velocity, cd: h.ocean_current_direction, eauT: h.sea_surface_temperature };
  });
}

// Pleines et basses mers repérées dans la série de niveau (indicatif)
export function extremes(s, niv) {
  const out = [];
  if (!niv) return out;
  for (let i = 1; i < niv.length - 1; i++) {
    const [a, b, c] = [niv[i - 1], niv[i], niv[i + 1]];
    if (a == null || b == null || c == null) continue;
    if (b >= a && b > c) out.push({ t: s.time[i].slice(11, 16), type: 'pleine mer' });
    if (b <= a && b < c) out.push({ t: s.time[i].slice(11, 16), type: 'basse mer' });
  }
  return out;
}

// Marnage de grande marée (vives-eaux) près d'un point : le plus grand écart du mois autour de la date
export async function marnageVives(p) {
  const url = `https://marine-api.open-meteo.com/v1/marine?latitude=${p[0].toFixed(3)}&longitude=${p[1].toFixed(3)}` +
    `&hourly=sea_level_height_msl&past_days=15&forecast_days=16&cell_selection=sea&timezone=auto`;
  if (!cache.has(url)) cache.set(url, getJSON(url).catch(e => { cache.delete(url); throw e; }));
  const h = (await cache.get(url)).hourly, jours = new Map();
  h.time.forEach((t, i) => { const v = h.sea_level_height_msl[i]; if (v == null) return; const d = t.slice(0, 10), j = jours.get(d) || [Infinity, -Infinity]; jours.set(d, [Math.min(j[0], v), Math.max(j[1], v)]); });
  let max = 0; for (const [a, b] of jours.values()) max = Math.max(max, b - a);
  return max > 0.2 ? max : null;
}
