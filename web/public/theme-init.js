(function () {
  var dark = false;
  try {
    var pref = localStorage.getItem('nimbus-theme') || 'system';
    dark = pref === 'dark' || (pref !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  } catch (e) {
    dark = !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  }
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();

// Langue de l'interface (même logique que src/lib/i18n.tsx), pour un attribut lang juste dès le départ.
(function () {
  var lang = '';
  try {
    lang = localStorage.getItem('nimbus-lang') || '';
  } catch (e) {}
  if (lang !== 'fr' && lang !== 'en') {
    var prefs = navigator.languages || [navigator.language || ''];
    lang = 'en';
    for (var i = 0; i < prefs.length; i++) {
      var base = String(prefs[i]).toLowerCase().slice(0, 2);
      if (base === 'fr' || base === 'en') {
        lang = base;
        break;
      }
    }
  }
  document.documentElement.setAttribute('lang', lang);
})();
