import { describe, expect, it } from 'vitest'
import {
  createWorkspaceDirectoriesMessage,
  formatWorkspaceDirectoriesPrompt,
  getWorkspaceDirectoriesFingerprint,
  isWorkspaceDirectoriesMessage,
} from '../src/host/context/workspaceDirectoriesContext.ts'
import type { LinkedDirectory } from '../src/shared/models/WorkspaceDirectories.ts'

describe('context injection', () => {
  const primaryDir: LinkedDirectory = {
    path: '/workspace/main',
    alias: 'primary',
    readOnly: false,
    addedAt: 1000,
    source: 'primary',
  }

  const secondaryDir: LinkedDirectory = {
    path: '/workspace/sub-service',
    alias: 'sub-service',
    description: 'Microservice logic',
    readOnly: false,
    addedAt: 2000,
    source: 'dynamic',
  }

  const readOnlyDocs: LinkedDirectory = {
    path: '/workspace/docs',
    alias: 'docs',
    description: 'Architecture documentation',
    readOnly: true,
    addedAt: 3000,
    source: 'config',
  }

  it('returns empty prompt when only primary directory exists', () => {
    const prompt = formatWorkspaceDirectoriesPrompt([primaryDir])
    expect(prompt).toBe('')
    const message = createWorkspaceDirectoriesMessage([primaryDir])
    expect(message).toBeUndefined()
  })

  it('formats multi-directory markdown prompt correctly', () => {
    const prompt = formatWorkspaceDirectoriesPrompt([primaryDir, secondaryDir, readOnlyDocs])
    expect(prompt).toContain('# Active Workspace Directories')
    expect(prompt).toContain('- [primary] `/workspace/main` (Primary root)')
    expect(prompt).toContain('- [sub-service] `/workspace/sub-service` - Microservice logic')
    expect(prompt).toContain('- [docs] `/workspace/docs` [Read-Only] - Architecture documentation')
    expect(prompt).toContain('They do not grant additional permissions.')
    expect(prompt).toContain('DSH resolves relative file paths from the active working directory.')
  })

  it('fingerprint ignores addedAt and directory ordering', () => {
    const first = getWorkspaceDirectoriesFingerprint([primaryDir, secondaryDir]);
    const second = getWorkspaceDirectoriesFingerprint([
      { ...secondaryDir, addedAt: 9999 },
      { ...primaryDir, addedAt: 8888 },
    ]);
    expect(second).toBe(first);
    expect(getWorkspaceDirectoriesFingerprint([{ ...secondaryDir, readOnly: true }, primaryDir])).not.toBe(first);
  });

  it('creates and identifies user message', () => {
    const message = createWorkspaceDirectoriesMessage([primaryDir, secondaryDir])
    expect(message).toBeDefined()
    if (!message) return

    expect(isWorkspaceDirectoriesMessage(message)).toBe(true)
    expect(message.source.kind).toBe('workspace-directories')
    expect(message.content[0]?.type).toBe('text')
  })
})
