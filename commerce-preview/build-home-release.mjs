import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'

const [legacyRoot, destination, configFile] = process.argv.slice(2)
if (!legacyRoot || !destination || !configFile) {
  throw new Error('Uso: node build-home-release.mjs <checkout-main> <nuova-cartella> <commerce-config.json>')
}

const source = resolve(legacyRoot)
const output = resolve(destination)
const build = new URL('./dist/', import.meta.url)
const legacyHome = await readFile(join(source, 'index.html'), 'utf8')
if (!legacyHome.includes('id="adminLogin"')) throw new Error('Accesso amministrativo esistente non trovato.')

const config = JSON.parse(await readFile(resolve(configFile), 'utf8'))
const url = new URL(config.url)
if (url.protocol !== 'https:' || !config.publishableKey?.startsWith('sb_publishable_')) {
  throw new Error('Configurazione Commerce non valida. Sono richiesti URL HTTPS e chiave pubblicabile.')
}

let home = await readFile(new URL('index.html', build), 'utf8')
home = home.replace('content="noindex,nofollow"', 'content="index,follow"')
  .replace('<title>', '<meta name="description" content="Crea il tuo negozio online e gestisci vetrina, prodotti, clienti e ordini con SimplexApp.">\n  <link rel="canonical" href="https://simplexapp.it/">\n  <title>')
  .replace(/(href|src|action)="\.\/([^"]+)"/g, (_match, attribute, path) => `${attribute}="${path === 'index.html' ? './' : './commerce/' + path}"`)
  .replace('<span>Ambiente di prova</span>', '<a class="access" href="./applicazioni.html#admin">Amministrazione SimplexApp</a>')
  .replace('content="./commerce-config.json"', 'content="./commerce/commerce-config.json"')
  .replace('</head>', '  <script defer src="./commerce-legacy-links.js"></script>\n</head>')

await mkdir(output)
await cp(source, output, {
  recursive: true,
  filter: path => !['.git', '.github', 'node_modules', 'preview-dist'].includes(path.slice(source.length + 1).split('/')[0])
})
await cp(build, join(output, 'commerce'), { recursive: true })
for (const page of ['gestionale.html', 'catalogo.html', 'demo.html']) {
  const path = join(output, 'commerce', page)
  const html = await readFile(path, 'utf8')
  await writeFile(path, html.replaceAll('href="./index.html"', 'href="../"'))
}
await writeFile(join(output, 'commerce', 'commerce-config.json'), JSON.stringify({
  url: url.origin,
  publishableKey: config.publishableKey
}) + '\n')
await writeFile(join(output, 'applicazioni.html'), legacyHome)
await writeFile(join(output, 'commerce-legacy-links.js'), `const legacyHash = /^#(?:admin|catalogo|preferiti|app\\/.*)$/
if (legacyHash.test(location.hash)) {
  location.replace('./applicazioni.html' + location.search + location.hash)
}
`)
await writeFile(join(output, 'index.html'), home)
