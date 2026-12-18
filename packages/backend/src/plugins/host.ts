import { stripTypeScriptTypes } from 'node:module'
import { getQuickJS } from 'quickjs-emscripten'
import { request, response, type Request, type Response } from './channel.js'

const vm = (await getQuickJS()).newContext()
vm.runtime.setMemoryLimit(32 * 1024 * 1024)
vm.runtime.setMaxStackSize(512 * 1024)
let deadline = 0
vm.runtime.setInterruptHandler(() => Date.now() >= deadline)
const send = (message: Response) => process.send?.(message)

const effect = vm.newFunction('effect', value => {
  const raw = vm.getString(value)
  if (raw.length > 65536) throw new Error('Oversized message')
  const message = response.parse(JSON.parse(raw))
  if ('id' in message) throw new Error('Invalid effect')
  send(message)
})
vm.setProp(vm.global, 'effect', effect)
effect.dispose()

function load({ manifest, source, data }: Extract<Request, { type: 'start' }>) {
  const code = manifest.backend?.endsWith('.ts') ? stripTypeScriptTypes(source, { mode: 'transform' }) : source
  vm.runtime.setModuleLoader(name => {
    if (name === 'entry') return code
    if (name === '@endash/plugin-sdk') return `
      export const definePlugin = value => value
      export const defineContribution = value => value
      export const defineHandler = (kind, handler) => handler
    `
    throw new Error('Unsupported plugin import')
  })
  const script = `
    import plugin from 'entry'
    const permissions = ${JSON.stringify(manifest.permissions)}
    const data = new Map(Object.entries(JSON.parse(${JSON.stringify(JSON.stringify(data))})))
    const context = { id: ${JSON.stringify(manifest.id)}, permissions }
    if (permissions.includes('log')) context.log = message => effect(JSON.stringify({ type: 'log', message }))
    if (permissions.includes('events.emit')) {
      context.emit = (event, payload) => effect(JSON.stringify({ type: 'emit', event, payload }))
    }
    if (permissions.includes('storage')) context.storage = {
      get: key => data.get(key),
      set(key, value) {
        effect(JSON.stringify({ type: 'set', key, value }))
        data.set(key, value)
      }
    }
    globalThis.activate = async () => {
      await plugin.activate?.(context)
      return Object.keys(plugin.handlers ?? {}).filter(key => typeof plugin.handlers[key] === 'function')
    }
    globalThis.invoke = async (key, input) => plugin.handlers[key](input, context)
  `
  vm.unwrapResult(vm.evalCode(script, 'host.js', { type: 'module' })).dispose()
  return 'activate()'
}

async function handle(message: Request) {
  deadline = Date.now() + 1500
  try {
    const call = message.type === 'start' ? load(message)
      : `invoke(${JSON.stringify(message.handler)}, JSON.parse(${JSON.stringify(JSON.stringify(message.input))}))`
    const promise = vm.unwrapResult(vm.evalCode(call))
    try {
      const resolved = vm.resolvePromise(promise)
      vm.unwrapResult(vm.runtime.executePendingJobs())
      const result = vm.unwrapResult(await resolved)
      try {
        const value = vm.dump(result)
        if (JSON.stringify(value).length > 1024 * 1024) throw new Error('Oversized response')
        send({ type: 'result', id: message.id, value })
      } finally {
        result.dispose()
      }
    } finally {
      promise.dispose()
    }
  } catch {
    send({ type: 'error', id: message.id })
  }
}

process.on('disconnect', () => process.exit())
process.on('message', raw => void handle(request.parse(raw)))
