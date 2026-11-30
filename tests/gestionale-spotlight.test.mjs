import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const script = readFileSync(new URL('../gestionale-spotlight.js', import.meta.url), 'utf8');
function fixture() {
  const dom = new JSDOM('<main><section id="gestionaleSpotlight" hidden aria-labelledby="gestionaleSpotlightTitle"></section></main>', {
    url: 'https://simplexapp.it/', runScripts: 'outside-only'
  });
  const w = dom.window, d = w.document;
  w.esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  w.safeIcon = value => /^https:\/\//i.test(value || '') ? value : 'https://simplexapp.it/assets/logo.png';
  w.onlineURL = value => /^https:\/\/[^\s]+$/i.test(value || '') ? value : '';
  w.eval(script);
  return {dom, w, box: d.getElementById('gestionaleSpotlight')};
}

test('mette in evidenza soltanto Turni Operai Italia e usa i link della scheda', () => {
  const t = fixture();
  try {
    t.w.renderGestionaleSpotlight([
      {id: 'simplex-manager', name: 'Simplex Manager', demoUrl: 'https://example.test/manager'},
      {id: 'toi', name: 'Turni Operai Italia', demoUrl: 'https://example.test/demo'}
    ]);
    assert.equal(t.box.hidden, false);
    assert.equal(t.box.querySelector('h2').textContent, 'Turni Operai Italia');
    assert.equal(t.box.querySelector('.spotlight-main-action').getAttribute('href'), '#app/toi');
    assert.equal(t.box.querySelector('.spotlight-open-action').getAttribute('href'), 'https://example.test/demo');
  } finally { t.dom.window.close(); }
});

test('nasconde il riquadro se la scheda non esiste o non è pubblica', () => {
  const t = fixture();
  try {
    t.w.renderGestionaleSpotlight([{id: 'toi', name: 'Turni Operai Italia', visiblePublic: false}]);
    assert.equal(t.box.hidden, true);
    assert.equal(t.box.childNodes.length, 0);
    t.w.renderGestionaleSpotlight([{id: 'manager', name: 'Simplex Manager'}]);
    assert.equal(t.box.hidden, true);
    assert.equal(t.box.childNodes.length, 0);
  } finally { t.dom.window.close(); }
});

test('non inventa un link demo e rifiuta URL non HTTPS', () => {
  const t = fixture();
  try {
    t.w.renderGestionaleSpotlight([{id: 'toi', name: 'Turni Operai Italia', webUrl: 'https://example.test/full', demoUrl: 'javascript:alert(1)'}]);
    assert.equal(t.box.querySelector('.spotlight-open-action'), null);
    assert.equal(t.box.querySelector('.spotlight-main-action').getAttribute('href'), '#app/toi');
  } finally { t.dom.window.close(); }
});

test('il nome viene inserito come testo e le icone non HTTPS usano il fallback', () => {
  const t = fixture();
  try {
    t.w.renderGestionaleSpotlight([{id: 'toi', name: 'Turni Operai Italia <img src=x onerror=alert(1)>', icon: 'javascript:alert(1)'}]);
    assert.equal(t.box.querySelector('h2 img'), null);
    assert.equal(t.box.querySelector('h2').textContent, 'Turni Operai Italia <img src=x onerror=alert(1)>');
    assert.equal(t.box.querySelector('.spotlight-icon').getAttribute('src'), 'https://simplexapp.it/assets/logo.png');
  } finally { t.dom.window.close(); }
});

test('la homepage e-commerce non carica il vecchio riquadro promozionale delle app', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  assert.ok(!html.includes('id="gestionaleSpotlight"'));
  assert.ok(!html.includes('gestionale-spotlight.js'));
  assert.ok(!html.includes('gestionale-spotlight.css'));
  assert.ok(!app.includes('renderGestionaleSpotlight'));
  assert.ok(!sw.includes('gestionale-spotlight.js'));
  assert.ok(!sw.includes('gestionale-spotlight.css'));
});
