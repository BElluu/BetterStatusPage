import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, describe, it } from 'node:test'
import { requiredScope, tokenAllows } from '@better-forge/contracts'
import { ROLE_TOKEN_SCOPES } from '@bsp/shared'
import { createTestDb, initTestDb, teardownTestDb } from './helpers/testDb.js'
import { describeRouteTable } from './helpers/routeTable.js'

const SNAPSHOT = fileURLToPath(new URL('./fixtures/route-table.txt', import.meta.url))
const testDb = createTestDb('bsp-route-table-')
process.env['UPLOAD_DIR'] = join(testDb.dir, 'uploads')
process.env['UPDATE_CHECK'] = 'false'

before(() => initTestDb())
after(() => teardownTestDb(testDb))

// Guards the module extraction: the HTTP surface (method, path, token access, token part, role) must not change.
// Regenerate deliberately with UPDATE_SNAPSHOTS=1 when a route is added or changed on purpose.
describe('route table', () => {
  it('matches the committed snapshot', async () => {
    const actual = (await describeRouteTable()).join('\n') + '\n'
    if (process.env['UPDATE_SNAPSHOTS'] === '1' || !existsSync(SNAPSHOT)) {
      mkdirSync(join(SNAPSHOT, '..'), { recursive: true })
      writeFileSync(SNAPSHOT, actual)
    }
    assert.equal(actual, readFileSync(SNAPSHOT, 'utf8').replace(/\r\n/g, '\n'))
  })
})

// A personal token holds what its user's role allows. The map that says so (`ROLE_TOKEN_SCOPES`) is written by hand; this
// derives the same from the roles of every route a token may call, so a new route or a changed guard cannot leave it behind.
describe('role token scopes', () => {
  const rows = readFileSync(SNAPSHOT, 'utf8').split('\n').filter(Boolean).map((line) => {
    const [request = '', , token = '', scope = '', roles = ''] = line.split(' | ')
    return { method: request.split(' ')[0]!, token: token === 'token=yes', scope: scope.replace('scope=', ''), roles: roles.replace('roles=', '').split(',') }
  }).filter((row) => row.token && row.scope !== '-' && row.scope !== 'custom')

  for (const [role, granted] of Object.entries(ROLE_TOKEN_SCOPES)) {
    it(`gives ${role} exactly the permissions of the routes ${role} may call`, () => {
      const needed = new Set(rows.filter((row) => row.roles.includes(role)).map((row) => requiredScope(row.scope, row.method)))
      assert.deepEqual([...needed].filter((scope) => !tokenAllows(granted, scope)).sort(), [], `${role} lacks a permission its routes need`)
      assert.deepEqual(granted.filter((scope) => !needed.has(scope)).sort(), [], `${role} has a permission no route of its needs`)
    })
  }

  it('lists every role that exists', async () => {
    const { APP_ROLES } = await import('../src/kit/roles.js')
    assert.deepEqual(Object.keys(ROLE_TOKEN_SCOPES).sort(), ['admin', ...APP_ROLES].sort())
  })
})
