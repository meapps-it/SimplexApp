import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

test('Apri demo non ripiega sulla versione completa quando il link demo manca', () => {
  const dom = new JSDOM('<section id="gestionaleSpotlight"></section>', {
    url: 'https://simplexapp.it/', runScripts: 'outside-only'
  });
  const w = dom.window;
  w.onlineURL = value => /^https:\/\/[^\s]+$/i.test(value || '') ? value : '';
  w.esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  w.safeIcon = value => /^https:\/\//i.test(value || '') ? value : 'https://simplexapp.it/assets/logo.png';
  w.eval(readFileSync(new URL('../gestionale-spotlight.js', import.meta.url), 'utf8'));
  try {
    w.renderGestionaleSpotlight([{id: 'toi', name: 'Turni Operai Italia', webUrl: 'https://example.test/full'}]);
    assert.equal(w.document.querySelector('.spotlight-open-action'), null);
    assert.ok(w.document.querySelector('.spotlight-main-action'));
    assert.equal(w.document.querySelector('.spotlight-main-action').getAttribute('href'), '#app/toi');
  } finally { dom.window.close(); }
});
