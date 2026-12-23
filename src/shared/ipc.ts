import type { ApifoxApiRef } from './apifoxWeb'
import type {
  AgentChatEvent,
  AgentChatMode,
  AgentChatSession,
  AgentModelOption,
  AgentProvider,
  AgentProviderInfo,
  BranchList,
  MulticaCommitRequest,
  MulticaCompleteResult,
  MulticaDispatchRequest,
  MulticaDispatchResult,
  MulticaIssue,
  MulticaIssueDetail,
  MulticaLocalCatalog,
  MulticaOverview,
  MulticaProjectSyncResult,
  MulticaWebProjects,
  OpenerKind,
  Prefs,
  PrefsPatch,
  Project,
  ProjectType,
  ProjectWriteRequest,
  LookupResult,
  CnbProjectBuilds,
  CnbBuildStart,
  CnbTriggers,
  CnbSummaryItem,
  CloneProgress,
  CloneRequest,
  RegistryResult,
  ReleaseInfo,
  ReleaseJob,
  ReleaseRequest,
  ReportGenerateRequest,
  ReportKind,
  ReportMaterial,
  ReportRange,
  ReportWriter,
  KnowledgeAnswer,
  KnowledgeAskRequest,
  KnowledgeDraft,
  KnowledgeDraftRequest,
  KnowledgeSaveRequest,
  HostTool,
  InboxItem,
  KnowledgeSearchGroup,
  AssistantContext,
  AssistantSession,
  RepoStatus,
  Result,
  RunnerExitEvent,
  RunnerOutputEvent,
  RunSession,
  AiSessionList,
  AiTool,
  ShellBuffer,
  ShellExitEvent,
  ShellKind,
  ShellOpenOptions,
  ShellOutputEvent,
  ShellSession,
  ScriptsInfo,
  TapdBoard,
  TapdBatchChoice,
  TapdBatchResult,
  TapdDetail,
  TapdStatus,
  TapdTransitionResult,
  TerminalDispatchRequest,
  TerminalDispatchResult,
  TerminalTaskBinding,
  TerminalTargetOptions,
  AlignState,
  VaultInitResult,
  WorktreeChange,
  GitStashEntry,
  GitWorktree,
  ProjectWorktreeCreate,
  ProjectWorktreeOverview,
  ProjectWorktreeRemoveOptions,
  ProjectWorktreeRemoveResult,
  WorktreeSharedResult,
  ProjectFileListResult,
  ProjectFilePreview,
  HistoryPage,
  HistoryQuery,
  HistoryRefs,
  CommitFileChange,
  CommitMessageSuggestion,
  TodoItem,
  TodoToggleResult,
  LocalTask,
  LocalTaskStatus
} from './types'

export const Channels = {
  registryList: 'registry.list',
  gitStatusAll: 'git.statusAll',
  gitStatus: 'git.status',
  gitFetchAll: 'git.fetchAll',
  gitFetch: 'git.fetch',
  gitPull: 'git.pull',
  gitPush: 'git.push',
  gitBranches: 'git.branches',
  gitCheckout: 'git.checkout',
  gitCreateBranch: 'git.createBranch',
  gitMerge: 'git.merge',
  gitWorktrees: 'git.worktrees',
  gitWorktreeOverview: 'git.worktreeOverview',
  gitCreateWorktree: 'git.createWorktree',
  gitRemoveWorktree: 'git.removeWorktree',
  gitPruneWorktrees: 'git.pruneWorktrees',
  gitOpenWorktree: 'git.openWorktree',
  runnerScripts: 'runner.scripts',
  runnerStart: 'runner.start',
  runnerStop: 'runner.stop',
  runnerList: 'runner.list',
  runnerBuffer: 'runner.buffer',
  runnerDispose: 'runner.dispose',
  shellOpen: 'shell.open',
  shellWrite: 'shell.write',
  shellResize: 'shell.resize',
  shellClose: 'shell.close',
  shellList: 'shell.list',
  shellBuffer: 'shell.buffer',
  shellAiSessions: 'shell.aiSessions',
  launcherOpen: 'launcher.open',
  releaseInfo: 'release.info',
  releaseStart: 'release.start',
  releaseCancel: 'release.cancel',
  releaseList: 'release.list',
  tapdStatus: 'tapd.status',
  tapdSetToken: 'tapd.setToken',
  tapdBoard: 'tapd.board',
  tapdDetail: 'tapd.detail',
  tapdImage: 'tapd.image',
  tapdTransition: 'tapd.transition',
  tapdTransitionOptions: 'tapd.transitionOptions',
  tapdTransitionBatch: 'tapd.transitionBatch',
  tapdCreateCard: 'tapd.createCard',
  tapdOpenCard: 'tapd.openCard',
  tapdDispatchTerminal: 'tapd.dispatchTerminal',
  tapdTerminalBinding: 'tapd.terminalBinding',
  tapdTerminalTargets: 'tapd.terminalTargets',
  tapdTerminalGitView: 'tapd.terminalGitView',
  apifoxStatus: 'apifox.status',
  apifoxSetToken: 'apifox.setToken',
  cnbStatus: 'cnb.status',
  cnbSetToken: 'cnb.setToken',
  cnbList: 'cnb.list',
  cnbSummary: 'cnb.summary',
  cnbTriggers: 'cnb.triggers',
  cnbStart: 'cnb.start',
  alignList: 'align.list',
  alignAdd: 'align.add',
  alignRefresh: 'align.refresh',
  alignRemove: 'align.remove',
  alignRename: 'align.rename',
  alignMcpSnippet: 'align.mcpSnippet',
  gitChanges: 'git.changes',
  gitDiff: 'git.diff',
  gitCommit: 'git.commit',
  gitDiscard: 'git.discard',
  gitGenerateCommitMsg: 'git.generateCommitMsg',
  gitCancelGenerateCommitMsg: 'git.cancelGenerateCommitMsg',
  gitStashes: 'git.stashes',
  gitStashPush: 'git.stashPush',
  gitStashPop: 'git.stashPop',
  gitStashDrop: 'git.stashDrop',
  gitRemoteWeb: 'git.remoteWeb',
  gitHistory: 'git.history',
  gitHistoryRefs: 'git.historyRefs',
  gitCommitFiles: 'git.commitFiles',
  gitFileDiff: 'git.fileDiff',
  filesList: 'files.list',
  filesRead: 'files.read',
  filesReveal: 'files.reveal',
  filesOpenInCursor: 'files.openInCursor',
  filesResolve: 'files.resolve',
  multicaOverview: 'multica.overview',
  multicaIssue: 'multica.issue',
  multicaFindByTapd: 'multica.findByTapd',
  multicaDispatch: 'multica.dispatch',
  multicaComment: 'multica.comment',
  multicaComplete: 'multica.complete',
  multicaBackfill: 'multica.backfill',
  multicaLaunchDesktop: 'multica.launchDesktop',
  multicaSyncProjects: 'multica.syncProjects',
  multicaWebProjects: 'multica.webProjects',
  multicaWebIssues: 'multica.webIssues',
  multicaLocalCatalog: 'multica.localCatalog',
  reportCollect: 'report.collect',
  reportGenerate: 'report.generate',
  reportCancel: 'report.cancel',
  reportSave: 'report.save',
  knowledgeAsk: 'knowledge.ask',
  knowledgeCancel: 'knowledge.cancel',
  knowledgeSearch: 'knowledge.search',
  knowledgeDraft: 'knowledge.draft',
  knowledgeSave: 'knowledge.save',
  knowledgeIngest: 'knowledge.ingest',
  knowledgeIngestClipboard: 'knowledge.ingestClipboard',
  assistantSend: 'assistant.send',
  assistantConfirm: 'assistant.confirm',
  assistantCancel: 'assistant.cancel',
  assistantSession: 'assistant.session',
  assistantOpenThread: 'assistant.openThread',
  assistantRemoveThread: 'assistant.removeThread',
  projectAdd: 'project.add',
  projectUpdate: 'project.update',
  projectRemove: 'project.remove',
  projectDetectType: 'project.detectType',
  projectLookup: 'project.lookup',
  projectClone: 'project.clone',
  projectCancelClone: 'project.cancelClone',
  settingsGet: 'settings.get',
  settingsSet: 'settings.set',
  settingsRestoreFromVault: 'settings.restoreFromVault',
  vaultInit: 'vault.init',
  appPickFolder: 'app.pickFolder',
  appOpenExternal: 'app.openExternal',
  appHostTools: 'app.hostTools',
  multicaViewShow: 'multicaView.show',
  multicaViewBounds: 'multicaView.bounds',
  multicaViewHide: 'multicaView.hide',
  multicaViewCover: 'multicaView.cover',
  apifoxViewShow: 'apifoxView.show',
  apifoxViewBounds: 'apifoxView.bounds',
  apifoxViewHide: 'apifoxView.hide',
  apifoxViewCover: 'apifoxView.cover',
  floatPlace: 'float.place',
  commandWindowShow: 'commandWindow.show',
  commandWindowRevealMain: 'commandWindow.revealMain',
  stickyNoteRead: 'stickyNote.read',
  stickyNoteWrite: 'stickyNote.write',
  todoList: 'todo.list',
  todoAdd: 'todo.add',
  todoToggle: 'todo.toggle',
  todoRemove: 'todo.remove',
  todoDispatch: 'todo.dispatch',
  localTaskList: 'localTask.list',
  localTaskAdd: 'localTask.add',
  localTaskUpdate: 'localTask.update',
  localTaskRemove: 'localTask.remove',
  localTaskRestore: 'localTask.restore',
  localTaskDispatch: 'localTask.dispatch',
  agentProviders: 'agent.providers',
  agentModels: 'agent.models',
  agentOpen: 'agent.open',
  agentList: 'agent.list',
  agentGet: 'agent.get',
  agentSend: 'agent.send',
  agentCancel: 'agent.cancel',
  agentSetMode: 'agent.setMode',
  agentSetModel: 'agent.setModel',
  agentClose: 'agent.close'
} as const

export const Events = {
  registryChanged: 'registry:changed',
  runnerOutput: 'runner:output',
  runnerExit: 'runner:exit',
  runnerStarted: 'runner:started',
  shellOutput: 'shell:output',
  shellExit: 'shell:exit',
  releaseChanged: 'release:changed',
  tapdUpdated: 'tapd:updated',
  tapdFocus: 'tapd:focus',
  reportProgress: 'report:progress',
  reportOpen: 'report:open',
  knowledgeProgress: 'knowledge:progress',
  vaultSearchOpen: 'vaultSearch:open',
  commandSearchToggle: 'commandSearch:toggle',
  todoCompose: 'todo:compose',
  assistantOpen: 'assistant:open',
  multicaOpen: 'multica:open',
  multicaProject: 'multica:project',
  multicaIssue: 'multica:issue',
  apifoxOpen: 'apifox:open',
  apifoxPage: 'apifox:page',
  apifoxApi: 'apifox:api',
  assistantProgress: 'assistant:progress',
  projectCloneProgress: 'project:cloneProgress',
  agentEvent: 'agent:event'
} as const

export type StatusMap = Record<string, Result<RepoStatus>>
export type FetchAllMap = Record<string, Result<null>>

type Unsubscribe = () => void

export interface WorkbenchApi {
  registry: {
    list(): Promise<Result<RegistryResult>>
  }
  git: {
    statusAll(): Promise<Result<StatusMap>>
    status(projectId: string): Promise<Result<RepoStatus>>
    fetchAll(): Promise<Result<FetchAllMap>>
    fetch(projectId: string): Promise<Result<null>>
    pull(projectId: string): Promise<Result<null>>
    /** 推送当前分支到已有上游 */
    push(projectId: string): Promise<Result<null>>
    branches(projectId: string): Promise<Result<BranchList>>
    checkout(projectId: string, branch: string): Promise<Result<null>>
    createBranch(projectId: string, branch: string, startPoint: string): Promise<Result<null>>
    /** 把 source 合并到本地分支 target。冲突时取消，不强制覆盖 */
    merge(projectId: string, source: string, target: string): Promise<Result<null>>
    worktrees(projectId: string): Promise<Result<GitWorktree[]>>
    worktreeOverview(projectId: string): Promise<Result<ProjectWorktreeOverview>>
    createWorktree(projectId: string, input: ProjectWorktreeCreate): Promise<Result<WorktreeSharedResult>>
    removeWorktree(projectId: string, cwd: string, options?: ProjectWorktreeRemoveOptions): Promise<Result<ProjectWorktreeRemoveResult>>
    pruneWorktrees(projectId: string): Promise<Result<string>>
    openWorktree(projectId: string, cwd: string): Promise<Result<null>>
    changes(projectId: string): Promise<Result<WorktreeChange[]>>
    diff(projectId: string, path: string): Promise<Result<string>>
    commit(projectId: string, files: string[], message: string): Promise<Result<string>>
    discard(projectId: string, files: string[]): Promise<Result<null>>
    generateCommitMsg(projectId: string, files: string[], writer?: ReportWriter): Promise<Result<CommitMessageSuggestion>>
    cancelGenerateCommitMsg(): Promise<Result<null>>
    stashes(projectId: string): Promise<Result<GitStashEntry[]>>
    stashPush(projectId: string, message?: string): Promise<Result<null>>
    stashPop(projectId: string, index: number): Promise<Result<null>>
    stashDrop(projectId: string, index: number): Promise<Result<null>>
    /** 仓库 origin 对应的网页地址；没有远程时为 null */
    remoteWeb(projectId: string): Promise<Result<string | null>>
    /** 查看提交历史，不切换工作区 */
    history(projectId: string, query: HistoryQuery): Promise<Result<HistoryPage>>
    historyRefs(projectId: string): Promise<Result<HistoryRefs>>
    commitFiles(projectId: string, rev: string): Promise<Result<CommitFileChange[]>>
    fileDiff(projectId: string, rev: string, file: string): Promise<Result<string>>
  }
  /** 项目当前活跃工作树内的只读文件浏览与外部联动 */
  files: {
    list(projectId: string, dir?: string, showIgnored?: boolean): Promise<Result<ProjectFileListResult>>
    read(projectId: string, path: string): Promise<Result<ProjectFilePreview>>
    reveal(projectId: string, path: string): Promise<Result<null>>
    openInCursor(projectId: string, path: string): Promise<Result<null>>
    resolve(projectId: string, path: string): Promise<Result<string>>
  }
  multica: {
    /** force 时清空元数据缓存 */
    overview(force?: boolean): Promise<Result<MulticaOverview>>
    /** pageUrl 决定读哪一台 Multica，和内嵌页面保持同一套任务 */
    issue(id: string, pageUrl?: string): Promise<Result<MulticaIssueDetail>>
    findByTapd(tapdKey: string): Promise<Result<MulticaIssue | null>>
    dispatch(req: MulticaDispatchRequest): Promise<Result<MulticaDispatchResult>>
    comment(id: string, text: string, pageUrl?: string): Promise<Result<null>>
    complete(id: string, commit: MulticaCommitRequest | null, pageUrl?: string): Promise<Result<MulticaCompleteResult>>
    /** 返回任务卡的 vault 相对路径 */
    backfill(id: string, pageUrl?: string): Promise<Result<string>>
    launchDesktop(): Promise<Result<null>>
    /** 把工作台仓库同步到当前 multica 工作区 */
    syncProjects(): Promise<Result<MulticaProjectSyncResult>>
    /** 内嵌页面所在服务上的项目，和面板地址同一套 id */
    webProjects(pageUrl?: string): Promise<Result<MulticaWebProjects>>
    /** 内嵌页面上未完成的任务 */
    webIssues(pageUrl?: string): Promise<Result<MulticaIssue[]>>
    /** 本机 Multica 的项目和智能体，待办派单用这一份 */
    localCatalog(): Promise<Result<MulticaLocalCatalog>>
  }
  runner: {
    scripts(projectId: string): Promise<Result<ScriptsInfo>>
    start(projectId: string, script: string): Promise<Result<RunSession>>
    stop(runId: string): Promise<Result<null>>
    list(): Promise<Result<RunSession[]>>
    buffer(runId: string): Promise<Result<string>>
    dispose(runId: string): Promise<Result<null>>
  }
  shell: {
    /** projectId 为空时在用户目录打开；支持指定 shell 类型（powershell / bash / cmd） */
    open(projectId: string | null, cols: number, rows: number, kind?: ShellKind, options?: ShellOpenOptions): Promise<Result<ShellSession>>
    write(id: string, data: string): Promise<Result<null>>
    resize(id: string, cols: number, rows: number): Promise<Result<null>>
    close(id: string): Promise<Result<null>>
    list(): Promise<Result<ShellSession[]>>
    buffer(id: string): Promise<Result<ShellBuffer>>
    /** cwd 为空时按用户目录列当前工具的历史对话 */
    aiSessions(tool: AiTool, cwd: string | null): Promise<Result<AiSessionList>>
  }
  launcher: {
    open(projectId: string, opener: OpenerKind): Promise<Result<null>>
  }
  release: {
    info(projectId: string): Promise<Result<ReleaseInfo>>
    start(req: ReleaseRequest): Promise<Result<ReleaseJob>>
    cancel(jobId: string): Promise<Result<null>>
    list(): Promise<Result<ReleaseJob[]>>
  }
  tapd: {
    status(): Promise<Result<TapdStatus>>
    setToken(token: string | null): Promise<Result<TapdStatus>>
    /** force 时清空元数据缓存 */
    board(force?: boolean): Promise<Result<TapdBoard>>
    detail(key: string): Promise<Result<TapdDetail>>
    /** 用已保存的 TAPD 令牌拉取正文图片，返回可直接显示的内容 */
    image(url: string, workspaceId: string): Promise<Result<{ mime: string; base64: string }>>
    transition(key: string, to: string, comment?: string): Promise<Result<TapdTransitionResult>>
    transitionOptions(keys: string[]): Promise<Result<TapdBatchChoice[]>>
    transitionBatch(keys: string[], label: string, comment?: string): Promise<Result<TapdBatchResult>>
    /** 返回任务卡的 vault 相对路径 */
    createCard(key: string, projectId: string): Promise<Result<string>>
    openCard(relPath: string): Promise<Result<null>>
    dispatchTerminal(req: TerminalDispatchRequest): Promise<Result<TerminalDispatchResult>>
    terminalBinding(tapdKey: string): Promise<Result<TerminalTaskBinding | null>>
    terminalTargets(projectId: string, tapdKey?: string): Promise<Result<TerminalTargetOptions>>
    terminalGitView(tapdKey: string): Promise<Result<{ projectId: string; prefs: Prefs }>>
  }
  apifox: {
    status(): Promise<Result<TapdStatus>>
    setToken(token: string | null): Promise<Result<TapdStatus>>
  }
  cnb: {
    status(): Promise<Result<TapdStatus>>
    setToken(token: string | null): Promise<Result<TapdStatus>>
    list(projectId: string): Promise<Result<CnbProjectBuilds>>
    summary(): Promise<Result<CnbSummaryItem[]>>
    /** 当前分支在 .cnb/web_trigger.yml 里的按钮；没有这份文件时退回 .cnb.yml 的 api_trigger */
    triggers(projectId: string, branch: string): Promise<Result<CnbTriggers>>
    /** 按按钮名称触发。名称必须是当前分支匹配到的按钮 */
    start(projectId: string, branch: string, name: string): Promise<Result<CnbBuildStart>>
  }
  align: {
    list(tapdKey: string): Promise<Result<AlignState>>
    add(tapdKey: string, url: string): Promise<Result<AlignState>>
    refresh(tapdKey: string, url: string): Promise<Result<AlignState>>
    remove(tapdKey: string, urlOrTarget: string): Promise<Result<AlignState>>
    rename(tapdKey: string, url: string, name: string): Promise<Result<AlignState>>
    /** 不含令牌的 Cursor MCP 配置片段 */
    mcpSnippet(projectId: string): Promise<Result<string>>
  }
  report: {
    collect(kind: ReportKind, range: ReportRange): Promise<Result<ReportMaterial>>
    /** 返回草稿正文；进度通过 on.reportProgress 推送 */
    generate(req: ReportGenerateRequest): Promise<Result<string>>
    cancel(): Promise<Result<null>>
    /** 返回 vault 相对路径 */
    save(kind: ReportKind, range: ReportRange, content: string): Promise<Result<string>>
  }
  knowledge: {
    ask(req: KnowledgeAskRequest): Promise<Result<KnowledgeAnswer>>
    cancel(): Promise<Result<null>>
    search(query: string, project?: string): Promise<Result<KnowledgeSearchGroup[]>>
    draft(req: KnowledgeDraftRequest): Promise<Result<KnowledgeDraft>>
    save(req: KnowledgeSaveRequest): Promise<Result<string>>
    ingest(paths: string[]): Promise<Result<InboxItem[]>>
    ingestClipboard(): Promise<Result<InboxItem>>
  }
  assistant: {
    send(text: string, context: AssistantContext): Promise<Result<AssistantSession>>
    confirm(): Promise<Result<AssistantSession>>
    cancel(): Promise<Result<AssistantSession>>
    session(): Promise<Result<AssistantSession>>
    openThread(id: string | null): Promise<Result<AssistantSession>>
    removeThread(id: string): Promise<Result<AssistantSession>>
  }
  project: {
    add(req: ProjectWriteRequest): Promise<Result<Project>>
    update(id: string, req: ProjectWriteRequest): Promise<Result<Project>>
    remove(id: string): Promise<Result<null>>
    detectType(dir: string): Promise<Result<ProjectType>>
    lookup(id: string): Promise<Result<LookupResult>>
    clone(req: CloneRequest): Promise<Result<null>>
    cancelClone(): Promise<Result<null>>
  }
  settings: {
    get(): Promise<Result<Prefs>>
    set(patch: PrefsPatch): Promise<Result<Prefs>>
    restoreFromVault(): Promise<Result<Prefs>>
  }
  vault: {
    /** 建好目录骨架，不覆盖已有文件，并把 vault 路径切到这里 */
    init(path: string): Promise<Result<VaultInitResult>>
  }
  app: {
    openExternal(url: string): Promise<Result<null>>
    /** 取消时返回 null */
    pickFolder(defaultPath?: string): Promise<Result<string | null>>
    /** 拖进来的文件在系统里的路径 */
    pathForFile(file: unknown): string
    /** Git、Node、微信开发者工具、Multica、Claude 或 Cursor 是否在本机 */
    hostTools(): Promise<Result<HostTool[]>>
  }
  /** 云端 Multica 用独立页面打开，登录凭证才能留下来 */
  multicaView: {
    show(url: string): Promise<Result<null>>
    bounds(rect: { x: number; y: number; width: number; height: number }): Promise<Result<null>>
    hide(): Promise<Result<null>>
    /** 搜索、设置等全屏层打开时先让开 */
    cover(covered: boolean): Promise<Result<null>>
  }
  apifoxView: {
    show(url: string): Promise<Result<null>>
    bounds(rect: { x: number; y: number; width: number; height: number }): Promise<Result<null>>
    hide(): Promise<Result<null>>
    cover(covered: boolean): Promise<Result<null>>
  }
  /** 把助手、便利贴放到独立小窗口，避免压住页面时把独立页面挤开 */
  commandWindow: {
    show(): Promise<Result<null>>
    revealMain(): Promise<Result<null>>
  }
  float: {
    place(name: string, rect: { x: number; y: number; width: number; height: number }): Promise<Result<null>>
  }
  stickyNote: {
    read(): Promise<Result<string>>
    write(text: string): Promise<Result<null>>
  }
  todo: {
    list(): Promise<Result<TodoItem[]>>
    add(text: string): Promise<Result<TodoItem[]>>
    toggle(id: string): Promise<Result<TodoToggleResult>>
    remove(id: string): Promise<Result<TodoItem[]>>
    /** 返回派单后的列表 */
    dispatch(req: {
      id: string
      title: string
      description?: string
      projectId: string | null
      agentId: string | null
    }): Promise<Result<TodoItem[]>>
  }
  localTask: {
    list(): Promise<Result<LocalTask[]>>
    add(input: { title: string; note?: string }): Promise<Result<LocalTask[]>>
    update(input: { id: string; title?: string; note?: string; status?: LocalTaskStatus; pinned?: boolean }): Promise<Result<LocalTask[]>>
    remove(id: string): Promise<Result<LocalTask[]>>
    restore(id: string): Promise<Result<LocalTask[]>>
    /** 建一张本机 Multica 单，并把编号写回这条任务 */
    dispatch(req: {
      id: string
      title: string
      description?: string
      projectId: string | null
      agentId: string | null
    }): Promise<Result<LocalTask[]>>
  }
  agent: {
    providers(): Promise<Result<AgentProviderInfo[]>>
    models(provider?: AgentProvider, force?: boolean): Promise<Result<AgentModelOption[]>>
    open(projectId: string, provider?: AgentProvider, mode?: AgentChatMode): Promise<Result<AgentChatSession>>
    list(): Promise<Result<AgentChatSession[]>>
    get(sessionId: string): Promise<Result<AgentChatSession | null>>
    send(sessionId: string, text: string): Promise<Result<AgentChatSession>>
    cancel(sessionId: string): Promise<Result<null>>
    setMode(sessionId: string, mode: AgentChatMode): Promise<Result<AgentChatSession>>
    setModel(sessionId: string, model: string | null): Promise<Result<AgentChatSession>>
    close(sessionId: string): Promise<Result<null>>
  }
  on: {
    registryChanged(cb: () => void): Unsubscribe
    runnerOutput(cb: (e: RunnerOutputEvent) => void): Unsubscribe
    runnerExit(cb: (e: RunnerExitEvent) => void): Unsubscribe
    runnerStarted(cb: (s: RunSession) => void): Unsubscribe
    shellOutput(cb: (e: ShellOutputEvent) => void): Unsubscribe
    shellExit(cb: (e: ShellExitEvent) => void): Unsubscribe
    releaseChanged(cb: (job: ReleaseJob) => void): Unsubscribe
    tapdUpdated(cb: (board: TapdBoard) => void): Unsubscribe
    tapdFocus(cb: (key: string) => void): Unsubscribe
    reportProgress(cb: (text: string) => void): Unsubscribe
    /** 点击汇报提醒 */
    reportOpen(cb: (kind: ReportKind) => void): Unsubscribe
    knowledgeProgress(cb: (text: string) => void): Unsubscribe
    vaultSearchOpen(cb: () => void): Unsubscribe
    commandSearchToggle(cb: () => void): Unsubscribe
    /** 全局快捷键唤起待办输入 */
    todoCompose(cb: () => void): Unsubscribe
    assistantOpen(cb: () => void): Unsubscribe
    /** 新窗口或主框架要打开 Multica 时，改到内嵌面板 */
    multicaOpen(cb: (url: string) => void): Unsubscribe
    /** 内嵌页面打开了某个 Multica 项目 */
    multicaProject(cb: (projectId: string) => void): Unsubscribe
    /** 内嵌页面打开或离开某条任务。离开时为 null */
    multicaIssue(cb: (page: { identifier: string | null; url: string }) => void): Unsubscribe
    /** 工作台里的链接要打开公司 Apifox */
    apifoxOpen(cb: (url: string) => void): Unsubscribe
    /** 内嵌 Apifox 打开了新页面 */
    apifoxPage(cb: (page: { url: string; title: string }) => void): Unsubscribe
    /** 点开了一条具体接口。整页跳转离开时为 null */
    apifoxApi(cb: (api: ApifoxApiRef | null) => void): Unsubscribe
    assistantProgress(cb: (text: string) => void): Unsubscribe
    projectCloneProgress(cb: (progress: CloneProgress) => void): Unsubscribe
    agentEvent(cb: (event: AgentChatEvent) => void): Unsubscribe
  }
}
