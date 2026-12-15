import type { FastifyInstance } from 'fastify'
import { auth } from './auth.js'

/** A user's own personal tokens: any role of the admin console, from a session only. */
export async function personalTokenRoutes(app: FastifyInstance) {
  await auth.routes.personalTokens(app)
}

/** Every user's personal tokens, for an administrator to list and revoke. */
export async function personalTokenAdminRoutes(app: FastifyInstance) {
  await auth.routes.personalTokensAdmin(app)
}
