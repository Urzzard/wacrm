// [Salesland] Send our own media to Meta by upload instead of by link.
//
// Upstream sends attachments as `{ link: <public Storage URL> }` and Meta
// downloads the file. Our Supabase is only reachable on the LAN
// (NEXT_PUBLIC_SUPABASE_URL=http://172.23.4.23:8000), so Meta's fetch is
// refused ("403 Blocked by fwdproxy destination filter", error 131053).
// Instead, the server downloads the object from Storage, uploads it to
// Meta's /{phone-number-id}/media endpoint and sends `{ id }`.
// URLs that aren't our own Storage (e.g. a public CDN in a Flow) keep
// using `link`.

const META_API_BASE = 'https://graph.facebook.com/v21.0'

export interface OwnStorageObject {
  bucket: string
  path: string
}

/**
 * If `url` is a public object URL of our own Supabase Storage, return its
 * bucket and path; otherwise null.
 */
export function parseOwnStoragePublicUrl(
  url: string,
  supabaseUrl: string | undefined,
): OwnStorageObject | null {
  if (!url || !supabaseUrl) return null
  let target: URL
  let base: URL
  try {
    target = new URL(url)
    base = new URL(supabaseUrl)
  } catch {
    return null
  }
  if (target.origin !== base.origin) return null
  const basePath = base.pathname.replace(/\/+$/, '')
  const prefix = `${basePath}/storage/v1/object/public/`
  if (!target.pathname.startsWith(prefix)) return null
  const rest = target.pathname.slice(prefix.length)
  const slash = rest.indexOf('/')
  if (slash <= 0 || slash === rest.length - 1) return null
  try {
    return {
      bucket: decodeURIComponent(rest.slice(0, slash)),
      path: decodeURIComponent(rest.slice(slash + 1)),
    }
  } catch {
    return null
  }
}

/** Meta wants a bare MIME type: "audio/ogg; codecs=opus" → "audio/ogg". */
export function bareMimeType(type: string | undefined | null): string {
  return (type ?? '').split(';')[0].trim().toLowerCase()
}

export interface UploadMediaToMetaArgs {
  phoneNumberId: string
  accessToken: string
  file: Blob
  filename: string
  mimeType: string
  fetchImpl?: typeof fetch
}

/** Upload a file to Meta's media endpoint and return its media id. */
export async function uploadMediaToMeta(args: UploadMediaToMetaArgs): Promise<string> {
  const { phoneNumberId, accessToken, file, filename, mimeType } = args
  const doFetch = args.fetchImpl ?? fetch
  const form = new FormData()
  form.append('messaging_product', 'whatsapp')
  form.append('type', mimeType)
  form.append('file', new Blob([file], { type: mimeType }), filename)

  const response = await doFetch(`${META_API_BASE}/${phoneNumberId}/media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}` },
    body: form,
  })
  let data: { id?: string; error?: { message?: string } } = {}
  try {
    data = await response.json()
  } catch {
    // non-JSON body: handled below
  }
  if (!response.ok || !data.id) {
    throw new Error(
      `Media upload to Meta failed (${response.status}): ${data.error?.message ?? 'no media id returned'}`,
    )
  }
  return data.id
}

export type DownloadStorageObject = (obj: OwnStorageObject) => Promise<Blob>

export interface ResolveOwnMediaIdArgs {
  mediaUrl: string
  phoneNumberId: string
  accessToken: string
  supabaseUrl: string | undefined
  download: DownloadStorageObject
  fetchImpl?: typeof fetch
}

/**
 * For a URL in our own Storage, upload the object to Meta and return the
 * media id. Returns null for any other URL (send it by link as upstream).
 */
export async function resolveOwnMediaId(args: ResolveOwnMediaIdArgs): Promise<string | null> {
  const obj = parseOwnStoragePublicUrl(args.mediaUrl, args.supabaseUrl)
  if (!obj) return null
  const blob = await args.download(obj)
  const mimeType = bareMimeType(blob.type)
  if (!mimeType || mimeType === 'application/octet-stream') {
    throw new Error(`Unknown media type for ${obj.path}`)
  }
  const filename = obj.path.split('/').pop() || 'file'
  return uploadMediaToMeta({
    phoneNumberId: args.phoneNumberId,
    accessToken: args.accessToken,
    file: blob,
    filename,
    mimeType,
    fetchImpl: args.fetchImpl,
  })
}
