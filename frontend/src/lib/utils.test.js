import { describe, expect, it } from 'vitest'
import {
  cn,
  computeReadStats,
  extractBlogTitle,
  slugifyTitle,
  stripMarkdownForCopy,
} from './utils'

describe('frontend utils', () => {
  it('merges class names cleanly with cn', () => {
    expect(cn('px-2', 'py-1', 'px-4')).toBe('py-1 px-4')
  })

  it('extracts markdown headings and falls back safely', () => {
    expect(extractBlogTitle('# Hello *World*\n\nBody text')).toBe('Hello World')
    expect(extractBlogTitle('', 'Fallback Title')).toBe('Fallback Title')
  })

  it('computes word and read time statistics', () => {
    expect(computeReadStats('')).toEqual({ words: 0, minutes: 0, characters: 0 })
    const stats = computeReadStats('one two three four five')
    expect(stats.words).toBe(5)
    expect(stats.minutes).toBe(1)
  })

  it('strips markdown formatting and slugifies titles', () => {
    expect(stripMarkdownForCopy('## **Bold** and _ok_ [Link](https://x.com)')).toBe(
      'Bold and _ok_ Link'
    )
    expect(slugifyTitle('WebClub NITK: Silicon Maze!')).toBe(
      'webclub-nitk-silicon-maze'
    )
  })
})
