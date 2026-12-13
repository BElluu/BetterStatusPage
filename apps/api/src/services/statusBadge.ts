import type { ApiComponentStatus, ApiPageStatus } from '@bsp/shared'

type BadgeStatus = ApiPageStatus | ApiComponentStatus

const LOOK: Record<BadgeStatus, { text: string; color: string }> = {
  operational: { text: 'operational', color: '#2e9d5b' },
  degraded_performance: { text: 'degraded', color: '#c98a12' },
  partial_outage: { text: 'partial outage', color: '#d9631e' },
  major_outage: { text: 'major outage', color: '#c93b3b' },
  under_maintenance: { text: 'maintenance', color: '#4a74c9' },
  has_issues: { text: 'issues', color: '#c98a12' },
}

const LABEL_LIMIT = 40
const escapeXml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
// A fixed-width estimate of Verdana 11px: close enough for a badge and needs no font metrics.
const textWidth = (s: string) => Math.round(s.length * 6.4) + 10

/** A flat two-part SVG badge: the name on the left, the status on the right. */
export function statusBadge(name: string, status: BadgeStatus): string {
  const label = name.length > LABEL_LIMIT ? `${name.slice(0, LABEL_LIMIT - 1)}…` : name
  const { text, color } = LOOK[status]
  const left = textWidth(label)
  const right = textWidth(text)
  const total = left + right
  const title = escapeXml(`${label}: ${text}`)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${total}" height="20" role="img" aria-label="${title}">`
    + `<title>${title}</title>`
    + `<clipPath id="r"><rect width="${total}" height="20" rx="3"/></clipPath>`
    + `<g clip-path="url(#r)"><rect width="${left}" height="20" fill="#555"/><rect x="${left}" width="${right}" height="20" fill="${color}"/></g>`
    + `<g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle">`
    + `<text x="${left / 2}" y="14">${escapeXml(label)}</text>`
    + `<text x="${left + right / 2}" y="14">${text}</text></g></svg>`
}
