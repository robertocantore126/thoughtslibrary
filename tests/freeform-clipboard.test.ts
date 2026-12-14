import type { FreeformItem } from '../src/freeform/types'
import domino from '@mixmark-io/domino'
import { beforeAll, describe, expect, it } from 'vitest'
import { itemsToHtml, pastedRuns } from '../src/freeform/clipboard'
import { hexToHsl, hslToHex, INK_DARK, inkOn, PAPER_FILL, readableOn } from '../src/freeform/colors'
import { runsToPlain } from '../src/freeform/richtext'

beforeAll(() => {
  ;(globalThis as { DOMParser?: unknown }).DOMParser = class {
    parseFromString(html: string) {
      return domino.createDocument(html, true)
    }
  }
})

const paste = (html: string, size?: number) => pastedRuns(html, PAPER_FILL.dark, size)
const text = (html: string) => runsToPlain(paste(html))
const runOf = (html: string, word: string) => paste(html).find(run => run.text.includes(word))!

describe('pasting a formatted page', () => {
  it('keeps paragraphs apart and lines together', () => {
    expect(text('<h2>Title</h2>\n<p>One<br>two</p>\n<p>Three</p>')).toBe('Title\n\nOne\ntwo\n\nThree')
    const tight = 'style="margin-top:0pt;margin-bottom:0pt"'
    expect(text(`<p ${tight}>a</p><p ${tight}>b</p>`)).toBe('a\nb')
    expect(text('<div>a</div><div><br></div><div>b</div><div>c</div>')).toBe('a\n\nb\nc')
  })

  it('sets apart headings and spaced blocks that are only divs', () => {
    expect(text('<div>Intro <b>bold</b></div><div role="heading" aria-level="3">Title</div><ul style="margin:0"><li>a</li><li style="margin-bottom:8px">b</li><li>c</li></ul>'))
      .toBe('Intro bold\n\nTitle\n• a\n• b\n• c')
    expect(text('<div>Intro</div><div><span style="font-weight:700">Title</span></div><div>text</div>')).toBe('Intro\n\nTitle\ntext')
    expect(text('<div style="margin:0px 0px 10px">a</div><div>b</div><div style="padding-top:12px">c</div>')).toBe('a\n\nb\n\nc')
  })

  it('writes one bullet per list item, however many styles it has', () => {
    expect(text('<p>Before</p><ul>\n<li><p>one <b>bold</b> end</p></li>\n<li>two<ul><li>deep</li></ul></li>\n</ul><p>After</p>'))
      .toBe('Before\n\n• one bold end\n• two\n  • deep\n\nAfter')
    expect(text('<ol start="3"><li>c</li><li>d</li></ol>')).toBe('3. c\n4. d')
  })

  it('replaces the bullets Word draws with a symbol font', () => {
    const item = (words: string, level: number) => `<p class=MsoListParagraph style='mso-list:l0 level${level} lfo1'><span style='mso-list:Ignore'>·<span>&nbsp;&nbsp;</span></span>${words}</p>`
    expect(text(`${item('one', 1)}${item('two', 2)}`)).toBe('• one\n  • two')
  })

  it('separates table cells with tabs', () => {
    expect(text('<table>\n<tr>\n<td>a</td>\n<td></td>\n<td><p>c</p></td>\n</tr>\n<tr><td>d</td><td>e</td></tr></table>'))
      .toBe('a\t\tc\nd\te')
  })

  it('sizes headings against the text they are pasted into', () => {
    expect(runOf('<h1>Big</h1>', 'Big')).toMatchObject({ bold: true, fontSize: 26 })
    expect(paste('<h1>Big</h1>', 28)[0].fontSize).toBe(52)
  })

  it('drops the black, white and grey of the page it came from', () => {
    for (const color of ['#000000', 'rgb(31, 41, 55)', '#fff', 'rgb(230,232,238)']) {
      expect(runOf(`<p style="color:${color}">x</p>`, 'x').color).toBeUndefined()
    }
  })

  it('keeps a chosen colour, lightened when black paper would swallow it', () => {
    expect(runOf('<span style="color:#ff646b">x</span>', 'x').color).toBe('#ff646b')
    const navy = runOf('<font color="#000080">x</font>', 'x').color!
    expect(navy).not.toBe('#000080')
    expect(readableOn(navy, PAPER_FILL.dark)).toBe(navy)
  })

  it('keeps a highlight readable and drops a page background', () => {
    expect(runOf('<span style="background-color:#ffff00">x</span>', 'x')).toMatchObject({ backgroundColor: '#ffff00', color: INK_DARK })
    expect(runOf('<span style="background-color:rgb(255,255,255);color:#111">x</span>', 'x')).toEqual({ text: 'x' })
  })
})

describe('copying items out', () => {
  it('writes formatted, escaped HTML that pastes back the same', () => {
    const runs = [{ text: 'a <b>\n\n  ' }, { text: 'red', bold: true, color: '#ff646b' }]
    const html = itemsToHtml([{ id: 'a', kind: 'text', x: 0, y: 0, runs } as FreeformItem])
    expect(html).toContain('a &lt;b&gt;<br><br>')
    expect(paste(html)).toEqual(runs)
  })
})

it('picks the ink that reads on a fill', () => {
  expect(inkOn('#f0bd62')).toBe(INK_DARK)
  expect(inkOn('#1e3a4d')).not.toBe(INK_DARK)
})

it('turns a colour into hue, saturation and lightness and back', () => {
  for (const hex of ['#ff646b', '#1e3a4d', '#00ff80', '#808080', '#000000', '#ffffff', '#7f00ff']) {
    expect(hslToHex(hexToHsl(hex))).toBe(hex)
  }
  expect(hexToHsl('#0000ff')).toEqual({ h: 240, s: 100, l: 50 })
})
