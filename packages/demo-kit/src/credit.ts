import type { NVSlideAttribution } from '@niivue/niivue'

/** An http(s) URL, else null (`new URL`: `URL.parse` needs Chrome 126, Safari 18). */
function httpUrl(url: unknown): URL | null {
  if (typeof url !== 'string') return null
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) ? u : null
  } catch {
    return null
  }
}

// Manifests state the licence as its URL: its usual short name for Creative
// Commons ones, anything else as given.
function licenceName(text: string): string {
  const m =
    /^https?:\/\/creativecommons\.org\/(?:licenses\/([a-z-]+)|publicdomain\/(mark|zero))\/(\d\.\d)(?:\/|$)/.exec(
      text,
    )
  if (!m) return text
  const name = m[1]
    ? `CC ${m[1].toUpperCase()}`
    : m[2] === 'mark'
      ? 'PDM'
      : 'CC0'
  return `${name} ${m[3]}`
}

/**
 * Show a source's credit in `el`: the title (a link when its url is http(s)),
 * then licence, then credit or citation (often long, so last). The bar
 * truncates it, so the tooltip holds it all. Clears `el` when there is nothing to show.
 */
export function renderCredit(
  el: HTMLElement,
  a: NVSlideAttribution | null | undefined,
): void {
  el.replaceChildren()
  el.title = ''
  if (!a) return
  const str = (t: unknown): t is string => typeof t === 'string' && t !== ''
  // Remote metadata: a link only for http(s), so a javascript: URL stays text.
  const url = httpUrl(a.url)
  const title = !str(a.title)
    ? null
    : url
      ? Object.assign(document.createElement('a'), {
          href: url.href,
          target: '_blank',
          rel: 'noopener',
          textContent: a.title,
        })
      : a.title
  const rest = [
    str(a.license) && licenceName(a.license),
    [a.credit, a.citation].find(str),
  ]
    .filter(str)
    .map((t) => t.replace(/\.$/, ''))
    .join('. ')
  el.append(...(title ? [title] : []), title && rest ? `. ${rest}` : rest)
  el.title = [el.textContent, str(a.modified) && `Modified: ${a.modified}`]
    .filter(Boolean)
    .join('\n')
}
