import test from 'node:test'
import assert from 'node:assert/strict'
import {parseProductsCsv,margin} from '../management-utils.js'
test('CSV import validates rows, parses quoted names and keeps products in draft',()=>{
 assert.deepEqual(parseProductsCsv('name,price,category\n"Borsa, piccola",19.90,Accessori'),[{name:'Borsa, piccola',price_minor:1990,category:'Accessori',brand:'',sku:'',published:false}])
 assert.throws(()=>parseProductsCsv('name,price\nBorsa,-1'))
 assert.throws(()=>parseProductsCsv('name,price\n"unclosed,12'))
 assert.equal(margin('19.90','12.50'),740)
 assert.equal(margin('19.90',''),null)
})
