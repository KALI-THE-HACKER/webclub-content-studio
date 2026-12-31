import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SpamMaker } from './SpamMaker'

const MOCK_CATALOG = {
  sigs: [
    {
      id: 'algorithms',
      name: 'Algorithms SIG',
      shortName: 'Algorithms',
      tagline: 'Competitive programming and DSA.',
      visualTheme: 'Geometric grid',
      events: [
        {
          id: 'tux-coder',
          name: 'TUX Coder',
          description: 'Flagship competitive programming team event.',
          defaultType: 'offline',
          tags: ['Flagship', 'Team Contest'],
        },
      ],
    },
    {
      id: 'systems',
      name: 'Systems & Security SIG',
      shortName: 'Systems',
      tagline: 'OS, Linux, and security.',
      visualTheme: 'Terminal minimalism',
      events: [
        {
          id: 'wec-ctf',
          name: 'WEC-CTF',
          description: 'Open online Capture The Flag competition.',
          defaultType: 'online',
          tags: ['CTF', 'Security'],
        },
      ],
    },
  ],
}

function createTextStreamResponse(text) {
  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(text))
      controller.close()
    },
  })
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  })
}

describe('SpamMaker', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    window.HTMLElement.prototype.scrollIntoView = vi.fn()
  })

  it('loads SIG catalog, updates events when SIG changes, and adapts location label for online/offline', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => MOCK_CATALOG,
    })

    render(<SpamMaker />)

    expect(await screen.findByRole('radio', { name: /Algorithms/i })).toBeInTheDocument()
    expect(screen.getByDisplayValue('TUX Coder')).toBeInTheDocument()
    expect(screen.getByLabelText(/Venue \/ Location/i)).toBeInTheDocument()

    // Switch to Systems SIG (default online event)
    fireEvent.click(screen.getByRole('radio', { name: /Systems/i }))
    expect(screen.getByDisplayValue('WEC-CTF')).toBeInTheDocument()
    expect(screen.getByLabelText(/Platform \/ Meet Link/i)).toBeInTheDocument()
  })

  it('shows validation error when submitting without date and location', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => MOCK_CATALOG,
    })

    render(<SpamMaker />)
    await screen.findByRole('radio', { name: /Algorithms/i })

    fireEvent.click(screen.getByRole('button', { name: /Generate Spam & Poster Prompt/i }))
    expect(await screen.findByRole('status')).toHaveTextContent(/enter the event date/i)
  })

  it('streams WhatsApp spam, renders poster prompt, and regenerates with custom prompt', async () => {
    const fetchMock = vi.fn(async (url) => {
      if (String(url).includes('/api/spam/events')) {
        return { ok: true, json: async () => MOCK_CATALOG }
      }
      if (String(url).includes('/api/spam/generate-stream')) {
        const callCount = fetchMock.mock.calls.filter(([u]) =>
          String(u).includes('/api/spam/generate-stream')
        ).length
        return createTextStreamResponse(
          callCount === 1
            ? 'Greetings from Web Enthusiasts’ Club ✨\n\n*TUX Coder is here!*'
            : 'Greetings from Web Enthusiasts’ Club ✨\n\n*Short hype TUX Coder!*'
        )
      }
      if (String(url).includes('/api/spam/generate-poster-prompt')) {
        return {
          ok: true,
          json: async () => ({
            posterPrompt: '4:5 vertical poster for TUX Coder by WebClub NITK.',
          }),
        }
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    globalThis.fetch = fetchMock

    render(<SpamMaker />)
    await screen.findByRole('radio', { name: /Algorithms/i })

    fireEvent.change(screen.getByLabelText(/Date & Time/i), {
      target: { value: 'Jan 15, 2027 · 6:00 PM' },
    })
    fireEvent.change(screen.getByLabelText(/Venue \/ Location/i), {
      target: { value: 'WebClub Office' },
    })

    fireEvent.click(screen.getByRole('button', { name: /Generate Spam & Poster Prompt/i }))

    expect(await screen.findByText(/TUX Coder is here!/i)).toBeInTheDocument()
    expect(
      await screen.findByText(/4:5 vertical poster for TUX Coder/i)
    ).toBeInTheDocument()

    // Regenerate with custom prompt
    fireEvent.change(screen.getByLabelText(/Regenerate with custom prompt/i), {
      target: { value: 'Make it shorter and punchier' },
    })
    fireEvent.click(screen.getByRole('button', { name: /Regenerate Spam/i }))

    await waitFor(() => {
      expect(screen.getByText(/Short hype TUX Coder!/i)).toBeInTheDocument()
    })
  })
})
