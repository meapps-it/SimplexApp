import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const migrations = new URL('../supabase/migrations/', import.meta.url)
const first = '00000000-0000-4000-8000-000000000001'
const second = '00000000-0000-4000-8000-000000000002'
const request = '00000000-0000-4000-8000-000000000003'

test('merchant isolation, public catalog, atomic orders, idempotency and stock restoration', async () => {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create schema storage;
      create table storage.objects (bucket_id text, name text);
      create table storage.buckets (id text, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table auth.users (id uuid primary key, email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb, created_at timestamptz default now(), last_sign_in_at timestamptz);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
      $$;
      grant usage on schema auth to anon, authenticated;
      insert into auth.users values ('${first}', 'owner@example.org', now()), ('${second}', 'maurizio.enardu@gmail.com', now());
    `)
    for (const file of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
      await db.exec(await readFile(new URL(file, migrations), 'utf8'))
    }
    await db.exec('grant select on public.stores to service_role')
    await db.query('insert into commerce_private.super_admins values ($1)', [second])
    const as = async user => {
      await db.exec('reset role')
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user || ''])
      await db.exec(user ? 'set role authenticated' : 'set role anon')
    }
    const row = async (sql, params) => (await db.query(sql, params)).rows[0]
    await as(first)
    const { id: shop } = await row("insert into stores(slug,name,published) values('primo','Primo',true) returning id")
    await assert.rejects(db.query("insert into stores(slug,name) values('privato','Privato')"), /un solo negozio/)
    const { id: product } = await row("insert into products(store_id,name,price_minor,published) values($1,'Scarpa',1900,true) returning id", [shop])
    await row("insert into products(store_id,name,price_minor) values($1,'Bozza',300)", [shop])
    const { id: variant } = await row("insert into variants(store_id,product_id,name,stock,price_minor,sku) values($1,$2,'Blu',6,2500,'PRIVATE') returning id", [shop,product])
    const { id: buyer } = await row("insert into customers(store_id,name,email) values($1,'Cliente','test@example.org') returning id", [shop])
    assert.equal((await row('select count(*)::int as n from stores')).n, 1)
    assert.equal((await row('select commerce_can_create_store() as ok')).ok,false)
    await assert.rejects(db.query('delete from stores where id=$1',[shop]),{code:'42501'})
    await assert.rejects(db.query("insert into subscriptions(store_id,status) values($1,'active')", [shop]), { code: '42501' })

    const sync = (status, time) => db.query("select commerce_test_subscription_sync('sub_sandbox',$1,$2,$3)", [shop, status, time])
    await assert.rejects(sync('active', 20), { code: '42501' })
    await db.exec('reset role; set role service_role')
    await sync('active', 20)
    await sync('past_due', 10)
    await as(first)
    assert.equal((await row('select status from commerce_test_subscriptions')).status, 'active')
    await db.exec('reset role; set role service_role')
    await sync('canceled', 25)
    await sync('active', 24)
    await as(first)
    assert.equal((await row('select status from commerce_test_subscriptions')).status, 'canceled')
    await as(second)
    assert.deepEqual((await db.query('select status from commerce_test_subscriptions')).rows, [])
    const { id: other } = await row("insert into stores(slug,name) values('secondo','Secondo') returning id")
    const {id:extra}=await row("insert into stores(slug,name) values('privato','Privato') returning id")
    assert.equal((await row('select commerce_can_create_store() as ok')).ok,true)
    assert.equal((await row('select count(*)::int as n from stores')).n, 2)
    assert.deepEqual((await db.query('select * from customers where store_id = $1', [shop])).rows, [])
    assert.deepEqual((await db.query("update products set name = 'Diverso' where id = $1 returning id", [product])).rows, [])
    await assert.rejects(db.query("insert into products(store_id,name,price_minor) values($1,'Altrui',300)", [shop]), { code: '42501' })
    await assert.rejects(db.query("insert into variants(store_id,product_id,name) values($1,$2,'Altrui')", [other,product]), { code: '23503' })
    const createOrder = (lines, id = request) => row('select commerce_create_order($1,$2,$3::jsonb,$4) as id', [shop,buyer,JSON.stringify(lines),id])
    const line = { product_id: product, variant_id: variant, quantity: 2, price_minor: 1 }
    await assert.rejects(createOrder([line]), { code: '42501' })

    await as(null)
    await assert.rejects(db.query('select * from products'), { code: '42501' })
    await assert.rejects(db.query('select * from orders'), { code: '42501' })
    await assert.rejects(createOrder([line]), { code: '42501' })
    await assert.rejects(db.query("select commerce_catalog_order('primo','Compratore',$1::jsonb,$2)", [JSON.stringify([line]),request]), { code: '42501' })
    assert.equal((await row("select commerce_catalog('privato') as catalog")).catalog, null)
    await assert.rejects(db.query("select commerce_admin_stores('', 0)"), { code: '42501' })
    await as(first)
    await assert.rejects(db.query("select commerce_admin_stores('', 0)"), { code: '42501' })
    await assert.rejects(db.query('select commerce_admin_suspend($1,true)', [shop]), { code: '42501' })
    await assert.rejects(db.query('update stores set suspended = true where id = $1', [shop]), { code: '42501' })
    await as(second)
    assert.equal((await row("select count(*)::int as n from commerce_admin_stores('', 0)")).n, 3)
    const adminCard = await row("select * from commerce_admin_stores('PRIM', 0)")
    assert.equal(adminCard.published, true)
    assert.ok(!('merchant_phone' in adminCard))
    assert.equal((await row("select name from commerce_admin_stores('PRIM', 0)")).name, 'Primo')
    assert.equal((await row('select count(*)::int as n from stores')).n, 2)
    await db.query('select commerce_admin_suspend($1,true)', [shop])
    assert.equal((await row("select commerce_catalog('primo') as catalog")).catalog, null)
    await as(first)
    await assert.rejects(db.query('update stores set published = true where id = $1', [shop]), { code: '23514' })
    await as(second)
    await db.query('select commerce_admin_suspend($1,false)', [shop])
    assert.equal((await row("select published from commerce_admin_stores('primo', 0)")).published, false)
    await as(first)
    await db.query('update stores set published = true where id = $1', [shop])
    await as(null)
    const { catalog } = await row("select commerce_catalog('primo') as catalog")
    assert.ok(!('merchant_phone' in catalog))
    assert.equal(catalog.products.length, 1)
    assert.equal(catalog.products[0].name, 'Scarpa')
    assert.deepEqual(catalog.products[0].variants[0], { id: variant, name: 'Blu', size:'', color:'', measurement:'', price_minor: 2500, available: true })

    await as(first)
    await assert.rejects(createOrder([line, { ...line, quantity: 9 }]), /scorte insufficienti/)
    assert.equal((await row('select stock from variants')).stock, 6)
    assert.equal((await row('select count(*)::int as n from orders')).n, 0)
    assert.equal((await createOrder([line])).id, request)
    assert.equal((await createOrder([line])).id, request)
    assert.equal((await row('select total_minor from orders')).total_minor, 5000)
    assert.equal((await row('select stock from variants')).stock, 4)
    await db.query("update products set name = 'Nuovo nome' where id = $1", [product])
    assert.equal((await row('select title from order_items')).title, 'Scarpa')
    await assert.rejects(db.query("update orders set status = 'completed'"), { code: '42501' })
    await assert.rejects(db.query("select commerce_order_status($1,$2,'new','completed')", [shop, request]), /Stato ordine/)
    for (let retry = 0; retry < 2; retry++) {
      await db.query("select commerce_order_status($1,$2,'new','cancelled')", [shop, request])
    }
    assert.equal((await row('select stock from variants')).stock, 6)
    assert.equal((await row('select status from orders')).status, 'cancelled')
    await as(second)
    await assert.rejects(db.query("select commerce_order_status($1,$2,'cancelled','confirmed')", [shop, request]), { code: '42501' })
    assert.deepEqual((await db.query('select * from order_items')).rows, [])
    const publicId = '00000000-0000-4000-8000-000000000004'
    const publicOrder = (lines, id = publicId) => row("select commerce_catalog_order('primo','Compratore',$1::jsonb,$2) as id", [JSON.stringify(lines),id])
    assert.equal((await publicOrder([line])).id, publicId)
    assert.equal((await publicOrder([line])).id, publicId)
    await assert.rejects(publicOrder([{ ...line, quantity: 1 }]), /già utilizzato/)
    assert.deepEqual((await db.query('select * from orders')).rows, [])
    await as(first)
    assert.equal((await row("select total_minor from orders where source = 'catalog'")).total_minor, 5000)
    assert.equal((await row("select email from customers where name = 'Compratore'")).email, 'maurizio.enardu@gmail.com')
    assert.equal((await row('select stock from variants')).stock, 4)
    const draft = await row("select id from products where name = 'Bozza'")
    await as(second)
    await assert.rejects(publicOrder([{ product_id: draft.id, quantity: 1 }], first), /Prodotto non disponibile/)
    await as(first)
    assert.equal((await row('select count(*)::int as n from orders')).n, 2)
    const admin = '00000000-0000-4000-8000-000000000099'
    await db.exec('reset role')
    await db.query('insert into auth.users(id,email) values($1,$2)', [admin, 'admin@example.invalid'])
    await db.query('insert into commerce_private.super_admins values ($1)', [admin])
    await as(admin)
    await assert.rejects(db.query("select * from commerce_admin_stores('',0)"),{code:'42501'})
    await assert.rejects(db.query('select commerce_delete_store($1,$2)',[shop,'Primo']),{code:'42501'})
    await as(first)
    await assert.rejects(db.query('select commerce_delete_store($1,$2)',[shop,'errato']),/non corrisponde/)
    await assert.rejects(db.query('select commerce_delete_store($1,$2)',[shop,'Primo']),/ordini ancora aperti/)
    await db.query("select commerce_order_status($1,$2,'new','cancelled')",[shop,publicId])
    await db.exec('reset role; set role service_role')
    await sync('active',30) // canceled subscription is immutable; new subscription for blocking check
    await db.query("select commerce_test_subscription_sync('sub_new',$1,'active',30)",[shop])
    await as(first)
    await assert.rejects(db.query('select commerce_delete_store($1,$2)',[shop,'Primo']),/abbonamenti/)
    await db.exec('reset role; set role service_role')
    await db.query("select commerce_test_subscription_sync('sub_new',$1,'canceled',31)",[shop])
    await as(first)
    await db.query('select commerce_delete_store($1,$2)',[shop,'Primo'])
    assert.equal((await row('select count(*)::int as n from stores')).n,0)
    assert.equal((await row('select commerce_can_create_store() as ok')).ok,true)
    assert.equal((await row('select count(*)::int as n from commerce_archived_stores()')).n,1)
    assert.equal((await row('select commerce_archive_export($1) as data',[shop])).data.orders.length,2)
    assert.equal((await row("select commerce_catalog('primo') as catalog")).catalog,null)
    await assert.rejects(createOrder([line]),{code:'42501'})
    const {id:replacement}=await row("insert into stores(slug,name) values('nuovo','Nuovo') returning id")
    await assert.rejects(db.query("insert into stores(slug,name) values('altro','Altro')"),/un solo negozio/)
    const {id:newProduct}=await row("insert into products(store_id,name,brand,sku,cost_minor,price_minor,stock,promo_price_minor,promo_until,published) values($1,'Test promo','Marca','SKU1',400,1000,5,800,now()+interval '1 day',true) returning id",[replacement])
    await db.query("update stores set published=true where id=$1",[replacement])
    await db.query("insert into commerce_discounts(store_id,code,kind,amount,expires_at) values($1,'WELCOME','percent',10,now()+interval '1 day')",[replacement])
    const {id:duplicate}=await row('select commerce_duplicate_product($1,$2) as id',[replacement,newProduct])
    assert.equal((await row('select stock from products where id=$1',[duplicate])).stock,0)
    assert.equal((await row('select published from products where id=$1',[duplicate])).published,false)
    await as(second)
    await assert.rejects(db.query('select commerce_duplicate_product($1,$2)',[replacement,newProduct]),{code:'42501'})
    const orderKey='00000000-0000-4000-8000-000000000088'
    const newLines=JSON.stringify([{product_id:newProduct,quantity:2}])
    await assert.rejects(db.query("select commerce_catalog_order_discount('nuovo','Buyer',$1,$2,'INVALID')",[newLines,orderKey]),/Codice sconto/)
    await assert.rejects(db.query("select commerce_checkout_order('nuovo','Buyer',$1,$2,'WELCOME','','shipping','')",[newLines,orderKey]),/recapiti/)
    const checkout=()=>db.query("select commerce_checkout_order('nuovo','Buyer',$1,$2,'WELCOME','3331234567','shipping','Via Test 1')",[newLines,orderKey])
    await checkout();await checkout()
    await assert.rejects(db.query("select commerce_checkout_order('nuovo','Buyer',$1,$2,'WELCOME','3331234567','pickup','')",[newLines,orderKey]),/Dati diversi/)
    await as(first)
    assert.equal((await row('select stock from products where id=$1',[newProduct])).stock,3)
    assert.equal((await row('select total_minor from orders where id=$1',[orderKey])).total_minor,1440)
    assert.equal((await row('select delivery_address from orders where id=$1',[orderKey])).delivery_address,'Via Test 1')
    await assert.rejects(db.query('delete from products where id=$1',[newProduct]),/ordini aperti/)
    await db.query("select commerce_order_details($1,$2,$3)",[replacement,orderKey,JSON.stringify({payment_state:'paid',shipping_state:'shipped',tracking:'TRACK'})])
    await db.query("select commerce_catalog_view('nuovo',$1,null)",[request])
    await db.query("select commerce_catalog_view('nuovo',$1,null)",[request])
    await db.query("select commerce_catalog_view('nuovo',$1,$2)",[request,newProduct])
    const {data:stats}=await row("select commerce_store_stats($1,now()-interval '1 day') as data",[replacement])
    assert.equal(stats.revenue,1440);assert.equal(stats.gross_profit,640);assert.equal(stats.visitors,1);assert.equal(stats.most_viewed[0].views,1)
    assert.equal((await row("select commerce_search_orders($1,'','TRACK',0) as data",[replacement])).data.length,1)
    assert.equal((await row("select commerce_export_shop($1) as data",[replacement])).data.products.length,2)
    await db.query("select commerce_order_status($1,$2,'new','cancelled')",[replacement,orderKey])
    assert.equal((await row('select stock from products where id=$1',[newProduct])).stock,5)
    await db.query("select commerce_order_details($1,$2,$3)",[replacement,orderKey,JSON.stringify({payment_state:'refunded',shipping_state:'pending'})])
    await db.query('update stores set orders_enabled=false where id=$1',[replacement])
    await as(second)
    await assert.rejects(db.query("select commerce_catalog_order('nuovo','Buyer',$1,$2)",[newLines,request]),/Catalogo non disponibile/)
    await as(second)
    await db.query('select commerce_delete_store($1,$2)',[replacement,'Nuovo'])
    assert.equal((await row("select count(*)::int as n from commerce_admin_stores('',0)")).n,2)
    await as(first)
    assert.equal((await row('select commerce_can_create_store() as ok')).ok,true)
    await as(admin)
    for (const table of ['stores', 'orders', 'order_items', 'customers']) {
      assert.equal((await db.query('select * from ' + table)).rows.length, 0)
    }
  } finally {
    await db.close()
  }
})
