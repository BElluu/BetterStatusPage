import assert from 'node:assert/strict'

process.env['UPDATE_CHECK'] = 'false'
import { join } from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'
import Fastify from 'fastify'
import bcrypt from 'bcryptjs'
import jwt from '@fastify/jwt'
import cookie from '@fastify/cookie'
import multipart from '@fastify/multipart'
import { eq } from 'drizzle-orm'
import { adminApi } from '../src/adminApi.js'
import { db } from '../src/db/client.js'
import { auditLog, authSessions, personalTokens, users } from '../src/db/schema.js'
import { auth } from '../src/kit/auth.js'
import { createTestDb, initTestDb, teardownTestDb } from './helpers/testDb.js'

const PASSWORD = 'admin-password'
const BASE = '/api/v1/admin'
const testDb = createTestDb('bsp-personal-tokens-')
process.env['UPLOAD_DIR'] = join(testDb.dir, 'uploads')
const app = Fastify({ logger: false })
const sessions: Record<string, { authorization: string }> = {}
const userIds: Record<string, number> = {}

before(async () => {
  initTestDb()
  await app.register(cookie)
  await app.register(jwt, { secret: 'test-secret-with-sufficient-entropy' })
  await app.register(multipart)
  await app.register(adminApi, { prefix: BASE })
  await app.ready()

  const now = Date.now()
  for (const role of ['admin', 'operator', 'branding', 'viewer'] as const) {
    const [user] = await db.insert(users).values({ email: `${role}@example.test`, passwordHash: await bcrypt.hash(PASSWORD, 4), role, createdAt: now }).returning()
    await db.insert(authSessions).values({ id: `session-${role}`, userId: user!.id, csrfTokenHash: 'unused', createdAt: now, lastSeenAt: now, expiresAt: now + 3_600_000 })
    userIds[role] = user!.id
    sessions[role] = { authorization: `Bearer ${app.jwt.sign({ userId: user!.id, email: user!.email, role, sessionId: `session-${role}` })}` }
  }
})

after(async () => {
  await app.close()
  teardownTestDb(testDb)
})

beforeEach(() => auth.apiTokens.resetApiTokenBudgets())

const create = (role: string, scopes: string[], extra: Record<string, unknown> = {}) => app.inject({
  method: 'POST', url: `${BASE}/personal-tokens`, headers: sessions[role]!,
  payload: { name: `${role} token`, scopes, currentPassword: PASSWORD, ...extra },
})
async function tokenOf(role: string, ...scopes: string[]): Promise<string> {
  const response = await create(role, scopes)
  assert.equal(response.statusCode, 200, response.body)
  return (response.json() as { token: string }).token
}
const withToken = (token: string) => ({ authorization: `Bearer ${token}` })
const get = (url: string, token: string) => app.inject({ url: `${BASE}${url}`, headers: withToken(token) })

describe('who may have a personal token, and with what', () => {
  it('gives an operator the permissions of their role and no more', async () => {
    assert.equal((await create('operator', ['monitors:write', 'incidents:read', 'vault:use'])).statusCode, 200)
    for (const beyond of ['audit:read', 'system:read', 'actions:read', 'metrics:read']) {
      const refused = await create('operator', [beyond])
      assert.equal(refused.statusCode, 400, beyond)
    }
  })

  it('gives branding the appearance of the status page only', async () => {
    assert.equal((await create('branding', ['appearance:write'])).statusCode, 200)
    assert.equal((await create('branding', ['monitors:read'])).statusCode, 400)
  })

  it('gives an administrator every permission, which a token can still be narrowed from', async () => {
    assert.equal((await create('admin', ['audit:read', 'actions:write', 'metrics:read'])).statusCode, 200)
  })

  it('gives a viewer nothing: there is no admin console to act in', async () => {
    assert.equal((await create('viewer', ['monitors:read'])).statusCode, 403)
  })

  it('always expires, 30 days by default and 365 at most, and wants the password', async () => {
    const created = (await create('operator', ['monitors:read'])).json() as { expiresAt: number }
    assert.ok(Math.abs(created.expiresAt - (Date.now() + 30 * 86_400_000)) < 120_000)
    assert.equal((await create('operator', ['monitors:read'], { expiresInDays: null })).statusCode, 400)
    assert.equal((await create('operator', ['monitors:read'], { expiresInDays: 366 })).statusCode, 400)
    assert.equal((await create('operator', ['monitors:read'], { currentPassword: 'wrong' })).statusCode, 400)
  })
})

describe('what a personal token reaches', () => {
  it('acts as its user, within its permissions', async () => {
    const token = await tokenOf('operator', 'monitors:read')
    assert.equal((await get('/monitors', token)).statusCode, 200)
    assert.equal((await get('/incidents', token)).statusCode, 403)
    assert.equal((await app.inject({ method: 'POST', url: `${BASE}/monitors`, headers: withToken(token), payload: { name: 'x', type: 'https', config: { url: 'https://example.test' } } })).statusCode, 403)
  })

  it('is checked per kind of object by the configuration routes, with the permissions it has now', async () => {
    const token = await tokenOf('operator', 'monitors:write')
    assert.notEqual((await get('/config/export?kind=Monitor&key=nothing', token)).statusCode, 403)
    assert.equal((await get('/config/export?kind=NotificationChannel&key=nothing', token)).statusCode, 403)
    assert.equal((await get('/config/export?kind=Action&key=nothing', token)).statusCode, 403)
    const imported = await app.inject({
      method: 'POST', url: `${BASE}/config/apply`, headers: { ...withToken(token), 'content-type': 'application/yaml' },
      payload: JSON.stringify({ kind: 'Action', key: 'a', name: 'A', config: { url: 'https://example.test', method: 'POST' } }),
    })
    assert.equal(imported.statusCode, 403)
  })

  it('never reaches the accounts, tokens, backups or MCP switch, even for an administrator', async () => {
    const token = await tokenOf('admin', 'monitors:read', 'audit:read', 'system:read')
    for (const url of ['/users', '/api-tokens', '/personal-tokens', '/user-personal-tokens', '/mcp', '/backups', '/vaults', '/oidc']) {
      assert.equal((await get(url, token)).statusCode, 403, url)
    }
    const mint = await app.inject({ method: 'POST', url: `${BASE}/personal-tokens`, headers: withToken(token), payload: { name: 'again', scopes: ['monitors:read'], currentPassword: PASSWORD } })
    assert.equal(mint.statusCode, 403)
  })

  it('is cut down when the role of its user is lowered, and gone when the user is', async () => {
    const token = await tokenOf('operator', 'monitors:write', 'incidents:read')
    assert.equal((await get('/incidents', token)).statusCode, 200)

    await db.update(users).set({ role: 'branding' }).where(eq(users.id, userIds['operator']!))
    assert.equal((await get('/incidents', token)).statusCode, 403)
    assert.equal((await get('/monitors', token)).statusCode, 403)
    await db.update(users).set({ role: 'operator' }).where(eq(users.id, userIds['operator']!))
    assert.equal((await get('/incidents', token)).statusCode, 200)
  })

  it('does not count against the limit of an API token with the same number', async () => {
    const token = await tokenOf('operator', 'monitors:read')
    const [row] = await db.select().from(personalTokens).where(eq(personalTokens.userId, userIds['operator']!))
    for (let i = 0; i < 300; i++) auth.apiTokens.consumeApiTokenBudget(row!.id)
    assert.equal((await get('/monitors', token)).statusCode, 200)
  })
})

describe('the audit log', () => {
  it('names the user, and the token the user acted with', async () => {
    const token = await tokenOf('operator', 'maintenance:write')
    const made = await app.inject({
      method: 'POST', url: `${BASE}/maintenance`, headers: withToken(token),
      payload: { name: 'Upgrade', startsAt: Date.now() + 3_600_000, endsAt: Date.now() + 7_200_000, timezone: 'UTC', monitorIds: [], notifySubscribers: false },
    })
    assert.ok(made.statusCode < 300, made.body)
    const entry = (await db.select().from(auditLog)).find((row) => row.entityType === 'maintenance' && row.entityName === 'Upgrade')
    assert.equal(entry?.userEmail, 'operator@example.test')
    assert.equal(entry?.userId, userIds['operator'])
    assert.match(entry?.via ?? '', /^personal token "operator token" \(#\d+\)$/)
    const own = (await db.select().from(auditLog)).filter((row) => row.entityType === 'personal_token' && row.action === 'create')
    assert.ok(own.every((row) => row.via === null))
  })
})

describe('ending a personal token', () => {
  it('is revoked by its owner, or by an administrator through the list of every user', async () => {
    const mine = await tokenOf('operator', 'monitors:read')
    const row = (await db.select().from(personalTokens).where(eq(personalTokens.userId, userIds['operator']!))).at(-1)
    const own = await app.inject({ url: `${BASE}/personal-tokens`, headers: sessions['operator']! })
    assert.ok((own.json() as unknown[]).length > 0)
    assert.equal((await app.inject({ url: `${BASE}/user-personal-tokens`, headers: sessions['operator']! })).statusCode, 403)

    const all = (await app.inject({ url: `${BASE}/user-personal-tokens`, headers: sessions['admin']! })).json() as Array<{ id: number; userEmail: string }>
    assert.ok(all.some((entry) => entry.id === row!.id && entry.userEmail === 'operator@example.test'))
    assert.equal((await app.inject({ method: 'DELETE', url: `${BASE}/user-personal-tokens/${row!.id}`, headers: sessions['admin']! })).statusCode, 204)
    assert.equal((await get('/monitors', mine)).statusCode, 401)
  })

  it('is revoked when an administrator resets the password of its user', async () => {
    const token = await tokenOf('branding', 'appearance:read')
    assert.equal((await get('/branding', token)).statusCode, 200)
    const reset = await app.inject({ method: 'POST', url: `${BASE}/users/${userIds['branding']}/reset-password`, headers: sessions['admin']!, payload: { currentPassword: PASSWORD } })
    assert.equal(reset.statusCode, 200, reset.body)
    assert.equal((await get('/branding', token)).statusCode, 401)
  })

  it('goes with the user', async () => {
    const [gone] = await db.insert(users).values({ email: 'gone@example.test', passwordHash: await bcrypt.hash(PASSWORD, 4), role: 'operator', createdAt: Date.now() }).returning()
    const created = await app.inject({ method: 'POST', url: `${BASE}/personal-tokens`, headers: { authorization: `Bearer ${app.jwt.sign({ userId: gone!.id, email: gone!.email, role: 'operator', sessionId: 'session-gone' })}` }, payload: { name: 'x', scopes: ['monitors:read'], currentPassword: PASSWORD } })
    assert.equal(created.statusCode, 401, 'the session of a user without a session row is not accepted')
    await db.insert(authSessions).values({ id: 'session-gone', userId: gone!.id, csrfTokenHash: 'unused', createdAt: Date.now(), lastSeenAt: Date.now(), expiresAt: Date.now() + 60_000 })
    const token = (await app.inject({ method: 'POST', url: `${BASE}/personal-tokens`, headers: { authorization: `Bearer ${app.jwt.sign({ userId: gone!.id, email: gone!.email, role: 'operator', sessionId: 'session-gone' })}` }, payload: { name: 'x', scopes: ['monitors:read'], currentPassword: PASSWORD } })).json() as { token: string }
    assert.equal((await get('/monitors', token.token)).statusCode, 200)

    assert.equal((await app.inject({ method: 'DELETE', url: `${BASE}/users/${gone!.id}`, headers: sessions['admin']! })).statusCode, 200)
    assert.equal((await get('/monitors', token.token)).statusCode, 401)
    assert.deepEqual(await db.select().from(personalTokens).where(eq(personalTokens.userId, gone!.id)), [])
  })
})
