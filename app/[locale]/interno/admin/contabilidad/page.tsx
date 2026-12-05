import type { Metadata } from "next"
import { NextIntlClientProvider } from "next-intl"
import { setRequestLocale } from "next-intl/server"
import { notFound } from "next/navigation"
import { AdminLinks } from "@/components/interno/AdminLinks"
import { AccountingApp } from "@/components/interno/AccountingApp"
import copy from "@/messages/internal/contabilidad.es.json"

/** /interno/admin/contabilidad (owner, 2026-12-05): the accountant's monthly Excel. Behind the /interno password; noindex. */
export const metadata: Metadata = {
  title: { absolute: copy.contabilidad.meta },
  description: null,
  alternates: null,
  openGraph: null,
  twitter: null,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: "no-referrer",
}

export default async function ContabilidadPage({ params }: PageProps<"/[locale]/interno/admin/contabilidad">) {
  const { locale } = await params
  if (locale !== "es") notFound()
  setRequestLocale(locale)
  const t = copy.contabilidad
  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-24 sm:px-6">
      <section data-section="contabilidad" className="pt-8 pb-2 sm:pt-14">
        <p className="eyebrow">{t.kicker}</p>
        <h1 className="mt-3 text-4xl font-light tracking-tight text-foreground sm:text-5xl">{t.title}</h1>
        <p className="mt-3 max-w-2xl text-base leading-relaxed text-zinc-300">{t.lead}</p>
        <AdminLinks current="contabilidad" />
      </section>
      <NextIntlClientProvider locale="es" messages={copy}>
        <AccountingApp />
      </NextIntlClientProvider>
    </main>
  )
}
