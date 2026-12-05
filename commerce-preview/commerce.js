import { createClient } from '@supabase/supabase-js'

const configUrl = new URL(document.querySelector('meta[name="commerce-config"]')?.content || './commerce-config.json', location.href)
const config = await fetch(configUrl).then(response => response.ok ? response.json() : null).catch(() => null)
const storefront = document.body.classList.contains('storefront')
const storageKey = storefront ? 'simplexapp-commerce-buyer-auth' : 'simplexapp-commerce-auth'
const options = { auth: { storageKey, flowType: 'pkce' } }
const callback = new URL(location.href)
const callbackHash = new URLSearchParams(callback.hash.slice(1))
export const authCallback = {
  error: callback.searchParams.get('error_code') || callbackHash.get('error_code'),
  failed: callback.searchParams.has('error') || callbackHash.has('error'),
  hasCode: callback.searchParams.has('code')
}

const url = import.meta.env.VITE_COMMERCE_URL || config?.url
const publishableKey = import.meta.env.VITE_COMMERCE_PUBLISHABLE_KEY || config?.publishableKey
export const db = url && publishableKey ? createClient(url, publishableKey, options) : null
export const $ = id => document.getElementById(id)
export const money = cents => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format(cents / 100)
export const node = (tag, text) => Object.assign(document.createElement(tag), { textContent: text })
export const values = form => Object.fromEntries(new FormData(form))
export const cents = price => Math.round(Number(price) * 100)
export const field = (form, name) => form.elements.namedItem(name)
export const catalogLink = slug => './catalogo.html?negozio=' + encodeURIComponent(slug)
export const formatPrice = amount => amount == null ? '' : (amount / 100).toFixed(2)

export function notice(text, error = false) {
  $('notice').textContent = text
  $('notice').toggleAttribute('data-error', error)
}

export async function result(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

export function button(text, handler, type = 'secondary') {
  const element = node('button', text)
  element.type = 'button'
  element.className = type
  element.onclick = handler
  return element
}

export function image(url, alt) {
  if (!url || !url.startsWith('https://')) return null
  return Object.assign(document.createElement('img'), {
    src: url, alt, loading: 'lazy', referrerPolicy: 'no-referrer'
  })
}
