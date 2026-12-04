import { describe, expect, it, vi } from 'vitest'
import {
  bareMimeType,
  parseOwnStoragePublicUrl,
  resolveOwnMediaId,
  uploadMediaToMeta,
} from './meta-media-upload'

const SUPA = 'http://172.23.4.23:8000'
const OWN =
  'http://172.23.4.23:8000/storage/v1/object/public/chat-media/account-1/1700000000-captura%20uno.png'

function okFetch(id = 'media-123') {
  return vi.fn(async () => new Response(JSON.stringify({ id }), { status: 200 }))
}

describe('parseOwnStoragePublicUrl', () => {
  it('extracts bucket and decoded path from our own public URL', () => {
    expect(parseOwnStoragePublicUrl(OWN, SUPA)).toEqual({
      bucket: 'chat-media',
      path: 'account-1/1700000000-captura uno.png',
    })
  })

  it('tolerates a trailing slash on the Supabase URL', () => {
    expect(parseOwnStoragePublicUrl(OWN, `${SUPA}/`)?.bucket).toBe('chat-media')
  })

  it('ignores other hosts, ports and non-public paths', () => {
    expect(parseOwnStoragePublicUrl('https://cdn.example.com/a.png', SUPA)).toBeNull()
    expect(
      parseOwnStoragePublicUrl(OWN.replace(':8000', ':9000'), SUPA),
    ).toBeNull()
    expect(
      parseOwnStoragePublicUrl(`${SUPA}/storage/v1/object/sign/chat-media/a.png`, SUPA),
    ).toBeNull()
    expect(parseOwnStoragePublicUrl(`${SUPA}/storage/v1/object/public/chat-media/`, SUPA)).toBeNull()
  })

  it('returns null for bad input', () => {
    expect(parseOwnStoragePublicUrl('not a url', SUPA)).toBeNull()
    expect(parseOwnStoragePublicUrl(OWN, undefined)).toBeNull()
  })
})

describe('bareMimeType', () => {
  it('strips parameters', () => {
    expect(bareMimeType('audio/ogg; codecs=opus')).toBe('audio/ogg')
    expect(bareMimeType('IMAGE/PNG')).toBe('image/png')
    expect(bareMimeType(undefined)).toBe('')
  })
})

describe('uploadMediaToMeta', () => {
  it('posts multipart to /{phone}/media and returns the id', async () => {
    const fetchImpl = okFetch('m-1')
    const id = await uploadMediaToMeta({
      phoneNumberId: 'P1',
      accessToken: 'TOKEN',
      file: new Blob(['x'], { type: 'image/png' }),
      filename: 'a.png',
      mimeType: 'image/png',
      fetchImpl,
    })
    expect(id).toBe('m-1')
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://graph.facebook.com/v21.0/P1/media')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer TOKEN')
    const form = init.body as FormData
    expect(form.get('messaging_product')).toBe('whatsapp')
    expect(form.get('type')).toBe('image/png')
    expect((form.get('file') as File).name).toBe('a.png')
  })

  it('throws with Meta’s message on failure', async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: { message: 'bad type' } }), { status: 400 }),
    )
    await expect(
      uploadMediaToMeta({
        phoneNumberId: 'P1',
        accessToken: 'T',
        file: new Blob(['x']),
        filename: 'a',
        mimeType: 'image/png',
        fetchImpl,
      }),
    ).rejects.toThrow(/400.*bad type/)
  })
})

describe('resolveOwnMediaId', () => {
  it('returns null and does nothing for foreign URLs', async () => {
    const download = vi.fn()
    const fetchImpl = okFetch()
    const id = await resolveOwnMediaId({
      mediaUrl: 'https://cdn.example.com/a.png',
      phoneNumberId: 'P1',
      accessToken: 'T',
      supabaseUrl: SUPA,
      download,
      fetchImpl,
    })
    expect(id).toBeNull()
    expect(download).not.toHaveBeenCalled()
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('downloads our object and uploads it with its bare type and file name', async () => {
    const download = vi.fn(async () => new Blob(['ogg'], { type: 'audio/ogg; codecs=opus' }))
    const fetchImpl = okFetch('m-9')
    const id = await resolveOwnMediaId({
      mediaUrl: `${SUPA}/storage/v1/object/public/chat-media/acc/nota.ogg`,
      phoneNumberId: 'P1',
      accessToken: 'T',
      supabaseUrl: SUPA,
      download,
      fetchImpl,
    })
    expect(id).toBe('m-9')
    expect(download).toHaveBeenCalledWith({ bucket: 'chat-media', path: 'acc/nota.ogg' })
    const form = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as FormData
    expect(form.get('type')).toBe('audio/ogg')
    expect((form.get('file') as File).name).toBe('nota.ogg')
  })

  it('refuses an object with no usable type', async () => {
    await expect(
      resolveOwnMediaId({
        mediaUrl: OWN,
        phoneNumberId: 'P1',
        accessToken: 'T',
        supabaseUrl: SUPA,
        download: async () => new Blob(['x']),
        fetchImpl: okFetch(),
      }),
    ).rejects.toThrow(/Unknown media type/)
  })
})

describe('sendMediaMessage with a media id', () => {
  it('sends { id } instead of { link }', async () => {
    const { sendMediaMessage } = await import('./meta-api')
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ messages: [{ id: 'wamid.1' }] }), { status: 200 }),
    )
    vi.stubGlobal('fetch', fetchMock)
    try {
      await sendMediaMessage({
        phoneNumberId: 'P1',
        accessToken: 'T',
        to: '51999999999',
        kind: 'image',
        link: OWN,
        mediaId: 'm-1',
        caption: 'hola',
      })
      const body = JSON.parse(
        (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body as string,
      )
      expect(body.image).toEqual({ id: 'm-1', caption: 'hola' })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
