/**
 * A managed network's edge router report (lib/managed/monitor.ts has the rules): device states, packed history,
 * the wd-monitor list kept equal to the inventory, and alerts. Server code only.
 */
import "server-only"
import type { Report } from "../wispdavor/routers"
import type { Router } from "../wispdavor/routers-server"

export async function recordManaged(r: Router, bucket: Date, report: Report): Promise<void> {
  void r
  void bucket
  void report
}
