const priceId = 'price_1UiE8RAWfFlUfsirQiDNWrSB'
const origin = 'https://simplexapp.it'
const cors = {
  'Access-Control-Allow-Origin': origin,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store'
}
const reply = (code: number, body: object) => Response.json(body, { status: code, headers: cors })
const stripeKey = Deno.env.get('STRIPE_TEST_SECRET_KEY') || ''
const stripeHeaders = { Authorization: 'Bearer ' + stripeKey }

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
  const authorization = request.headers.get('authorization')
  if (!authorization?.startsWith('Bearer ')) return reply(401, { error: 'sign_in_required' })
  const key = request.headers.get('apikey')
  if (!key) return reply(401, { error: 'sign_in_required' })
  const headers = { apikey: key, authorization, 'Content-Type': 'application/json' }
  const database = Deno.env.get('SUPABASE_URL')
  try {
    const user = await fetch(database + '/auth/v1/user', { headers })
    if (!user.ok) return reply(401, { error: 'sign_in_required' })
    const admin = await fetch(database + '/rest/v1/rpc/commerce_admin_stores', {
      method: 'POST', headers, body: JSON.stringify({ search_term: '', page_start: 0 })
    })
    await admin.body?.cancel()
    if (!admin.ok) return reply(403, { error: 'test_admin_required' })
    const { storeId } = await request.json().catch(() => ({}))
    if (typeof storeId !== 'string' || !/^[a-f0-9-]{36}$/i.test(storeId)) {
      return reply(400, { error: 'invalid_store' })
    }
    const query = new URLSearchParams({ id: 'eq.' + storeId, select: 'id,suspended' })
    const store = await fetch(database + '/rest/v1/stores?' + query, { headers })
    const [shop] = store.ok ? await store.json() : []
    if (!shop || shop.suspended) return reply(403, { error: 'store_unavailable' })
    if (!/^(sk|rk)_test_/.test(stripeKey)) return reply(503, { error: 'test_key_unavailable' })

    const form = new URLSearchParams({
      mode: 'subscription',
      'line_items[0][price]': priceId,
      'line_items[0][quantity]': '1',
      'automatic_tax[enabled]': 'false',
      'subscription_data[metadata][store_id]': shop.id,
      client_reference_id: shop.id,
      success_url: origin + '/commerce/gestionale.html#shop-billing',
      cancel_url: origin + '/commerce/gestionale.html#shop-billing'
    })
    const checkout = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        ...stripeHeaders,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Idempotency-Key': 'commerce-test-' + shop.id + '-' + Math.floor(Date.now() / 3600000)
      },
      body: form
    })
    const session = await checkout.json()
    if (!checkout.ok || session.livemode !== false || !session.url?.startsWith('https://checkout.stripe.com/')) {
      return reply(502, { error: 'stripe_checkout_unavailable' })
    }
    return reply(200, { url: session.url })
  } catch {
    return reply(502, { error: 'checkout_unavailable' })
  }
})
