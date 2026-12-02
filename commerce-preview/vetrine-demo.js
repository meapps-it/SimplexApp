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
const productDialog = get('product-dialog')
const cartDialog = get('cart')
let current = 0

function element(tag, text = '') {
  return Object.assign(document.createElement(tag), { textContent: text })
}

function productPhoto(node, index) {
  node.style.backgroundPosition = (index * 50) + '% ' + (row * 100) + '%'
  node.setAttribute('aria-hidden', 'true')
}

function showProduct(index) {
  current = index
  const [title, price, details] = products[index]
  get('product-name').textContent = title
  get('product-price').textContent = money.format(price / 100)
  get('product-description').textContent = details
  productPhoto(get('product-photo'), index)
  productDialog.showModal()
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

  for (const index of indices) {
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
      if (favorites.has(index)) favorites.delete(index)
      else favorites.add(index)
      try { localStorage.setItem(favoriteKey, JSON.stringify([...favorites])) } catch {}
      if (favoritesOnly) {
        renderProducts()
        get('favorites').focus()
      } else {
        favorite.textContent = favorites.has(index) ? '♥' : '♡'
        favorite.setAttribute('aria-pressed', favorites.has(index))
        get('favorite-count').textContent = favorites.size
      }
    })
    const discover = element('button', 'Scopri →')
    discover.type = 'button'
    discover.className = 'outline discover'
    discover.setAttribute('aria-label', 'Scopri ' + title)
    discover.addEventListener('click', () => showProduct(index))
    const priceTag = element('strong', money.format(price / 100))
    priceTag.className = 'product-value'
    details.append(label, element('h2', title), favorite, priceTag, discover)
    card.append(photo, details)
    list.append(card)
  }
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
get('product-actions').addEventListener('submit', () => {
  cart.set(current, (cart.get(current) || 0) + 1)
  updateCart()
  get('cart-notice').textContent = products[current][0] + ' aggiunto al carrello. Articoli: ' + get('cart-count').textContent
})
get('open-cart').addEventListener('click', () => cartDialog.showModal())
updateCart()
