import { streamText, type LanguageModel } from 'ai'
import { createOpenRouter } from '@openrouter/ai-sdk-provider'
import { createOpenAI } from '@ai-sdk/openai'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogleGenerativeAI } from '@ai-sdk/google'
import { createOpenAICompatible } from '@ai-sdk/openai-compatible'
import { z } from 'zod'
import type { Invocation, Answer } from '../ai/contracts.js'
import { Rejected } from '../ai/errors.js'

export class ApiProvider {
  constructor(private readonly name: string) {}

  private model(apiKey: string, model: string, baseURL?: string): LanguageModel {
    switch (this.name) {
      case 'openai': return createOpenAI({ apiKey })(model)
      case 'anthropic': return createAnthropic({ apiKey })(model)
      case 'google': return createGoogleGenerativeAI({ apiKey })(model)
      case 'openrouter': return createOpenRouter({ apiKey })(model)
      default:
        if (!baseURL) throw new Rejected('providers.endpointRequired')
        return createOpenAICompatible({ apiKey, name: 'compatible', baseURL, includeUsage: true })(model)
    }
  }

  async run(ctx: Invocation, apiKey: string, baseURL?: string): Promise<Answer> {
    const stream = streamText({
      model: this.model(apiKey, ctx.agent.model, baseURL), messages: ctx.messages,
      tools: ctx.tools, abortSignal: ctx.signal, maxRetries: 0,
    })
    const answer: Answer = { content: '', calls: [] }
    for await (const part of stream.fullStream) {
      await ctx.wait()
      if (part.type === 'error') throw new Rejected('providers.requestFailed')
      if (part.type === 'text-delta') {
        ctx.delta(part.text)
        answer.content += part.text
      }
      if (part.type === 'tool-call') {
        answer.calls!.push({ id: part.toolCallId, name: part.toolName,
          input: z.record(z.string(), z.json()).parse(part.input) })
      }
      if (part.type === 'finish') {
        const u = part.totalUsage
        ctx.reportUsage?.(answer.usage = { input: u.inputTokens ?? 0, output: u.outputTokens ?? 0, cached: u.inputTokenDetails.cacheReadTokens ?? 0 })
      }
    }
    ctx.signal.throwIfAborted()
    return answer
  }
}
