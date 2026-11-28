"use client"

import { useEffect, useId, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { TextField } from "@/components/mikrotik/TextField"
import { AreaField, PickField } from "@/components/surveys/SurveyFields"
import { shrink } from "@/lib/field/shrink"
import type { Installation } from "@/lib/installs/model"
import { parseDbm, WAVELENGTHS, type Limits, type Reading } from "@/lib/installs/reading"
import { sendReading, type SendResult } from "@/lib/installs/send"
import type { Point } from "@/lib/optical/tree"
import { newId } from "@/lib/survey/id"
import { BTN, PRIMARY } from "./InstallsApp"

/**
 * One reading: the dBm as the meter shows it, the wavelength, the meter photo (required) or "No se pudo medir" with
 * the reason; a correction names what it replaces and why. The phone's position goes with it when allowed. Without
 * signal it waits in the phone (lib/installs/send.ts).
 */
export function ReadingForm({ job, point, name, replaces, limits, onDone, onCancel }: { job: Installation; point: Point; name: string; replaces: Reading | null; limits: Limits; onDone: (r: SendResult | null) => void; onCancel: () => void }) {
  const t = useTranslations("instalaciones.reading")
  const photoId = useId()
  const [value, setValue] = useState("")
  const [wavelength, setWavelength] = useState("1490")
  const [photo, setPhoto] = useState<Blob | null>(null)
  const [preview, setPreview] = useState("")
  const [omitted, setOmitted] = useState(false)
  const [reason, setReason] = useState("")
  const [error, setError] = useState("")
  const [busy, setBusy] = useState(false)
  const where = useRef<{ lat: number; lng: number } | null>(null)
  // The phone's position, asked once (it may never answer, or be refused: the reading goes without it).
  useEffect(() => {
    try {
      navigator.geolocation?.getCurrentPosition((p) => (where.current = { lat: p.coords.latitude, lng: p.coords.longitude }), () => undefined, { timeout: 8000, maximumAge: 120_000 })
    } catch {
      // No location on this phone.
    }
  }, [])
  useEffect(() => () => (preview ? URL.revokeObjectURL(preview) : undefined), [preview])

  const submit = async () => {
    const dbm = omitted ? null : parseDbm(value)
    if (!omitted && dbm === null) return setError(t("dbmBad"))
    if (!omitted && !photo) return setError(t("photoMissing"))
    if ((omitted || replaces) && !reason.trim()) return setError(t("reasonMissing"))
    setError("")
    setBusy(true)
    const id = newId()
    const fields: Record<string, string> = {
      id,
      instalacion: job.id,
      sitio: job.siteId,
      elemento: point.nodeId,
      salida: String(point.output),
      en: point.at,
      onda: wavelength,
      medido: new Date().toISOString(),
      motivo: reason.trim(),
      ...(dbm !== null ? { dbm: String(dbm) } : {}),
      ...(omitted ? { omitido: "1" } : {}),
      ...(replaces ? { reemplaza: replaces.id } : {}),
      ...(where.current ? { lat: String(where.current.lat), lng: String(where.current.lng) } : {}),
    }
    const r = await sendReading({ id, fields, photo: omitted ? null : photo, photoName: "lectura.jpg", at: fields.medido })
    setBusy(false)
    if (r === "lost") return setError(t("lost"))
    if (r !== "wait" && "bad" in r) return setError(t("refused", { why: r.bad }))
    onDone(r === "wait" ? "wait" : r)
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
      aria-label={t("title", { point: name })}
      className="grid gap-3 rounded-xl border border-white/15 bg-white/[0.02] p-3"
    >
      <p className="text-xs text-zinc-400">
        {point.expected === null ? t("noExpected", { min: limits.min, max: limits.max }) : t("expected", { v: `${point.expected.toFixed(1)} dBm`, min: limits.min, max: limits.max, tol: limits.tolerance })}
      </p>
      <label className="flex min-h-11 items-center gap-2 text-sm text-zinc-200">
        <input type="checkbox" checked={omitted} onChange={(e) => setOmitted(e.target.checked)} className="size-4 accent-white" />
        {t("omitted")}
      </label>
      {!omitted && (
        <div className="grid gap-3 sm:grid-cols-2">
          <TextField label={t("dbm")} value={value} onChange={setValue} hint={t("dbmHint")} />
          <PickField label={t("wavelength")} value={wavelength} onChange={setWavelength} options={WAVELENGTHS.map((w) => ({ value: String(w), label: `${w} nm` }))} />
          <div className="grid gap-1.5 sm:col-span-2">
            <span id={photoId} className="font-mono text-xs text-zinc-300">
              {t("photo")}
            </span>
            {preview && (
              // eslint-disable-next-line @next/next/no-img-element -- a local preview (blob: URL) of the photo just taken, not an optimizable asset
              <img src={preview} alt="" className="max-h-48 w-fit rounded-lg border border-white/10" />
            )}
            <label className={`${BTN} cursor-pointer`} aria-describedby={photoId}>
              {photo ? t("retake") : t("takePhoto")}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ""
                  if (!f) return
                  const b = await shrink(f)
                  setPhoto(b)
                  setPreview(URL.createObjectURL(b))
                }}
              />
            </label>
            <p className="text-xs text-zinc-400">{t("photoHint")}</p>
          </div>
        </div>
      )}
      {(omitted || replaces) && <AreaField label={replaces && !omitted ? t("reasonCorrect") : t("reason")} value={reason} onChange={setReason} rows={2} />}
      <p className="text-xs text-zinc-400">{t("location")}</p>
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={PRIMARY} disabled={busy}>
          {busy ? t("saving") : t("save")}
        </button>
        <button type="button" className={BTN} onClick={onCancel}>
          {t("cancel")}
        </button>
      </div>
    </form>
  )
}
