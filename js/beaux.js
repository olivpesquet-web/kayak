// Coins réputés pour leur beauté en kayak de mer (liste rédigée pour l'appli, non exhaustive).
// Chaque coin : nom, centre [lat, lon], rayon en km. Un itinéraire qui y passe reçoit un petit bonus de beauté.
export const COINS = [
  // Bretagne
  ['Golfe du Morbihan', [47.585, -2.84], 10], ['Ria d\'Étel', [47.67, -3.2], 5], ['Rivière d\'Auray', [47.63, -2.97], 4],
  ['Archipel des Glénan', [47.72, -4.0], 5], ['Aven et Bélon', [47.81, -3.73], 5], ['Rivière de l\'Odet', [47.93, -4.11], 7],
  ['Presqu\'île de Crozon', [48.25, -4.55], 9], ['Abers (Wrac\'h et Benoît)', [48.59, -4.58], 6], ['Baie de Morlaix', [48.67, -3.89], 7],
  ['Côte de granit rose', [48.83, -3.47], 6], ['Sept-Îles', [48.88, -3.49], 4], ['Archipel de Bréhat', [48.85, -3.0], 5],
  ['Côte d\'Émeraude (Saint-Briac, Dinard)', [48.63, -2.12], 6], ['Cap Fréhel et Fort-la-Latte', [48.67, -2.3], 5],
  ['Côte sauvage de Quiberon', [47.5, -3.14], 5], ['Pointe du Raz et baie des Trépassés', [48.04, -4.72], 4],
  // Normandie
  ['Îles Chausey', [48.87, -1.82], 4], ['Falaises d\'Étretat', [49.71, 0.2], 5], ['Nez de Jobourg (Cotentin)', [49.68, -1.93], 5],
  ['Barfleur et Saint-Vaast-la-Hougue', [49.62, -1.27], 6],
  // Méditerranée
  ['Calanques de Marseille et Cassis', [43.21, 5.47], 9], ['Presqu\'île de Giens', [43.04, 6.12], 4], ['Porquerolles', [43.0, 6.2], 4],
  ['Port-Cros', [43.01, 6.39], 3], ['Îles des Embiez', [43.08, 5.78], 3], ['Cap Lardier et Cap Taillat', [43.17, 6.6], 5],
  ['Massif de l\'Estérel', [43.47, 6.92], 8], ['Cap Ferrat et Villefranche', [43.69, 7.32], 4], ['Côte Vermeille (Collioure)', [42.5, 3.13], 8],
  ['Réserve de Scandola', [42.37, 8.55], 6], ['Calanches de Piana', [42.24, 8.63], 5], ['Bouches de Bonifacio et Lavezzi', [41.36, 9.22], 7],
  ['Cap Corse', [42.95, 9.4], 10], ['Golfe de Porto-Vecchio', [41.6, 9.32], 7]
].map(([nom, p, r]) => ({ nom, p, r }));
