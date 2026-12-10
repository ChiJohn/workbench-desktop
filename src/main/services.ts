import { app } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { GitService } from '../core/git/gitService'
import { LauncherService } from '../core/launcher/launcherService'
import { MulticaCli, resolveCliPath, resolveProfile } from '../core/multica/multicaCli'
import { profileForWebUrl, readMulticaProfiles } from '../core/multica/webProfile'
import { MulticaService } from '../core/multica/multicaService'
import { PrefsStore } from '../core/prefs/prefsStore'
import { RegistryService } from '../core/registry/registryService'
import { detectWechatCli, WECHAT_CLI_CANDIDATES } from '../core/release/devtoolsPath'
import { ReleaseService } from '../core/release/releaseService'
import { RunnerService } from '../core/runner/runnerService'
import { SeenStore } from '../core/tapd/seenStore'
import { TapdClient } from '../core/tapd/tapdClient'
import { TapdService } from '../core/tapd/tapdService'
import { TapdTokenStore } from './tapdToken'
import { ApifoxTokenStore } from './apifoxToken'
import { CnbTokenStore } from './cnbToken'
import { DEFAULT_ASSISTANT_HOTKEY, DEFAULT_COMMAND_HOTKEY, DEFAULT_TODO_HOTKEY } from '../shared/accelerator'
import type { Prefs } from '../shared/types'

export interface Services {
  prefs: PrefsStore
  registry: RegistryService
  git: GitService
  runner: RunnerService
  launcher: LauncherService
  release: ReleaseService
  tapdToken: TapdTokenStore
  apifoxToken: ApifoxTokenStore
  cnbToken: CnbTokenStore
  tapd: TapdService
  tapdSeen: SeenStore
  multica: MulticaService
}

function defaultPrefs(): Prefs {
  return {
    vaultPath: 'D:\\job\\notes',
    hotkey: 'CommandOrControl+Alt+W',
    commandHotkey: DEFAULT_COMMAND_HOTKEY,
    vaultSearchHotkey: 'CommandOrControl+Shift+K',
    todoHotkey: DEFAULT_TODO_HOTKEY,
    assistantHotkey: DEFAULT_ASSISTANT_HOTKEY,
    terminal: 'wt',
    wechatDevtoolsCli: WECHAT_CLI_CANDIDATES.find((p) => existsSync(p)),
    codeRoot: existsSync('D:\\job\\code') ? 'D:\\job\\code' : undefined,
    repos: {}
  }
}

export function createServices(): Services {
  const prefs = new PrefsStore(join(app.getPath('userData'), 'prefs.json'), defaultPrefs())
  const runner = new RunnerService()
  const tapdToken = new TapdTokenStore(prefs)
  const apifoxToken = new ApifoxTokenStore(prefs)
  const cnbToken = new CnbTokenStore(prefs)
  const tapd = new TapdService(new TapdClient({ token: () => tapdToken.get() }), {
    disabledWorkspaces: () => prefs.get().tapd?.disabledWorkspaces ?? []
  })
  const registry = new RegistryService(() => prefs.get().vaultPath)
  const multicaCli = new MulticaCli({
    resolveBin: () => resolveCliPath({ configured: prefs.get().multica?.cliPath, env: process.env }),
    resolveProfile: () => resolveProfile({ configured: prefs.get().multica?.profile, env: process.env })
  })
  const multica = new MulticaService(multicaCli, {
    repos: () => registry.cachedProjects(),
    prefs: () => prefs.get().multica ?? {},
    webProfile: (pageUrl?: string) =>
      profileForWebUrl(
        pageUrl ?? prefs.get().multica?.webUrl,
        readMulticaProfiles(process.env),
        resolveProfile({ configured: prefs.get().multica?.profile, env: process.env })
      )
  })
  return {
    prefs,
    registry,
    git: new GitService(),
    runner,
    launcher: new LauncherService(),
    release: new ReleaseService(runner),
    tapdToken,
    apifoxToken,
    cnbToken,
    tapd,
    tapdSeen: new SeenStore(join(app.getPath('userData'), 'tapd-seen.json')),
    multica
  }
}

/** 候选路径都不存在时再查注册表（安装目录可自定义） */
export async function ensureWechatCli({ prefs }: Services): Promise<void> {
  if (prefs.get().wechatDevtoolsCli) return
  const found = await detectWechatCli()
  if (found && !prefs.get().wechatDevtoolsCli) prefs.update({ wechatDevtoolsCli: found })
}
