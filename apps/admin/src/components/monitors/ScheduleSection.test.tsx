import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ScheduleSection, type ScheduleValues } from './ScheduleSection'

const values: ScheduleValues = { intervalSecs: 60, timeoutMs: 5000, retries: 1, failureThreshold: 3, recoveryThreshold: 2 }

describe('ScheduleSection', () => {
  it('summarises the timing and thresholds while collapsed', () => {
    render(<ScheduleSection values={values} onChange={() => {}} />)
    const toggle = screen.getByRole('button', { name: /Schedule & alerting/ })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    for (const chip of ['Every 60 s', 'Timeout 5 s', '1 attempt', 'Alert after 3', 'Recover after 2']) {
      expect(screen.getByText(chip)).toBeInTheDocument()
    }
  })

  it('pluralises attempts', () => {
    render(<ScheduleSection values={{ ...values, retries: 3 }} onChange={() => {}} />)
    expect(screen.getByText('3 attempts')).toBeInTheDocument()
  })

  it('opens and closes the fields, keeping them mounted', () => {
    render(<ScheduleSection values={values} onChange={() => {}} />)
    const toggle = screen.getByRole('button', { name: /Schedule & alerting/ })
    const interval = screen.getByLabelText('Interval (s)', { selector: 'input' })
    expect(interval).not.toBeVisible()
    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(interval).toBeVisible()
    fireEvent.click(toggle)
    expect(interval).not.toBeVisible()
  })

  it('reports each edited field as a numeric patch', () => {
    const onChange = vi.fn()
    render(<ScheduleSection values={values} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Interval (s)', { selector: 'input' }), { target: { value: '120' } })
    fireEvent.change(screen.getByLabelText('Timeout (ms)', { selector: 'input' }), { target: { value: '8000' } })
    expect(onChange).toHaveBeenNthCalledWith(1, { intervalSecs: 120 })
    expect(onChange).toHaveBeenNthCalledWith(2, { timeoutMs: 8000 })
  })

  it('never lets attempts or thresholds drop below 1', () => {
    const onChange = vi.fn()
    render(<ScheduleSection values={values} onChange={onChange} />)
    fireEvent.change(screen.getByLabelText('Attempts', { selector: 'input' }), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText('Alert after (checks)', { selector: 'input' }), { target: { value: '-4' } })
    fireEvent.change(screen.getByLabelText('Recover after (checks)', { selector: 'input' }), { target: { value: '0' } })
    expect(onChange).toHaveBeenNthCalledWith(1, { retries: 1 })
    expect(onChange).toHaveBeenNthCalledWith(2, { failureThreshold: 1 })
    expect(onChange).toHaveBeenNthCalledWith(3, { recoveryThreshold: 1 })
  })
})
