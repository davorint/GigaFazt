import type { Metadata } from "next"
import { NextIntlClientProvider } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { notFound } from "next/navigation"
import { AdminLinks } from "@/components/interno/AdminLinks"
import { DeletedList } from "@/components/interno/RecordHistory"
import { SyncBar } from "@/components/interno/SyncBar"
import { InstallsApp } from "@/components/installs/InstallsApp"
import instalaciones from "@/messages/internal/instalaciones.es.json"
import mikrotik from "@/messages/internal/mikrotik.es.json"
import syncCopy from "@/messages/internal/sync.es.json"

/**
 * /interno/instalaciones (owner, 2026-11-28): for the installers. Each connection of a new apartment, a new tower or
 * added capacity gets a photo of the power meter and its dBm (evidence and record; the installer accountable), plus
 * the day's body-cam video. Behind the /interno password (proxy.ts); Spanish only, noindex.
 */
export const metadata: Metadata = {
  title: { absolute: instalaciones.instalaciones.meta.title },
  description: null,
  alternates: null,
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
}

const messages = { ...instalaciones, ...syncCopy, mikrotik: { params: { invalid: mikrotik.mikrotik.params.invalid } } }

export default async function InstalacionesPage({ params }: PageProps<"/[locale]/interno/instalaciones">) {
  const { locale } = await params
  if (locale !== "es") notFound()
  setRequestLocale(locale)
  const t = instalaciones.instalaciones
  return (
    <main className="mx-auto w-full max-w-3xl px-4 pb-24 sm:px-6">
      <section data-section="instalaciones" className="pt-8 pb-2 sm:pt-14">
        <p className="eyebrow">{t.kicker}</p>
        <h1 className="mt-3 text-4xl font-light tracking-tight text-foreground sm:text-5xl">{t.title}</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-zinc-300">{t.lead}</p>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- another internal page: a full load (proxy.ts checks the session and rewrites it) */}
        <a href="/interno/admin/despliegues" data-nav className="mt-3 inline-flex min-h-9 w-fit items-center text-sm text-zinc-100 underline decoration-white/30 underline-offset-4 hover:decoration-white">
          {t.deploymentsLink}
        </a>
        <AdminLinks current="instalaciones" />
      </section>
      <NextIntlClientProvider locale="es" messages={messages}>
        <SyncBar />
        <InstallsApp />
        <div className="mt-12 grid gap-3">
          <DeletedList kind="instalaciones" named />
        </div>
      </NextIntlClientProvider>
    </main>
  )
}
