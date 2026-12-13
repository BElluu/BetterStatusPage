import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ActionRun } from '@bsp/shared'
import { ToastProvider } from '@better-forge/ui'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../api/client'
import { ActionRunHistory } from './ActionRunHistory'

vi.mock('../../api/client', () => ({ api: { get: vi.fn(), post: vi.fn() } }))

const run = (overrides: Partial<ActionRun> = {}): ActionRun => ({
  id: 1, actionId: 3, actionName: 'Start VM2', monitorId: 9, monitorName: 'Website', onStatus: 'down', status: 'succeeded',
  attemptCount: 1, maxAttempts: 3, nextAttemptAt: null, lastError: null, createdAt: 1_700_000_000_000,
  ...overrides,
} as ActionRun)

const list = (runs: ActionRun[], pages = 1) => ({ runs, total: runs.length, page: 1, pages })

let runs = list([])
const runCalls = () => vi.mocked(api.get).mock.calls.map(([path]) => String(path)).filter((path) => path.startsWith('/admin/actions/runs'))

function renderHistory() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <ToastProvider><ActionRunHistory /></ToastProvider>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.resetAllMocks()
  runs = list([])
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path === '/admin/actions') return [{ id: 3, name: 'Start VM2' }, { id: 4, name: 'Stop VM2' }]
    if (path.startsWith('/admin/actions/runs')) return runs
    throw new Error(`Unexpected GET ${path}`)
  })
})

describe('ActionRunHistory', () => {
  it('explains an empty history, then an empty filtered one with a way back', async () => {
    const user = userEvent.setup()
    renderHistory()
    expect(await screen.findByText('No runs yet')).toBeInTheDocument()

    await user.selectOptions(screen.getByLabelText('Status'), 'failed')
    expect(await screen.findByText('No runs match these filters.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear the filters' }))
    expect(await screen.findByText('No runs yet')).toBeInTheDocument()
    expect(screen.getByLabelText('Status')).toHaveValue('')
  })

  it('sends the chosen filters to the API and returns to the first page', async () => {
    const user = userEvent.setup()
    runs = list([run()], 3)
    renderHistory()
    await screen.findByText('Website')

    await user.click(screen.getByRole('button', { name: /next/i }))
    await waitFor(() => expect(runCalls().some((path) => path.includes('page=2'))).toBe(true))

    await user.selectOptions(screen.getByLabelText('Action'), '4')
    await user.selectOptions(screen.getByLabelText('Status'), 'failed')
    await waitFor(() => expect(runCalls().at(-1)).toMatch(/page=1&limit=20&status=failed&actionId=4/))
  })

  it('shows when a pending run will be tried again and the attempt count', async () => {
    runs = list([run({ status: 'pending', attemptCount: 1, nextAttemptAt: 1_700_000_500_000, lastError: 'HTTP 502', onStatus: 'up' })])
    renderHistory()
    expect(await screen.findByText(/Next attempt/)).toBeInTheDocument()
    expect(screen.getByText('1/3')).toBeInTheDocument()
    expect(screen.getByText('HTTP 502')).toBeInTheDocument()
    expect(screen.getByText('when back up')).toBeInTheDocument()
  })

  it('rejects a run awaiting approval and shows when the request expires', async () => {
    const user = userEvent.setup()
    runs = list([run({ id: 7, status: 'awaiting_approval', nextAttemptAt: 1_700_003_600_000 })])
    vi.mocked(api.post).mockResolvedValue(run({ id: 7, status: 'cancelled' }) as never)
    renderHistory()

    expect(await screen.findByText(/Expires/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Reject run of Start VM2 for Website' }))
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/admin/actions/runs/7/reject', {}))
    expect(await screen.findByText('Run rejected.')).toBeInTheDocument()
  })

  it('tells why a retried run was cancelled instead of retried', async () => {
    const user = userEvent.setup()
    runs = list([run({ id: 5, status: 'failed', lastError: 'HTTP 500' })])
    vi.mocked(api.post).mockResolvedValue(run({ id: 5, status: 'cancelled', lastError: 'The monitor is up again' }) as never)
    renderHistory()

    await user.click(await screen.findByRole('button', { name: 'Retry run of Start VM2 for Website' }))
    expect(await screen.findByText('Run cancelled: The monitor is up again')).toBeInTheDocument()
  })

  it('reports a failed retry and a failed decision with the server message', async () => {
    const user = userEvent.setup()
    runs = list([run({ id: 5, status: 'failed' }), run({ id: 6, status: 'awaiting_approval' })])
    vi.mocked(api.post).mockRejectedValueOnce(new Error('Action is disabled')).mockRejectedValueOnce(new Error(''))
    renderHistory()

    await user.click(await screen.findByRole('button', { name: 'Retry run of Start VM2 for Website' }))
    expect(await screen.findByText('Action is disabled')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Approve run of Start VM2 for Website' }))
    expect(await screen.findByText('Could not save the decision')).toBeInTheDocument()
  })

  it('offers a retry when the history cannot be loaded', async () => {
    const user = userEvent.setup()
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/admin/actions') return []
      throw new Error('boom')
    })
    renderHistory()
    expect(await screen.findByText('Could not load action runs.')).toBeInTheDocument()

    vi.mocked(api.get).mockImplementation(async (path: string) => (path === '/admin/actions' ? [] : list([run()])))
    await user.click(screen.getByRole('button', { name: /try again/i }))
    expect(await screen.findByText('Website')).toBeInTheDocument()
  })
})
