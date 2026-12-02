"use client"

import { useState, useSyncExternalStore } from "react"
import { useTranslations } from "next-intl"
import { TextField } from "@/components/mikrotik/TextField"
import { DateField, PickField } from "@/components/surveys/SurveyFields"
import { agendaStore } from "@/lib/agenda/store"
import { clientLabel } from "@/lib/clients/model"
import { clientsServerSnapshot, clientsSnapshot, subscribeClients } from "@/lib/clients/store"
import { localToday } from "@/lib/clients/from-lead"
import { INSTALL_TYPES, newInstallation, type Installation, type InstallType } from "@/lib/installs/model"
import { siteLabel, towerLabel, type Site } from "@/lib/sites/model"
import { readState } from "@/lib/sync/state"
import { BTN, PRIMARY } from "./InstallsApp"
import { InstallersField } from "./InstallersField"

/** A new job: its kind, where, the client and Agenda appointment it's for (a new apartment), the day and who did it. */
export function InstallForm({ sites, onCreate, onCancel }: { sites: Site[]; onCreate: (j: Installation) => void; onCancel: () => void }) {
  const t = useTranslations("instalaciones")
  const clients = useSyncExternalStore(subscribeClients, clientsSnapshot, clientsServerSnapshot).list
  const agenda = useSyncExternalStore(agendaStore.subscribe, agendaStore.snapshot, agendaStore.serverSnapshot).list
  const me = readState().name
  const [type, setType] = useState<InstallType>("departamento")
  const [siteId, setSiteId] = useState(sites.length === 1 ? sites[0].id : "")
  const [towerId, setTowerId] = useState("")
  const [apartment, setApartment] = useState("")
  const [clientId, setClientId] = useState("")
  const [appointmentId, setAppointmentId] = useState("")
  const [date, setDate] = useState(localToday())
  // Admins assign the job (owner 2026-12-01): nobody by default, at least one técnico before creating it.
  const [installers, setInstallers] = useState<string[]>([])
  const [error, setError] = useState("")
  const site = sites.find((s) => s.id === siteId)
  const towers = site?.towers ?? []
  const tower = towers.length === 1 ? towers[0].id : towerId
  const theirs = clients.filter((c) => c.siteId === siteId && (!tower || !c.towerId || c.towerId === tower))
  const client = clients.find((c) => c.id === clientId)
  const service = client?.services.find((x) => x.type === "internet" && x.status !== "cancelado")
  const appts = agenda.filter((a) => a.kind === "instalacion" && a.status !== "cancelada" && (a.siteId === siteId || (clientId && a.clientId === clientId))).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20)
  const apartments = [...new Set((site?.optical ?? []).filter((n) => !tower || n.place.towerId === tower).flatMap((n) => Object.values(n.apartments)))]

  const create = () => {
    const missing = [!siteId && t("form.site"), !tower && towers.length > 0 && t("form.tower"), type === "departamento" && !apartment.trim() && t("form.apartment"), !installers.length && t("form.installers")].filter(Boolean)
    if (missing.length) return setError(t("form.missing", { what: missing.join(", ") }))
    onCreate(
      newInstallation({
        type,
        siteId,
        towerId: tower,
        apartment: type === "departamento" ? apartment.trim() : "",
        clientId: type === "departamento" ? clientId : "",
        serviceId: type === "departamento" ? (service?.id ?? "") : "",
        appointmentId,
        date,
        installers,
        createdBy: me,
      })
    )
  }
  return (
    <section aria-labelledby="new-install" className="grid gap-4 rounded-2xl border border-white/15 p-4 sm:p-5">
      <h2 id="new-install" className="text-lg font-medium text-foreground">
        {t("form.title")}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2">
        <PickField label={t("form.type")} value={type} onChange={setType} options={INSTALL_TYPES.map((k) => ({ value: k, label: t(`types.${k}`) }))} />
        <PickField label={t("form.site")} value={siteId} onChange={(v) => (setSiteId(v), setTowerId(""), setClientId(""))} options={[{ value: "", label: t("form.pickSite") }, ...sites.map((s) => ({ value: s.id, label: siteLabel(s) }))]} />
        {towers.length > 1 && <PickField label={t("form.tower")} value={towerId} onChange={setTowerId} options={[{ value: "", label: t("form.pickTower") }, ...towers.map((x, k) => ({ value: x.id, label: towerLabel(x, k) }))]} />}
        {type === "departamento" && (
          <>
            <div className="grid gap-1">
              <TextField label={t("form.apartment")} value={apartment} onChange={setApartment} hint={t("form.apartmentHint")} />
              {apartments.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {apartments.slice(0, 40).map((a) => (
                    <button key={a} type="button" onClick={() => setApartment(a)} aria-pressed={apartment === a} className="rounded-full border border-white/15 px-2.5 py-1 font-mono text-xs text-zinc-200 hover:bg-white/5 aria-pressed:bg-white aria-pressed:text-black">
                      {a}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <PickField label={t("form.client")} value={clientId} onChange={setClientId} options={[{ value: "", label: t("form.noClient") }, ...theirs.map((c) => ({ value: c.id, label: [clientLabel(c), c.apartment].filter(Boolean).join(" · ") }))]} />
          </>
        )}
        <PickField label={t("form.appointment")} value={appointmentId} onChange={setAppointmentId} options={[{ value: "", label: t("form.noAppointment") }, ...appts.map((a) => ({ value: a.id, label: [a.date, a.time, a.name].filter(Boolean).join(" · ") }))]} />
        <DateField label={t("form.date")} value={date} onChange={setDate} />
        <InstallersField value={installers} onChange={setInstallers} />
      </div>
      {site && !site.optical.length && <p className="text-sm text-amber-100">{t("form.noNetwork")}</p>}
      {error && (
        <p role="alert" className="text-sm text-red-300">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={PRIMARY} onClick={create}>
          {t("form.create")}
        </button>
        <button type="button" className={BTN} onClick={onCancel}>
          {t("form.cancel")}
        </button>
      </div>
    </section>
  )
}
