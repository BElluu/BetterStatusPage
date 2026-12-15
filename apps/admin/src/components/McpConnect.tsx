import { CopyButton } from '@better-forge/ui'

const CODE = { background: 'var(--m3-surface-container)', border: '1px solid var(--m3-outline-variant)' }

/** What to run to connect Claude Code with the personal access token that was just created. */
export function McpConnect({ token }: { token: string }) {
  const command = `claude mcp add --transport http bsp "${window.location.origin}/mcp" --header "Authorization: Bearer ${token}"`
  return (
    <div className="space-y-2 mt-4">
      <p className="text-xs" style={{ color: 'var(--m3-secondary)' }}>
        Connect Claude Code with it (an administrator has to turn on MCP first, below)
      </p>
      <div className="flex items-center gap-3 rounded-lg px-3 py-2" style={CODE}>
        <code className="font-mono text-xs break-all flex-1">{command}</code>
        <CopyButton value={command} label="Copy command" />
      </div>
    </div>
  )
}
