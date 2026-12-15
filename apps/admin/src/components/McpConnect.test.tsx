import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { McpConnect } from './McpConnect'

describe('McpConnect', () => {
  it('gives the command for Claude Code with the new token in it', () => {
    render(<McpConnect token="bsppat_secret" />)
    expect(screen.getByText(`claude mcp add --transport http bsp "${window.location.origin}/mcp" --header "Authorization: Bearer bsppat_secret"`)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copy command' })).toBeInTheDocument()
  })
})
