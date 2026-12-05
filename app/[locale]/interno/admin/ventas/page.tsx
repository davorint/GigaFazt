import type { Metadata } from "next"
import { Suspense } from "react"
import { NextIntlClientProvider } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { notFound } from "next/navigation"
import { SyncBar } from "@/components/interno/SyncBar"
import { AdminLinks } from "@/components/interno/AdminLinks"
import { DeletedList } from "@/components/interno/RecordHistory"
import { VentasApp } from "@/components/interno/VentasApp"
import syncCopy from "@/messages/internal/sync.es.json"
import ventas from "@/messages/internal/ventas.es.json"
import mikrotik from "@/messages/internal/mikrotik.es.json"

/** /interno/admin/ventas (owner, 2026-12-05): buildings and business opportunities. Behind the /interno password; noindex. */
export const metadata: Metadata = {
  title: { absolute: ventas.ventas.meta },
  description: null,
  alternates: null,
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
}

/** The number field shared with the MikroTik tools reads its "invalid" message from there. */
const messages = { ...ventas, ...syncCopy, mikrotik: { params: { invalid: mikrotik.mikrotik.params.invalid } } }

export default async function VentasPage({ params }: PageProps<"/[locale]/interno/admin/ventas">) {
  const { locale } = await params
  if (locale !== "es") notFound()
  setRequestLocale(locale)
  const t = ventas.ventas
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-24 sm:px-6">
      <section data-section="ventas" className="pt-8 pb-2 sm:pt-14">
        <p className="eyebrow">{t.kicker}</p>
        <h1 className="mt-3 text-4xl font-light tracking-tight text-foreground sm:text-5xl">{t.title}</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-zinc-300">{t.lead}</p>
        <AdminLinks current="ventas" />
      </section>
      <NextIntlClientProvider locale="es" messages={messages}>
        <SyncBar />
        <Suspense>
          <VentasApp />
        </Suspense>
        <div className="mt-12 grid gap-3">
          <DeletedList kind="prospectos" named />
          <DeletedList kind="oportunidades" named />
        </div>
      </NextIntlClientProvider>
    </main>
  )
}
