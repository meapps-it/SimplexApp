import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { stripTypeScriptTypes } from 'node:module'
import vm from 'node:vm'

const source = await readFile(new URL('../supabase/functions/commerce-test-checkout/index.ts', import.meta.url), 'utf8')
const storeId = '00000000-0000-4000-8000-000000000001'

test('test checkout checks access before creating a recurring sandbox session', async () => {
  let serve
  let admin = false
  let suspended = false
  let stripeCalls = 0
  vm.runInNewContext(stripTypeScriptTypes(source), {
    Deno: {
      env: { get: key => ({ STRIPE_TEST_SECRET_KEY: 'rk_test_example', SUPABASE_URL: 'https://db.example' })[key] },
      serve: handler => { serve = handler }
    },
    Response,
    URLSearchParams,
    fetch: async (url, options) => {
      if (url.endsWith('/auth/v1/user')) return Response.json({ id: storeId })
      if (url.includes('/rpc/')) return Response.json([], { status: admin ? 200 : 403 })
      if (url.startsWith('https://db.example/')) return Response.json([{ id: storeId, suspended }])
      stripeCalls++
      assert.equal(options.body.get('mode'), 'subscription')
      assert.equal(options.body.get('automatic_tax[enabled]'), 'false')
      assert.equal(options.body.get('line_items[0][price]'), 'price_1UiE8RAWfFlUfsirQiDNWrSB')
      assert.equal(options.body.get('subscription_data[metadata][store_id]'), storeId)
      assert.match(options.headers['Idempotency-Key'], /^commerce-test-/)
      return Response.json({ livemode: false, url: 'https://checkout.stripe.com/test' })
    }
  })

  const post = headers => serve(new Request('https://example.test', {
    method: 'POST', headers, body: JSON.stringify({ storeId })
  }))
  const auth = { authorization: 'Bearer test', apikey: 'test' }
  assert.equal((await post({})).status, 401)
  assert.equal((await post(auth)).status, 403)
  admin = true
  suspended = true
  assert.equal((await post(auth)).status, 403)
  assert.equal(stripeCalls, 0)
  suspended = false
  assert.deepEqual(await (await post(auth)).json(), { url: 'https://checkout.stripe.com/test' })
  assert.equal(stripeCalls, 1)
})
