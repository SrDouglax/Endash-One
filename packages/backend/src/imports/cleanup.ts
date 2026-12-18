import { lstat, opendir, readdir, rmdir, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

async function retire(path: string, uid: number, before: number) {
  const directory = await lstat(path)
  if (!directory.isDirectory() || directory.uid !== uid || directory.mode & 0o077 || directory.ctimeMs > before) return
  const entries = await readdir(path)
  if (entries.length > 3 || entries.some((name) => !/^state\.sqlite(?:-wal|-shm)?$/.test(name))) return
  const files = entries.map((name) => join(path, name))
  for (const file of files) {
    const stat = await lstat(file)
    if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== uid || stat.ctimeMs > before) return
  }
  for (const file of files) await unlink(file)
  await rmdir(path)
}

export async function cleanup() {
  const uid = process.getuid?.()
  if (uid === undefined) return
  const before = Date.now() - 86400000
  const root = tmpdir()
  for await (const entry of await opendir(root)) {
    if (entry.isDirectory() && /^endash-import-[a-zA-Z0-9]{6}$/.test(entry.name))
      await retire(join(root, entry.name), uid, before).catch(() => {})
  }
}
