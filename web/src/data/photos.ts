// Фото прогресса: уменьшение на устройстве, локальный файл как офлайн-копия, загрузка на сервер —
// делом синхронизации. Фото приватные: лежат на сервере владельца и отдаются только его аккаунту.
import {useEffect, useState} from 'react'
import {uid, type Photo} from '../domain/types'
import {mediaUrl} from './api'
import type {Store} from './store'

const MAX_SIDE = 1600
const QUALITY = 0.85

function encode(source: CanvasImageSource, width: number, height: number, quality: number) {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Браузер не смог обработать фото.')
  context.drawImage(source, 0, 0, canvas.width, canvas.height)
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('Браузер не смог сохранить фото.'))), 'image/jpeg', quality))
}

/** Уменьшает до 1600 px по длинной стороне и пересохраняет в JPEG; поворот из EXIF учитывается. */
export async function downscale(file: Blob): Promise<Blob> {
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file, {imageOrientation: 'from-image'}) }
  catch { throw new Error('Не удалось прочитать фото. Подойдут JPEG, PNG и WebP.') }
  try { return await encode(bitmap, bitmap.width, bitmap.height, QUALITY) }
  finally { bitmap.close() }
}

/** Добавляет фото в галерею. Возвращает id записи. */
export async function addPhoto(store: Store, file: Blob, date: string, note?: string) {
  const blob = await downscale(file)
  const id = uid(), record = uid()
  await store.saveBlob(id, blob)
  const data: Photo = {date, mediaId: id}
  if (note?.trim()) data.note = note.trim()
  await store.put('photo', record, data)
  if (store.writeError) throw new Error('Не удалось сохранить фото на устройство: похоже, закончилось место.')
  return record
}

/** Удаляет запись, локальный файл и, если есть сеть, файл на сервере. */
export async function removePhoto(store: Store, id: string) {
  const photo = store.get('photo', id)
  if (!photo) return
  await store.put('photo', id, null)
  await store.dropBlob(photo.mediaId)
  if (!navigator.onLine) return
  try {
    await fetch(mediaUrl(photo.mediaId), {method: 'DELETE', credentials: 'same-origin', headers: {'X-Gym': '1'}, signal: AbortSignal.timeout(20_000)})
  } catch { /* файл без записи никому не виден; сервер уберёт его при удалении аккаунта */ }
}

export type PhotoSource = {url?: string; local: boolean; loading: boolean}
/** Адрес картинки: сначала файл с устройства (работает офлайн), иначе — с сервера. */
export function usePhotoUrl(store: Store, mediaId: string | undefined): PhotoSource {
  const [source, setSource] = useState<PhotoSource>({local: false, loading: true})
  useEffect(() => {
    if (!mediaId) { setSource({local: false, loading: false}); return }
    let live = true, objectUrl = ''
    setSource({local: false, loading: true})
    store.blob(mediaId).then(entry => {
      if (!live) return
      if (entry) { objectUrl = URL.createObjectURL(entry.blob); setSource({url: objectUrl, local: true, loading: false}) }
      else setSource({url: mediaUrl(mediaId), local: false, loading: false})
    }, () => { if (live) setSource({url: mediaUrl(mediaId), local: false, loading: false}) })
    return () => { live = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [store, mediaId])
  return source
}

export const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(blob)
})
export function dataUrlToBlob(dataUrl: string): Blob {
  const [head, body = ''] = dataUrl.split(',')
  const mime = /^data:([^;]+)/.exec(head)?.[1] || 'image/jpeg'
  const binary = atob(body), bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], {type: mime})
}

/**
 * Файл фото для резервной копии: с устройства, а если его здесь нет — картинка с сервера,
 * прочитанная через <img> (без отдельного сетевого кода). Нет ни там, ни там — undefined.
 */
export async function photoFile(store: Store, mediaId: string): Promise<Blob | undefined> {
  const entry = await store.blob(mediaId).catch(() => undefined)
  if (entry) return entry.blob
  if (!navigator.onLine) return undefined
  try {
    const image = new Image()
    image.decoding = 'async'
    image.src = mediaUrl(mediaId)
    await image.decode()
    return await encode(image, image.naturalWidth, image.naturalHeight, 0.92)
  } catch { return undefined }
}
