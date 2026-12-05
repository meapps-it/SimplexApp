import { contrastColor } from './shop-setup.js'
import { $, button, db, image, money, node, notice, result, values } from './commerce.js'
import { photoUrls } from './photos.js'

const slug = new URLSearchParams(location.search).get('negozio') || ''
const demo = new URLSearchParams(location.search).get('demo') === '1'
const demoStore = {name:'Casa Bottega',description:'Catalogo dimostrativo · articoli per la casa',accent:'#176be5',secondary_color:'#24344b',categories:['Ceramica','Tessili'],products:[
 {id:'tazza',name:'Tazza in ceramica',category:'Ceramica',description:'Tazza artigianale, disponibile in due colori.',price_minor:1990,variants:[{id:'tazza-blu',name:'Blu',price_minor:1990,available:true},{id:'tazza-bianca',name:'Bianco',price_minor:1990,available:true}]},
 {id:'tovaglia',name:'Tovaglia in lino',category:'Tessili',description:'Lino naturale, 140 × 180 cm.',price_minor:3400,variants:[]},
 {id:'vaso',name:'Vaso decorativo',category:'Ceramica',description:'Vaso decorativo per interni.',price_minor:2590,variants:[]}
]}

async function catalog() {
  if (!demo && !db) return notice('Il database di prova non è collegato.')
  if (!demo && !/^[a-z0-9][a-z0-9-]{2,49}$/.test(slug)) return notice('Indirizzo catalogo non valido.', true)
  const store = demo ? demoStore : await result(db.rpc('commerce_catalog', { store_slug: slug }))
  if (!store) return notice('Catalogo non disponibile.', true)

  const photos = await photoUrls([store.cover_path, store.logo_path, ...store.products.flatMap(product => [product.image_path, ...(product.gallery_paths || [])])])
  const cover = demo ? new URL('./negozio.webp',import.meta.url).href : photos.get(store.cover_path)
  if (cover) {
    $('shop-cover').src = cover
    $('shop-cover').hidden = false
  }
  const logo = photos.get(store.logo_path)
  if (logo) { $('shop-logo').src=logo; $('shop-logo').hidden=false }
  $('header-name').textContent=store.name
  if(demo) $('checkout').querySelector('p').textContent='Simulazione locale: nessun dato viene inviato e nessun ordine reale viene creato.'
  $('shop-name').textContent = store.name
  $('shop-description').textContent = store.description
  document.title = store.name + ' · SimplexApp'
  document.body.style.setProperty('--accent', store.accent)
  document.body.style.setProperty('--secondary', store.secondary_color || '#24344b')
  document.body.style.setProperty('--accent-ink',contrastColor(store.accent))
  document.body.style.setProperty('--secondary-ink',contrastColor(store.secondary_color||'#24344b'))
  const orderingEnabled=store.orders_enabled!==false
  $('basket-link').hidden=!orderingEnabled
  $('public-shop').hidden = false
  notice('')
  const visitorKey='simplex-commerce-visit:'+slug
  let visitId=crypto.randomUUID()
  try{visitId=sessionStorage.getItem(visitorKey)||visitId;sessionStorage.setItem(visitorKey,visitId)}catch{}
  const track=product_key=>{if(!demo)db.rpc('commerce_catalog_view',{store_slug:slug,session_key:visitId,product_key}).then(()=>{},()=>{})}
  track(null)
  const banner=$('public-banner')
  if(store.promo_banner){banner.textContent=store.promo_banner;banner.hidden=false}
  const infoBox=$('public-info')
  if(infoBox){
    for(const [title,value] of [['Negozio',store.business_name],['Pagamenti',store.payment_info],['Spedizioni',store.shipping_info],['Privacy',store.privacy_text],['Condizioni di vendita',store.terms_text]])if(value){const d=node('details','');d.append(node('summary',title),node('p',value));infoBox.append(d)}
    if(store.social_url){try{const url=new URL(store.social_url);if(url.protocol==='https:')infoBox.append(Object.assign(node('a','Contatti e social'),{href:url.href,rel:'noopener noreferrer',target:'_blank'}))}catch{}}
  }
  const favoritesEnabled=store.favorites_enabled!==false
  const favoriteKey='simplex-commerce-favorites:'+slug
  let favorites=new Set()
  try{favorites=new Set(JSON.parse(localStorage.getItem(favoriteKey))||[])}catch{}
  let onlyFavorites=false
  $('favorite-filter').hidden=!favoritesEnabled
  $('favorite-filter').onclick=()=>{onlyFavorites=!onlyFavorites;$('favorite-filter').setAttribute('aria-pressed',String(onlyFavorites));render()}
  function toggleFavorite(id){if(favorites.has(id))favorites.delete(id);else favorites.add(id);try{localStorage.setItem(favoriteKey,JSON.stringify([...favorites]))}catch{};render()}
  const inventory = new Map()
  for (const product of store.products) {
    for (const variant of product.variants.length ? product.variants : [null]) {
      inventory.set(variant?.id || product.id, {
        product_id: product.id,
        variant_id: variant?.id || null,
        label: variant ? product.name + ' · ' + variant.name : product.name,
        price: variant?.price_minor ?? product.price_minor,
        available: variant?.available ?? product.available ?? true
      })
    }
  }

  const key = 'simplexapp-commerce-basket:' + (demo ? 'local-demo' : slug)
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
    $('basket-link').textContent = 'Carrello (' + [...basket.values()].reduce((a,b)=>a+b,0) + ')'
    $('basket').hidden = !orderingEnabled || basket.size === 0
    $('buyer-auth').hidden = !!session || demo
    $('checkout').hidden = !session && !demo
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
  submit($('checkout'), async ({ name,coupon }) => {
    const lines = [...basket].map(([id, quantity]) => {
      const { product_id, variant_id } = inventory.get(id)
      return { product_id, variant_id, quantity }
    })
    const id = demo ? 'DEMO (nessun ordine reale)' : await result(db.rpc('commerce_catalog_order_discount', {
      store_slug: slug, buyer_name: name.trim(), lines, request_id: requestId,coupon:coupon||''
    }))
    basket.clear()
    requestId = crypto.randomUUID()
    save()
    $('checkout').reset()
    notice('Ordine ricevuto. Riferimento ' + id)
  })

  $('checkout').querySelector('[name=coupon]').addEventListener('input',()=>{requestId=crypto.randomUUID();save()})
  if (!demo) db.auth.onAuthStateChange((_event, current) => {
    session = current
    displayBasket()
  })

  let category = ''
  const pictures = product => [...new Set([photos.get(product.image_path) || product.image_url, ...(product.gallery_paths || []).map(path => photos.get(path))].filter(Boolean))]
  const categories = [...new Set([...(store.categories || []), ...store.products.map(p=>p.category)].filter(Boolean))]
  for (const name of ['', ...categories]) {
    const pill=button(name || 'Tutti gli articoli', () => { category=name; render() })
    pill.dataset.category=name
    $('categories').append(pill)
  }
  function render() {
    const search = $('query').value.trim().toLocaleLowerCase('it')
    const products = store.products.filter(p => (!onlyFavorites || favorites.has(p.id)) && (!category || p.category === category) && [p.name,p.brand,p.sku,p.subcategory,p.category,p.description,...p.variants.map(v=>v.name)].some(text => (text || '').toLocaleLowerCase('it').includes(search)))
    if ($('sort').value !== 'name') products.sort((a,b)=>($('sort').value==='asc'?1:-1)*(a.price_minor-b.price_minor))
    for(const pill of $('categories').children) pill.setAttribute('aria-pressed',String(pill.dataset.category===category))
    $('product-count').textContent=products.length+' articoli'
    const cards = products.map(product => {
      const card = node('article', '')
      const urls=pictures(product)
      const preview=button('',()=>open(product),'card-photo')
      preview.setAttribute('aria-label','Scopri '+product.name)
      const photo=image(urls[0],product.name)
      if(photo) preview.append(photo)
      else preview.append(node('span','Foto non disponibile'))
      if(urls.length>1) { const count=node('small',urls.length+' foto'); preview.append(count) }
      const info=node('div','');info.className='card-info'
      info.append(node('small',product.category),node('h2',product.name),node('strong',money(product.price_minor)),button('Scopri →',()=>open(product),'secondary discover'))
      if(product.featured||product.is_new) info.prepend(node('small',[product.featured?'In evidenza':'',product.is_new?'Novità':''].filter(Boolean).join(' · ')))
      if(product.original_price_minor>product.price_minor)info.prepend(node('small','Promo · prima '+money(product.original_price_minor)))
      if(favoritesEnabled)info.append(button(favorites.has(product.id)?'♥ Salvato':'♡ Salva',()=>toggleFavorite(product.id),'secondary'))
      card.append(preview,info)
      return card
    })
    $('catalog').replaceChildren(...(cards.length ? cards : [node('p','Nessun prodotto trovato.')]))
  }
  function open(product) { location.hash='prodotto/'+encodeURIComponent(product.id) }
  function route() {
    const id=location.hash.startsWith('#prodotto/')?location.hash.slice(10):''
    const product=store.products.find(p=>p.id===id)
    $('browse').hidden=!!product
    $('shop-cover').hidden=!!product || !cover
    $('shop-name').hidden=!!product
    $('shop-description').hidden=!!product
    const detail=$('product-detail')
    detail.hidden=!product
    detail.replaceChildren()
    if(!product) return
    track(product.id)
    const back=button('← Catalogo',()=>{location.hash='catalogo'},'secondary')
    detail.append(back,node('small',product.category),node('h1',product.name))
    const price=node('strong',money(product.price_minor));price.className='detail-price';detail.append(price)
    const urls=pictures(product)
    if(urls.length){
      let current=0
      const gallery=node('div','');gallery.className='gallery'
      const main=image(urls[0],product.name); main.loading='eager'
      const count=node('span','')
      const thumbs=node('div','');thumbs.className='thumbs'
      const select=index=>{current=(index+urls.length)%urls.length;main.src=urls[current];count.textContent=(current+1)+' / '+urls.length;[...thumbs.children].forEach((el,i)=>el.setAttribute('aria-pressed',String(i===current)))}
      gallery.append(main,count)
      if(urls.length>1){
        gallery.append(button('‹',()=>select(current-1),'gallery-prev'),button('›',()=>select(current+1),'gallery-next'))
        urls.forEach((url,i)=>{const thumb=button('',()=>select(i),'secondary');thumb.setAttribute('aria-label','Foto '+(i+1));thumb.append(image(url,product.name));thumbs.append(thumb)})
      }
      select(0);detail.append(gallery,thumbs)
    }
    const description=node('section','');description.append(node('h2','Dettagli dell’articolo'),node('p',product.description || 'Descrizione non disponibile.'),node('p','Categoria: '+(product.category || 'Non specificata')),node('p',[product.brand,product.sku&&'Codice '+product.sku,product.subcategory].filter(Boolean).join(' · ')));detail.append(description)
    const options=node('section','');options.append(node('h2','Prepara il tuo ordine'))
    const variant=node('select','');variant.setAttribute('aria-label','Variante')
    if(product.variants.length){
      variant.append(new Option('Scegli una variante',''))
      for(const v of product.variants){const option=new Option(v.name+' · '+money(v.price_minor)+(v.available?'':' · Esaurita'),v.id);option.disabled=!v.available;variant.append(option)}
      variant.onchange=()=>{price.textContent=money(inventory.get(variant.value)?.price ?? product.price_minor)}
      options.append(variant)
    }
    const quantity=Object.assign(node('input',''),{type:'number',min:'1',max:'99',value:'1'});quantity.setAttribute('aria-label','Quantità')
    const bar=node('div','');bar.className='order-bar'
    const label=node('label','Quantità');label.append(quantity)
    bar.append(label,button('Ordina ora',()=>{
      if(!product.variants.length && product.available===false){notice('Articolo esaurito.',true);return}
      if(product.variants.length&&!variant.value){variant.focus();notice('Scegli una variante.',true);return}
      if(!quantity.reportValidity() || !Number.isInteger(Number(quantity.value)))return
      const id=variant.value || product.id
      if((basket.get(id)||0)+Number(quantity.value)>99 || (!basket.has(id)&&basket.size>=50))return notice('Limite del carrello raggiunto.',true)
      change(id,Number(quantity.value));location.hash='catalogo';setTimeout(()=>$('basket').scrollIntoView({behavior:'smooth'}),0)
    },'order-cta'))
    if(orderingEnabled)detail.append(options,bar)
    else detail.append(node('p','Catalogo informativo: contatta il negozio per informazioni.'))
    if(favoritesEnabled)detail.append(button(favorites.has(product.id)?'♥ Salvato':'♡ Salva',()=>{toggleFavorite(product.id);route()},'secondary'))
    const related=store.products.filter(p=>p.id!==product.id&&p.category===product.category).slice(0,4)
    if(related.length){const sec=node('section','');sec.append(node('h2','Potrebbero piacerti'));for(const p of related)sec.append(button(p.name+' · '+money(p.price_minor),()=>open(p),'secondary'));detail.append(sec)}
    window.scrollTo(0,0)
  }
  $('basket-link').onclick=()=>{ if(basket.size){location.hash='catalogo';setTimeout(()=>$('basket').scrollIntoView(),0)}else notice('Il carrello è vuoto.') }
  $('query').addEventListener('input',render)
  $('sort').addEventListener('change',render)
  window.addEventListener('hashchange',route)
  render();route();displayBasket()
}

catalog().catch(() => notice('Impossibile caricare il catalogo. Riprova tra poco.', true))
