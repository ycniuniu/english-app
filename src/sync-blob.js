import { get, put } from '@vercel/blob'

function missingBlob(error) {
  const name = error && error.name ? error.name : ''
  const message = String(error && error.message ? error.message : '')
  return name === 'BlobNotFoundError' || error?.status === 404 || /not found/i.test(message)
}

export function createVercelBlobStore(token) {
  return {
    async get(pathname) {
      try {
        const result = await get(pathname, { access: 'private', token, useCache: false })
        if (!result || result.statusCode === 304 || !result.stream) return null
        return await new Response(result.stream).text()
      } catch (error) {
        if (missingBlob(error)) return null
        throw error
      }
    },
    async put(pathname, text) {
      await put(pathname, text, {
        access: 'private',
        token,
        addRandomSuffix: false,
        allowOverwrite: true,
        contentType: 'application/json; charset=utf-8',
        cacheControlMaxAge: 60,
      })
    },
  }
}
