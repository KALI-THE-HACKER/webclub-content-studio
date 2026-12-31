import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BriefForm } from './BriefForm'

function renderBriefForm(overrides = {}) {
  const props = {
    topic: 'Test Blog Title',
    onTopicChange: vi.fn(),
    overview: '',
    onOverviewChange: vi.fn(),
    sourceFile: null,
    onSourceFileChange: vi.fn(),
    tone: 'Professional',
    onToneChange: vi.fn(),
    language: 'English',
    onLanguageChange: vi.fn(),
    length: 'Medium',
    onLengthChange: vi.fn(),
    imageCount: '3',
    onImageCountChange: vi.fn(),
    heroImage: true,
    onHeroImageChange: vi.fn(),
    style: 'Minimal line art',
    onStyleChange: vi.fn(),
    isLoading: false,
    generationStage: 'idle',
    notice: null,
    onSubmit: vi.fn((e) => e.preventDefault()),
    onStop: vi.fn(),
    ...overrides,
  }
  return { ...render(<BriefForm {...props} />), props }
}

describe('BriefForm optional overview and reference upload', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('renders optional overview textarea with word counter and updates on input', () => {
    const { props } = renderBriefForm({
      overview: 'rough draft with five words',
    })

    expect(screen.getByLabelText(/Overview or unstructured notes/i)).toBeInTheDocument()
    expect(screen.getByText(/5 \/ 5,000 words/i)).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Overview or unstructured notes/i), {
      target: { value: 'Updated unstructured thoughts' },
    })
    expect(props.onOverviewChange).toHaveBeenCalledWith('Updated unstructured thoughts')
  })

  it('uploads a file to /api/blogs/extract-text and displays extracted metadata', async () => {
    globalThis.fetch = vi.fn().mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        filename: 'notes.md',
        text: 'Extracted markdown text',
        wordCount: 3,
        truncated: false,
      }),
    })

    const { props } = renderBriefForm()
    const fileInput = screen.getByLabelText(/Reference document/i)
    const file = new File(['Extracted markdown text'], 'notes.md', {
      type: 'text/markdown',
    })

    fireEvent.change(fileInput, { target: { files: [file] } })

    await waitFor(() => {
      expect(props.onSourceFileChange).toHaveBeenCalledWith({
        filename: 'notes.md',
        text: 'Extracted markdown text',
        wordCount: 3,
        truncated: false,
      })
    })
  })

  it('shows attached file summary and allows removing it', () => {
    const { props } = renderBriefForm({
      sourceFile: {
        filename: 'outline.pdf',
        text: 'PDF content',
        wordCount: 120,
        truncated: false,
      },
    })

    expect(screen.getByText('outline.pdf')).toBeInTheDocument()
    expect(screen.getByText(/120 words extracted/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Remove uploaded file/i }))
    expect(props.onSourceFileChange).toHaveBeenCalledWith(null)
  })
})
