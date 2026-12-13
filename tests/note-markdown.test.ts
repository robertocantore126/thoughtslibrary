import { describe, expect, it } from 'vitest'
import { htmlToMarkdown } from '../src/helpers/markdown'

describe('storing what was typed in a note', () => {
  it('keeps every empty line', () => {
    expect(htmlToMarkdown('<p>a</p><p><br></p><p><br></p><p>b</p>')).toBe('a\n\n&nbsp;\n\n&nbsp;\n\nb')
    expect(htmlToMarkdown('<p>a<br><br>b</p>')).toBe('a  \n&nbsp;  \nb')
  })

  it('keeps spaces inside and before the text', () => {
    expect(htmlToMarkdown('<p>a&nbsp; b&nbsp;</p><p>&nbsp; c</p>')).toBe('a  b\n\n&nbsp;&nbsp;c')
  })

  it('stores nothing when only empty lines are left', () => {
    expect(htmlToMarkdown('<p><br></p><p>&nbsp;</p>')).toBe('')
  })
})
