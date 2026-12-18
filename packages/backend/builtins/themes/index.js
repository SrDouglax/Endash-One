import { definePlugin, defineHandler } from '@endash/plugin-sdk'

export default definePlugin({
  handlers: {
    resolve: defineHandler('method', ({ dark }, context) => context.id + (dark ? '.dark' : '.light')),
  },
})
