import { Link } from 'react-router-dom'
import { SettingsPage } from '@better-forge/ui'

/** The account settings, with the way to the personal access tokens that agents connect with (MCP). */
export default function Settings() {
  return (
    <SettingsPage
      actions={(
        <Link to="/admin/personal-tokens" className="btn btn-secondary">
          <span className="material-symbols-outlined" aria-hidden="true">smart_toy</span>
          MCP
        </Link>
      )}
    />
  )
}
