export const palette = [
  ['Rosso','#c62828'],['Corallo','#e45b52'],['Arancione','#ed7924'],['Ambra','#d99b16'],
  ['Giallo','#f3cf42'],['Lime','#91b936'],['Verde','#27834c'],['Salvia','#87a98a'],
  ['Menta','#49b49a'],['Petrolio','#087f75'],['Turchese','#159bb0'],['Azzurro','#5aa9e6'],
  ['Blu','#176be5'],['Blu notte','#24344b'],['Indaco','#4647a8'],['Viola','#7545aa'],
  ['Lilla','#ae8bd0'],['Fucsia','#c12b77'],['Rosa','#dd83a4'],['Bordeaux','#862f46'],
  ['Marrone','#80513b'],['Sabbia','#c8a781'],['Grigio','#7c8797'],['Antracite','#30343b'],
  ['Nero','#171717'],['Bianco','#ffffff'],['Avorio','#f5f1e8'],['Grigio chiaro','#d9dee5']
]
export function slugFromName(name) {
  const clean = name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,50).replace(/-+$/,'')
  if (!name.trim()) return ''
  return clean.length >= 3 ? clean : (clean ? clean+'-negozio' : 'negozio')
}
export function slugWithSuffix(slug, suffix) {
  return slug.slice(0,49-String(suffix).length).replace(/-+$/,'')+'-'+suffix
}
export function contrastColor(hex) {
  const rgb = hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
  return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2] > .179 ? '#171717' : '#ffffff'
}
