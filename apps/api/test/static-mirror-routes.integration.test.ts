import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { eq } from 'drizzle-orm'
import Fastify from 'fastify'
import { db } from '../src/db/client.js'
import { auditLog } from '../src/db/schema.js'
import { adminStaticMirrorRoutes } from '../src/routes/staticMirror.js'
import { SECRET_MASK } from '../src/services/secretFields.js'
import { createTestDb, initTestDb, teardownTestDb } from './helpers/testDb.js'

process.env['VAULT_ENCRYPTION_KEY'] = 'abcdef0123456789'.repeat(4)
const testDb = createTestDb('bsp-static-mirror-routes-test-')

const SECRET = 'ROUTE-SECRET-KEY'
const form = (over: Record<string, unknown> = {}) => ({
  enabled: false, endpoint: 'http://127.0.0.1:9', region: 'auto', bucket: 'copy', accessKeyId: 'AKID', secretAccessKey: SECRET,
  intervalSeconds: 60, showBanner: true, ...over,
})

const app = Fastify({ logger: false })

before(async () => {
  initTestDb()
  app.addHook('preHandler', async (request) => {
    request.user = { userId: 1, email: 'admin@example.test', role: 'admin' }
  })
  await app.register(adminStaticMirrorRoutes, { prefix: '/static-mirror' })
  await app.ready()
})
after(async () => {
  await app.close()
  teardownTestDb(testDb)
})

const audits = () => db.select().from(auditLog).where(eq(auditLog.entityType, 'static_mirror'))

describe('admin static mirror routes', () => {
  it('serves the settings with the secret masked', async () => {
    const response = await app.inject('/static-mirror')
    assert.equal(response.statusCode, 200)
    assert.ok(response.json().settings)
    assert.ok(!response.body.includes(SECRET))
  })

  it('saves the settings, masks the secret in the answer and audits the change without the secret', async () => {
    const response = await app.inject({ method: 'PUT', url: '/static-mirror', payload: form() })
    assert.equal(response.statusCode, 200)
    assert.equal(response.json().settings.bucket, 'copy')
    assert.equal(response.json().settings.secretAccessKey, SECRET_MASK)
    assert.ok(!response.body.includes(SECRET))

    const rows = await audits()
    assert.equal(rows.length, 1)
    assert.ok(!JSON.stringify(rows).includes(SECRET))
  })

  it('writes no audit entry when nothing changed', async () => {
    const before = (await audits()).length
    const response = await app.inject({ method: 'PUT', url: '/static-mirror', payload: form({ secretAccessKey: SECRET_MASK }) })
    assert.equal(response.statusCode, 200)
    assert.equal((await audits()).length, before)
  })

  it('records that the secret changed, never what it is', async () => {
    const response = await app.inject({ method: 'PUT', url: '/static-mirror', payload: form({ secretAccessKey: 'ANOTHER-SECRET' }) })
    assert.equal(response.statusCode, 200)
    const rows = JSON.stringify(await audits())
    assert.ok(rows.includes('secretAccessKey'))
    assert.ok(rows.includes('[redacted]'))
    assert.ok(!rows.includes('ANOTHER-SECRET'))
    assert.ok(!rows.includes(SECRET))
  })

  it('answers 400 for settings that cannot be saved', async () => {
    const response = await app.inject({ method: 'PUT', url: '/static-mirror', payload: form({ enabled: true, bucket: '' }) })
    assert.equal(response.statusCode, 400)
    assert.ok(response.json().error)
  })

  it('treats an empty body as no change instead of failing', async () => {
    const response = await app.inject({ method: 'PUT', url: '/static-mirror', payload: {} })
    assert.equal(response.statusCode, 200)
  })
})
