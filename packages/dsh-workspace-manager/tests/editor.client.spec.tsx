// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { WorkspaceEditorProps } from '../src/client/features/manage-workspaces/components/WorkspaceAddirModal.tsx'
import type * as AddirApi from '../src/client/features/manage-workspaces/services/addirApi.ts'
import { ru } from '../src/shared/constants/localizations/WorkspaceManagerLocalization.ts'
import styles from '../src/client/features/manage-workspaces/WorkspaceManager.module.scss'

const api = '../src/client/features/manage-workspaces/services/addirApi.ts'
const fetchWorkspaceDirectories = vi.fn<typeof AddirApi.fetchWorkspaceDirectories>()
const replaceWorkspaceDirectories = vi.fn<typeof AddirApi.replaceWorkspaceDirectories>()

afterEach(() => {
  cleanup()
  vi.doUnmock(api)
  vi.resetModules()
  fetchWorkspaceDirectories.mockReset()
  replaceWorkspaceDirectories.mockReset()
  document.documentElement.removeAttribute('data-theme')
})

async function editor(overrides: Partial<WorkspaceEditorProps> = {}) {
  // Общий кеш Vitest может уже содержать редактор, импортированный другим тестом.
  vi.resetModules()
  vi.doMock(api, () => ({ fetchWorkspaceDirectories, replaceWorkspaceDirectories }))
  const { WorkspaceAddirModal } = await import('../src/client/features/manage-workspaces/components/WorkspaceAddirModal.tsx')
  const props: WorkspaceEditorProps = {
    target: { workspaceId: 'project', displayTitle: 'Project', path: '/projects/main' },
    onClose: vi.fn(), rename: vi.fn(async () => {}), removeWorkspace: vi.fn(async () => {}),
    pick: vi.fn(async () => '/projects/shared'), t: key => ru[key], ...overrides,
  }
  await act(async () => {
    render(<WorkspaceAddirModal {...props} />)
  })
  return props
}
async function loaded() { await waitFor(() => expect(screen.getByRole('button', { name: 'Сохранить' }).hasAttribute('disabled')).toBe(false)) }

describe('project editor', () => {
  it.each([true, false])('only focuses the name on desktop (mobile: %s)', async mobile => {
    fetchWorkspaceDirectories.mockResolvedValue([])
    const focus = vi.spyOn(HTMLInputElement.prototype, 'focus')
    try {
      await editor({ mobile })
      await loaded()
      expect(focus.mock.contexts.includes(screen.getByDisplayValue<HTMLInputElement>('Project'))).toBe(!mobile)
    } finally {
      focus.mockRestore()
    }
  })

  it.each(['light', 'dark'])('scopes the editor card to its %s theme root', async theme => {
    document.documentElement.dataset.theme = theme
    fetchWorkspaceDirectories.mockResolvedValue([])
    await editor()
    await loaded()

    const dialog = screen.getByTestId('dsh-modal-card')
    expect(dialog.matches(`.${styles.modal}`)).toBe(true)
    expect(dialog.closest(`.dsh-core-root.${styles.root}`)?.getAttribute('data-theme')).toBe(theme)
    expect(screen.getByRole('button', { name: ru.add }).matches(`.${styles.addFolder}`)).toBe(true)
  })

  it('calls the native picker directly and commits the complete draft only on Save', async () => {
    vi.mocked(fetchWorkspaceDirectories).mockResolvedValue([])
    vi.mocked(replaceWorkspaceDirectories).mockResolvedValue()
    const props = await editor()
    await loaded()
    fireEvent.click(screen.getByRole('button', { name: 'Добавить каталог' }))
    await screen.findByText('shared')
    expect(props.pick).toHaveBeenCalledOnce()
    expect(screen.queryByRole('textbox', { name: '文件夹路径' })).toBeNull()
    expect(replaceWorkspaceDirectories).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.change(screen.getByDisplayValue('Project'), { target: { value: 'Updated' } })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    await waitFor(() => expect(props.onClose).toHaveBeenCalledOnce())
    expect(props.rename).toHaveBeenCalledWith(props.target.workspaceId, 'Updated')
    expect(replaceWorkspaceDirectories).toHaveBeenCalledWith('/projects/main', [{ path: '/projects/shared', alias: '', readOnly: true }])
  })

  it('does not repeat visible paths or the remove button label on hover', async () => {
    fetchWorkspaceDirectories.mockResolvedValue([{ path: '/projects/saved', alias: 'saved', readOnly: false }])
    await editor()
    await loaded()

    for (const label of ['/projects/main', '/projects/saved', ru.remove]) {
      const target = screen.getByText(label)
      fireEvent.pointerEnter(target)
      expect(screen.getAllByText(label)).toHaveLength(1)
      fireEvent.pointerLeave(target)
    }
  })

  it('leaves saved associations unchanged when selection or editing is cancelled', async () => {
    vi.mocked(fetchWorkspaceDirectories).mockResolvedValue([{ path: '/projects/saved', alias: 'saved', readOnly: false }])
    const props = await editor({ pick: vi.fn(async () => undefined) })
    await loaded()
    fireEvent.click(screen.getByRole('button', { name: 'Добавить каталог' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Добавить каталог' }).hasAttribute('disabled')).toBe(false))
    expect(screen.getByText('saved')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Удалить каталог' }))
    fireEvent.click(screen.getByRole('button', { name: 'Отмена' }))
    expect(props.onClose).toHaveBeenCalledOnce()
    expect(replaceWorkspaceDirectories).not.toHaveBeenCalled()
    expect(props.rename).not.toHaveBeenCalled()
  })

  it('keeps the draft open and restores the title when association persistence fails', async () => {
    vi.mocked(fetchWorkspaceDirectories).mockResolvedValue([])
    vi.mocked(replaceWorkspaceDirectories).mockRejectedValue(new Error('Disk is unavailable'))
    const props = await editor()
    await loaded()
    fireEvent.change(screen.getByDisplayValue('Project'), { target: { value: 'Updated' } })
    fireEvent.click(screen.getByRole('button', { name: 'Сохранить' }))
    expect(await screen.findByText('Disk is unavailable')).toHaveProperty('textContent', 'Disk is unavailable')
    expect(props.rename).toHaveBeenNthCalledWith(1, props.target.workspaceId, 'Updated')
    expect(props.rename).toHaveBeenNthCalledWith(2, props.target.workspaceId, 'Project')
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('blocks Save after a load failure instead of replacing unread associations with an empty list', async () => {
    vi.mocked(fetchWorkspaceDirectories).mockRejectedValue(new Error('HTTP 404'))
    await editor()
    expect(await screen.findByText('HTTP 404')).toHaveProperty('textContent', 'HTTP 404')
    expect(screen.getByRole('button', { name: 'Сохранить' }).hasAttribute('disabled')).toBe(true)
    expect(screen.getByRole('button', { name: 'Повторить' })).toBeTruthy()
    expect(replaceWorkspaceDirectories).not.toHaveBeenCalled()
  })
})
