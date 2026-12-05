const shops = {
  casa: {
    name: 'Cassabottega',
    description: 'Ceramiche artigianali e tessili per la tavola.',
    products: [
      ['Tazza in ceramica', 1990, 'Ceramica smaltata color avorio. Da 280 ml, con un ampio manico e una finitura leggermente irregolare.', 'Ceramiche'],
      ['Tovaglia in lino', 3400, 'Lino lavato color salvia, con orlo cucito. Misura 150 × 220 cm.', 'Tessili'],
      ['Vaso d’argilla', 2800, 'Vaso decorativo in ceramica opaca, alto 24 cm. Il rametto è illustrativo.', 'Ceramiche']
    ],
    row: 0
  },
  passo: {
    name: 'Passo Nord',
    description: 'Accessori essenziali per muoversi ogni giorno.',
    products: [
      ['Zaino in tela', 4900, 'Zaino blu scuro da 16 litri, con tasca frontale e spallacci regolabili.', 'Borse'],
      ['Borraccia termica', 2400, 'Borraccia verde oliva da 500 ml, in acciaio a doppia parete.', 'Accessori'],
      ['Pochette in canvas', 1500, 'Custodia color sabbia da 21 × 14 cm, con chiusura a zip.', 'Borse']
    ],
    row: 1
  }
}

const selected = new URLSearchParams(location.search).get('negozio') === 'passo' ? 'passo' : 'casa'
const { name, description, products, row } = shops[selected]
const get = id => document.getElementById(id)
const money = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' })
const cart = new Map()
const favoriteKey = 'simplex-demo-favorites-' + selected
let saved = []
try {
  const values = JSON.parse(localStorage.getItem(favoriteKey))
  if (Array.isArray(values)) saved = values.filter(index => Number.isInteger(index) && index >= 0 && index < products.length)
} catch {}
const favorites = new Set(saved)
let category = ''
let favoritesOnly = false
const cartDialog = get('cart')
let current = null
let photoView = 0

function element(tag, text = '') {
  return Object.assign(document.createElement(tag), { textContent: text })
}

function productPhoto(node, index) {
  node.style.backgroundPosition = (index * 50) + '% ' + (row * 100) + '%'
  node.setAttribute('aria-hidden', 'true')
}

function code(index) {
  return (selected === 'passo' ? 'PN' : 'CB') + '-00' + (index + 1)
}

function toggleFavorite(index) {
  if (favorites.has(index)) favorites.delete(index)
  else favorites.add(index)
  try { localStorage.setItem(favoriteKey, JSON.stringify([...favorites])) } catch {}
  get('favorite-count').textContent = favorites.size
}

function showPhoto(view) {
  photoView = view
  const photo = get('product-photo')
  photo.classList.toggle('zoomed', view === 1)
  get('photo-status').textContent = view === 1 ? '2 / 2 · Ingrandimento' : '1 / 2'
  for (const thumb of document.querySelectorAll('.thumbnails button')) {
    thumb.setAttribute('aria-pressed', Number(thumb.dataset.view) === view)
  }
}

function updateSave() {
  const saved = favorites.has(current)
  get('detail-save').setAttribute('aria-pressed', saved)
  get('detail-save').textContent = saved ? '♥ Salvato' : '♡ Salva'
}

function showView() {
  const match = /^#articolo-([1-3])$/.exec(location.hash)
  const index = match ? Number(match[1]) - 1 : null
  const detail = index !== null
  const previous = current
  current = index
  get('catalog-view').hidden = detail
  get('product-view').hidden = !detail
  get('product-back').hidden = !detail
  document.body.classList.toggle('detail-open', detail)
  if (!detail) {
    document.title = name + ' · Demo SimplexApp'
    if (previous !== null) {
      renderProducts()
      const trigger = get('product-list').querySelector('[href="#articolo-' + (previous + 1) + '"]')
      const nextFocus = trigger || get('product-search')
      nextFocus.focus()
    }
    return
  }

  const [title, price, details, group] = products[index]
  document.title = title + ' · ' + name
  get('product-name').textContent = title
  get('product-price').textContent = money.format(price / 100)
  get('product-description').textContent = details
  get('detail-category').textContent = group
  get('detail-group').textContent = group
  get('detail-shop').textContent = name
  get('product-code').textContent = 'Codice: ' + code(index)
  get('detail-code').textContent = code(index)
  get('order-quantity').value = '1'
  productPhoto(get('product-photo'), index)
  for (const thumb of document.querySelectorAll('.thumbnails .product-photo')) productPhoto(thumb, index)
  showPhoto(0)
  updateSave()
  const related = get('related-products')
  related.replaceChildren(...products.map((product, i) => i === index ? null : productCard(i)).filter(Boolean))
  window.scrollTo(0, 0)
  get('product-name').focus({ preventScroll: true })
}

function updateCart() {
  let total = 0
  let quantity = 0
  const items = get('cart-items')
  items.replaceChildren()
  for (const [index, count] of cart) {
    const [title, price] = products[index]
    quantity += count
    total += count * price
    const item = element('li')
    const remove = element('button', 'Rimuovi')
    remove.type = 'button'
    remove.className = 'outline'
    remove.setAttribute('aria-label', 'Rimuovi una unità di ' + title)
    remove.addEventListener('click', () => {
      if (count === 1) cart.delete(index)
      else cart.set(index, count - 1)
      updateCart()
      const nextControl = items.querySelector('button') || cartDialog.querySelector('button')
      nextControl.focus()
    })
    item.append(element('span', count + ' × ' + title), remove)
    items.append(item)
  }
  get('cart-count').textContent = quantity
  get('cart-total').textContent = quantity ? 'Totale ' + money.format(total / 100) : 'Il carrello è vuoto.'
}

document.title = name + ' · Demo SimplexApp'
get('store-title').textContent = name
get('store-description').textContent = description
document.querySelector('.demo-switch a[href="?negozio=' + selected + '"]').setAttribute('aria-current', 'page')
document.body.dataset.shop = selected
get('logo-name').textContent = name

function renderProducts() {
  const term = get('product-search').value.trim().toLocaleLowerCase('it')
  const sort = get('sort').value
  const indices = products.map((product, index) => index).filter(index => {
    const [title, , , group] = products[index]
    return (!category || group === category) && (!favoritesOnly || favorites.has(index)) &&
      (title + ' ' + group).toLocaleLowerCase('it').includes(term)
  })
  if (sort !== 'default') indices.sort((a, b) => (products[a][1] - products[b][1]) * (sort === 'low' ? 1 : -1))
  const list = get('product-list')
  list.replaceChildren()
  get('favorite-count').textContent = favorites.size
  get('results-count').textContent = indices.length === 1 ? '1 articolo' : indices.length + ' articoli'
  if (!indices.length) list.append(element('p', favoritesOnly ? 'Nessun preferito corrispondente.' : 'Nessun articolo corrispondente.'))

  for (const index of indices) list.append(productCard(index))
}

function productCard(index) {
  const [title, price, , group] = products[index]
  const card = element('article')
  card.className = 'product-card'
  const photo = element('div')
  photo.className = 'product-photo'
  productPhoto(photo, index)
  const details = element('div')
  details.className = 'product-caption'
  const label = element('p', group)
  label.className = 'product-category'
  const favorite = element('button', favorites.has(index) ? '♥' : '♡')
  favorite.type = 'button'
  favorite.className = 'favorite'
  favorite.setAttribute('aria-label', 'Preferito: ' + title)
  favorite.setAttribute('aria-pressed', favorites.has(index))
  favorite.addEventListener('click', () => {
    toggleFavorite(index)
    if (current !== null) updateSave()
    if (favoritesOnly && current === null) {
      renderProducts()
      get('favorites').focus()
    } else {
      favorite.textContent = favorites.has(index) ? '♥' : '♡'
      favorite.setAttribute('aria-pressed', favorites.has(index))
      get('favorite-count').textContent = favorites.size
    }
  })
  const discover = element('a', 'Scopri →')
  discover.href = '#articolo-' + (index + 1)
  discover.className = 'outline discover'
  discover.setAttribute('aria-label', 'Scopri ' + title)
  const priceTag = element('strong', money.format(price / 100))
  priceTag.className = 'product-value'
  details.append(label, element('h2', title), favorite, priceTag, discover)
  card.append(photo, details)
  return card
}

for (const group of ['', ...new Set(products.map(product => product[3]))]) {
  const control = element('button', group || 'Tutti gli articoli')
  control.type = 'button'
  control.setAttribute('aria-pressed', group === category)
  control.addEventListener('click', () => {
    category = group
    for (const chip of get('categories').children) chip.setAttribute('aria-pressed', chip === control)
    renderProducts()
  })
  get('categories').append(control)
}

get('product-search').addEventListener('input', renderProducts)
get('sort').addEventListener('change', renderProducts)
get('favorites').addEventListener('click', () => {
  favoritesOnly = !favoritesOnly
  get('favorites').setAttribute('aria-pressed', favoritesOnly)
  renderProducts()
})
renderProducts()
get('product-actions').addEventListener('submit', event => {
  event.preventDefault()
  const quantity = get('order-quantity').valueAsNumber
  if (current === null || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) return
  cart.set(current, (cart.get(current) || 0) + quantity)
  updateCart()
  get('cart-notice').textContent = products[current][0] + ' aggiunto al carrello. Articoli: ' + get('cart-count').textContent
  cartDialog.showModal()
})
get('detail-save').addEventListener('click', () => {
  if (current === null) return
  toggleFavorite(current)
  updateSave()
})
for (const thumb of document.querySelectorAll('.thumbnails button')) {
  thumb.addEventListener('click', () => showPhoto(Number(thumb.dataset.view)))
}
for (const id of ['photo-prev', 'photo-next']) get(id).addEventListener('click', () => showPhoto(1 - photoView))
window.addEventListener('hashchange', showView)
showView()
get('open-cart').addEventListener('click', () => cartDialog.showModal())
updateCart()
