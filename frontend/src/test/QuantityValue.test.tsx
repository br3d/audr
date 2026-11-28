import { describe, it, expect, vi } from 'vitest'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import QuantityValue, { formatQuantity, fullQuantity } from '../components/QuantityValue'

describe('formatQuantity (AUD-973)', () => {
  it.each([
    ['27213.000000000000000000', '27,213'],
    ['1234567.891234', '1,234,567.89'],
    ['1000.999', '1,000.99'],
    ['1.500000000000000000', '1.5'],
    ['12.345678', '12.3456'],
    ['0.123456789', '0.1234'],
    ['0.0012345678', '0.001234'],
    ['0.0001', '0.0001'],
    ['0.00012345', '0.0001234'],
    ['0', '0'],
    ['0.000000000000000000', '0'],
  ])('formats %s as %s', (input, expected) => {
    expect(formatQuantity(input)).toBe(expected)
  })

  it('never shows a non-zero dust amount as zero', () => {
    expect(formatQuantity('0.000000000000000001')).toBe('<0.0001')
    expect(formatQuantity('0.00009999')).toBe('<0.0001')
  })

  it('never rounds a balance up past what is held', () => {
    expect(formatQuantity('0.99999999')).toBe('0.9999')
    expect(formatQuantity('27213.999')).toBe('27,213.99')
  })

  it('keeps the sign on negative amounts', () => {
    expect(formatQuantity('-1234.5')).toBe('-1,234.5')
  })
})

describe('fullQuantity', () => {
  it('drops padding zeros but keeps every significant digit', () => {
    expect(fullQuantity('27213.000000000000000000')).toBe('27213')
    expect(fullQuantity('0.000000000000000001')).toBe('0.000000000000000001')
    expect(fullQuantity('123456789.123456789012345678')).toBe('123456789.123456789012345678')
  })
})

describe('<QuantityValue>', () => {
  it('copies the exact amount, not the rounded one', () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() => {
      root.render(<QuantityValue value="0.000000000000000001" symbol="LIT" />)
    })
    const span = container.querySelector('[data-testid="quantity-value"]')!
    expect(span.textContent).toBe('<0.0001 LIT')

    const setData = vi.fn()
    const event = new Event('copy', { bubbles: true, cancelable: true }) as Event & {
      clipboardData: { setData: typeof setData }
    }
    Object.defineProperty(event, 'clipboardData', { value: { setData } })
    act(() => {
      span.dispatchEvent(event)
    })
    expect(setData).toHaveBeenCalledWith('text/plain', '0.000000000000000001 LIT')
    expect(event.defaultPrevented).toBe(true)

    act(() => root.unmount())
    document.body.removeChild(container)
  })
})
