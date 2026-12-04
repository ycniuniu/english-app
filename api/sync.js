import { createVercelBlobStore } from '../src/sync-blob.js'
import { handleNodeSync } from '../src/sync-node.js'

export const maxDuration = 30

// The browser never receives BLOB_READ_WRITE_TOKEN or SYNC_TOKEN_PEPPER.
// A private Blob store supplies the token when the owner connects it.
// SYNC_TOKEN_PEPPER is a server-only env var the owner creates.
function runtime() {
  const pepper = process.env.SYNC_TOKEN_PEPPER || ''
  const token = process.env.BLOB_READ_WRITE_TOKEN || ''
  return {
    pepper,
    store: token ? createVercelBlobStore(token) : null,
  }
}

export default function handler(req, res) {
  return handleNodeSync(req, res, runtime())
}
