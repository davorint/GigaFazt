import type { Metadata } from "next"
import { NextIntlClientProvider } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { notFound } from "next/navigation"
import { SyncBar } from "@/components/interno/SyncBar"
import { AdminLinks } from "@/components/interno/AdminLinks"
import { DeletedList } from "@/components/interno/RecordHistory"
import { ManagedApp } from "@/components/managed/ManagedApp"
import copy from "@/messages/internal/administradas.es.json"
import syncCopy from "@/messages/internal/sync.es.json"
import inline from "@/messages/internal/inline.es.json"
import despliegues from "@/messages/internal/despliegues.es.json"
import mikrotik from "@/messages/internal/mikrotik.es.json"

/**
 * /interno/admin/redes-administradas (owner, 2026-12-05): client networks GigaFazt manages (internet, routers,
 * switches, Wi-Fi), their logins (admins only), VPN access, live state and changes. Behind the /interno password; noindex.
 */
export const metadata: Metadata = {
  title: { absolute: copy.administradas.meta },
  description: null,
  alternates: null,
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
}

/** The remove question (Sí / No) comes from the deployment sheet; the number field's "invalid" from the MikroTik tools. */
const messages = { ...copy, ...syncCopy, ...inline, despliegues: { sheet: despliegues.despliegues.sheet }, mikrotik: { params: { invalid: mikrotik.mikrotik.params.invalid } } }

export default async function RedesAdministradasPage({ params }: PageProps<"/[locale]/interno/admin/redes-administradas">) {
  const { locale } = await params
  if (locale !== "es") notFound()
  setRequestLocale(locale)
  const t = copy.administradas
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-24 sm:px-6">
      <section data-section="redes-administradas" className="pt-8 pb-2 sm:pt-14">
        <p className="eyebrow">{t.kicker}</p>
        <h1 className="mt-3 text-4xl font-light tracking-tight text-foreground sm:text-5xl">{t.title}</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-zinc-300">{t.lead}</p>
        <AdminLinks current="redes-administradas" />
      </section>
      <NextIntlClientProvider locale="es" messages={messages}>
        <SyncBar />
        <ManagedApp />
        <div className="mt-12 grid gap-3">
          <DeletedList kind="administradas" />
        </div>
      </NextIntlClientProvider>
    </main>
  )
}
