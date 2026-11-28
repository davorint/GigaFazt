/**
 * The body-cam videos' store (owner, 2026-11-28: Cloudflare R2, kept forever). Big files go from the phone straight to
 * R2 by S3 multipart upload with presigned part URLs: the server only signs and records (the host takes 4.5 MB per
 * request, and every byte through a function would cost invocations). Signing with aws4fetch (SigV4, service s3,
 * region auto). Env: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET; without them `r2On()` is false.
 * The bucket needs CORS for PUT from the site's origin with ETag exposed (docs/PROGRESS.md). Server code only.
 */
import "server-only"
import { AwsClient } from "aws4fetch"

export const PART_BYTES = 64 * 1024 * 1024
export const MAX_VIDEO_BYTES = 50 * 1024 ** 3
const EXPIRES = 3600

export const r2On = () => !!(process.env.R2_ACCOUNT_ID && process.env.R2_ACCESS_KEY_ID && process.env.R2_SECRET_ACCESS_KEY && process.env.R2_BUCKET)

let client: AwsClient | null = null
const aws = () => (client ??= new AwsClient({ accessKeyId: process.env.R2_ACCESS_KEY_ID ?? "", secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? "", service: "s3", region: "auto" }))
const objectUrl = (key: string) => `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${process.env.R2_BUCKET}/${key.split("/").map(encodeURIComponent).join("/")}`

async function call(url: string, init: RequestInit): Promise<string> {
  const r = await aws().fetch(url, init)
  const body = await r.text()
  if (!r.ok) throw new Error(`r2 ${r.status}: ${body.slice(0, 120)}`)
  return body
}

const tag = (xml: string, name: string) => xml.match(new RegExp(`<${name}>([^<]+)</${name}>`))?.[1] ?? ""
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")

export async function createUpload(key: string, mime: string): Promise<string> {
  const id = tag(await call(`${objectUrl(key)}?uploads`, { method: "POST", headers: { "content-type": mime } }), "UploadId")
  if (!id) throw new Error("r2: no UploadId")
  return id
}

/** Presigned PUT URLs for the given part numbers (1-based), valid one hour. */
export async function signParts(key: string, uploadId: string, parts: number[]): Promise<Record<number, string>> {
  const out: Record<number, string> = {}
  for (const n of parts) {
    const u = new URL(objectUrl(key))
    u.searchParams.set("partNumber", String(n))
    u.searchParams.set("uploadId", uploadId)
    u.searchParams.set("X-Amz-Expires", String(EXPIRES))
    out[n] = (await aws().sign(u.toString(), { method: "PUT", aws: { signQuery: true } })).url
  }
  return out
}

export async function completeUpload(key: string, uploadId: string, parts: { n: number; etag: string }[]): Promise<void> {
  const xml = `<CompleteMultipartUpload>${[...parts].sort((a, b) => a.n - b.n).map((p) => `<Part><PartNumber>${p.n}</PartNumber><ETag>${esc(p.etag)}</ETag></Part>`).join("")}</CompleteMultipartUpload>`
  await call(`${objectUrl(key)}?uploadId=${encodeURIComponent(uploadId)}`, { method: "POST", headers: { "content-type": "application/xml" }, body: xml })
}

export async function abortUpload(key: string, uploadId: string): Promise<void> {
  await call(`${objectUrl(key)}?uploadId=${encodeURIComponent(uploadId)}`, { method: "DELETE" }).catch(() => undefined)
}

export async function deleteObject(key: string): Promise<void> {
  await call(objectUrl(key), { method: "DELETE" })
}

/** A presigned GET to watch (inline) or save the video, valid one hour. */
export async function viewUrl(key: string, name: string, download: boolean): Promise<string> {
  const u = new URL(objectUrl(key))
  u.searchParams.set("X-Amz-Expires", String(EXPIRES))
  if (download) u.searchParams.set("response-content-disposition", `attachment; filename*=UTF-8''${encodeURIComponent(name)}`)
  return (await aws().sign(u.toString(), { method: "GET", aws: { signQuery: true } })).url
}
