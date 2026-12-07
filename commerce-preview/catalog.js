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
  if(demo) $('verified-email').textContent='Simulazione: nessun ordine reale.'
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
  let profile=null, profileLoaded=demo, editingProfile=false
  let reviewData=null
  let completedOrder=null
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
    $('basket-empty').hidden=!!basket.size
    $('proceed-checkout').disabled=!basket.size||busy
    $('buyer-auth').hidden = !!session || demo
    const authenticated=!!session||demo
    $('buyer-profile').hidden=!authenticated||!profileLoaded||(!editingProfile&&!!profile)||!!reviewData
    $('checkout').hidden=!authenticated||!profileLoaded||!profile||editingProfile||!!reviewData
    $('buyer-profile').inert=busy
    $('saved-profile').textContent=profile?profile.first_name+' '+profile.last_name+' · '+profileAddress(profile)+' · '+profile.phone:''
    $('order-review').hidden=!reviewData
    $('verified-email').textContent=demo?'Simulazione: nessun ordine reale.':session?.user?.email?'Email verificata: '+session.user.email:''
    $('confirm-order').disabled=busy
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
    $('checkout-summary').replaceChildren(...Array.from(basket,([id,q])=>node('p',q+' × '+inventory.get(id).label)),node('strong','Totale prodotti: '+money(total)))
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
    reviewData=null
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
    const redirect=new URL(location.href);redirect.hash='';redirect.searchParams.delete('checkout');try{localStorage.setItem(key+':checkout','1')}catch{}
    await result(db.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect.href } }))
    $('email-sent').hidden=false
    $('email-sent').textContent='Link inviato a '+email+'. Aprilo nello stesso browser per continuare l’ordine.'
    notice('Controlla la posta per continuare.')
  })
  const checkout=$('checkout'), profileForm=$('buyer-profile')
  const delivery=checkout.elements.namedItem('delivery')
  function profileAddress(p){return p.street+', '+p.postal_code+' '+p.city+' ('+p.province+'), '+p.country}
  function fillProfile(){for(const input of profileForm.elements)if(input.name)input.value=profile?.[input.name]??(input.name==='country'?'Italia':'')}
  async function loadProfile(current){
    const uid=current?.user?.id
    if(session?.user?.id!==uid)return
    profileLoaded=false;profile=null;editingProfile=false;reviewData=null;displayBasket()
    if(!uid)return
    try{
      const row=await result(db.from('commerce_buyer_profiles').select('first_name,last_name,street,postal_code,city,province,country,phone').eq('user_id',uid).maybeSingle())
      if(session?.user?.id!==uid)return
      profile=row;profileLoaded=true;fillProfile();displayBasket()
    }catch{notice('Impossibile caricare la registrazione. Ricarica la pagina.',true)}
  }
  submit(profileForm,async data=>{
    const clean=Object.fromEntries(Object.entries(data).map(([k,v])=>[k,v.trim()]))
    if(Object.values(clean).some(v=>!v)|| (clean.country.toLowerCase()==='italia'&&!/^\d{5}$/.test(clean.postal_code)))throw {code:'P0001',message:'Compila tutti i dati. Per l’Italia il CAP deve avere 5 cifre.'}
    profile=demo?clean:await result(db.rpc('commerce_save_buyer_profile',{details:clean}))
    editingProfile=false;requestId=crypto.randomUUID();save()
    notice('Registrazione salvata.')
  })
  $('edit-profile').onclick=()=>{editingProfile=true;fillProfile();displayBasket()}
  submit(checkout,async data=>{
    if(!basket.size||!profile)throw {code:'P0001',message:'Completa la registrazione e il carrello.'}
    reviewData={delivery:data.delivery,coupon:(data.coupon||'').trim()}
    if(!reviewData.delivery){reviewData=null;throw {code:'P0001',message:'Scegli la modalità di consegna.'}}
    $('review-details').replaceChildren(node('p',profile.first_name+' '+profile.last_name+' · '+profile.phone),node('p',reviewData.delivery==='shipping'?'Spedizione: '+profileAddress(profile):'Ritiro in negozio'),node('p',reviewData.coupon?'Codice sconto: '+reviewData.coupon:'Nessun codice sconto'))
  })
  $('edit-checkout').onclick=()=>{reviewData=null;displayBasket()}
  $('confirm-order').onclick=async()=>{
    if(busy||!reviewData||!basket.size)return
    busy=true;displayBasket()
    try{
      const lines=[...basket].map(([id,quantity])=>{const {product_id,variant_id}=inventory.get(id);return {product_id,variant_id,quantity}})
      const id=demo?'DEMO (nessun ordine reale)':await result(db.rpc('commerce_registered_checkout',{store_slug:slug,lines,request_id:requestId,coupon:reviewData.coupon,delivery_method:reviewData.delivery}))
      completedOrder=id;reviewData=null;basket.clear();try{localStorage.removeItem(key+':checkout')}catch{};requestId=crypto.randomUUID();save();checkout.reset();location.hash='conferma';route();notice('')
    }catch(error){notice(error.code==='P0001'?error.message:'Impossibile inviare l’ordine. Riprova.',true)}
    finally{busy=false;displayBasket()}
  }
  checkout.addEventListener('input',()=>{requestId=crypto.randomUUID();save()})
  $('continue-shopping').onclick=()=>{try{localStorage.removeItem(key+':checkout')}catch{};location.hash='catalogo'}
  $('back-basket').onclick=()=>{reviewData=null;try{localStorage.removeItem(key+':checkout')}catch{};location.hash='carrello'}
  $('proceed-checkout').onclick=()=>{if(basket.size){reviewData=null;location.hash='ordine'}}
  $('return-catalog').onclick=()=>{location.hash='catalogo'}
  if (!demo) db.auth.onAuthStateChange((_event, current) => {
    const previous=session?.user?.id
    session=current
    if(previous!==current?.user?.id||!profileLoaded)setTimeout(()=>loadProfile(current),0)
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
    const hash=location.hash
    const cart=orderingEnabled&&hash==='#carrello'
    const order=orderingEnabled&&hash==='#ordine'&&basket.size>0
    const success=hash==='#conferma'&&!!completedOrder
    const separate=cart||order||success
    $('basket').hidden=!cart
    $('checkout-page').hidden=!order
    $('order-success').hidden=!success
    if(success)$('order-reference').textContent='Riferimento: '+completedOrder
    $('browse').hidden=!!product||separate
    $('shop-cover').hidden=!!product||separate||!cover
    $('shop-name').hidden=!!product||separate
    $('shop-description').hidden=!!product||separate
    $('public-banner').hidden=separate||!!product||!store.promo_banner
    $('public-info').hidden=separate||!!product
    displayBasket()
    window.scrollTo(0,0)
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
    const options=node('section','');options.append(node('h2','Scegli la variante'))
    const variant=node('select','');variant.setAttribute('aria-label','Variante')
    if(product.variants.length){
      variant.append(new Option('Scegli una variante',''))
      for(const v of product.variants){const option=new Option(v.name+' · '+money(v.price_minor)+(v.available?'':' · Esaurita'),v.id);option.disabled=!v.available;variant.append(option)}
      variant.onchange=()=>{price.textContent=money(inventory.get(variant.value)?.price ?? product.price_minor)}
      options.append(variant)
    }
    const quantity=Object.assign(node('input',''),{type:'number',min:'1',max:'99',value:'1',required:true});quantity.setAttribute('aria-label','Quantità')
    const bar=node('div','');bar.className='order-bar'
    const label=node('label','Quantità');label.append(quantity)
    bar.append(label,button('Aggiungi al carrello',()=>{
      if(!product.variants.length && product.available===false){notice('Articolo esaurito.',true);return}
      if(product.variants.length&&!variant.value){variant.focus();notice('Scegli una variante.',true);return}
      if(!quantity.reportValidity() || !Number.isInteger(Number(quantity.value)))return
      const id=variant.value || product.id
      if((basket.get(id)||0)+Number(quantity.value)>99 || (!basket.has(id)&&basket.size>=50))return notice('Limite del carrello raggiunto.',true)
      change(id,Number(quantity.value));location.hash='carrello'
    },'order-cta'))
    if(orderingEnabled){if(product.variants.length)detail.append(options);detail.append(bar)}
    else detail.append(node('p','Catalogo informativo: contatta il negozio per informazioni.'))
    if(favoritesEnabled)detail.append(button(favorites.has(product.id)?'♥ Salvato':'♡ Salva',()=>{toggleFavorite(product.id);route()},'secondary'))
    const related=store.products.filter(p=>p.id!==product.id&&p.category===product.category).slice(0,4)
    if(related.length){const sec=node('section','');sec.append(node('h2','Potrebbero piacerti'));for(const p of related)sec.append(button(p.name+' · '+money(p.price_minor),()=>open(p),'secondary'));detail.append(sec)}
    window.scrollTo(0,0)
  }
  $('basket-link').onclick=()=>{reviewData=null;location.hash='carrello'}
  $('query').addEventListener('input',render)
  $('sort').addEventListener('change',render)
  window.addEventListener('hashchange',route)
  let resumeCheckout=new URLSearchParams(location.search).get('checkout')==='1'
  try{resumeCheckout=resumeCheckout||localStorage.getItem(key+':checkout')==='1'}catch{}
  if(resumeCheckout&&basket.size&&!location.hash){const url=new URL(location.href);url.searchParams.delete('checkout');url.hash='ordine';history.replaceState(null,'',url.href)}
  render();route();displayBasket()
}

catalog().catch(() => notice('Impossibile caricare il catalogo. Riprova tra poco.', true))
