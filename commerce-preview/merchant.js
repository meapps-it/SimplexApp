import { $, authCallback, button, catalogLink, cents, db, field, formatPrice, image, money, node, notice, result, values } from './commerce.js'
import { photoUrls, previewPhoto, uploadPhoto } from './photos.js'

const shopForm = $('shop-form')
const orderForm = $('order-form')
const showCover = previewPhoto(field(shopForm, 'cover'), $('cover-preview'))
const showProductPhoto = previewPhoto(field($('product-form'), 'photo'), $('product-photo-preview'))
let displayedPhotos = new Map()
const adminLogin = location.hash === '#super-admin'
if (location.hash === '#register') $('registration').open = true
const statuses = { new: 'Nuovo', confirmed: 'Confermato', completed: 'Completato', cancelled: 'Annullato' }
let stores = []
let store = null
let model = { products: [], variants: [], customers: [], orders: [], subscription: null }
let pendingOrder = null
let recovery = false
let orderPage = 0
const orderPageSize = 25

function action(control, work, success = '') {
  return async event => {
    event?.preventDefault()
    if (control.disabled) return
    control.disabled = true
    if (store) $('management').inert = true
    $('shops').disabled = true
    $('new-shop').disabled = true
    $('logout').disabled = true
    $('shop-form').inert = control.form !== shopForm
    notice('')
    try {
      await work()
      if (success) notice(success)
    } catch (error) {
      const messages = {
        '23505': 'Questo indirizzo, nome variante o indirizzo email è già in uso.',
        '23503': 'Il record è collegato a un ordine e non può essere eliminato.',
        '23514': error.message?.includes('suspended_store_is_unpublished')
          ? 'Vetrina sospesa. Ricarica la pagina per aggiornare lo stato.'
          : 'Controlla i valori inseriti.',
        invalid_photo: 'Scegli una foto JPG, PNG, WebP o AVIF fino a 8 MB.',
        '42501': 'Operazione non autorizzata.',
        invalid_credentials: 'Email o password errata.',
        email_not_confirmed: 'Conferma l’indirizzo email prima di accedere.',
        over_email_send_rate_limit: 'Hai raggiunto il limite di invio delle email. Attendi prima di chiedere un nuovo link.'
      }
      notice(messages[error.code] || (error.code === 'P0001' ? error.message : 'Operazione non riuscita. Riprova tra poco.'), true)
    } finally {
      control.disabled = false
      $('management').inert = false
      $('shops').disabled = false
      $('new-shop').disabled = false
      $('logout').disabled = false
      $('shop-form').inert = false
    }
  }
}

function submit(form, work, success) {
  form.onsubmit = action(form.querySelector('button:not([type=button])'), () => work(values(form)), success)
}

function options(select, rows, label, placeholder = 'Seleziona') {
  select.replaceChildren(new Option(placeholder, ''), ...rows.map(row => new Option(label(row), row.id)))
}

function editFields(form, record) {
  for (const input of form.elements) {
    if (!input.name || input.type === 'file') continue
    if (input.type === 'checkbox') input.checked = !!record[input.name]
    else input.value = record[input.name] ?? ''
  }
}

function entity(key, table, title, payload) {
  let editing = null
  const form = $(key + '-form')
  const submitButton = $(key + '-submit')
  const cancel = $(key + '-cancel')
  const reset = () => {
    editing = null
    form.reset()
    if (key === 'product') showProductPhoto()
    submitButton.textContent = 'Aggiungi ' + title
    cancel.hidden = true
    if (key === 'variant') field(form, 'product_id').disabled = false
  }
  cancel.onclick = reset
  submit(form, async data => {
    const row = payload(data)
    if (key === 'product' && data.photo.size) row.image_path = await uploadPhoto(data.photo)
    if (editing) {
      await result(db.from(table).update(row).eq('id', editing).eq('store_id', store.id).select('id').single())
    } else {
      await result(db.from(table).insert({ ...row, store_id: store.id }).select('id').single())
    }
    reset()
    await refresh()
  }, 'Salvataggio riuscito.')

  return {
    reset,
    controls(record) {
      const actions = node('div', '')
      actions.className = 'actions'
      const edit = button('Modifica', () => {
        editing = record.id
        if (key === 'product') {
          field(form, 'photo').value = ''
          showProductPhoto(displayedPhotos.get(record.image_path) || record.image_url)
        }
        editFields(form, { ...record, price: formatPrice(record.price_minor) })
        if (key === 'variant') field(form, 'product_id').disabled = true
        submitButton.textContent = 'Salva modifica'
        cancel.hidden = false
        field(form, 'name').focus()
      })
      const remove = button('Elimina', null, 'danger')
      remove.onclick = action(remove, async () => {
        if (!confirm('Eliminare “' + record.name + '”?')) return
        await result(db.from(table).delete().eq('id', record.id).eq('store_id', store.id).select('id').single())
        if (editing === record.id || key === 'product') reset()
        await refresh()
        notice('Record eliminato.')
      })
      actions.append(edit, remove)
      return actions
    }
  }
}

const productEditor = entity('product', 'products', 'prodotto', data => ({
  name: data.name.trim(),
  category: data.category.trim(),
  description: data.description.trim(),
  price_minor: cents(data.price),
  published: data.published === 'on'
}))
const variantEditor = entity('variant', 'variants', 'variante', data => ({
  ...(data.product_id && { product_id: data.product_id }),
  name: data.name.trim(),
  sku: data.sku.trim(),
  price_minor: data.price === '' ? null : cents(data.price),
  stock: Number(data.stock)
}))
const customerEditor = entity('customer', 'customers', 'cliente', data => ({
  name: data.name.trim(),
  email: data.email.trim().toLowerCase()
}))

function resetForms() {
  shopForm.reset()
  showCover()
  productEditor.reset()
  variantEditor.reset()
  customerEditor.reset()
  orderForm.reset()
  $('order-lines').replaceChildren()
  pendingOrder = null
  orderPage = 0
}

function previewStore() {
  const { name, description, slug, accent } = values(shopForm)
  $('preview-name').textContent = name.trim() || 'Il mio negozio'
  $('preview-description').textContent = description.trim()
  $('preview-address').textContent = slug.trim() ? 'Indirizzo catalogo: ' + slug.trim() : ''
  $('store-preview').style.setProperty('--store-accent', accent)
}
shopForm.addEventListener('input', previewStore)

async function selectStore(id) {
  store = stores.find(item => item.id === id) || null
  $('shops').value = store?.id || ''
  $('management').hidden = true
  $('catalog-link').hidden = !store?.published
  resetForms()
  $('store-settings-title').textContent = store ? 'Impostazioni vetrina' : 'Crea il tuo negozio'
  for (const link of document.querySelectorAll('[data-management-link]')) link.hidden = !store
  $('dashboard').dispatchEvent(new Event('panel-availability'))
  if (store) editFields(shopForm, store)
  $('draft-hint').hidden = !!store
  $('publish-shop').hidden = !store
  field(shopForm, 'published').disabled = !store || !!store.suspended
  $('store-suspended').hidden = !store?.suspended
  previewStore()
  if (!store) return
  $('catalog-link').href = catalogLink(store.slug)
  await refresh()
  $('management').hidden = false
}

async function loadStores(id) {
  stores = await result(db.from('stores').select().order('name'))
  options($('shops'), stores, row => row.name, 'Nuovo negozio')
  $('account-empty').hidden = stores.length > 0
  $('account-stores').replaceChildren(...stores.map(shop => {
    const card = node('article')
    const status = shop.suspended ? 'Vetrina sospesa' : shop.published ? 'Vetrina pubblicata' : 'Vetrina in bozza'
    const open = button('Gestisci negozio', null)
    open.onclick = action(open, async () => {
      await selectStore(shop.id)
      location.hash = 'store-settings'
    })
    card.append(node('h4', shop.name), node('p', status), open)
    if (shop.published && !shop.suspended) {
      const link = node('a', 'Apri catalogo')
      link.href = catalogLink(shop.slug)
      const actions = node('div')
      actions.className = 'actions'
      actions.append(open, link)
      card.append(actions)
    }
    return card
  }))
  await selectStore(id ?? stores[0]?.id)
}

async function refresh() {
  const id = store.id
  const scope = (table, columns = '*') => db.from(table).select(columns).eq('store_id', id)
  const all = async table => {
    const rows = []
    const size = 500
    while (true) {
      const page = await result(scope(table).order('name').order('id').range(rows.length, rows.length + size - 1))
      rows.push(...page)
      if (page.length < size) return rows
    }
  }
  const offset = orderPage * orderPageSize
  const [products, variants, customers, orders, subscription, testSubscriptions] = await Promise.all([
    all('products'),
    all('variants'),
    all('customers'),
    result(scope('orders', '*,order_items(*)').order('created_at', { ascending: false }).order('id').range(offset, offset + orderPageSize)),
    result(scope('subscriptions', 'status').maybeSingle()),
    result(scope('commerce_test_subscriptions', 'status').order('event_created', { ascending: false }).limit(1))
  ])
  if (id !== store?.id) return
  const photos = await photoUrls([store.cover_path, ...products.map(product => product.image_path)])
  if (id !== store?.id) return
  displayedPhotos = photos
  if (!field(shopForm, 'cover').files.length) showCover(photos.get(store.cover_path))
  model = { products, variants, customers, orders, subscription, testStatus: testSubscriptions[0]?.status }
  render()
}

function render() {
  $('products').replaceChildren(...model.products.map(product => {
    const card = node('article', '')
    const photo = image(displayedPhotos.get(product.image_path) || product.image_url, product.name)
    if (photo) card.append(photo)
    card.append(node('h3', product.name), node('strong', money(product.price_minor)),
      node('p', product.category), node('p', product.published ? 'Pubblicato' : 'Bozza'),
      productEditor.controls(product))
    return card
  }))
  const variantSelect = field($('variant-form'), 'product_id')
  const prevProduct = variantSelect.value
  options(variantSelect, model.products, product => product.name)
  variantSelect.value = model.products.some(p => p.id === prevProduct) ? prevProduct : ''
  $('variants').replaceChildren(...model.variants.map(item => {
    const product = model.products.find(p => p.id === item.product_id)
    const row = node('li', [product?.name, item.name, item.sku, money(item.price_minor ?? product?.price_minor), item.stock + ' in magazzino'].filter(Boolean).join(' · '))
    row.append(variantEditor.controls(item))
    return row
  }))
  $('customers').replaceChildren(...model.customers.map(item => {
    const row = node('li', item.name + ' · ' + item.email)
    row.append(customerEditor.controls(item))
    return row
  }))
  const buyer = field(orderForm, 'customer')
  const prevBuyer = buyer.value
  options(buyer, model.customers, item => item.name + ' · ' + item.email)
  if (model.customers.some(item => item.id === prevBuyer)) buyer.value = prevBuyer
  if (!$('order-lines').children.length) addLine()
  for (const row of $('order-lines').children) row.refresh()
  $('orders').replaceChildren(...model.orders.slice(0, orderPageSize).map(renderOrder))
  $('orders-back').hidden = orderPage === 0
  $('orders-next').hidden = model.orders.length <= orderPageSize
  const billingStatuses = { trialing: 'In prova', active: 'Attivo', past_due: 'Pagamento scaduto', canceled: 'Annullato' }
  $('test-billing').hidden = !model.testStatus
  $('test-billing').textContent = model.testStatus
    ? 'Pro in sandbox · ' + (billingStatuses[model.testStatus] || 'In attesa o inattivo')
    : ''
  $('billing').textContent = billingStatuses[model.subscription?.status] || 'Abbonamenti Stripe da configurare.'
}

function addLine() {
  const parent = $('order-lines')
  if (parent.children.length >= 50) return
  const row = node('div', '')
  row.className = 'fields'
  const product = Object.assign(node('select', ''), { name: 'order-product', required: true })
  const variant = Object.assign(node('select', ''), { name: 'order-variant' })
  const quantity = Object.assign(node('input', ''), { name: 'order-quantity', type: 'number', min: '1', max: '99', value: '1', required: true })
  const remove = button('Rimuovi riga', () => {
    if (parent.children.length > 1) row.remove()
  })
  const refreshVariants = () => {
    const variants = model.variants.filter(item => item.product_id === product.value)
    const previous = variant.value
    options(variant, variants, item => item.name + ' · ' + item.stock + ' disponibili')
    variant.required = variants.length > 0
    variant.disabled = !variant.required
    if (variants.some(item => item.id === previous)) variant.value = previous
  }
  row.refresh = () => {
    const previous = product.value
    options(product, model.products, item => item.name)
    if (model.products.some(item => item.id === previous)) product.value = previous
    refreshVariants()
  }
  product.onchange = refreshVariants
  for (const [label, input] of [['Prodotto', product], ['Variante', variant], ['Quantità', quantity]]) {
    const wrapper = node('label', label)
    wrapper.append(input)
    row.append(wrapper)
  }
  row.append(remove)
  parent.append(row)
  row.refresh()
}

function renderOrder(order) {
  const customer = model.customers.find(item => item.id === order.customer_id)
  const card = node('article', '')
  const header = [customer?.name, money(order.total_minor), statuses[order.status]].filter(Boolean).join(' · ')
  card.append(node('h3', header), node('p', new Date(order.created_at).toLocaleString('it-IT')))
  const lines = node('ul', '')
  for (const line of order.order_items) {
    lines.append(node('li', [line.quantity + ' × ' + line.title, line.variant, money(line.price_minor)].filter(Boolean).join(' · ')))
  }
  card.append(lines)
  for (const status of { new: ['confirmed', 'cancelled'], confirmed: ['completed', 'cancelled'] }[order.status] || []) {
    const control = button({ confirmed: 'Conferma', completed: 'Completa', cancelled: 'Annulla ordine' }[status], null, status === 'cancelled' ? 'danger' : 'secondary')
    control.onclick = action(control, async () => {
      if (status === 'cancelled' && !confirm('Annullare questo ordine?')) return
      await result(db.rpc('commerce_order_status', { shop: store.id, order_id: order.id, previous: order.status, next_status: status }))
      await refresh()
      notice('Stato ordine aggiornato.')
    })
    card.append(control, ' ')
  }
  return card
}

$('add-line').onclick = addLine
for (const [id, delta] of [['orders-back', -1], ['orders-next', 1]]) {
  const control = $(id)
  control.onclick = action(control, async () => {
    orderPage += delta
    try {
      await refresh()
    } catch (error) {
      orderPage -= delta
      throw error
    }
  })
}
$('shops').onchange = action($('shops'), () => selectStore($('shops').value))
$('account-new-shop').onclick = () => $('new-shop').click()
$('new-shop').onclick = action($('new-shop'), () => {
  location.hash = 'store-settings'
  return selectStore('')
})

submit(shopForm, async data => {
  const creating = !store
  const row = { name: data.name.trim(), description: data.description.trim(), slug: data.slug, accent: data.accent, published: !creating && data.published === 'on' }
  if (data.cover.size) row.cover_path = await uploadPhoto(data.cover)
  const query = store ? db.from('stores').update(row).eq('id', store.id) : db.from('stores').insert(row)
  const saved = await result(query.select('id').single())
  await loadStores(saved.id)
  if (creating) location.hash = 'my-account'
}, 'Negozio salvato.')

submit(orderForm, async data => {
  const buyer = data.customer
  const lines = [...$('order-lines').children].map(row => ({
    product_id: row.querySelector('[name=order-product]').value,
    variant_id: row.querySelector('[name=order-variant]').value || null,
    quantity: Number(row.querySelector('[name=order-quantity]').value)
  }))
  const fingerprint = JSON.stringify([store.id, buyer, lines])
  if (pendingOrder?.fingerprint !== fingerprint) pendingOrder = { fingerprint, id: crypto.randomUUID() }
  await result(db.rpc('commerce_create_order', { shop: store.id, buyer, lines, request_id: pendingOrder.id }))
  pendingOrder = null
  orderPage = 0
  orderForm.reset()
  $('order-lines').replaceChildren()
  await refresh()
}, 'Ordine registrato.')

async function showSession(session) {
  $('platform-admin').hidden = true
  if (session && !recovery && !adminLogin && location.hash !== '#register') {
    const { error } = await db.rpc('commerce_admin_overview')
    if (!error) {
      if (new URLSearchParams(location.search).get('area') !== 'negozi') {
        location.replace('./super-admin.html')
        return
      }
      $('platform-admin').hidden = false
    } else if (error.code !== '42501') {
      notice('Verifica amministrazione non disponibile. Puoi usare il tuo gestionale.', true)
    }
  }
  $('reset').hidden = !recovery
  $('auth').hidden = !!session || recovery
  $('dashboard').hidden = !session || recovery
  if (session && !recovery && adminLogin) {
    location.replace('./super-admin.html')
    return
  }
  editFields($('merchant-profile'), session?.user?.user_metadata || {})
  $('account-email').textContent = session?.user?.email || ''
  if (session && !recovery) await loadStores()
  else if (!session) {
    stores = []
    store = null
    pendingOrder = null
    $('management').hidden = true
    for (const id of ['products', 'variants', 'customers', 'orders', 'order-lines', 'shops', 'account-stores']) $(id).replaceChildren()
  }
}

if (!db) {
  $('unconfigured').hidden = false
} else {
  const redirect = new URL(location.pathname, location.origin).href
  submit($('login'), async data => {
    const auth = await result(db.auth.signInWithPassword(data))
    $('login').reset()
    await showSession(auth.session)
  })
  const profileValues = data => ({
    merchant_label: data.merchant_label.trim(), first_name: data.first_name.trim(), last_name: data.last_name.trim(), merchant_phone: data.merchant_phone.trim()
  })
  submit($('merchant-profile'), async data => {
    await result(db.auth.updateUser({ data: profileValues(data) }))
  }, 'Profilo salvato.')
  submit($('register'), async data => {
    const metadata = { merchant_label: data.merchant_label.trim(), merchant_phone: data.merchant_phone.trim() }
    if (!metadata.merchant_label || !metadata.merchant_phone) {
      notice('Inserisci il nome del negoziante o del negozio e il telefono.', true)
      return
    }
    const registration = await result(db.auth.signUp({ email: data.email, password: data.password, options: { emailRedirectTo: redirect, data: metadata } }))
    $('register').reset()
    if (registration.session) await showSession(registration.session)
    else notice('Controlla la posta per confermare il tuo indirizzo email.')
  })
  $('recover').onclick = action($('recover'), async () => {
    const email = field($('login'), 'email')
    if (!email.reportValidity()) return
    await result(db.auth.resetPasswordForEmail(email.value, { redirectTo: redirect }))
    notice('Se l’account esiste, riceverai un link per cambiare password. Apri l’email più recente nello stesso browser.')
  })
  submit($('reset-form'), async data => {
    const redirectSession = await result(db.auth.updateUser(data))
    if (redirectSession.user) {
      await result(db.auth.signOut())
      recovery = false
      $('reset-form').reset()
      await showSession(null)
    }
  }, 'Password aggiornata. Accedi con la nuova password.')
  $('logout').onclick = action($('logout'), async () => {
    await result(db.auth.signOut())
    await showSession(null)
  })
  db.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') recovery = true
    if (['INITIAL_SESSION', 'PASSWORD_RECOVERY', 'SIGNED_OUT'].includes(event)) {
      setTimeout(async () => {
        try {
          await showSession(session)
          if (!session && !recovery && location.hash === '#recover') field($('login'), 'email').focus()
          if (event !== 'INITIAL_SESSION' || recovery) return
          if (authCallback.error === 'otp_expired') {
            notice('Questo link è scaduto o è già stato usato. Inserisci l’email e scegli “Recupera password” per riceverne uno nuovo.', true)
          } else if (authCallback.error || authCallback.failed) {
            notice('Il link non è valido. Richiedine uno nuovo dalla schermata di accesso.', true)
          } else if (authCallback.hasCode && new URL(location.href).searchParams.has('code')) {
            notice('Impossibile completare l’accesso dal link. Richiedine uno nuovo e aprilo nello stesso browser in cui l’hai richiesto.', true)
          }
        } catch {
          notice('Impossibile caricare il gestionale.', true)
        }
      }, 0)
    }
  })
}

window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })
