const legacyHash = /^#(?:admin|catalogo|preferiti|app\/.*)$/
if (legacyHash.test(location.hash)) {
  location.replace('./applicazioni.html' + location.search + location.hash)
}
