// The links remain ordinary fragment URLs for bookmarking and browser history.
for (const panel of document.querySelectorAll('.control-panel')) {
  const links = [...panel.querySelectorAll('.panel-nav a[href^="#"]')]
  const sections = new Map(links.map(link => [link, document.getElementById(link.hash.slice(1))]))

  function display() {
    const active = links.find(link => !link.hidden && link.hash === location.hash) || links.find(link => !link.hidden)
    for (const [link, section] of sections) {
      if (!section) continue
      section.hidden = link !== active
      if (link === active) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
  }

  window.addEventListener('hashchange', display)
  panel.addEventListener('panel-availability', display)
  display()
}
