/**
 * Reading what the owner pastes from a device (Pruebas en equipo). Each reader returns what it found, or empty/null
 * when the text isn't that output; never throws. RouterOS 7 table output and the Huawei MA5608T shapes.
 */

/** `/system health print` (RouterOS 7: "#  NAME  VALUE  TYPE" table) → the reading names. */
export function healthNames(text: string): string[] {
  const out: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*\d+\s+([a-z][\w-]*)\s+\S+/i.exec(line)
    if (m) out.push(m[1])
  }
  return out
}

/** "1ms500us" / "0.401ms" / "2ms" / "750us" → milliseconds. */
function ms(s: string): number | null {
  const m = /^(?:(\d+(?:\.\d+)?)ms)?(?:(\d+(?:\.\d+)?)us)?$/.exec(s.trim())
  if (!m || (!m[1] && !m[2])) return null
  return Math.round(((m[1] ? Number(m[1]) : 0) + (m[2] ? Number(m[2]) / 1000 : 0)) * 1000) / 1000
}

/** `/tool flood-ping` → the average round trip in ms (key=value or table output). */
export function avgRtt(text: string): number | null {
  const kv = /avg-rtt=([\d.]+(?:ms|us)(?:[\d.]+us)?)/i.exec(text)
  if (kv) return ms(kv[1])
  const lines = text.split(/\r?\n/)
  const h = lines.findIndex((l) => /AVG-RTT/i.test(l))
  if (h < 0) return null
  const col = lines[h].trim().split(/\s+/).findIndex((x) => /^AVG-RTT$/i.test(x))
  for (const l of lines.slice(h + 1)) {
    const cells = l.trim().split(/\s+/)
    if (cells.length > col && /^\d/.test(cells[0])) return ms(cells[col])
  }
  return null
}

/** `display board 0` → the slots that hold a board. */
export function oltBoard(text: string): { slot: number; board: string; status: string }[] {
  const out: { slot: number; board: string; status: string }[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(\d{1,2})\s+(H\d{3}[A-Z0-9]+)\s+(\S+)/.exec(line)
    if (m) out.push({ slot: Number(m[1]), board: m[2], status: m[3] })
  }
  return out
}

/** `display ont info 0 all` → each ONT's port, id, serial and run state. */
export function ontRows(text: string): { port: string; id: number; sn: string; state: string }[] {
  const out: { port: string; id: number; sn: string; state: string }[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(\d+)\/\s*(\d+)\/(\d+)\s+(\d+)\s+([0-9A-F]{16})\s+\S+\s+(\S+)/i.exec(line)
    if (m) out.push({ port: `${m[1]}/${m[2]}/${m[3]}`, id: Number(m[4]), sn: m[5].toUpperCase(), state: m[6] })
  }
  return out
}

/** `display ont optical-info` → the light the ONT receives (dBm), not the OLT's reading of it. */
export function opticalRx(text: string): number | null {
  for (const line of text.split(/\r?\n/)) {
    if (/OLT\s+Rx/i.test(line)) continue
    const m = /^\s*Rx optical power\(dBm\)\s*:\s*(-?\d+(?:\.\d+)?)/i.exec(line)
    if (m) return Number(m[1])
  }
  return null
}
