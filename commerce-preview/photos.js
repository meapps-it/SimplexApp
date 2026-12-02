import { db, result } from './commerce.js'

const types = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/avif': 'avif' }

export async function uploadPhoto(file) {
  const extension = types[file.type]
  if (!extension || file.size > 8 * 1024 * 1024) {
    throw { code: 'invalid_photo' }
  }
  const { session } = await result(db.auth.getSession())
  const path = session.user.id + '/' + crypto.randomUUID() + '.' + extension
  await result(db.storage.from('commerce-images').upload(path, file))
  return path
}

export async function photoUrls(paths) {
  const unique = [...new Set(paths.filter(Boolean))]
  if (!unique.length) return new Map()
  const { data } = await db.storage.from('commerce-images').createSignedUrls(unique, 300)
  return new Map((data || []).filter(file => file.signedUrl).map(file => [file.path, file.signedUrl]))
}

export function previewPhoto(input, preview) {
  let localUrl
  const picker = input.closest('.photo-picker')
  const filename = picker.querySelector('[data-photo-filename]')
  picker.querySelector('[data-photo-picker]').addEventListener('click', () => input.click())
  function show(url) {
    if (localUrl) URL.revokeObjectURL(localUrl)
    localUrl = undefined
    filename.textContent = input.files[0]?.name || ''
    preview.hidden = !url
    if (url) preview.src = url
    else preview.removeAttribute('src')
  }
  input.addEventListener('change', () => {
    const file = input.files[0]
    if (!file) return
    const url = URL.createObjectURL(file)
    show(url)
    localUrl = url
  })
  return show
}
