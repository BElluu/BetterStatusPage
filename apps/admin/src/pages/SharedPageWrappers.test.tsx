import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import type { AuditEntities } from '@better-forge/ui'
import type { TokenPreset, TokenResource } from '@better-forge/contracts'
import AuditLog, { ENTITY_TYPES_ALL_GROUPED } from './AuditLog'
import ApiTokens from './ApiTokens'
import Login from './Login'
import PersonalTokens from './PersonalTokens'
import Settings from './Settings'
import Users from './Users'

// The shared pages are tested in the interface package; here only what this product hands them is checked.
vi.mock('@better-forge/ui', () => ({
  ApiTokensPage: ({ resources, presets }: { resources: TokenResource[]; presets: TokenPreset[] }) => (
    <div><p data-testid="tokens">{resources.map((resource) => resource.key).join(',')}|{presets.map((preset) => preset.label).join(',')}</p></div>
  ),
  PersonalTokensPage: ({ roleScopes, created, actions }: { roleScopes: string[]; created: (token: string) => ReactNode; actions: ReactNode }) => (
    <section><p data-testid="role-scopes">{roleScopes.join(',')}</p>{created('bsppat_x')}{actions}</section>
  ),
  SettingsPage: ({ actions }: { actions: ReactNode }) => <header>{actions}</header>,
  getCurrentUser: () => currentUser,
  CopyButton: ({ label }: { label: string }) => <button type="button">{label}</button>,
  LoginPage: ({ headline, tagline, features }: { headline: ReactNode; tagline: string; features: Array<{ label: string }> }) => (
    <div data-testid="login"><h2>{headline}</h2><p>{tagline}</p><p>{features.map((feature) => feature.label).join('|')}</p></div>
  ),
  UsersPage: ({ roles, roleRank, defaultRole, actions, personalTokens }: { roles: Array<{ value: string }>; roleRank: Record<string, number>; defaultRole: string; actions: Array<{ label: string; dialog: (close: () => void) => unknown }>; personalTokens: boolean }) => (
    <p data-testid="users">{roles.map((role) => role.value).join(',')}|{Object.keys(roleRank).join(',')}|{defaultRole}|{actions.map((action) => action.label).join(',')}|{String(personalTokens)}</p>
  ),
  AuditLogPage: ({ entities }: { entities: AuditEntities }) => (
    <p data-testid="audit">{entities.groups.map((group) => group.label).join(',')}|{entities.labels['monitor']}|{entities.icons['monitor']}</p>
  ),
}))

vi.mock('../components/McpSettingsModal', () => ({
  McpSettingsModal: ({ onClose }: { onClose: () => void }) => <div role="dialog" aria-label="MCP for AI agents"><button type="button" onClick={onClose}>Close</button></div>,
}))

let currentUser: { role: string } | null = { role: 'admin' }

describe('shared pages as this product configures them', () => {
  it('gives the API tokens page the permissions of this API and its presets', () => {
    render(<ApiTokens />)
    const text = screen.getByTestId('tokens').textContent!
    expect(text).toContain('monitors,channels,actions,incidents')
    expect(text).toContain('Report incidents,Deploy monitoring,Read only')
  })

  it('gives the personal tokens page the permissions of the role of the user, and the MCP button to an administrator only', async () => {
    const user = userEvent.setup()
    currentUser = { role: 'operator' }
    const { unmount } = render(<PersonalTokens />)
    expect(screen.getByTestId('role-scopes').textContent).toContain('monitors:write')
    expect(screen.getByTestId('role-scopes').textContent).not.toContain('audit:read')
    expect(screen.getByText('claude mcp add', { exact: false })).toHaveTextContent('Bearer bsppat_x')
    expect(screen.queryByRole('button', { name: 'MCP' })).not.toBeInTheDocument()
    unmount()

    currentUser = { role: 'admin' }
    render(<PersonalTokens />)
    expect(screen.getByTestId('role-scopes').textContent).toContain('audit:read')
    await user.click(screen.getByRole('button', { name: 'MCP' }))
    expect(screen.getByRole('dialog', { name: 'MCP for AI agents' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('opens the personal tokens page from an MCP button in the settings', () => {
    render(<MemoryRouter><Settings /></MemoryRouter>)
    expect(screen.getByRole('link', { name: 'MCP' })).toHaveAttribute('href', '/admin/personal-tokens')
  })

  it('gives a role that is not known no permissions to hand to a token', () => {
    currentUser = null
    render(<PersonalTokens />)
    expect(screen.getByTestId('role-scopes').textContent).toBe('')
  })

  it('tells the sign-in page what this product is', () => {
    render(<Login />)
    const login = screen.getByTestId('login')
    expect(login).toHaveTextContent('Monitor everything.Stay ahead of issues.')
    expect(login).toHaveTextContent('uptime monitoring')
    expect(login).toHaveTextContent('Live status updates|Incidents and maintenance notices|Alerts through your notification channels')
  })

  it('gives the users page the roles of this product and the sign-in access settings', () => {
    render(<Users />)
    expect(screen.getByTestId('users').textContent).toBe('admin,operator,branding,viewer|admin,operator,branding,viewer|branding|Status page access|true')
  })

  it('gives the audit log every thing this product records, in sections', () => {
    render(<AuditLog />)
    expect(screen.getByTestId('audit').textContent).toBe('Monitoring,Notifications,Access & security,Appearance,System|Monitor|radio_button_checked')
    expect(ENTITY_TYPES_ALL_GROUPED).toBe(true)
  })
})
