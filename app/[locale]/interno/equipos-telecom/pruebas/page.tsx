import type { Metadata } from "next"
import { NextIntlClientProvider } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { notFound } from "next/navigation"
import { AdminLinks } from "@/components/interno/AdminLinks"
import { SyncBar } from "@/components/interno/SyncBar"
import { PruebasApp } from "@/components/pruebas/PruebasApp"
import copy from "@/messages/internal/interno.es.json"
import syncCopy from "@/messages/internal/sync.es.json"
import pr from "@/messages/internal/pruebas.es.json"

/**
 * /interno/equipos-telecom/pruebas (2026-12-02): checks on real equipment (admins only:
^ * lib/team/roles.ts ADMIN_PAGES). Behind the /interno password (proxy.ts); Spanish only, not linked from the public site, noindex.
 */
export const metadata: Metadata = {
  title: { absolute: copy.interno.tools["equipos-telecom"].pages.pruebas.metaTitle },
  description: null,
  alternates: null,
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
}

// The sync bar speaks its own copy.
const messages = { ...syncCopy, ...pr }

export default async function PruebasPage({ params }: PageProps<"/[locale]/interno/equipos-telecom/pruebas">) {
  const { locale } = await params
  if (locale !== "es") notFound()
  setRequestLocale(locale)
  const w = pr.pruebas
  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-24 sm:px-6">
      <section id="pruebas" data-section="pruebas" className="pt-8 pb-2 sm:pt-14">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- another internal page: a full load (proxy.ts checks the session) */}
        <a href="/interno/equipos-telecom" className="inline-flex min-h-9 items-center text-sm text-zinc-300 hover:text-foreground">
          {w.back}
        </a>
        <p className="eyebrow mt-2">{w.kicker}</p>
        <h1 className="mt-3 text-4xl font-light tracking-tight text-foreground sm:text-5xl">{w.title}</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-zinc-300">{w.lead}</p>
        <AdminLinks current="equipos-telecom" />
      </section>
      <NextIntlClientProvider locale="es" messages={messages}>
        <SyncBar />
        <PruebasApp />
      </NextIntlClientProvider>
    </main>
  )
}
