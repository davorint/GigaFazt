"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { DateField } from "@/components/surveys/SurveyFields"
import { localToday } from "@/lib/clients/from-lead"
import type { Installation } from "@/lib/installs/model"
import { waitingUploads, type PendingUpload } from "@/lib/installs/outbox"
import { cancelUpload, runUpload, startUpload } from "@/lib/installs/upload"
import { fetchMe } from "@/lib/team/me-client"
import { BTN } from "./InstallsApp"

type Video = { id: string; member: string; day: string; name: string; size: number; status: string; createdAt: string; deletedAt: string; deletedBy: string }
const API = "/api/interno/instalaciones/video"
const MAX = 50 * 1024 ** 3
const size = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1024 ** 2))} MB`)

/**
 * The day's body-cam videos (owner, 2026-11-28): upload one or more files (GoPro splits long recordings) straight to
 * R2, resumable; watch or save them; an admin deletes one at a time (kept listed with who). Says so plainly while R2
 * isn't configured.
 */
export function VideoPanel({ jobs }: { jobs: Installation[] }) {
  const t = useTranslations("instalaciones.video")
  const [day, setDay] = useState(localToday())
  const [on, setOn] = useState<boolean | null>(null)
  const [videos, setVideos] = useState<Video[]>([])
  const [paused, setPaused] = useState<PendingUpload[]>([])
  const [progress, setProgress] = useState<{ name: string; pct: number } | null>(null)
  const [msg, setMsg] = useState("")
  const [admin, setAdmin] = useState(false)
  const [asking, setAsking] = useState("")
  const [watching, setWatching] = useState<{ id: string; url: string } | null>(null)
  const abort = useRef<AbortController | null>(null)
  // "Cancelar" drops the upload; "Pausar" (or no signal) keeps it to go on later.
  const cancelling = useRef(false)

  const load = useCallback(async () => {
    const r = await fetch(`${API}?dia=${day}`, { cache: "no-store" }).catch(() => null)
    if (!r) return
    const b = (await r.json().catch(() => ({}))) as { on?: boolean; videos?: Video[]; error?: string }
    setOn(b.on === false || b.error === "r2-off" ? false : r.ok)
    setVideos(b.videos ?? [])
  }, [day])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reloads the list when the day changes (the request's result is external data)
    void load()
  }, [load])
  useEffect(() => {
    void fetchMe().then((m) => setAdmin(!!m.access?.admin || !!m.member?.admin))
    void waitingUploads().then(setPaused)
  }, [])

  const run = async (u: PendingUpload) => {
    abort.current = new AbortController()
    cancelling.current = false
    let pct = 0
    try {
      await runUpload(u, (sent) => setProgress({ name: u.name, pct: (pct = Math.floor((sent / u.size) * 100)) }), abort.current.signal)
      setMsg(t("done"))
    } catch {
      if (cancelling.current) {
        await cancelUpload(u)
        setMsg(t("cancelled", { name: u.name }))
      } else setMsg(t("paused", { name: u.name, pct }))
    } finally {
      setProgress(null)
      setPaused(await waitingUploads())
      void load()
    }
  }
  const pick = async (files: File[]) => {
    const today = jobs.filter((j) => j.date === day).map((j) => j.id)
    for (const f of files) {
      if (f.size > MAX) {
        setMsg(t("tooBig", { name: f.name }))
        continue
      }
      try {
        await run(await startUpload(f, day, today))
      } catch {
        setMsg(t("failed", { name: f.name }))
      }
    }
  }
  const watch = async (id: string, download: boolean) => {
    const r = await fetch(`${API}?ver=${id}${download ? "&descargar=1" : ""}`, { cache: "no-store" }).catch(() => null)
    const b = r?.ok ? ((await r.json()) as { url: string }) : null
    if (!b) return
    if (download) window.location.assign(b.url)
    else setWatching({ id, url: b.url })
  }
  const remove = async (id: string) => {
    setAsking("")
    const r = await fetch(`${API}?id=${id}`, { method: "DELETE" }).catch(() => null)
    if (r?.ok) void load()
  }

  return (
    <section aria-labelledby="video-title" className="grid gap-3 rounded-2xl border border-white/10 p-4 sm:p-5">
      <h2 id="video-title" className="text-lg font-medium text-foreground">
        {t("title")}
      </h2>
      <p className="text-sm text-zinc-300">{t("intro")}</p>
      {on === false ? (
        <p role="status" className="rounded-lg border border-amber-300/30 px-3 py-2 text-sm text-amber-100">
          {t("off")}
        </p>
      ) : (
        <>
          <div className="grid max-w-xs gap-3">
            <DateField label={t("day")} value={day} onChange={(d) => d && setDay(d)} />
          </div>
          <div className="grid gap-1">
            <label className={`${BTN} cursor-pointer ${progress ? "pointer-events-none opacity-40" : ""}`}>
              {t("pick")}
              <input
                type="file"
                accept="video/*"
                multiple
                disabled={!!progress || on === null}
                className="sr-only"
                onChange={(e) => {
                  const files = e.target.files ? Array.from(e.target.files) : []
                  // Cleared so the same file can be picked again (after a cancel or a failure).
                  e.target.value = ""
                  void pick(files)
                }}
              />
            </label>
            <p className="text-xs text-zinc-400">{t("pickHint")}</p>
          </div>
          {progress && (
            <div role="status" className="grid gap-1">
              <p className="text-sm text-zinc-200">{t("uploading", { name: progress.name, pct: progress.pct })}</p>
              <progress max={100} value={progress.pct} className="h-2 w-full max-w-md accent-white" aria-label={progress.name} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className={BTN} onClick={() => abort.current?.abort()}>
                  {t("pause")}
                </button>
                <button
                  type="button"
                  className={BTN}
                  onClick={() => {
                    cancelling.current = true
                    abort.current?.abort()
                  }}
                >
                  {t("cancel")}
                </button>
              </div>
            </div>
          )}
          {!progress &&
            paused.map((u) => (
              <div key={u.id} className="flex flex-wrap items-center gap-2 text-sm text-amber-100">
                <span>{t("paused", { name: u.name, pct: Math.floor(((u.parts.length * u.partSize) / u.size) * 100) })}</span>
                <button type="button" className={BTN} onClick={() => void run(u)}>
                  {t("resume")}
                </button>
                <button type="button" className={BTN} onClick={() => void cancelUpload(u).then(async () => setPaused(await waitingUploads()))}>
                  {t("cancel")}
                </button>
              </div>
            ))}
          {msg && <p className="text-sm text-zinc-200">{msg}</p>}
          <h3 className="text-sm text-zinc-100">{t("list", { day })}</h3>
          {!videos.length && <p className="text-sm text-zinc-400">{t("none")}</p>}
          <ul className="grid gap-2">
            {videos.map((v) => (
              <li key={v.id} className="grid gap-2 rounded-xl border border-white/10 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className={`text-sm ${v.deletedAt ? "text-zinc-500 line-through" : "text-zinc-100"}`}>{v.name}</span>
                  <span className="font-mono text-xs text-zinc-400">{t("by", { who: v.member || "—", size: size(v.size) })}</span>
                </div>
                {v.deletedAt ? (
                  <p className="text-xs text-zinc-400">{t("deleted", { who: v.deletedBy || "—" })}</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={BTN} onClick={() => void watch(v.id, false)}>
                      {t("watch")}
                    </button>
                    <button type="button" className={BTN} onClick={() => void watch(v.id, true)}>
                      {t("download")}
                    </button>
                    {admin &&
                      (asking === v.id ? (
                        <span className="flex flex-wrap items-center gap-2 text-sm text-zinc-200">
                          {t("confirmDelete", { name: v.name })}
                          <button type="button" className={`${BTN} border-red-400/50 text-red-200`} onClick={() => void remove(v.id)}>
                            {t("yes")}
                          </button>
                          <button type="button" autoFocus className={BTN} onClick={() => setAsking("")}>
                            {t("no")}
                          </button>
                        </span>
                      ) : (
                        <button type="button" className={BTN} onClick={() => setAsking(v.id)}>
                          {t("delete")}
                        </button>
                      ))}
                  </div>
                )}
                {watching?.id === v.id && <video src={watching.url} controls playsInline preload="metadata" className="w-full max-w-2xl rounded-lg border border-white/10" aria-label={v.name} />}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}
