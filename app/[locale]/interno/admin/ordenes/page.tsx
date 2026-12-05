import type { Metadata } from "next"
import { Suspense } from "react"
import { NextIntlClientProvider } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { notFound } from "next/navigation"
import { SyncBar } from "@/components/interno/SyncBar"
import { AdminLinks } from "@/components/interno/AdminLinks"
import { DeletedList } from "@/components/interno/RecordHistory"
import { OrdersApp } from "@/components/interno/OrdersApp"
import syncCopy from "@/messages/internal/sync.es.json"
import ordenes from "@/messages/internal/ordenes.es.json"
import mikrotik from "@/messages/internal/mikrotik.es.json"

/** /interno/admin/ordenes (owner, 2026-12-05): purchase orders for materials and tools. Behind the /interno password; noindex. */
export const metadata: Metadata = {
  title: { absolute: ordenes.ordenes.meta },
  description: null,
  alternates: null,
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
}

/** The number field shared with the MikroTik tools reads its "invalid" message from there. */
const messages = { ...ordenes, ...syncCopy, mikrotik: { params: { invalid: mikrotik.mikrotik.params.invalid } } }

export default async function OrdenesPage({ params }: PageProps<"/[locale]/interno/admin/ordenes">) {
  const { locale } = await params
  if (locale !== "es") notFound()
  setRequestLocale(locale)
  const t = ordenes.ordenes
  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-24 sm:px-6">
      <section data-section="ordenes" className="pt-8 pb-2 sm:pt-14">
        <p className="eyebrow">{t.kicker}</p>
        <h1 className="mt-3 text-4xl font-light tracking-tight text-foreground sm:text-5xl">{t.title}</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-zinc-300">{t.lead}</p>
        <AdminLinks current="ordenes" />
      </section>
      <NextIntlClientProvider locale="es" messages={messages}>
        <SyncBar />
        <Suspense>
          <OrdersApp />
        </Suspense>
        <div className="mt-12 grid gap-3">
          <DeletedList kind="ordenes" />
        </div>
      </NextIntlClientProvider>
    </main>
  )
}
