import { readFileSync } from 'node:fs'
import { request } from '@playwright/test'
import { ADMIN, ADMIN_URL, API_URL, credentialsFile, expect, pageAs, test, unique } from './fixtures'

const BASE = `${API_URL}/api/v1/admin`

/** Calls the API the way an agent or a script does: a bearer token and no cookie. */
async function withToken(token: string, path: string): Promise<number> {
  const client = await request.newContext({ extraHTTPHeaders: { authorization: `Bearer ${token}` } })
  try { return (await client.get(`${BASE}/${path}`)).status() } finally { await client.dispose() }
}

test('an operator makes a personal token on the Personal tokens page, limited to their role, and the API treats it as them', async ({ browser, adminPage: admin }) => {
  const operator = await pageAs(browser, 'operator')
  const { email, password } = JSON.parse(readFileSync(credentialsFile('operator'), 'utf8')) as { email: string; password: string }
  const name = unique('Agent')

  await operator.goto(`${ADMIN_URL}/personal-tokens`)
  await operator.getByRole('button', { name: 'New token' }).click()
  const dialog = operator.getByRole('dialog', { name: 'New personal token' })
  await dialog.getByLabel('Name').fill(name)
  // What the operator role does not have cannot be ticked.
  await expect(dialog.getByRole('checkbox', { name: 'Audit log read' })).toBeDisabled()
  await dialog.getByRole('checkbox', { name: 'Monitors read' }).check()
  await dialog.getByRole('button', { name: 'Create', exact: true }).click()
  await operator.getByRole('dialog', { name: 'Create token' }).getByLabel('Your current password').fill(password)
  await operator.getByRole('dialog', { name: 'Create token' }).getByRole('button', { name: 'Create token' }).click()

  const token = (await operator.locator('code', { hasText: 'bsppat_' }).first().innerText()).trim()
  await expect(operator.getByText(/claude mcp add/)).toBeVisible()

  expect(await withToken(token, 'monitors')).toBe(200)
  expect(await withToken(token, 'incidents')).toBe(403)
  expect(await withToken(token, 'users')).toBe(403)
  expect(await withToken(token, 'personal-tokens')).toBe(403)

  // The administrator sees it among the user's tokens and can revoke it; the user cannot be made a token for.
  await admin.goto(`${ADMIN_URL}/users`)
  await admin.getByRole('button', { name: `Personal tokens of ${email}` }).click()
  await expect(admin.getByText(name)).toBeVisible()
  await admin.getByRole('button', { name: `Revoke ${name}` }).click()
  await admin.getByRole('dialog', { name: 'Revoke token' }).getByRole('button', { name: 'Revoke' }).click()
  await expect.poll(() => withToken(token, 'monitors')).toBe(401)

  await operator.context().close()
})

test('the administrator audit log shows who a personal token acted for', async ({ adminPage: page, adminApi }) => {
  // The administrator's own token, used to make one change.
  const name = unique('Admin agent')
  const created = await adminApi.post('admin/personal-tokens', { data: { name, scopes: ['monitors:write'], currentPassword: ADMIN.password } })
  expect(created.ok(), await created.text()).toBeTruthy()
  const { token } = await created.json() as { token: string }
  const monitor = unique('By agent')
  const client = await request.newContext({ extraHTTPHeaders: { authorization: `Bearer ${token}` } })
  const made = await client.post(`${BASE}/monitors`, { data: { name: monitor, type: 'https', config: { url: `${API_URL}/health` } } })
  expect(made.ok(), await made.text()).toBeTruthy()
  await client.dispose()

  await page.goto(`${ADMIN_URL}/audit-log`)
  await expect(page.getByText(monitor)).toBeVisible()
  await expect(page.getByText(`via personal token "${name}"`, { exact: false }).first()).toBeVisible()
})
