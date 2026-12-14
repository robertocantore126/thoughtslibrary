import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { chartNameFromFile, safeFileName } from '../src/helpers/files'
import { parseUploadedText, saveCurrentChartAs, saveCurrentChartToFile } from '../src/helpers/imports'
import { appendChart, findByUuid, setActiveChart } from '../src/helpers/localStorage'
import { createEmptyChart, useStore } from '../src/store'

describe('a file name made from a chart title', () => {
  it('keeps every alphabet and replaces only what Windows refuses', () => {
    expect(safeFileName('Città perduta')).toBe('Città perduta')
    expect(safeFileName('Идеи: a/b?')).toBe('Идеи- a-b')
    expect(safeFileName('v1.2 ...')).toBe('v1.2')
    for (const title of ['', undefined, '  ', '???', 'CON']) {
      expect(safeFileName(title)).toBe('chart')
    }
  })
})

describe('saving to a file on the desktop', () => {
  let files: Record<string, string>
  let dialogs: string[]
  const open = (title: string) => {
    const uuid = appendChart({ timestamp: 1, data: { ...createEmptyChart(), title } })
    setActiveChart(uuid)
    useStore().setEntireChart({ ...createEmptyChart(), title })
    return uuid
  }
  const titleIn = async (path: string) => {
    const [chart] = Object.values(JSON.parse(await parseUploadedText(files[path]))) as Array<{ data: { title: string } }>
    return chart.data.title
  }

  beforeEach(() => {
    setActivePinia(createPinia())
    files = {}
    dialogs = []
    const stored = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => void stored.set(key, value),
      removeItem: (key: string) => void stored.delete(key),
    })
    vi.stubGlobal('window', { electronAPI: {
      readChartFile: async (path: string) => path in files ? { success: true, content: files[path] } : { success: true, content: null, missing: true },
      saveChartFile: async ({ filePath, suggestedName, content, mode }: { filePath?: string, suggestedName: string, content: string, mode: string }) => {
        const path = mode === 'save' && filePath ? filePath : suggestedName
        if (path !== filePath) {
          dialogs.push(path)
        }
        files[path] = content
        return { success: true, filePath: path }
      },
    } })
  })

  it('asks once, then writes to the same file', async () => {
    open('Città')
    expect(await saveCurrentChartToFile()).toBe('Città.topster')
    useStore().changeTitle('Roma')
    expect(await saveCurrentChartToFile()).toBe('Città.topster')
    expect(await titleIn('Città.topster')).toBe('Roma')
    expect(dialogs).toEqual(['Città.topster'])
  })

  it('names an untitled chart after its file', async () => {
    const uuid = open('')
    await saveCurrentChartToFile()
    expect(findByUuid(uuid)!.fileName).toBe('chart')
    expect(chartNameFromFile('C:\\\\charts\\\\aws.topster')).toBe('aws')
  })

  it('refuses to overwrite a file that now holds another chart', async () => {
    open('One')
    await saveCurrentChartToFile()
    const one = files['One.topster']
    open('Two')
    await saveCurrentChartAs()
    files['Two.topster'] = one
    await expect(saveCurrentChartToFile()).rejects.toThrow('different chart')
    expect(files['Two.topster']).toBe(one)
  })

  it('does not lose an edit saved while the previous save is still writing', async () => {
    open('One')
    const first = saveCurrentChartToFile()
    useStore().changeTitle('Newer')
    await Promise.all([first, saveCurrentChartToFile()])
    expect(await titleIn('One.topster')).toBe('Newer')
    expect(dialogs).toHaveLength(1)
  })
})
