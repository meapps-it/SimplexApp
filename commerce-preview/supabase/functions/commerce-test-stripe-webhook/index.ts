const priceId = 'price_1UiE8RAWfFlUfsirQiDNWrSB'
const secret = Deno.env.get('STRIPE_TEST_WEBHOOK_SECRET') || ''
const stripeKey = Deno.env.get('STRIPE_TEST_SECRET_KEY') || ''
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''
const database = Deno.env.get('SUPABASE_URL') || ''
const events = new Set(['customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'customer.subscription.paused', 'customer.subscription.resumed'])
const encoder = new TextEncoder()

async function verified(raw: string, header: string) {
  const values = header.split(',').map(part => part.trim())
  const timestamp = values.find(part => /^t=\d+$/.test(part))?.slice(2)
  if (!timestamp || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  for (const value of values) {
    if (!/^v1=[a-f0-9]{64}$/i.test(value)) continue
    const signature = Uint8Array.from(value.slice(3).match(/../g)!, pair => parseInt(pair, 16))
    if (await crypto.subtle.verify('HMAC', key, signature, encoder.encode(timestamp + '.' + raw))) return true
  }
  return false
}

Deno.serve(async request => {
  if (request.method !== 'POST') return new Response(null, { status: 405 })
  if (!secret.startsWith('whsec_') || !/^(sk|rk)_test_/.test(stripeKey) || !serviceKey || !database) {
    return new Response(null, { status: 503 })
  }
  const header = request.headers.get('stripe-signature')
  if (!header) return new Response(null, { status: 400 })
  try {
    const raw = await request.text()
    if (!await verified(raw, header)) return new Response(null, { status: 400 })
    const event = JSON.parse(raw)
    if (event.livemode !== false || !events.has(event.type)) return new Response(null, { status: 204 })
    const id = event.data?.object?.id
    if (typeof id !== 'string' || !/^sub_[a-z0-9]+$/i.test(id) || !Number.isSafeInteger(event.created)) {
      return new Response(null, { status: 400 })
    }
    const lookup = await fetch('https://api.stripe.com/v1/subscriptions/' + id, {
      headers: { Authorization: 'Bearer ' + stripeKey }
    })
    if (!lookup.ok) return new Response(null, { status: 502 })
    const subscription = await lookup.json()
    const shop = subscription.metadata?.store_id
    if (subscription.livemode !== false || typeof shop !== 'string' ||
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(shop) ||
      !subscription.items?.data?.some((item: { price?: { id: string } }) => item.price?.id === priceId)) {
      return new Response(null, { status: 204 })
    }
    const saved = await fetch(database + '/rest/v1/rpc/commerce_test_subscription_sync', {
      method: 'POST',
      headers: { apikey: serviceKey, authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription_id: id, shop, new_status: subscription.status, event_time: event.created })
    })
    await saved.body?.cancel()
    return new Response(null, { status: saved.ok ? 204 : 502 })
  } catch {
    return new Response(null, { status: 502 })
  }
})
