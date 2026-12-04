// Fichier GPX : un « parcours » lisible par Garmin Connect et la Fenix 5
import { esc } from './util.js?v=16';

export function versGPX(nom, pts, pauses = []) {
  const n = esc(nom);
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Sortie kayak" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${n}</name></metadata>
${pauses.map(w => `  <wpt lat="${w.p[0].toFixed(6)}" lon="${w.p[1].toFixed(6)}"><name>${esc(w.nom)}</name><sym>Swimming Area</sym></wpt>`).join('\n')}
  <trk><name>${n}</name><type>kayaking</type><trkseg>
${pts.map(p => `    <trkpt lat="${p[0].toFixed(6)}" lon="${p[1].toFixed(6)}"></trkpt>`).join('\n')}
  </trkseg></trk>
</gpx>
`;
}

// Envoi : menu de partage du téléphone si possible (vers Garmin Connect, mail, fichiers…), sinon téléchargement
export async function envoyer(nom, gpx) {
  const fichier = nom.replace(/[^\w\- àâçéèêëîïôûùüÿ]/gi, '').trim().replace(/\s+/g, '_') + '.gpx';
  const blob = new Blob([gpx], { type: 'application/gpx+xml' });
  try {
    const f = new File([blob], fichier, { type: 'application/gpx+xml' });
    if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: nom }); return 'partage'; }
  } catch (e) { if (e.name === 'AbortError') return 'annule'; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = fichier;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return 'telechargement';
}
