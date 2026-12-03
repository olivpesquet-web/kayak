// Tracé modifiable à la main : on déplace les points, on en ajoute (petits ronds entre deux points),
// on en supprime (toucher un point), on annule.
/* global L */
export function editeur(map, auChangement, enDirect = () => {}) {
  let pts = [], actif = false, dessin = false;
  const histo = [], couche = L.layerGroup().addTo(map);
  const icone = cls => L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11], html: `<div class="${cls}"></div>` });
  const memo = () => { histo.push(pts.map(p => p.slice())); if (histo.length > 50) histo.shift(); };
  let finGlisse = 0;
  const fin = () => { dessine(); auChangement(pts); };
  const lache = () => { finGlisse = Date.now(); fin(); };

  function dessine() {
    couche.clearLayers();
    if (!actif || pts.length < 1) return;
    const ligne = L.polyline(pts, { color: '#13242e', weight: 2, dashArray: '4 6', interactive: false }).addTo(couche);
    pts.forEach((p, i) => {
      const m = L.marker(p, { icon: icone('pt'), draggable: true, autoPan: true, zIndexOffset: 1000 }).addTo(couche);
      m.on('dragstart', memo);
      m.on('drag', e => { const ll = e.target.getLatLng(); pts[i] = [ll.lat, ll.lng]; ligne.setLatLngs(pts); enDirect(pts); });
      m.on('dragend', lache);
      // Toucher un point : une bulle propose de le supprimer (jamais juste après l'avoir déplacé)
      m.on('click', () => {
        if (Date.now() - finGlisse < 600 || pts.length <= 2) return;
        const b = document.createElement('button'); b.className = 'btn2'; b.textContent = 'Supprimer ce point';
        const pop = L.popup({ closeButton: true, offset: [0, -8] }).setLatLng(p).setContent(b).openOn(map);
        b.addEventListener('click', () => { map.closePopup(pop); memo(); pts.splice(i, 1); fin(); });
      });
    });
    for (let i = 0; i < pts.length - 1; i++) {
      const mil = [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2];
      const m = L.marker(mil, { icon: icone('mi'), draggable: true, zIndexOffset: 900 }).addTo(couche);
      m.on('dragstart', () => { memo(); pts.splice(i + 1, 0, mil.slice()); });
      m.on('drag', e => { const ll = e.target.getLatLng(); pts[i + 1] = [ll.lat, ll.lng]; ligne.setLatLngs(pts); enDirect(pts); });
      m.on('dragend', lache);
    }
  }
  map.on('click', e => {
    if (!actif || !dessin) return;
    memo(); pts.push([e.latlng.lat, e.latlng.lng]); fin();
  });
  return {
    get pts() { return pts; },
    set(p) { pts = p.map(x => x.slice()); histo.length = 0; dessine(); },
    actif(a) { actif = a; dessine(); },
    dessin(d) { dessin = d; },
    get enDessin() { return actif && dessin; },
    annuler() { if (histo.length) { pts = histo.pop(); fin(); } },
    peutAnnuler: () => histo.length > 0,
    vider() { memo(); pts = []; fin(); }
  };
}
