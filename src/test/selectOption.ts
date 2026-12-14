import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import type { UserEvent } from '@testing-library/user-event'

type Pick = string | ((o: { value: string; label: string }) => boolean)

function findOption(pick: Pick): HTMLElement {
  const list = screen.getByRole('listbox')
  const all = [...list.querySelectorAll<HTMLElement>('[data-option-value]')]
  const hit = all.find((o) => {
    const value = o.dataset.optionValue ?? ''
    return typeof pick === 'string' ? value === pick : pick({ value, label: o.textContent ?? '' })
  })
  if (!hit) throw new Error(`No matching option in the picker. Options: ${all.map((o) => o.dataset.optionValue).join(', ')}`)
  return hit
}

/**
 * Picks an option on a SearchSelect: opens it, waits for the option, clicks it, and returns its
 * value. `pick` is the option value, or a test on value and label. Stands in for
 * user.selectOptions, which only works on a native <select>.
 */
export async function selectOption(user: UserEvent, trigger: HTMLElement, pick: Pick): Promise<string> {
  await user.click(trigger)
  const option = await waitFor(() => findOption(pick))
  const value = option.dataset.optionValue!
  await user.click(option)
  return value
}

/** The same with fireEvent, for tests that do not use user-event. */
export async function selectOptionSync(trigger: HTMLElement, pick: Pick): Promise<string> {
  act(() => {
    fireEvent.click(trigger)
  })
  const option = await waitFor(() => findOption(pick))
  const value = option.dataset.optionValue!
  fireEvent.click(option)
  return value
}
