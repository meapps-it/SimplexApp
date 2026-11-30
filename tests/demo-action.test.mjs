import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('la homepage commerciale non espone azioni demo del vecchio catalogo app',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
  assert.ok(html.includes('id="contactForm"'));
  assert.ok(html.includes('id="heroTitle"'));
  assert.ok(!html.includes('gestionale-spotlight.js'));
  assert.ok(!app.includes('renderGestionaleSpotlight'));
});
