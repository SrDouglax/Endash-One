import { z } from 'zod'

export const qualifiedId = z.string().max(161).regex(/^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/)
export const identifier = qualifiedId.max(80)
const token = z.string().regex(/^[a-z][a-z0-9-]*$/)
const palette = z.record(token, z.string().regex(/^#(?:[a-f\d]{6}|[a-f\d]{8})$/i))
const sizes = z.int().nonnegative().max(1024)
const group = <T extends z.ZodType>(value: T) =>
  z.record(token, value).refine(values => Object.keys(values).length > 0)

export const themeSchema = z.strictObject({
  id: qualifiedId,
  name: z.string().trim().min(1),
  mode: z.enum(['light', 'dark']),
  colors: palette.refine(values => Boolean(values.background && values.foreground)),
  fonts: group(z.string().regex(/^[a-zA-Z][a-zA-Z0-9 ,_-]*$/)),
  spacing: group(sizes.multipleOf(4)),
  radii: group(sizes),
  durations: group(z.int().nonnegative().max(5000)),
  easings: group(z.enum(['ease', 'ease-in', 'ease-out', 'ease-in-out'])),
})

export type Theme = z.infer<typeof themeSchema>

export function themeVariables(theme: Theme): string {
  const { id, name, mode, ...groups } = themeSchema.parse(theme)
  const lines = Object.entries(groups).flatMap(([group, tokens]) => {
    const unit = group === 'durations' ? 'ms' : ['spacing', 'radii'].includes(group) ? 'px' : ''
    return Object.entries(tokens).map(([key, value]) => `  --${group}-${key}: ${value}${unit};`)
  })
  return [':root {', ...lines, '}'].join('\n')
}
