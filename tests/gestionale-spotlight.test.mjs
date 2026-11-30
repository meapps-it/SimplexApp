import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

test('la homepage e-commerce non carica il vecchio riquadro promozionale delle app',()=>{
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
  const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
  assert.ok(!html.includes('id="gestionaleSpotlight"'));
  assert.ok(!html.includes('gestionale-spotlight.js'));
  assert.ok(!html.includes('gestionale-spotlight.css'));
  assert.ok(!app.includes('renderGestionaleSpotlight'));
  assert.ok(!sw.includes('gestionale-spotlight.js'));
  assert.ok(!sw.includes('gestionale-spotlight.css'));
});
