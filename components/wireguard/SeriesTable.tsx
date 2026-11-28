"use client"

import { useState } from "react"

/** A chart's text equivalent, newest first: the rows only render once opened (6 months hourly is thousands of them). */
export function SeriesTable({ summary, head, rows }: { summary: string; head: string[]; rows: () => string[][] }) {
  const [open, setOpen] = useState(false)
  return (
    <details onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)} className="text-sm">
      <summary className="min-h-11 cursor-pointer content-center text-zinc-300 hover:text-foreground">{summary}</summary>
      {open && (
        <div className="max-h-80 overflow-auto rounded-lg border border-white/10">
          <table className="w-full text-left font-mono text-xs">
            <thead className="sticky top-0 bg-zinc-900 text-zinc-300">
              <tr>
                {head.map((h) => (
                  <th key={h} scope="col" className="px-3 py-2 font-normal">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="text-zinc-200">
              {rows().reverse().map((r, i) => (
                <tr key={i} className="border-t border-white/5">
                  {r.map((c, j) => (
                    <td key={j} className="px-3 py-1.5 whitespace-nowrap">
                      {c}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  )
}
