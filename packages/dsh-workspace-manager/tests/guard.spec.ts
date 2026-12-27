import { describe, expect, it } from 'vitest'
import { checkWritePermission, getWritableWorkspaceRoots } from '../src/host/security/workspaceAccessGuard.ts'
import { canonicalizePath, WorkspaceDirectoriesServiceImpl } from '../src/host/services/WorkspaceDirectoriesService.ts'
import { AddirStorage } from '../src/host/services/AddirStorage.ts'
import { resolveConfig } from '../src/host/config.ts'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { testTempDir } from '../../test-temp.ts'

describe('guard and sandbox integration', () => {
  const testRoot = testTempDir()

  const mainDir = canonicalizePath(join(testRoot, 'main'))
  const extWritableDir = canonicalizePath(join(testRoot, 'ext-writable'))
  const extReadOnlyDir = canonicalizePath(join(testRoot, 'ext-readonly'))
  mkdirSync(mainDir, { recursive: true })
  mkdirSync(extWritableDir, { recursive: true })
  mkdirSync(extReadOnlyDir, { recursive: true })

  it('allows write in writable directories and blocks in read-only directories', async () => {
    const service = new WorkspaceDirectoriesServiceImpl(resolveConfig(), mainDir, new AddirStorage(':memory:'))
    await service.add({ path: extWritableDir, alias: 'ext-w', readOnly: false })
    await service.add({ path: extReadOnlyDir, alias: 'ext-ro', readOnly: true })

    const okCheck = checkWritePermission(service, join(extWritableDir, 'file.txt'))
    expect(okCheck.allowed).toBe(true)
    expect(okCheck.readOnly).toBe(false)

    const deniedCheck = checkWritePermission(service, join(extReadOnlyDir, 'file.txt'))
    expect(deniedCheck.allowed).toBe(false)
    expect(deniedCheck.readOnly).toBe(true)
    expect(deniedCheck.reason).toContain('read-only workspace directory')
  })

  it('does not advertise a protected primary as a writable sandbox root', () => {
    const config = resolveConfig({ defaultDirectories: [{ path: mainDir, readOnly: true }] })
    const service = new WorkspaceDirectoriesServiceImpl(config, mainDir, new AddirStorage(':memory:'))
    expect(getWritableWorkspaceRoots(service, mainDir)).toEqual([])
  })

  it('aggregates writable workspace roots for sandbox policy', async () => {
    const service = new WorkspaceDirectoriesServiceImpl(resolveConfig(), mainDir, new AddirStorage(':memory:'))
    await service.add({ path: extWritableDir, alias: 'ext-w', readOnly: false })
    await service.add({ path: extReadOnlyDir, alias: 'ext-ro', readOnly: true })

    const roots = getWritableWorkspaceRoots(service, mainDir)
    expect(roots).toContain(mainDir)
    expect(roots).toContain(extWritableDir)
    expect(roots).not.toContain(extReadOnlyDir)
  })
})
