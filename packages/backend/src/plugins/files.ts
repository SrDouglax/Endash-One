import { Rejected } from '../ai/errors.js'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, lstatSync, readFileSync, readdirSync, realpathSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { satisfies } from 'semver'
import { engineVersion, manifestSchema, type Manifest } from '@endash/plugin-sdk'
import type { Home } from '../home.js'
import type { Logger } from '../logging.js'

export interface Package {
  manifest: Manifest
  builtin: boolean
  root: string
  hash: string
}

export function readAsset(root: string, path: string) {
  const file = resolve(root, path)
  if (!file.startsWith(root + '/') || realpathSync(file) !== file) throw new Rejected('plugins.invalidAssetPath')
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.size > 2 ** 20) throw new Rejected('plugins.invalidAsset')
  return readFileSync(file, 'utf8')
}

function reserved(id: string) {
  return ['files', 'core', 'endash', 'codex', 'claude'].includes(id.split('.')[0]!)
}

export class Catalog {
  readonly builtin = fileURLToPath(new URL('../../builtins', import.meta.url))
  readonly user: string

  constructor(home: Home, private readonly log: Logger) {
    this.user = join(home.app, 'plugins')
  }

  load(root: string, builtin: boolean): Package {
    const manifest = manifestSchema.parse(JSON.parse(readAsset(root, 'manifest.json')))
    if (!satisfies(engineVersion, manifest.engine)) throw new Rejected('plugins.incompatibleEngine')
    const hash = createHash('sha256')
    for (const path of readdirSync(root, { recursive: true, encoding: 'utf8' }).sort()) {
      if (basename(path) === '.git') throw new Rejected('plugins.unexpectedRepository')
      const stat = lstatSync(join(root, path))
      if (stat.isDirectory()) continue
      hash.update(path).update(readAsset(root, path))
    }
    for (const path of [manifest.backend, manifest.interface]) if (path) readAsset(root, path)
    return { manifest, root, builtin, hash: hash.digest('hex') }
  }

  scan() {
    const packages = new Map<string, Package>()
    for (const dir of [this.builtin, this.user]) {
      if (!existsSync(dir)) continue
      for (const item of readdirSync(dir, { withFileTypes: true }).sort((a,b) => a.name.localeCompare(b.name))) {
        if (!item.isDirectory() || item.name.startsWith('.')) continue
        try {
          const pkg = this.load(join(dir, item.name), dir === this.builtin)
          const id = pkg.manifest.id
          if (packages.has(id) || (!pkg.builtin && reserved(id))) {
            throw new Rejected('plugins.duplicate')
          }
          packages.set(id, pkg)
        } catch {
          this.log.error('Rejected plugin in ' + item.name)
        }
      }
    }
    return packages
  }

  install(source: string) {
    const root = realpathSync(source)
    const { manifest } = this.load(root, false)
    const dest = join(this.user, manifest.id)
    if (existsSync(dest) || this.scan().has(manifest.id) || reserved(manifest.id)) {
      throw new Rejected('plugins.alreadyInstalled')
    }
    cpSync(root, dest, { recursive: true, force: false, errorOnExist: true, filter: file => {
      if (lstatSync(file).isSymbolicLink() || basename(file) === '.git') throw new Rejected('plugins.invalidPackage')
      return true
    } })
    return manifest.id
  }
}
