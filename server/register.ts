// Lets plain `node` (type stripping) run the server and import the browser code in src/lib,
// which uses extensionless relative imports (`./takeout`). Usage: node --import ./server/register.ts …
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, next) {
    try {
      return next(specifier, context)
    } catch (e) {
      const relative = specifier.startsWith('./') || specifier.startsWith('../')
      if (!relative || /\.[cm]?[jt]s$/.test(specifier)) throw e
      return next(`${specifier}.ts`, context)
    }
  },
})
