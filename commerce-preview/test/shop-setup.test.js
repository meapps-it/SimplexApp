import assert from 'node:assert/strict'
import test from 'node:test'
import {slugFromName,slugWithSuffix,palette,contrastColor} from '../shop-setup.js'
test('automatic store addresses handle accents, short names and length limits',()=>{
 assert.equal(slugFromName('Caffè & Bottega'),'caffe-bottega')
 assert.equal(slugFromName('Io'),'io-negozio')
 assert.equal(slugFromName('古着'),'negozio')
 assert.equal(slugFromName('   '),'')
 for(const name of ['A','Caffè & Bottega','a'.repeat(49)+'- più','古着']){
  const slug=slugFromName(name)
  assert.match(slug,/^[a-z0-9][a-z0-9-]{2,49}$/)
  assert.match(slugWithSuffix(slug,'a1b2c3d4'),/^[a-z0-9][a-z0-9-]{2,49}$/)
 }
})
test('palette is distinct and chooses legible foreground on light and dark colors',()=>{
 assert.equal(palette.length,28)
 assert.equal(new Set(palette.map(([,c])=>c)).size,28)
 assert.equal(contrastColor('#ffffff'),'#171717')
 assert.equal(contrastColor('#171717'),'#ffffff')
})
