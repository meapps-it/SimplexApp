import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';

const script = readFileSync(new URL('../gestionale-spotlight.js', import.meta.url), 'utf8');
function fixture() {
  const dom = new JSDOM('<main><section id="gestionaleSpotlight" hidden aria-labelledby="gestionaleSpotlightTitle"></section></main>', {
    url:'https://simplexapp.it/',runScripts:'outside-only'
  });
  const w = dom.window, d = w.document;
  w.esc = value => String(value ?? '').replace(/[&<>"']/g, char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  w.safeIcon = value => /^https:\/\//.test(value||'')?value:'https://simplexapp.it/assets/logo.png';
  w.onlineURL = value => /^https:\/\/[^\s]+$/.test(value||'')?value:'';
  w.eval(script);
  return {dom,w,d,box:d.getElementById('gestionaleSpotlight')};
}
test('il riquadro mostra Turni Operai Italia, con il link demo se disponibile',()=>{
  const t=fixture();
  try {
    t.w.renderGestionaleSpotlight([
      {id:'vg',name:'Gestionale V&G',featured:true},
      {id:'toi',name:'Turni Operai Italia',demoUrl:'https://example.test/demo'}
    ]);
    assert.equal(t.box.hidden,false);
    assert.equal(t.box.querySelector('h2').textContent,'Turni Operai Italia');
    assert.equal(t.box.querySelector('.spotlight-main-action').getAttribute('href'),'#app/toi');
    assert.equal(t.box.querySelector('.spotlight-open-action').href,'https://example.test/demo');
    assert.match(t.box.querySelector('.spotlight-open-action').textContent,/APRI DEMO/);
    assert.match(t.box.querySelector('.spotlight-screenshot').getAttribute('src'),/turni-operai-banner/);
  } finally {t.dom.window.close();}
});
test('il riquadro si nasconde se manca la scheda pubblica',()=>{
  const t=fixture();
  try {
    t.w.renderGestionaleSpotlight([{id:'toi',name:'Turni Operai Italia',visiblePublic:false}]);
    assert.equal(t.box.hidden,true);
    assert.equal(t.box.childNodes.length,0);
    t.w.renderGestionaleSpotlight([{id:'toi',name:'Turni Operai Italia'}]);
    assert.equal(t.box.hidden,false);
    t.w.renderGestionaleSpotlight([{id:'vg',name:'Gestionale V&G'}]);
    assert.equal(t.box.hidden,true);
    assert.equal(t.box.childNodes.length,0);
  } finally {t.dom.window.close();}
});
test('nome e icona non possono iniettare HTML',()=>{
  const t=fixture();
  try {
    t.w.renderGestionaleSpotlight([{id:'toi',name:'Turni <img src=x onerror=alert(1)>',icon:'javascript:alert(1)'}]);
    assert.equal(t.box.querySelectorAll('h2 img').length,0);
    assert.equal(t.box.querySelector('h2').textContent,'Turni <img src=x onerror=alert(1)>');
    assert.equal(t.box.querySelector('.spotlight-icon').getAttribute('src'),'https://simplexapp.it/assets/logo.png');
  } finally {t.dom.window.close();}
});
test('solo home pubblica, aggiornamento al render, inclusione nel cache offline',()=>{
  const html=readFileSync(new URL('../applicazioni.html',import.meta.url),'utf8');
  const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
  const sw=readFileSync(new URL('../sw.js',import.meta.url),'utf8');
  assert.match(html,/id="gestionaleSpotlight"[^>]+hidden/);
  assert.ok(html.indexOf('id="gestionaleSpotlight"')<html.indexOf('id="catalogGrid"'));
  assert.ok(html.indexOf('id="gestionaleSpotlight"')<html.indexOf('id="detailView"'));
  const scriptPath = html.match(/gestionale-spotlight\.js\?v=\d+/)?.[0];
  assert.ok(scriptPath);
  assert.ok(html.indexOf(scriptPath)<html.search(/src="app\.js\?v=\d+/));
  assert.match(app,/renderGestionaleSpotlight\?\.\(a\)/);
  assert.ok(sw.includes(scriptPath));
  assert.match(sw,/gestionale-spotlight\.css\?v=\d+/);
  assert.match(sw,/app\.js\?v=\d+/);
});
