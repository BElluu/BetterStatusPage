import assert from 'node:assert/strict'
import { after, before, beforeEach, describe, it } from 'node:test'
import { db } from '../src/db/client.js'
import { monitors, notificationDeliveries } from '../src/db/schema.js'
import { getSystemHealthReport } from '../src/services/systemHealth.js'
import { createTestDb, initTestDb, teardownTestDb } from './helpers/testDb.js'

const testDb = createTestDb('bsp-system-health-test-')
const NOW = 1_800_000_000_000

const monitor = (name: string, lastCheckedAt: number | null, intervalSecs = 60) => ({
  name, type: 'https', config: '{}', intervalSecs, lastCheckedAt, createdAt: NOW, updatedAt: NOW,
})

const delivery = (status: string, deliveredAt: number | null = null) => ({
  channelId: 1, channelName: 'Ops', channelType: 'webhook', monitorId: null, monitorName: 'Site', eventType: 'status_change',
  status, targetStatus: 'down', previousStatus: 'up', variables: '{}', deliveredAt, createdAt: NOW, updatedAt: NOW,
})

before(() => initTestDb())
after(() => teardownTestDb(testDb))
beforeEach(async () => {
  await db.delete(monitors)
  await db.delete(notificationDeliveries)
})

describe('system health: monitoring', () => {
  it('counts monitors, flags the ones whose last check is older than two intervals, and reports the newest check', async () => {
    await db.insert(monitors).values([
      monitor('fresh', NOW - 30_000),
      monitor('stale', NOW - 500_000),
      monitor('never checked', null),
    ])
    const { monitoring } = await getSystemHealthReport(NOW)
    assert.equal(monitoring.configuredMonitors, 3)
    assert.equal(monitoring.overdueMonitors, 2)
    assert.equal(monitoring.lastMonitorCheckAt, NOW - 30_000)
  })

  it('treats a monitor checked within two intervals as on time', async () => {
    await db.insert(monitors).values(monitor('on time', NOW - 119_000, 60))
    const { monitoring } = await getSystemHealthReport(NOW)
    assert.equal(monitoring.overdueMonitors, 0)
  })

  it('reports no newest check when nothing has been checked', async () => {
    await db.insert(monitors).values(monitor('never checked', null))
    const { monitoring } = await getSystemHealthReport(NOW)
    assert.equal(monitoring.lastMonitorCheckAt, null)
  })

  it('is an error while the scheduler is not running, whatever the monitors say', async () => {
    const { monitoring } = await getSystemHealthReport(NOW)
    assert.equal(monitoring.schedulerRunning, false)
    assert.equal(monitoring.status, 'error')
  })
})

describe('system health: notifications', () => {
  it('is ok with no deliveries at all', async () => {
    const { notifications } = await getSystemHealthReport(NOW)
    assert.deepEqual(notifications, { status: 'ok', pending: 0, failed: 0, lastDeliveredAt: null })
  })

  it('needs attention while a delivery is pending or failed, and reports the last delivery', async () => {
    await db.insert(notificationDeliveries).values([
      delivery('sent', NOW - 5_000),
      delivery('sent', NOW - 9_000),
      delivery('pending'),
      delivery('failed'),
      delivery('failed'),
    ])
    const { notifications } = await getSystemHealthReport(NOW)
    assert.equal(notifications.status, 'attention')
    assert.equal(notifications.pending, 1)
    assert.equal(notifications.failed, 2)
    assert.equal(notifications.lastDeliveredAt, NOW - 5_000)
  })

  it('stays ok when everything was delivered', async () => {
    await db.insert(notificationDeliveries).values(delivery('sent', NOW - 1_000))
    const { notifications } = await getSystemHealthReport(NOW)
    assert.equal(notifications.status, 'ok')
  })
})

describe('system health: optional parts', () => {
  it('reports the static mirror and the backup schedule as disabled when they are not set up', async () => {
    const report = await getSystemHealthReport(NOW)
    assert.equal(report.staticMirror.status, 'disabled')
    assert.equal(report.staticMirror.enabled, false)
    assert.equal(report.backups.status, 'disabled')
    assert.equal(report.backups.scheduleEnabled, false)
  })
})
