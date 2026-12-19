/**
 * @niivue/nv-ext-save-html
 *
 * Export a NiiVue scene as a self-contained HTML file with no external
 * dependencies. The generated HTML embeds the complete niivue library
 * and the serialized scene data (volumes, meshes, drawings, settings).
 *
 * Usage:
 * ```ts
 * import NiiVue from '@niivue/niivue';
 * import { saveHTML } from '@niivue/nv-ext-save-html';
 *
 * const nv = new NiiVue();
 * await nv.attachTo('gl1');
 * await nv.loadVolumes([{ url: 'brain.nii.gz' }]);
 *
 * // bundleSource = await fetch('/niivue-standalone.js').then(r => r.text());
 * saveHTML(nv, 'scene.html', { niivueBundleSource: bundleSource });
 * ```
 */

import type NiiVue from '@niivue/niivue'
import { gzip } from '@niivue/niivue'

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export interface SaveHTMLOptions {
  /**
   * Fully self-contained niivue ESM bundle as a source code string.
   *
   * The bundle must export `NiiVue` as its **default export** and must
   * have all dependencies (cbor-x, gl-matrix, nifti-reader-js, etc.) inlined.
   *
   * Build one with e.g. `vite build` using `rolldownOptions.external: []`.
   */
  niivueBundleSource: string

  /** Canvas element ID in the generated HTML (default: `"gl1"`). */
  canvasId?: string

  /** HTML `<title>` (default: `"NiiVue Scene"`). */
  title?: string
}

// ---------------------------------------------------------------------------
// Encoding / escaping helpers
// ---------------------------------------------------------------------------

/** Encode a Uint8Array as base64 chunks of 3 MiB, each embedded and decoded on its own. */
function uint8ToBase64Chunks(bytes: Uint8Array): string[] {
  const B64_CHUNK_BYTES = 3 * 1024 * 1024
  const STR_CHUNK = 0x8000
  const chunks: string[] = []
  for (let off = 0; off < bytes.length; off += B64_CHUNK_BYTES) {
    const end = Math.min(off + B64_CHUNK_BYTES, bytes.length)
    const parts: string[] = []
    for (let i = off; i < end; i += STR_CHUNK) {
      parts.push(
        String.fromCharCode(...bytes.subarray(i, Math.min(i + STR_CHUNK, end))),
      )
    }
    chunks.push(btoa(parts.join('')))
  }
  return chunks
}

/**
 * Sanitize text so it can safely live inside a `<script type="text/plain">`
 * element. The only dangerous sequence is a literal `</script` (case-
 * insensitive) which would prematurely close the tag.
 */
function sanitizeForScriptTag(text: string): string {
  return text.replace(/<\/script/gi, '<\\/script')
}

/** Escape text for safe inclusion in an HTML element (title, attributes). */
function escapeHTML(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// ---------------------------------------------------------------------------
// HTML template
// ---------------------------------------------------------------------------

function buildHTMLParts(
  bundleSource: string,
  base64Chunks: string[],
  canvasId: string,
  title: string,
): string[] {
  const prefix = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHTML(title)}</title>
  <style>
    html, body {
      margin: 0;
      padding: 0;
      height: 100%;
      width: 100%;
      overflow: hidden;
      background: #000;
      font-family: system-ui, Arial, Helvetica, sans-serif;
      user-select: none;
    }
    main {
      position: relative;
      width: 100%;
      height: 100%;
    }
    canvas {
      position: absolute;
      width: 100%;
      height: 100%;
      cursor: crosshair;
    }
    canvas:focus {
      outline: none;
    }
  </style>
</head>
<body>
  <main>
    <canvas id="${canvasId}"></canvas>
  </main>

  <!-- NiiVue library bundle (inert — not executed by the browser) -->
  <script id="__niivue_bundle__" type="text/plain">
${sanitizeForScriptTag(bundleSource)}
  </script>

  <!-- NVD document data as gzip-compressed, base-64-encoded CBOR (inert) -->
  <script id="__nvd_data__" type="text/plain">
`
  const suffix = `
  </script>

  <!-- Loader: import the bundle, decode the document, restore the scene -->
  <script type="module">
    // 1. Dynamic-import the embedded niivue bundle
    const bundleSrc = document.getElementById("__niivue_bundle__").textContent;
    const blob = new Blob([bundleSrc], { type: "text/javascript" });
    const blobUrl = URL.createObjectURL(blob);
    const niivueModule = await import(blobUrl);
    URL.revokeObjectURL(blobUrl);
    const NiiVue = niivueModule.default ?? niivueModule.NiiVue;

    // 2. Decode each base-64 chunk and wrap as a File (loadDocument gunzips it).
    // Chunks stay separate: one string past V8's length limit reads as empty.
    const parts = [];
    for (
      let el = document.getElementById("__nvd_data__");
      el?.type === "text/plain";
      el = el.nextElementSibling
    ) {
      const raw = atob(el.textContent.trim());
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      parts.push(bytes);
    }
    const file = new File(parts, "scene.nvd");

    // 3. Create NiiVue, attach to canvas, and load the document
    const nv = new NiiVue();
    await nv.attachTo("${canvasId}");
    await nv.loadDocument(file);
  </script>
</body>
</html>`
  const chunkSeparator = '\n  </script>\n  <script type="text/plain">\n'
  return [
    prefix,
    ...base64Chunks.flatMap((c, i) => (i ? [chunkSeparator, c] : [c])),
    suffix,
  ]
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

async function encodeHTMLParts(
  nv: NiiVue,
  options: SaveHTMLOptions,
): Promise<string[]> {
  const {
    niivueBundleSource,
    canvasId = 'gl1',
    title = 'NiiVue Scene',
  } = options

  if (!niivueBundleSource) {
    throw new Error(
      'nv-ext-save-html: niivueBundleSource is required. ' +
        'Provide the full source of a self-contained niivue ESM bundle.',
    )
  }

  // Serialize the scene to CBOR binary (NVD format). A known matcap is saved
  // by name, so the document carries no environment-specific matcap URL.
  const nvdBytes = nv.serializeDocument()

  // Gzip-compress then base-64-encode in 3 MiB chunks
  const compressed = await gzip(nvdBytes)
  const base64Chunks = uint8ToBase64Chunks(compressed)

  return buildHTMLParts(niivueBundleSource, base64Chunks, canvasId, title)
}

/**
 * Generate a self-contained HTML string that embeds the current NiiVue scene.
 *
 * The returned HTML includes the niivue library and all loaded data (volumes,
 * meshes, drawings, settings). Opening the HTML file in a browser will
 * recreate the scene — no server or external files needed.
 *
 * @param nv      - The NiiVue instance whose scene to export.
 * @param options - See {@link SaveHTMLOptions}.
 * @returns A complete HTML document as a string.
 */
export async function generateHTML(
  nv: NiiVue,
  options: SaveHTMLOptions,
): Promise<string> {
  return (await encodeHTMLParts(nv, options)).join('')
}

/**
 * Download the current NiiVue scene as a self-contained HTML file.
 *
 * Hands the base64 chunks to Blob as separate parts. Joined into one string,
 * a scene past V8's ~512 Mi-character limit was saved with no data.
 *
 * @param nv       - The NiiVue instance whose scene to export.
 * @param filename - Name of the downloaded file (default: `"scene.html"`).
 * @param options  - See {@link SaveHTMLOptions}.
 */
export async function saveHTML(
  nv: NiiVue,
  filename = 'scene.html',
  options: SaveHTMLOptions,
): Promise<void> {
  const parts = await encodeHTMLParts(nv, options)
  const blob = new Blob(parts, { type: 'text/html' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
