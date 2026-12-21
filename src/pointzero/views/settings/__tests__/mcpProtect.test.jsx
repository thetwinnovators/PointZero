import { it, expect, beforeEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import McpSettings from '../McpSettings.jsx'
import { protectClients } from '../../../core/claudeProtect.js'

beforeEach(() => localStorage.clear())

it('shows the switch on by default and turns protection off', () => {
  render(<MemoryRouter><McpSettings /></MemoryRouter>)
  const box = screen.getByRole('checkbox', { name: /Protect client projects from Claude/ })
  expect(box).toBeChecked()
  fireEvent.click(box)
  expect(protectClients()).toBe(false)
})
