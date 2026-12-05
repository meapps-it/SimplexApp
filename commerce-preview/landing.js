import { $, db, notice, result, values } from './commerce.js'

const form = $('home-login')
const submit = form.querySelector('button')
const panel = new URL(form.action)
const admin = new URL('super-admin.html', panel)

function showSession(session) {
  const signedIn = Boolean(session)
  $('access-label').textContent = signedIn ? 'Il mio pannello' : 'Accedi'
  $('access-title').textContent = signedIn ? 'Il tuo account.' : 'Accedi al gestionale.'
  form.hidden = signedIn
  if (signedIn) form.reset()
  $('home-session').hidden = !signedIn
  $('session-email').textContent = session?.user.email || ''
  form.parentElement.querySelector('.login-links').hidden = signedIn
}

if (db) {
  db.auth.onAuthStateChange((_event, session) => showSession(session))
  submit.disabled = false
  form.addEventListener('submit', async event => {
    event.preventDefault()
    submit.disabled = true
    notice('')
    try {
      await result(db.auth.signInWithPassword(values(form)))
      const { error } = await db.rpc('commerce_admin_overview')
      if (error && error.code !== '42501') throw error
      location.assign(error ? panel : admin)
    } catch (error) {
      const messages = {
        invalid_credentials: 'Email o password errata.',
        email_not_confirmed: 'Conferma l’indirizzo email prima di accedere.'
      }
      notice(messages[error.code] || 'Accesso al pannello non riuscito. Riprova.', true)
    } finally {
      submit.disabled = false
    }
  })
  $('home-logout').onclick = async event => {
    const button = event.currentTarget
    button.disabled = true
    try {
      await result(db.auth.signOut({ scope: 'local' }))
      notice('Sei uscito.')
    } catch {
      notice('Uscita non riuscita. Riprova.', true)
    } finally {
      button.disabled = false
    }
  }
} else {
  notice('Accedi dalla pagina del gestionale.', true)
}

window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })
