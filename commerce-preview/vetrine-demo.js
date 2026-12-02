const shops = {
  casa: {
    name: 'Casa Bottega',
    description: 'Ceramiche artigianali e tessili per la tavola.',
    products: [
      ['Tazza in ceramica', 1990, 'Ceramica smaltata color avorio. Da 280 ml, con un ampio manico e una finitura leggermente irregolare.'],
      ['Tovaglia in lino', 3400, 'Lino lavato color salvia, con orlo cucito. Misura 150 × 220 cm.'],
      ['Vaso d’argilla', 2800, 'Vaso decorativo in ceramica opaca, alto 24 cm. Il rametto è illustrativo.']
    ],
    row: 0
  },
  passo: {
    name: 'Passo Nord',
    description: 'Accessori essenziali per muoversi ogni giorno.',
    products: [
      ['Zaino in tela', 4900, 'Zaino blu scuro da 16 litri, con tasca frontale e spallacci regolabili.'],
      ['Borraccia termica', 2400, 'Borraccia verde oliva da 500 ml, in acciaio a doppia parete.'],
      ['Pochette in canvas', 1500, 'Custodia color sabbia da 21 × 14 cm, con chiusura a zip.']
    ],
    row: 1
  }
}

const selected = new URLSearchParams(location.search).get('negozio') === 'passo' ? 'passo' : 'casa'
const { name, description, products, row } = shops[selected]
const get = id => document.getElementById(id)
const money = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' })
const cart = new Map()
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
products.forEach(([title, price], index) => {
  const button = element('button')
  button.type = 'button'
  button.className = 'product-card'
  const photo = element('span')
  photo.className = 'product-photo'
  productPhoto(photo, index)
  const caption = element('span')
  caption.className = 'product-caption'
  caption.append(element('strong', title), element('span', money.format(price / 100)))
  button.append(photo, caption)
  button.addEventListener('click', () => showProduct(index))
  get('product-list').append(button)
})
get('product-actions').addEventListener('submit', () => {
  cart.set(current, (cart.get(current) || 0) + 1)
  updateCart()
  get('cart-notice').textContent = products[current][0] + ' aggiunto al carrello. Articoli: ' + get('cart-count').textContent
})
get('open-cart').addEventListener('click', () => cartDialog.showModal())
updateCart()
