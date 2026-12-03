// Ancienne version gardée en mémoire par le téléphone : on charge la version actuelle.
location.replace(location.pathname.replace(/index\.html$/, '') + '?v=' + Date.now());
