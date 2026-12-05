import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
test('exclusive verified admin, tenant isolation, branding and public gallery',async()=>{
 const db=new PGlite()
 try {
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema storage;
 create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 grant usage on schema auth to anon,authenticated;
 create table storage.buckets(id text,name text,public boolean,file_size_limit integer,allowed_mime_types text[]);
 create table storage.objects(name text,bucket_id text);alter table storage.objects enable row level security;
 insert into auth.users values ('00000000-0000-4000-8000-000000000001','maurizio.enardu@gmail.com',now()),('00000000-0000-4000-8000-000000000002','merchant@example.org',now()),('00000000-0000-4000-8000-000000000003','maurizio.enardu@gmail.com',null);`)
 for(const migration of ['20261201190000_commerce','20261202100000_commerce_images','20261205120000_commerce_onboarding'])await db.exec(await readFile(new URL('../supabase/migrations/'+migration+'.sql',import.meta.url),'utf8'))
 const as=async n=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[n?'00000000-0000-4000-8000-00000000000'+n:'']);await db.exec('set role '+(n?'authenticated':'anon'))}
 const row=async(sql,params)=> (await db.query(sql,params)).rows[0]
 await as(2)
 assert.equal((await row('select commerce_is_super_admin() as admin')).admin,false)
 await assert.rejects(db.query('select commerce_admin_overview()'),{code:'42501'})
 const {id}=await row("insert into stores(name,slug,shop_type,categories,secondary_color,published) values('Test','test','Moda',array['Scarpe'],'#123456',true) returning id")
 await db.query("insert into products(store_id,name,price_minor,published,gallery_paths) values($1,'Scarpa',100,true,array['00000000-0000-4000-8000-000000000002/test.jpg'])",[id])
 await assert.rejects(db.query("insert into products(store_id,name,price_minor,gallery_paths) values($1,'No',100,array['00000000-0000-4000-8000-000000000001/test.jpg'])",[id]),{code:'42501'})
 await as(1)
 assert.equal((await row('select commerce_is_super_admin() as admin')).admin,true)
 assert.equal((await row('select commerce_admin_overview() as overview')).overview.stores.length,1)
 await as(3)
 assert.equal((await row('select commerce_is_super_admin() as admin')).admin,false)
 assert.equal((await row('select count(*)::int as n from stores')).n,0)
 await as(null)
 await assert.rejects(db.query('select commerce_admin_overview()'),{code:'42501'})
 const {catalog}=await row("select commerce_catalog('test') as catalog")
 assert.equal(catalog.secondary_color,'#123456')
 assert.deepEqual(catalog.categories,['Scarpe'])
 assert.equal(catalog.products[0].gallery_paths.length,1)
 assert.equal(catalog.email,undefined)
 }finally{await db.close()}
})
