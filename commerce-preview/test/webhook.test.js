import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createHmac, webcrypto } from 'node:crypto'
import { stripTypeScriptTypes } from 'node:module'
import vm from 'node:vm'

const source = await readFile(new URL('../supabase/functions/commerce-test-stripe-webhook/index.ts', import.meta.url), 'utf8')
const secret = 'whsec_example_for_unit_testing'
const store = '00000000-0000-4000-8000-000000000001'

test('webhook verifies signatures and only records the configured sandbox subscription', async () => {
  let serve
  const writes = []
  vm.runInNewContext(stripTypeScriptTypes(source), {
    Deno: {
      env: { get: key => ({
        STRIPE_TEST_WEBHOOK_SECRET: secret,
        STRIPE_TEST_SECRET_KEY: 'rk_test_example',
        SUPABASE_SERVICE_ROLE_KEY: 'example',
        SUPABASE_URL: 'https://db.example'
      })[key] },
      serve: handler => { serve = handler }
    },
    Response,
    TextEncoder,
    crypto: webcrypto,
    fetch: async (url, options) => {
      if (url.startsWith('https://api.stripe.com/')) return Response.json({
        livemode: false, metadata: { store_id: store }, status: 'active',
        items: { data: [{ price: { id: 'price_1UiE8RAWfFlUfsirQiDNWrSB' } }] }
      })
      writes.push(JSON.parse(options.body))
      return new Response(null, { status: 204 })
    }
  })
  const created = Math.floor(Date.now() / 1000)
  async function send(livemode, signingSecret, timestamp = created) {
    const body = JSON.stringify({
      created, livemode, type: 'customer.subscription.updated', data: { object: { id: 'sub_test' } }
    })
    const signature = createHmac('sha256', signingSecret).update(timestamp + '.' + body).digest('hex')
    return serve(new Request('https://example.test', {
      method: 'POST', headers: { 'stripe-signature': 't=' + timestamp + ',v1=' + signature }, body
    }))
  }
  assert.equal((await send(false, 'invalid')).status, 400)
  assert.equal((await send(false, secret, created - 600)).status, 400)
  assert.equal((await send(true, secret)).status, 204)
  assert.deepEqual(writes, [])
  assert.equal((await send(false, secret)).status, 204)
  assert.deepEqual(writes, [{ subscription_id: 'sub_test', shop: store, new_status: 'active', event_time: created }])
})
