import { randomBytes } from 'node:crypto'
import { LocalBackend } from './backend.js'

const origin = 'http://127.0.0.1:5173'
const token = process.env.ENDASH_TOKEN || randomBytes(32).toString('hex')
const port = Number(process.env.ENDASH_PORT ?? 0)
const backend = await LocalBackend.start({ port, token, origin })

console.log(JSON.stringify({ url: backend.url, origin, token: process.env.ENDASH_TOKEN ? undefined : token }))
const stop = () => void backend.close()
process.once('SIGTERM', stop)
process.once('SIGINT', stop)
