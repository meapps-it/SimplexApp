import { $, button, db, image, money, node, notice, result, values } from './commerce.js'
import { photoUrls } from './photos.js'

const slug = new URLSearchParams(location.search).get('negozio') || ''

async function catalog() {
  if (!db) return notice('Il database di prova non è collegato.')
  if (!/^[a-z0-9][a-z0-9-]{2,49}$/.test(slug)) return notice('Indirizzo catalogo non valido.', true)
  const store = await result(db.rpc('commerce_catalog', { store_slug: slug }))
  if (!store) return notice('Catalogo non disponibile.', true)

  const photos = await photoUrls([store.cover_path, ...store.products.map(product => product.image_path)])
  const cover = photos.get(store.cover_path)
  if (cover) {
    $('shop-cover').src = cover
    $('shop-cover').hidden = false
  }
  $('shop-name').textContent = store.name
  $('shop-description').textContent = store.description
  document.title = store.name + ' · SimplexApp'
  $('public-shop').style.setProperty('--accent', store.accent)
  $('public-shop').hidden = false
  notice('')

  const inventory = new Map()
  for (const product of store.products) {
    for (const variant of product.variants.length ? product.variants : [null]) {
      inventory.set(variant?.id || product.id, {
        product_id: product.id,
        variant_id: variant?.id || null,
        label: variant ? product.name + ' · ' + variant.name : product.name,
        price: variant?.price_minor ?? product.price_minor,
        available: variant?.available ?? true
      })
    }
  }

  const key = 'simplexapp-commerce-basket:' + slug
  const basket = new Map()
  let requestId = crypto.randomUUID()
  let session = null
  let busy = false
  try {
    const saved = JSON.parse(localStorage.getItem(key))
    for (const [id, quantity] of saved?.lines || []) {
      if (basket.size < 50 && inventory.has(id) && Number.isInteger(quantity) && quantity > 0 && quantity <= 99) {
        basket.set(id, quantity)
      }
    }
    if (basket.size === saved?.lines?.length && /^[0-9a-f-]{36}$/i.test(saved.id)) requestId = saved.id
  } catch {
    // The catalog remains usable when storage is disabled.
  }

  function displayBasket() {
    $('basket').hidden = basket.size === 0
    $('buyer-auth').hidden = !!session
    $('checkout').hidden = !session
    $('buyer-auth').inert = busy
    $('checkout').inert = busy
    let total = 0
    $('basket-items').replaceChildren(...Array.from(basket, ([id, quantity]) => {
      const item = inventory.get(id)
      total += item.price * quantity
      const row = node('div', '')
      row.className = 'actions'
      row.append(node('span', quantity + ' × ' + item.label),
        button('−', () => change(id, -1), 'secondary'),
        button('+', () => change(id, 1), 'secondary'),
        button('Rimuovi', () => change(id, -quantity), 'secondary'))
      return row
    }))
    $('basket-total').textContent = 'Totale prodotti ' + money(total)
  }

  function save() {
    try {
      localStorage.setItem(key, JSON.stringify({ id: requestId, lines: [...basket] }))
    } catch {
      // The current page still holds the basket.
    }
  }

  function change(id, by) {
    if (busy) return
    const quantity = (basket.get(id) || 0) + by
    if (quantity > 99 || (!basket.has(id) && basket.size >= 50)) {
      return notice('Limite del carrello raggiunto.', true)
    }
    if (quantity > 0) basket.set(id, quantity)
    else basket.delete(id)
    requestId = crypto.randomUUID()
    save()
    displayBasket()
    notice(by > 0 ? 'Carrello aggiornato.' : '')
  }

  function submit(form, work) {
    form.onsubmit = async event => {
      event.preventDefault()
      if (busy) return
      const data = values(form)
      busy = true
      displayBasket()
      try {
        await work(data)
      } catch (error) {
        notice(error.code === 'P0001' ? error.message : 'Operazione non riuscita. Riprova tra poco.', true)
      } finally {
        busy = false
        displayBasket()
      }
    }
  }

  submit($('buyer-auth'), async ({ email }) => {
    await result(db.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href.split('#')[0] } }))
    notice('Controlla la posta. Apri il link nello stesso browser per ritrovare il carrello.')
  })
  submit($('checkout'), async ({ name }) => {
    const lines = [...basket].map(([id, quantity]) => {
      const { product_id, variant_id } = inventory.get(id)
      return { product_id, variant_id, quantity }
    })
    const id = await result(db.rpc('commerce_catalog_order', {
      store_slug: slug, buyer_name: name.trim(), lines, request_id: requestId
    }))
    basket.clear()
    requestId = crypto.randomUUID()
    save()
    $('checkout').reset()
    notice('Ordine ricevuto. Riferimento ' + id)
  })

  db.auth.onAuthStateChange((_event, current) => {
    session = current
    displayBasket()
  })

  const render = () => {
    const search = $('query').value.trim().toLocaleLowerCase('it')
    const products = store.products.filter(p => [p.name, p.category, p.description].some(text => text.toLocaleLowerCase('it').includes(search)))
    const cards = products.map(product => {
      const card = node('article', '')
      const photo = image(photos.get(product.image_path) || product.image_url, product.name)
      if (photo) card.append(photo)
      card.append(node('h2', product.name), node('strong', money(product.price_minor)),
        node('p', product.category), node('p', product.description))
      if (product.variants.length) {
        const list = node('ul', '')
        for (const variant of product.variants) {
          const row = node('li', variant.name + ' · ' + money(variant.price_minor) + ' ')
          row.append(variant.available ? button('Aggiungi', () => change(variant.id, 1)) : node('span', 'Esaurita'))
          list.append(row)
        }
        card.append(list)
      } else {
        card.append(button('Aggiungi al carrello', () => change(product.id, 1)))
      }
      return card
    })
    $('catalog').replaceChildren(...(cards.length ? cards : [node('p', 'Nessun prodotto trovato.')]))
  }
  $('query').addEventListener('input', render)
  render()
}

catalog().catch(() => notice('Impossibile caricare il catalogo. Riprova tra poco.', true))
