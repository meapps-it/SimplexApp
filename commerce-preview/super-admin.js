import { $, button, db, node, notice, result, values } from './commerce.js'

const panel = $('admin')
const pageSize = 25
const billing = { active: 'Attivo', trialing: 'In prova', past_due: 'Scaduto', canceled: 'Annullato' }
let term = ''
let offset = 0

async function run(work) {
  panel.inert = true
  notice('')
  try {
    await work()
  } catch (error) {
    if (error.code === '42501') {
      panel.hidden = true
      $('login-link').hidden = false
      notice('Serve un account autorizzato al Super Admin Commerce.', true)
    } else {
      notice('Operazione non riuscita. Riprova tra poco.', true)
    }
  } finally {
    panel.inert = false
  }
}

async function load(searchTerm = term, start = offset) {
  const stores = await result(db.rpc('commerce_admin_stores', { search_term: searchTerm, page_start: start }))
  const visibleStores = stores.slice(0, pageSize)
  const owned = visibleStores.length
    ? await result(db.from('stores').select('id').in('id', visibleStores.map(store => store.id)))
    : []
  const ownedIds = new Set(owned.map(store => store.id))
  term = searchTerm
  offset = start
  $('stores').replaceChildren(...visibleStores.map(store => {
    const card = node('article')
    card.className = 'card'
    const status = store.suspended ? 'Sospeso' : store.published ? 'Pubblicato' : 'Bozza'
    const control = button(store.suspended ? 'Riabilita negozio' : 'Sospendi negozio', () => {
      const question = store.suspended
        ? 'Riabilitare il negozio? Il commerciante potrà pubblicare di nuovo il catalogo.'
        : 'Sospendere il negozio e ritirare il catalogo pubblico?'
      if (!confirm(question)) return
      return run(async () => {
        await result(db.rpc('commerce_admin_suspend', { shop: store.id, suspend_store: !store.suspended }))
        await load()
        notice(store.suspended ? 'Negozio riabilitato.' : 'Negozio sospeso.')
      })
    })
    card.append(node('h3', store.name), node('p', store.slug),
      node('p', status), node('p', 'Abbonamento · ' + (billing[store.billing_status] || 'Da configurare')), control)
    if (!store.suspended && ownedIds.has(store.id)) {
      card.append(button('Prova checkout Pro · 19 €/mese', () => run(async () => {
        const session = await result(db.functions.invoke('commerce-test-checkout', {
          body: { storeId: store.id }
        }))
        location.assign(session.url)
      })))
    }
    return card
  }))
  if (!stores.length) $('stores').append(node('p', 'Nessun negozio trovato.'))
  $('previous').hidden = start === 0
  $('next').hidden = stores.length <= pageSize
  panel.hidden = false
}

$('search').onsubmit = event => {
  event.preventDefault()
  return run(() => load(values(event.target).term.trim(), 0))
}
$('previous').onclick = () => run(() => load(term, offset - pageSize))
$('next').onclick = () => run(() => load(term, offset + pageSize))

await run(async () => {
  if (!db) throw new Error('Configurazione Commerce assente')
  const { session } = await result(db.auth.getSession())
  if (!session) {
    $('login-link').hidden = false
    notice('Accedi per continuare.')
    return
  }
  await load()
})
