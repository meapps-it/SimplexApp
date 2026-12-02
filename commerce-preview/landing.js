import { $, db, notice, result, values } from './commerce.js'

const form = $('home-login')
const submit = form.querySelector('button')
if (db) {
  submit.disabled = false
  form.addEventListener('submit', async event => {
    event.preventDefault()
    submit.disabled = true
    notice('')
    try {
      await result(db.auth.signInWithPassword(values(form)))
      location.assign(form.action)
    } catch (error) {
      const messages = {
        invalid_credentials: 'Email o password errata.',
        email_not_confirmed: 'Conferma l’indirizzo email prima di accedere.'
      }
      notice(messages[error.code] || 'Accesso non riuscito. Riprova tra poco.', true)
      submit.disabled = false
    }
  })
} else {
  notice('Accedi dalla pagina del gestionale.', true)
}
