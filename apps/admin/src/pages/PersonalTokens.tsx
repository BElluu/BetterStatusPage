import { useState } from 'react'
import { PersonalTokensPage, getCurrentUser } from '@better-forge/ui'
import { roleTokenScopes, TOKEN_PRESETS, TOKEN_RESOURCES } from '@bsp/shared'
import { McpConnect } from '../components/McpConnect'
import { McpSettingsModal } from '../components/McpSettingsModal'

/**
 * The personal access tokens of the signed-in user, limited to what their role may do. An administrator also finds here
 * the MCP button: the switches of the agents that connect with those tokens.
 */
export default function PersonalTokens() {
  const user = getCurrentUser()
  const [showMcp, setShowMcp] = useState(false)
  return (
    <>
      <PersonalTokensPage
        resources={TOKEN_RESOURCES}
        presets={TOKEN_PRESETS}
        roleScopes={roleTokenScopes(user?.role ?? '')}
        created={(token) => <McpConnect token={token} />}
        actions={user?.role === 'admin' && (
          <button type="button" onClick={() => setShowMcp(true)} className="btn btn-secondary">
            <span className="material-symbols-outlined" aria-hidden="true">smart_toy</span>
            MCP
          </button>
        )}
      />
      {showMcp && <McpSettingsModal onClose={() => setShowMcp(false)} />}
    </>
  )
}
