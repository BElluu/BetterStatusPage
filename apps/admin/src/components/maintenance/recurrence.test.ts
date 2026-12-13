import { describe, expect, it } from 'vitest'
import { describeRecurrence, WEEKDAY_LABELS, WEEKDAY_ORDER } from './recurrence'

describe('weekday tables', () => {
  it('starts the week on Monday and covers every day once', () => {
    expect(WEEKDAY_ORDER[0]).toBe(1)
    expect(WEEKDAY_ORDER.at(-1)).toBe(0)
    expect([...WEEKDAY_ORDER].sort()).toEqual([0, 1, 2, 3, 4, 5, 6])
    expect(WEEKDAY_LABELS[0]).toBe('Sun')
    expect(WEEKDAY_LABELS[1]).toBe('Mon')
  })
})

describe('describeRecurrence', () => {
  const base = { recurrenceDays: [] as number[], timezone: 'Europe/Warsaw', recurrenceUntil: null }

  it('describes a daily window with its time zone', () => {
    expect(describeRecurrence({ ...base, recurrence: 'daily' })).toBe('Every day · Europe/Warsaw')
  })

  it('lists weekly days in week order (Monday first, Sunday last), whatever order they were stored in', () => {
    expect(describeRecurrence({ ...base, recurrence: 'weekly', recurrenceDays: [0, 5, 1] })).toBe('Every Mon, Fri, Sun · Europe/Warsaw')
  })

  it('ignores days outside the weekday list', () => {
    expect(describeRecurrence({ ...base, recurrence: 'weekly', recurrenceDays: [3, 9] })).toBe('Every Wed · Europe/Warsaw')
  })

  it('adds the end of the series when there is one', () => {
    const until = new Date('2027-01-31T12:00:00Z').getTime()
    expect(describeRecurrence({ ...base, recurrence: 'daily', recurrenceUntil: until })).toMatch(/^Every day · Europe\/Warsaw until .+2027/)
  })

  it('omits the end of the series when it is open ended', () => {
    expect(describeRecurrence({ ...base, recurrence: 'daily' })).not.toContain('until')
  })
})
