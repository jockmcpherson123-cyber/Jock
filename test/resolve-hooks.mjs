// Node ESM resolver hook for running the app's lib modules under `node --test`.
// Next's bundler resolves `@/…` aliases and extensionless imports; plain Node
// does not, so this hook maps `@/x` → <root>/x and tries `.js`/`.mjs`/`/index.js`
// when an import has no extension. Only used by the test runner.
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = process.cwd()
const EXTS = ['.js', '.mjs', '.cjs', '/index.js']

export async function resolve(specifier, context, next) {
  let spec = specifier
  if (spec.startsWith('@/')) spec = pathToFileURL(path.join(ROOT, spec.slice(2))).href

  try {
    return await next(spec, context)
  } catch (err) {
    if (/^(@\/|\.{0,2}\/|file:)/.test(spec) || spec.startsWith('file:')) {
      for (const ext of EXTS) {
        try { return await next(spec + ext, context) } catch { /* try next */ }
      }
    }
    throw err
  }
}
