import { createReadStream, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { parse } from 'smol-toml'
import { safe } from './files.js'
import { events } from './database.js'

export async function* read(path: string, kind: string) {
  if (!safe(path)) return
  if (kind === 'database') {
    yield* events(path)
  } else if (path.endsWith('.jsonl')) {
    const lines = createInterface({ input: createReadStream(path), crlfDelay: Infinity })
    for await (const line of lines) {
      if (!line.trim()) continue
      const event = JSON.parse(line)
      if (event.type === 'response_item' && event.payload?.type === 'message') {
        const text = event.payload.content
          ?.map((p: { text?: string }) => p.text)
          .filter(Boolean)
          .join('\n')
        if (text) yield text
      } else if (kind === 'memory') yield line
    }
  } else {
    const text = readFileSync(path, 'utf8')
    if (kind === 'configuration') {
      const { model, model_reasoning_effort, approval_policy, sandbox_mode } = parse(text)
      yield JSON.stringify({ model, model_reasoning_effort, approval_policy, sandbox_mode })
    } else yield text
  }
}
