import { McpAuthError, registerMcpEndpoint } from '@better-forge/mcp'
import type { FastifyInstance } from 'fastify'
import { MCP_RATE_LIMIT } from '../config/rateLimits.js'
import { auth } from '../kit/auth.js'
import { resolvePublicUrl } from '../kit/runtime.js'
import { getMcpSettings } from '../services/mcpSettings.js'
import { resolveAppVersion } from '../version.js'
import { MCP_INSTRUCTIONS, mcpTools } from './tools.js'
import { mcpWriteTools } from './writeTools.js'

export const MCP_PATH = '/mcp'

/**
 * `POST /mcp`, for agents such as Claude Code. It exists only while an administrator has turned it on (Settings, personal
 * access tokens); changes need a second switch. Only a personal access token is accepted: it belongs to a user and carries
 * the permissions the tools are limited by (what it holds and the user's role still allows), every tool reads through the
 * admin API with that same token, so what the token may not do is refused there, and what an agent changes is recorded
 * under the user's name. An API token belongs to no user and is refused with a message that says so.
 */
export function registerMcp(app: FastifyInstance): void {
  const { apiTokens, personalTokens } = auth
  registerMcpEndpoint(app, {
    path: MCP_PATH,
    name: 'BetterStatusPage',
    version: resolveAppVersion(),
    instructions: MCP_INSTRUCTIONS,
    tools: [...mcpTools, ...mcpWriteTools],
    enabled: async () => (await getMcpSettings()).enabled,
    allowChanges: async () => (await getMcpSettings()).allowChanges,
    publicUrl: () => resolvePublicUrl() || undefined,
    rateLimit: MCP_RATE_LIMIT,
    async authenticate(req) {
      const authorization = req.headers.authorization
      if (!authorization?.startsWith('Bearer ')) return null
      const token = authorization.slice(7)
      if (apiTokens.isApiToken(token)) {
        throw new McpAuthError('MCP accepts only personal access tokens. Create one in Settings (Personal access tokens); API tokens are for integrations that have no user.')
      }
      const found = await personalTokens.findUsablePersonalToken(token)
      return found ? { authorization, scopes: found.scopes } : null
    },
  })
}
