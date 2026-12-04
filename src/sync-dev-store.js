import { randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const PATH_RE = /^kaikou-sync\/v1\/[a-f0-9]{64}\/(latest|days\/\d{4}-\d{2}-\d{2})\.json$/

function safeFile(dir, pathname) {
  if (!PATH_RE.test(pathname)) throw new Error('path')
  return join(dir, ...pathname.split('/'))
}

export function createFileStore(dir) {
  return {
    async get(pathname) {
      try {
        return await readFile(safeFile(dir, pathname), 'utf8')
      } catch (error) {
        if (error && error.code === 'ENOENT') return null
        throw error
      }
    },
    async put(pathname, text) {
      const file = safeFile(dir, pathname)
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, text)
    },
  }
}

export async function readDevPepper(file) {
  try {
    const text = (await readFile(file, 'utf8')).trim()
    if (text.length >= 16) return text
  } catch {
    // Create a local pepper on first use. It never leaves this machine.
  }
  const pepper = randomBytes(32).toString('hex')
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, `${pepper}\n`)
  return pepper
}
