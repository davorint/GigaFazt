import type { Metadata } from "next"
import { NextIntlClientProvider } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { notFound } from "next/navigation"
import { AdminLinks } from "@/components/interno/AdminLinks"
import { SyncBar } from "@/components/interno/SyncBar"
import { WireguardApp } from "@/components/wireguard/WireguardApp"
import copy from "@/messages/internal/interno.es.json"
import syncCopy from "@/messages/internal/sync.es.json"
import wg from "@/messages/internal/wireguard.es.json"
import wisp from "@/messages/internal/wispdavor.es.json"

/**
 * /interno/equipos-telecom/wireguard (owner, 2026-11-28): each router's dashboard (hardware, carrier traffic, tunnel,
 * access). Behind the /interno password (proxy.ts); Spanish only, not linked from the public site, noindex.
 */
export const metadata: Metadata = {
  title: { absolute: copy.interno.tools["equipos-telecom"].pages.wireguard.metaTitle },
  description: null,
  alternates: null,
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
}

// RestPanel speaks wispdavor.rest; the sync bar its own copy.
const messages = { ...wisp, ...syncCopy, ...wg }

export default async function WireguardPage({ params }: PageProps<"/[locale]/interno/equipos-telecom/wireguard">) {
  const { locale } = await params
  if (locale !== "es") notFound()
  setRequestLocale(locale)
  const w = wg.wireguard
  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-24 sm:px-6">
      <section id="wireguard" data-section="wireguard" className="pt-8 pb-2 sm:pt-14">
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
        <WireguardApp />
      </NextIntlClientProvider>
    </main>
  )
}
