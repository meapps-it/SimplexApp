import { parseProductsCsv, margin } from './management-utils.js'
import { $, authCallback, button, catalogLink, cents, db, field, formatPrice, image, money, node, notice, result, values } from './commerce.js'
import { palette, slugFromName, slugWithSuffix, contrastColor } from './shop-setup.js'
import { photoUrls, previewPhoto, uploadPhoto } from './photos.js'

const shopForm = $('shop-form')
const orderForm = $('order-form')
const showCover = previewPhoto(field(shopForm, 'cover'), $('cover-preview'))
const showProductPhoto = previewPhoto(field($('product-form'), 'photo'), $('product-photo-preview'))
const showLogo = previewPhoto(field(shopForm, 'logo'), $('logo-preview'))
let wizardStep = 1
let manualSlug = false
function showWizard(active, step = 1) {
  wizardStep = step
  for (const part of shopForm.querySelectorAll('[data-step]')) part.hidden = active && Number(part.dataset.step) !== step
  $('wizard-progress').hidden = !active
  $('wizard-track').hidden = !active
  ;[...$('wizard-track').children].forEach((el,i)=>{el.classList.toggle('complete',i+1<step);el.toggleAttribute('aria-current',i+1===step)})
  $('wizard-progress').textContent = 'Passaggio ' + step + ' di 4'
  $('wizard-back').hidden = !active || step === 1
  $('wizard-next').hidden = !active || step === 4
  $('save-shop').hidden = active && step !== 4
  $('back-to-customization').hidden = active && step !== 4
}
$('wizard-back').onclick = () => showWizard(true, wizardStep - 1)
$('wizard-next').onclick = () => {
  const inputs = shopForm.querySelectorAll('[data-step="' + wizardStep + '"] input, [data-step="' + wizardStep + '"] select')
  for (const input of inputs) if (!input.reportValidity()) return
  showWizard(true, wizardStep + 1)
}
$('show-shop-preview').onclick=()=> $('store-preview').scrollIntoView({block:'start'})
$('back-to-customization').onclick=()=>shopForm.querySelector('[data-step="4"]').scrollIntoView({block:'start'})
const slugInput = field(shopForm,'slug')
function setSlugMode(editable) {
  manualSlug = editable
  slugInput.readOnly = !editable
  $('edit-slug').textContent = editable ? 'Automatico' : 'Modifica'
  $('slug-help').textContent = editable ? 'Usa lettere minuscole, numeri e trattini (3–50 caratteri).' : 'Creato automaticamente dal nome del negozio.'
}
$('edit-slug').onclick = () => {
  setSlugMode(!manualSlug)
  if (manualSlug) slugInput.focus()
  else if (!store) slugInput.value = slugFromName(field(shopForm,'name').value)
  else slugInput.value = store.slug
  previewStore()
}
field(shopForm, 'name').addEventListener('input', () => {
  if (!store && !manualSlug) slugInput.value = slugFromName(field(shopForm,'name').value)
})
slugInput.addEventListener('input',()=>{slugInput.value=slugInput.value.toLowerCase().replace(/[^a-z0-9-]/g,'').slice(0,50)})
for (const group of shopForm.querySelectorAll('[data-color]')) {
  const input = field(shopForm, group.dataset.color)
  for (const [name,color] of palette) {
    const swatch = document.createElement('label')
    swatch.className = 'color-swatch'
    swatch.style.setProperty('--swatch-color',color)
    swatch.style.setProperty('--swatch-ink',contrastColor(color))
    swatch.dataset.value = color
    swatch.title = name
    const radio = document.createElement('input')
    radio.type = 'radio'
    radio.name = 'palette_' + group.dataset.color
    radio.value = color
    radio.setAttribute('aria-label',name + ' ' + color)
    const mark = node('span','✓')
    mark.setAttribute('aria-hidden','true')
    const selectColor = () => {
      if (!radio.checked) return
      input.value = color
      previewStore()
    }
    radio.addEventListener('input',selectColor)
    radio.addEventListener('change',selectColor)
    swatch.append(radio,mark)
    group.append(swatch)
  }
}
const sampleImages = {
  bag: new URL('./sample-products/bag.svg',import.meta.url).href,
  shoe: new URL('./sample-products/shoe.svg',import.meta.url).href,
  mug: new URL('./sample-products/mug.svg',import.meta.url).href,
  vase: new URL('./sample-products/vase.svg',import.meta.url).href
}
const sampleProducts = [
  ['Borsa a mano','Accessori',49.90,'bag'],['Sneaker casual','Calzature',59.90,'shoe'],
  ['Tazza in ceramica','Casa',19.90,'mug'],['Vaso decorativo','Casa',29.90,'vase']
]
for (const [name,category,price,key] of sampleProducts) {
  const card=node('div','');card.className='preview-product'
  const photo=Object.assign(document.createElement('img'),{src:sampleImages[key],alt:name})
  const info=node('div','');info.className='preview-product-info'
  info.append(node('small',category),node('strong',name),node('b',money(price*100)),node('span','Scopri →'))
  card.append(photo,info);$('preview-products').append(card)
}
let displayedPhotos = new Map()
let editingGallery=[]
const selectedProducts=new Set()
function renderGallery(){
 const container=$('gallery-editor')
 container.replaceChildren(...editingGallery.map((path,index)=>{
  const card=node('article','');const photo=image(displayedPhotos.get(path),'Foto '+(index+1))
  if(photo)card.append(photo)
  card.append(node('small',index===0?'Copertina':'Foto '+(index+1)))
  for(const [label,move] of [['Copertina',0],['←',index-1],['→',index+1]])if(move>=0&&move<editingGallery.length&&move!==index)card.append(button(label,()=>{editingGallery.splice(index,1);editingGallery.splice(move,0,path);renderGallery()}))
  card.append(button('Rimuovi',()=>{editingGallery.splice(index,1);renderGallery()},'danger'))
  return card
 }))
}
const productForm=$('product-form')
function updateMargin(){const m=margin(field(productForm,'price').value,field(productForm,'cost').value);$('margin-preview').textContent=m===null?'Margine: inserisci il costo di acquisto.':'Margine unitario stimato: '+money(m)}
productForm.addEventListener('input',updateMargin)

const adminLogin = location.hash === '#super-admin'
if (location.hash === '#register') $('registration').open = true
const statuses = { new: 'Nuovo', confirmed: 'Confermato', completed: 'Completato', cancelled: 'Annullato' }
let stores = []
let canCreate = false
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
      $('new-shop').disabled = !canCreate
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
    if (!input.name || input.type === 'file' || input.name.startsWith('palette_')) continue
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
    if (key === 'product') {showProductPhoto();editingGallery=[];renderGallery();updateMargin();form.hidden=true}
    submitButton.textContent = 'Aggiungi ' + title
    cancel.hidden = true
    if (key === 'variant') field(form, 'product_id').disabled = false
  }
  cancel.onclick = reset
  submit(form, async data => {
    const row = payload(data)
    if (key === 'product') {
      const gallery=[...field(form,'gallery').files]
      if(gallery.length+editingGallery.length+(data.photo.size?1:0)>9) throw {code:'P0001',message:'Massimo 9 immagini per prodotto.'}
      let paths=[...editingGallery,...await Promise.all(gallery.map(uploadPhoto))]
      if(data.photo.size) paths.unshift(await uploadPhoto(data.photo))
      row.image_path=paths.shift()||null
      row.gallery_paths=paths
      if(row.image_path)row.image_url=''
    }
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
          field(form, 'gallery').value = ''
          field(form, 'photo').value = ''
          showProductPhoto(displayedPhotos.get(record.image_path) || record.image_url)
          editingGallery=[...new Set([record.image_path,...(record.gallery_paths||[])].filter(Boolean))];renderGallery()
        }
        editFields(form, { ...record, price: formatPrice(record.price_minor), cost:formatPrice(record.cost_minor),promo:formatPrice(record.promo_price_minor),promo_until:record.promo_until?localDate(record.promo_until):'' })
        if(key==='product'){form.hidden=false;updateMargin();form.scrollIntoView({block:'start'})}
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
  brand:data.brand.trim(),subcategory:data.subcategory.trim(),sku:data.sku.trim(),cost_minor:data.cost===''?null:cents(data.cost),stock:data.stock===''?null:Number(data.stock),featured:data.featured==='on',is_new:data.is_new==='on',promo_price_minor:data.promo===''?null:cents(data.promo),promo_until:data.promo_until?new Date(data.promo_until).toISOString():null,
  category: data.category.trim(),
  description: data.description.trim(),
  price_minor: cents(data.price),
  published: data.published === 'on'
}))
const variantEditor = entity('variant', 'variants', 'variante', data => ({
  ...(data.product_id && { product_id: data.product_id }),
  name: data.name.trim(),
  sku: data.sku.trim(),size:data.size.trim(),color:data.color.trim(),measurement:data.measurement.trim(),
  price_minor: data.price === '' ? null : cents(data.price),
  stock: Number(data.stock)
}))
const customerEditor = entity('customer', 'customers', 'cliente', data => ({
  name: data.name.trim(),
  email: data.email.trim().toLowerCase(),phone:data.phone.trim(),shipping_address:data.shipping_address.trim(),notes:data.notes.trim()
}))

function resetForms() {
  shopForm.reset()
  setSlugMode(false)
  showCover()
  showLogo()
  productEditor.reset()
  variantEditor.reset()
  customerEditor.reset()
  orderForm.reset()
  $('order-lines').replaceChildren()
  pendingOrder = null
  orderPage = 0
}

function previewStore() {
  const { name, description, slug, accent, secondary_color, categories } = Object.fromEntries(['name','description','slug','accent','secondary_color','categories'].map(key=>[key,field(shopForm,key).value]))
  $('preview-name').textContent = name.trim() || 'Il mio negozio'
  $('preview-logo-placeholder').textContent = (name.trim()[0] || 'N').toUpperCase()
  $('preview-description').textContent = description.trim() || 'La descrizione del tuo negozio apparirà qui.'
  $('preview-address').textContent = slug.trim() ? 'Indirizzo: ' + new URL(catalogLink(slug),location.href).href : 'L’indirizzo verrà generato dal nome.'
  const preview=$('store-preview')
  preview.style.setProperty('--store-accent', accent)
  preview.style.setProperty('--store-secondary', secondary_color)
  preview.style.setProperty('--store-accent-ink', contrastColor(accent))
  preview.style.setProperty('--store-secondary-ink', contrastColor(secondary_color))
  const labels = categories.split(',').map(x=>x.trim()).filter(Boolean).slice(0,4)
  $('preview-categories').replaceChildren(...['Tutti',...(labels.length?labels:['Accessori','Casa','Novità'])].map(text=>node('span',text)))
  for (const group of shopForm.querySelectorAll('[data-color]')) {
    const selected=field(shopForm,group.dataset.color).value
    $(group.dataset.color+'-value').textContent=palette.find(([,color])=>color===selected)?.[0] || selected.toUpperCase()
    for (const swatch of group.children) {
      const active=swatch.dataset.value===selected
      swatch.querySelector('input').checked = active
      swatch.classList.toggle('selected',active)
    }
  }
  $('preview-default-banner').hidden = !$('cover-preview').hidden
  $('preview-logo-placeholder').hidden = !$('logo-preview').hidden
}
shopForm.addEventListener('input', previewStore)
shopForm.addEventListener('change', previewStore)

async function selectStore(id) {
  store = stores.find(item => item.id === id) || null
  $('shops').value = store?.id || ''
  $('management').hidden = true
  $('catalog-link').hidden = !store?.published
  resetForms()
  selectedProducts.clear()
  for(const id of ['product-search','customer-search','order-search','order-filter'])$(id).value=''
  $('product-filter').value='all'
  if(store)editFields($('business-form'),store)
  $('delete-shop-zone').hidden = !store
  $('store-settings-title').textContent = store ? 'Impostazioni vetrina' : 'Crea il tuo negozio'
  for (const link of document.querySelectorAll('[data-management-link]')) link.hidden = !store
  $('dashboard').dispatchEvent(new Event('panel-availability'))
  if (store) { editFields(shopForm, store); field(shopForm,'categories').value=(store.categories||[]).join(', ') }
  showWizard(!store)
  $('shop-categories').replaceChildren(...(store?.categories||[]).map(category=>new Option(category)))
  if (!store) location.hash='store-settings'
  $('draft-hint').hidden = !!store
  $('publish-shop').hidden = !store
  field(shopForm, 'published').disabled = !store || !!store.suspended
  $('store-suspended').hidden = !store?.suspended
  previewStore()
  if (!store) {$('dashboard-metrics').replaceChildren();$('new-order-alert').hidden=true;return}
  $('catalog-link').href = catalogLink(store.slug)
  await refresh()
  $('management').hidden = false
}

async function loadStores(id) {
  stores = await result(db.from('stores').select().order('name'))
  canCreate = await result(db.rpc('commerce_can_create_store'))
  options($('shops'), stores, row => row.name, 'Nuovo negozio')
  if(!canCreate) $('shops').querySelector('option[value=""]').remove()
  $('new-shop').hidden = !canCreate
  $('new-shop').disabled = !canCreate
  $('account-new-shop').hidden = !canCreate
  const archived=await result(db.rpc('commerce_archived_stores'))
  $('archived-stores').hidden=!archived.length
  $('archive-list').replaceChildren(...archived.map(item=>{
    const card=node('article','')
    card.append(node('strong',item.name),node('p','Eliminato il '+new Date(item.archived_at).toLocaleDateString('it-IT')))
    card.append(button('Scarica archivio ordini',()=>action(card.querySelector('button'),async()=>{
      const data=await result(db.rpc('commerce_archive_export',{shop:item.id}))
      const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
      const link=Object.assign(document.createElement('a'),{href:url,download:'archivio-'+item.id+'.json'})
      link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
    })()))
    return card
  }))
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
    result(db.rpc('commerce_search_orders',{shop:id,status_term:$('order-filter').value,search_term:$('order-search').value,page_start:offset})),
    result(scope('subscriptions', 'status').maybeSingle()),
    result(scope('commerce_test_subscriptions', 'status').order('event_created', { ascending: false }).limit(1))
  ])
  if (id !== store?.id) return
  const photos = await photoUrls([store.logo_path,store.cover_path, ...products.flatMap(product => [product.image_path,...(product.gallery_paths||[])])])
  if (id !== store?.id) return
  displayedPhotos = photos
  if (!field(shopForm, 'cover').files.length) showCover(photos.get(store.cover_path))
  if (!field(shopForm,'logo').files.length) showLogo(photos.get(store.logo_path))
  previewStore()
  model = { products, variants, customers, orders, subscription, testStatus: testSubscriptions[0]?.status }
  render()
  await loadDiscounts()
  if(location.hash==='#shop-stats')loadStats().catch(()=>notice('Statistiche non disponibili.',true))
}

function localDate(date){const d=new Date(date);return new Date(d.getTime()-d.getTimezoneOffset()*60000).toISOString().slice(0,16)}
function render() {
  const query=$('product-search').value.toLowerCase(),filter=$('product-filter').value
  $('products').replaceChildren(...model.products.filter(p=>[p.name,p.brand,p.sku,p.category].join(' ').toLowerCase().includes(query)&&(filter==='all'||filter==='archived'&&p.archived||filter==='published'&&p.published||filter==='draft'&&!p.published&&!p.archived)).map(product => {
    const card = node('article', '')
    const photo = image(displayedPhotos.get(product.image_path) || product.image_url, product.name)
    if (photo) card.append(photo)
    const pick=Object.assign(document.createElement('input'),{type:'checkbox',checked:selectedProducts.has(product.id)})
    pick.onchange=()=>pick.checked?selectedProducts.add(product.id):selectedProducts.delete(product.id)
    const selection=node('label','Seleziona');selection.prepend(pick)
    const controls=productEditor.controls(product)
    const archive=button(product.archived?'Ripristina in bozza':'Archivia',null)
    archive.onclick=action(archive,async()=>{await result(db.from('products').update({archived:!product.archived,published:false}).eq('id',product.id).eq('store_id',store.id));await refresh()},'Stato aggiornato.')
    const copy=button('Duplica',null);copy.onclick=action(copy,async()=>{await result(db.rpc('commerce_duplicate_product',{shop:store.id,product:product.id}));await refresh()},'Prodotto duplicato in bozza.')
    controls.append(copy,archive)
    if(product.published){const share=button('Condividi',async()=>{const url=new URL(catalogLink(store.slug)+'#prodotto/'+product.id,location.href).href;try{if(navigator.share)await navigator.share({title:product.name,url});else{await navigator.clipboard.writeText(url);notice('Link copiato.')}}catch{notice(url)}});controls.append(share)}
    card.append(selection,node('h3', product.name),node('strong',money(product.price_minor)),node('p',[product.brand,product.category,product.sku].filter(Boolean).join(' · ')),node('p',product.archived?'Archiviato':product.published?'Pubblicato':'Bozza'),node('p',product.cost_minor==null?'Costo non inserito':'Margine '+money(product.price_minor-product.cost_minor)),controls)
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
  $('customers').replaceChildren(...model.customers.filter(c=>[c.name,c.email,c.phone].join(' ').toLowerCase().includes($('customer-search').value.toLowerCase())).map(item => {
    const row = node('li', item.name + ' · ' + item.email)
    row.append(node('p',[item.phone,item.shipping_address].filter(Boolean).join(' · ')),node('p',item.notes||''),button('Storico ordini',()=>{$('order-search').value=item.email;orderPage=0;location.hash='shop-orders';refresh().catch(()=>notice('Impossibile caricare gli ordini.',true))}),customerEditor.controls(item))
    return row
  }))
  const buyer = field(orderForm, 'customer')
  const prevBuyer = buyer.value
  options(buyer, model.customers, item => item.name + ' · ' + item.email)
  if (model.customers.some(item => item.id === prevBuyer)) buyer.value = prevBuyer
  if (!$('order-lines').children.length) addLine()
  for (const row of $('order-lines').children) row.refresh()
  $('orders').replaceChildren(...model.orders.slice(0, orderPageSize).map(renderOrder))
  renderMetrics()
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
    options(product, model.products.filter(p=>!p.archived), item => item.name)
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
  if(order.contact_phone)card.append(node('p','Telefono: '+order.contact_phone))
  if(order.delivery_method)card.append(node('p',order.delivery_method==='shipping'?'Spedizione: '+order.delivery_address:'Ritiro in negozio'))
  const details=node('details','');details.append(node('summary','Pagamento, spedizione e lavorazione'))
  const form=node('form','')
  const fields=[['payment_state','Pagamento',[['unpaid','Non pagato'],['paid','Pagato'],['refunded','Rimborso registrato']]],['shipping_state','Spedizione',[['pending','Da spedire'],['shipped','Spedito'],['delivered','Consegnato']]],['payment_method','Metodo di pagamento'],['carrier','Corriere'],['tracking','Tracking'],['workflow_label','Stato personalizzato']]
  for(const [key,label,opts] of fields){
   const el=node(opts?'select':'input','');el.name=key;if(opts)for(const [value,text] of opts)el.append(new Option(text,value));else el.maxLength=key==='tracking'?200:key==='workflow_label'?80:100;el.value=order[key]||'';const wrapper=node('label',label);wrapper.append(el);form.append(wrapper)
  }
  const save=node('button','Salva dati ordine');save.type='submit';form.append(save)
  submit(form,async data=>{await result(db.rpc('commerce_order_details',{shop:store.id,target_order:order.id,details:data}));await refresh()},'Dati ordine salvati. Nessun pagamento o rimborso viene eseguito automaticamente.')
  details.append(form);card.append(details)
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

for(const id of ['product-search','product-filter','customer-search'])$(id).addEventListener('input',()=>render())
let searchTimer
function searchOrders(){orderPage=0;refresh().catch(()=>notice('Impossibile caricare gli ordini.',true))}
$('order-filter').onchange=searchOrders
$('order-search').oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(searchOrders,300)}
$('new-product').onclick=()=>{productEditor.reset();productForm.hidden=false;$('product-cancel').hidden=false;productForm.scrollIntoView({block:'start'});field(productForm,'name').focus()}
$('csv-import').onclick=action($('csv-import'),async()=>{
 const file=$('csv-file').files[0];if(!file||file.size>1024*1024)throw {code:'P0001',message:'Scegli un CSV fino a 1 MB.'}
 let rows;try{rows=parseProductsCsv(await file.text())}catch(e){throw {code:'P0001',message:e.message}}
 await result(db.from('products').insert(rows.map(p=>({...p,store_id:store.id}))))
 await refresh()
},'Importazione CSV completata.')
for(const [id,published] of [['bulk-publish',true],['bulk-draft',false]])$(id).onclick=action($(id),async()=>{
 if(!selectedProducts.size)throw {code:'P0001',message:'Seleziona almeno un prodotto.'}
 await result(db.from('products').update({published}).eq('store_id',store.id).eq('archived',false).in('id',[...selectedProducts]));selectedProducts.clear();await refresh()
},'Prodotti aggiornati.')
$('bulk-archive').onclick=action($('bulk-archive'),async()=>{
 if(!selectedProducts.size)throw {code:'P0001',message:'Seleziona almeno un prodotto.'}
 if(!confirm('Archiviare i prodotti selezionati?'))return
 await result(db.from('products').update({published:false,archived:true}).eq('store_id',store.id).in('id',[...selectedProducts]));selectedProducts.clear();await refresh()
},'Prodotti archiviati.')
function metric(label,value,href){const card=node(href?'a':'div',label);if(href)card.href=href;card.append(node('strong',String(value)));return card}
async function checkNewOrders(){
 const id=store?.id;if(!id)return
 const {count,error}=await db.from('orders').select('id',{count:'exact',head:true}).eq('store_id',id).eq('status','new')
 if(error||store?.id!==id)return
 const alert=$('new-order-alert')
 alert.hidden=!count
 alert.textContent=count?count+' ordini nuovi da gestire.':''
}
setInterval(()=>{if(db&&store&&!document.hidden)checkNewOrders().catch(()=>{})},30000)
function renderMetrics(){checkNewOrders().catch(()=>{}); $('dashboard-metrics').replaceChildren(metric('Prodotti',model.products.length,'#shop-products'),metric('Clienti',model.customers.length,'#shop-customers'),metric('Ordini recenti',model.orders.length,'#shop-orders'),metric('Statistiche','Apri','#shop-stats')); }
async function loadStats(){
 if(!store)return
 const id=store.id
 const date=new Date();date.setHours(0,0,0,0);date.setDate(date.getDate()-Number($('stats-period').value)+1)
 const data=await result(db.rpc('commerce_store_stats',{shop:id,since_at:date.toISOString()}))
 if(store?.id!==id)return
 $('stats-metrics').replaceChildren(metric('Incassato registrato',money(data.revenue)),metric('Margine lordo noto',money(data.gross_profit)),metric('Ordini',data.orders),metric('Righe senza costo',data.unknown_cost_lines),metric('Sessioni catalogo stimate',data.visitors),metric('Nuovi clienti',data.new_customers))
 $('stats-best').replaceChildren(...data.best_sellers.map(p=>node('p',p.title+' · '+p.quantity+' pezzi')),node('h3','Prodotti più visualizzati'),...data.most_viewed.map(p=>node('p',p.name+' · '+p.views+' visualizzazioni per sessione')))
 $('stats-trend').replaceChildren(...data.trend.map(p=>node('p',new Date(p.day).toLocaleDateString('it-IT')+' · '+p.orders+' ordini · '+money(p.revenue))))
}
$('stats-period').onchange=()=>loadStats().catch(()=>notice('Statistiche non disponibili.',true))
window.addEventListener('hashchange',()=>{if(location.hash==='#shop-stats')loadStats().catch(()=>notice('Statistiche non disponibili.',true))})
submit($('business-form'),async data=>{
 const row={...data,favorites_enabled:data.favorites_enabled==='on',orders_enabled:data.orders_enabled==='on'}
 await result(db.from('stores').update(row).eq('id',store.id).select('id').single());Object.assign(store,row)
},'Impostazioni salvate.')
async function loadDiscounts(){
 const id=store?.id;if(!id)return
 const rows=await result(db.from('commerce_discounts').select().eq('store_id',id).order('code'))
 if(store?.id!==id)return
 $('discount-list').replaceChildren(...rows.map(d=>{
  const row=node('article','');row.append(node('strong',d.code+' · '+(d.kind==='percent'?d.amount+'%':money(d.amount))),node('p',new Date(d.expires_at).toLocaleString('it-IT')+' · '+(d.active?'Attivo':'Disattivato')))
  const toggle=button(d.active?'Disattiva':'Riattiva',null);toggle.onclick=action(toggle,async()=>{await result(db.from('commerce_discounts').update({active:!d.active}).eq('id',d.id).eq('store_id',id));await loadDiscounts()})
  row.append(toggle);return row
 }))
}
submit($('discount-form'),async data=>{
 const amount=data.kind==='percent'?Number(data.amount):cents(data.amount)
 if(!Number.isInteger(amount)||amount<=0||(data.kind==='percent'&&amount>100)||new Date(data.expires_at)<=new Date())throw {code:'P0001',message:'Controlla valore e scadenza dello sconto.'}
 await result(db.from('commerce_discounts').insert({store_id:store.id,code:data.code.toUpperCase(),kind:data.kind,amount,expires_at:new Date(data.expires_at).toISOString()}));$('discount-form').reset();await loadDiscounts()
},'Codice sconto creato.')
$('export-shop').onclick=action($('export-shop'),async()=>{
 const id=store.id
 const rows=await result(db.rpc('commerce_export_shop',{shop:id}))
 const url=URL.createObjectURL(new Blob([JSON.stringify(rows,null,2)],{type:'application/json'}))
 Object.assign(document.createElement('a'),{href:url,download:'negozio-'+id+'.json'}).click();setTimeout(()=>URL.revokeObjectURL(url),1000)
})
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
  if (!canCreate) return notice('Puoi creare un solo negozio.',true)
  location.hash = 'store-settings'
  return selectStore('')
})

const deleteDialog=$('delete-dialog')
let deleteTarget=null
$('delete-shop').onclick=()=>{
  if (!store) return
  deleteTarget={id:store.id,name:store.name}
  $('delete-name').textContent=store.name
  $('delete-confirmation').value=''
  $('delete-submit').disabled=true
  deleteDialog.showModal()
}
$('delete-cancel').onclick=()=>deleteDialog.close()
$('delete-confirmation').oninput=()=>{$('delete-submit').disabled=$('delete-confirmation').value!==deleteTarget?.name}
$('delete-confirm-form').onsubmit=async event=>{
 event.preventDefault()
 const target=deleteTarget
 const confirmation=$('delete-confirmation').value
 if(!target || confirmation!==target.name || $('delete-submit').disabled) return
 deleteDialog.close()
 await action($('delete-shop'),async()=>{
   await result(db.rpc('commerce_delete_store',{shop:target.id,confirmation}))
   await loadStores()
   location.hash=stores.length?'my-account':'store-settings'
 },'Negozio eliminato. Il tuo account rimane attivo.')()
}
submit(shopForm, async data => {
  if (!store && !canCreate) throw {code:'P0001',message:'Puoi creare un solo negozio.'}
  if (!store && wizardStep !== 4) return
  if (!data.name.trim()) throw {code:'23514'}
  const row = { name: data.name.trim(), description: data.description.trim(), slug: data.slug, accent: data.accent, secondary_color: data.secondary_color, shop_type: data.shop_type, categories: [...new Set(data.categories.split(',').map(x => x.trim()).filter(Boolean))].slice(0,20), published: !!store && !store.suspended && data.published === 'on' }
  if (data.logo.size) row.logo_path = await uploadPhoto(data.logo)
  if (data.cover.size) row.cover_path = await uploadPhoto(data.cover)
  const creatingAuto = !store && !manualSlug
  if (creatingAuto) row.slug = slugFromName(row.name)
  let saved
  const baseSlug=row.slug
  for(let attempt=0;attempt<5;attempt++) {
    try {
      const query = store ? db.from('stores').update(row).eq('id', store.id) : db.from('stores').insert(row)
      saved = await result(query.select('id').single())
      break
    } catch(error) {
      if (!creatingAuto || error.code !== '23505' || attempt === 4) throw error
      row.slug=slugWithSuffix(baseSlug,crypto.randomUUID().slice(0,8))
    }
  }
  const creating = !store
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
