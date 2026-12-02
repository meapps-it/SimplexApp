import { cp, readFile, writeFile } from 'node:fs/promises'
import { resolve, join } from 'node:path'

const [checkout] = process.argv.slice(2)
if (!checkout) throw new Error('Uso: node build-home-release.mjs <checkout-main>')

const root = resolve(checkout)
const commerce = join(root, 'commerce')
const build = new URL('./dist/', import.meta.url)
const legacyApps = await readFile(join(root, 'applicazioni.html'), 'utf8')
if (!legacyApps.includes('id="adminLogin"')) throw new Error('Accesso amministrativo esistente non trovato.')

const config = await readFile(join(commerce, 'commerce-config.json'), 'utf8')
const { url, publishableKey } = JSON.parse(config)
if (new URL(url).protocol !== 'https:' || !publishableKey?.startsWith('sb_publishable_')) {
  throw new Error('Configurazione Commerce non valida.')
}

const home = (await readFile(new URL('index.html', build), 'utf8'))
  .replace('content="noindex,nofollow"', 'content="index,follow"')
  .replace('<title>', '<meta name="description" content="Crea il tuo negozio online e gestisci vetrina, prodotti, clienti e ordini con SimplexApp.">\n  <link rel="canonical" href="https://simplexapp.it/">\n  <title>')
  .replace(/(href|src|action)="\.\/([^"]+)"/g, (_match, attribute, path) => `${attribute}="${path === 'index.html' ? './' : './commerce/' + path}"`)
  .replace('<span>Ambiente di prova</span>', '<nav aria-label="Amministrazione"><a class="access" href="./commerce/super-admin.html">Super Admin Commerce</a> <a class="access" href="./applicazioni.html#admin">Amministrazione app</a></nav>')
  .replace('content="./commerce-config.json"', 'content="./commerce/commerce-config.json"')
  .replace('</head>', '  <script defer src="./commerce-legacy-links.js"></script>\n</head>')

await cp(build, commerce, {
  recursive: true,
  filter: path => !path.endsWith('/commerce-config.json')
})
for (const page of ['gestionale.html', 'catalogo.html', 'demo.html', 'vetrine-demo.html', 'super-admin.html']) {
  const path = join(commerce, page)
  const html = await readFile(path, 'utf8')
  await writeFile(path, html.replaceAll('href="./index.html#', 'href="../#').replaceAll('href="./index.html"', 'href="../"'))
}
await writeFile(join(root, 'index.html'), home)
