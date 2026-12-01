import type { Metadata } from "next"
import { OfflineApp } from "@/components/interno/OfflineApp"
import { SessionGuard } from "@/components/interno/SessionGuard"

/**
 * Every /interno page: installable on the phone (manifest), opening without signal once visited (OfflineApp), and sent
 * to the sign-in when the server no longer accepts its session (SessionGuard).
 */
export const metadata: Metadata = { manifest: "/manifest-interno.webmanifest" }

export default function InternoLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      {/* A word longer than the line (an address, an email, a name typed without spaces) breaks instead of widening the
          page past the phone's screen; only when it doesn't fit, and never in tables or code. `contents`: no box of its own. */}
      <div className="contents [overflow-wrap:anywhere] [&_code]:[overflow-wrap:normal] [&_pre]:[overflow-wrap:normal] [&_table]:[overflow-wrap:normal]">{children}</div>
      <OfflineApp />
      <SessionGuard />
    </>
  )
}
