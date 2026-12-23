import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { ApifoxApiRef } from '../shared/apifoxWeb'
import { Channels, Events, type WorkbenchApi } from '../shared/ipc'

const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args)

function subscribe<T>(channel: string, cb: (payload: T) => void): () => void {
  const listener = (_e: IpcRendererEvent, payload: T) => cb(payload)
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: WorkbenchApi = {
  registry: {
    list: () => invoke(Channels.registryList)
  },
  git: {
    statusAll: () => invoke(Channels.gitStatusAll),
    status: (id) => invoke(Channels.gitStatus, id),
    fetchAll: () => invoke(Channels.gitFetchAll),
    fetch: (id) => invoke(Channels.gitFetch, id),
    pull: (id) => invoke(Channels.gitPull, id),
    push: (id) => invoke(Channels.gitPush, id),
    branches: (id) => invoke(Channels.gitBranches, id),
    checkout: (id, branch) => invoke(Channels.gitCheckout, id, branch),
    createBranch: (id, branch, startPoint) => invoke(Channels.gitCreateBranch, id, branch, startPoint),
    merge: (id, source, target) => invoke(Channels.gitMerge, id, source, target),
    worktrees: (id) => invoke(Channels.gitWorktrees, id),
    worktreeOverview: (id) => invoke(Channels.gitWorktreeOverview, id),
    createWorktree: (id, input) => invoke(Channels.gitCreateWorktree, id, input),
    removeWorktree: (id, cwd, options) => invoke(Channels.gitRemoveWorktree, id, cwd, options),
    pruneWorktrees: (id) => invoke(Channels.gitPruneWorktrees, id),
    openWorktree: (id, cwd) => invoke(Channels.gitOpenWorktree, id, cwd),
    changes: (id) => invoke(Channels.gitChanges, id),
    diff: (id, path) => invoke(Channels.gitDiff, id, path),
    commit: (id, files, message) => invoke(Channels.gitCommit, id, files, message),
    discard: (id, files) => invoke(Channels.gitDiscard, id, files),
    generateCommitMsg: (id, files, writer) => invoke(Channels.gitGenerateCommitMsg, id, files, writer),
    cancelGenerateCommitMsg: () => invoke(Channels.gitCancelGenerateCommitMsg),
    stashes: (id) => invoke(Channels.gitStashes, id),
    stashPush: (id, message) => invoke(Channels.gitStashPush, id, message),
    stashPop: (id, index) => invoke(Channels.gitStashPop, id, index),
    stashDrop: (id, index) => invoke(Channels.gitStashDrop, id, index),
    remoteWeb: (id) => invoke(Channels.gitRemoteWeb, id),
    history: (id, query) => invoke(Channels.gitHistory, id, query),
    historyRefs: (id) => invoke(Channels.gitHistoryRefs, id),
    commitFiles: (id, rev) => invoke(Channels.gitCommitFiles, id, rev),
    fileDiff: (id, rev, file) => invoke(Channels.gitFileDiff, id, rev, file)
  },
  files: {
    list: (id, dir, showIgnored) => invoke(Channels.filesList, id, dir, showIgnored),
    read: (id, path) => invoke(Channels.filesRead, id, path),
    reveal: (id, path) => invoke(Channels.filesReveal, id, path),
    openInCursor: (id, path) => invoke(Channels.filesOpenInCursor, id, path),
    resolve: (id, path) => invoke(Channels.filesResolve, id, path)
  },
  multica: {
    overview: (force) => invoke(Channels.multicaOverview, force),
    issue: (id, pageUrl) => invoke(Channels.multicaIssue, id, pageUrl),
    findByTapd: (tapdKey) => invoke(Channels.multicaFindByTapd, tapdKey),
    dispatch: (req) => invoke(Channels.multicaDispatch, req),
    comment: (id, text, pageUrl) => invoke(Channels.multicaComment, id, text, pageUrl),
    complete: (id, commit, pageUrl) => invoke(Channels.multicaComplete, id, commit, pageUrl),
    backfill: (id, pageUrl) => invoke(Channels.multicaBackfill, id, pageUrl),
    launchDesktop: () => invoke(Channels.multicaLaunchDesktop),
    syncProjects: () => invoke(Channels.multicaSyncProjects),
    webProjects: (pageUrl) => invoke(Channels.multicaWebProjects, pageUrl),
    webIssues: (pageUrl) => invoke(Channels.multicaWebIssues, pageUrl),
    localCatalog: () => invoke(Channels.multicaLocalCatalog)
  },
  runner: {
    scripts: (id) => invoke(Channels.runnerScripts, id),
    start: (id, script) => invoke(Channels.runnerStart, id, script),
    stop: (runId) => invoke(Channels.runnerStop, runId),
    list: () => invoke(Channels.runnerList),
    buffer: (runId) => invoke(Channels.runnerBuffer, runId),
    dispose: (runId) => invoke(Channels.runnerDispose, runId)
  },
  shell: {
    open: (projectId, cols, rows, kind, options) => invoke(Channels.shellOpen, projectId, cols, rows, kind, options),
    write: (id, data) => invoke(Channels.shellWrite, id, data),
    resize: (id, cols, rows) => invoke(Channels.shellResize, id, cols, rows),
    close: (id) => invoke(Channels.shellClose, id),
    list: () => invoke(Channels.shellList),
    buffer: (id) => invoke(Channels.shellBuffer, id),
    aiSessions: (tool, cwd) => invoke(Channels.shellAiSessions, tool, cwd)
  },
  launcher: {
    open: (id, opener) => invoke(Channels.launcherOpen, id, opener)
  },
  release: {
    info: (id) => invoke(Channels.releaseInfo, id),
    start: (req) => invoke(Channels.releaseStart, req),
    cancel: (jobId) => invoke(Channels.releaseCancel, jobId),
    list: () => invoke(Channels.releaseList)
  },
  tapd: {
    status: () => invoke(Channels.tapdStatus),
    setToken: (token) => invoke(Channels.tapdSetToken, token),
    board: (force) => invoke(Channels.tapdBoard, force),
    detail: (key) => invoke(Channels.tapdDetail, key),
    image: (url, workspaceId) => invoke(Channels.tapdImage, url, workspaceId),
    transition: (key, to, comment) => invoke(Channels.tapdTransition, key, to, comment),
    transitionOptions: (keys) => invoke(Channels.tapdTransitionOptions, keys),
    transitionBatch: (keys, label, comment) => invoke(Channels.tapdTransitionBatch, keys, label, comment),
    createCard: (key, projectId) => invoke(Channels.tapdCreateCard, key, projectId),
    openCard: (relPath) => invoke(Channels.tapdOpenCard, relPath),
    dispatchTerminal: (req) => invoke(Channels.tapdDispatchTerminal, req),
    terminalBinding: (key) => invoke(Channels.tapdTerminalBinding, key),
    terminalTargets: (id, key) => invoke(Channels.tapdTerminalTargets, id, key),
    terminalGitView: (key) => invoke(Channels.tapdTerminalGitView, key)
  },
  apifox: {
    status: () => invoke(Channels.apifoxStatus),
    setToken: (token) => invoke(Channels.apifoxSetToken, token)
  },
  cnb: {
    status: () => invoke(Channels.cnbStatus),
    setToken: (token) => invoke(Channels.cnbSetToken, token),
    list: (projectId) => invoke(Channels.cnbList, projectId),
    summary: () => invoke(Channels.cnbSummary),
    triggers: (projectId, branch) => invoke(Channels.cnbTriggers, projectId, branch),
    start: (projectId, branch, event) => invoke(Channels.cnbStart, projectId, branch, event)
  },
  align: {
    list: (key) => invoke(Channels.alignList, key),
    add: (key, url) => invoke(Channels.alignAdd, key, url),
    refresh: (key, url) => invoke(Channels.alignRefresh, key, url),
    remove: (key, urlOrTarget) => invoke(Channels.alignRemove, key, urlOrTarget),
    rename: (key, url, name) => invoke(Channels.alignRename, key, url, name),
    mcpSnippet: (projectId) => invoke(Channels.alignMcpSnippet, projectId)
  },
  report: {
    collect: (kind, range) => invoke(Channels.reportCollect, kind, range),
    generate: (req) => invoke(Channels.reportGenerate, req),
    cancel: () => invoke(Channels.reportCancel),
    save: (kind, range, content) => invoke(Channels.reportSave, kind, range, content)
  },
  knowledge: {
    ask: (req) => invoke(Channels.knowledgeAsk, req),
    cancel: () => invoke(Channels.knowledgeCancel),
    search: (query, project) => invoke(Channels.knowledgeSearch, query, project),
    draft: (req) => invoke(Channels.knowledgeDraft, req),
    save: (req) => invoke(Channels.knowledgeSave, req),
    ingest: (paths) => invoke(Channels.knowledgeIngest, paths),
    ingestClipboard: () => invoke(Channels.knowledgeIngestClipboard)
  },
  assistant: {
    send: (text, context) => invoke(Channels.assistantSend, text, context),
    confirm: () => invoke(Channels.assistantConfirm),
    cancel: () => invoke(Channels.assistantCancel),
    session: () => invoke(Channels.assistantSession),
    openThread: (id) => invoke(Channels.assistantOpenThread, id),
    removeThread: (id) => invoke(Channels.assistantRemoveThread, id)
  },
  project: {
    add: (req) => invoke(Channels.projectAdd, req),
    update: (id, req) => invoke(Channels.projectUpdate, id, req),
    remove: (id) => invoke(Channels.projectRemove, id),
    detectType: (dir) => invoke(Channels.projectDetectType, dir),
    lookup: (id) => invoke(Channels.projectLookup, id),
    clone: (req) => invoke(Channels.projectClone, req),
    cancelClone: () => invoke(Channels.projectCancelClone)
  },
  settings: {
    get: () => invoke(Channels.settingsGet),
    set: (patch) => invoke(Channels.settingsSet, patch),
    restoreFromVault: () => invoke(Channels.settingsRestoreFromVault)
  },
  vault: {
    init: (path) => invoke(Channels.vaultInit, path)
  },
  app: {
    openExternal: (url) => invoke(Channels.appOpenExternal, url),
    pickFolder: (defaultPath) => invoke(Channels.appPickFolder, defaultPath),
    pathForFile: (file) => webUtils.getPathForFile(file as File),
    hostTools: () => invoke(Channels.appHostTools)
  },
  multicaView: {
    show: (url) => invoke(Channels.multicaViewShow, url),
    bounds: (rect) => invoke(Channels.multicaViewBounds, rect),
    hide: () => invoke(Channels.multicaViewHide),
    cover: (covered) => invoke(Channels.multicaViewCover, covered)
  },
  apifoxView: {
    show: (url) => invoke(Channels.apifoxViewShow, url),
    bounds: (rect) => invoke(Channels.apifoxViewBounds, rect),
    hide: () => invoke(Channels.apifoxViewHide),
    cover: (covered) => invoke(Channels.apifoxViewCover, covered)
  },
  commandWindow: {
    show: () => invoke(Channels.commandWindowShow),
    revealMain: () => invoke(Channels.commandWindowRevealMain)
  },
  float: {
    place: (name, rect) => invoke(Channels.floatPlace, name, rect)
  },
  stickyNote: {
    read: () => invoke(Channels.stickyNoteRead),
    write: (text) => invoke(Channels.stickyNoteWrite, text)
  },
  todo: {
    list: () => invoke(Channels.todoList),
    add: (text) => invoke(Channels.todoAdd, text),
    toggle: (id) => invoke(Channels.todoToggle, id),
    remove: (id) => invoke(Channels.todoRemove, id),
    dispatch: (req) => invoke(Channels.todoDispatch, req)
  },
  localTask: {
    list: () => invoke(Channels.localTaskList),
    add: (input) => invoke(Channels.localTaskAdd, input),
    update: (input) => invoke(Channels.localTaskUpdate, input),
    remove: (id) => invoke(Channels.localTaskRemove, id),
    restore: (id) => invoke(Channels.localTaskRestore, id),
    dispatch: (req) => invoke(Channels.localTaskDispatch, req)
  },
  agent: {
    providers: () => invoke(Channels.agentProviders),
    models: (provider, force) => invoke(Channels.agentModels, provider, force),
    open: (projectId, provider, mode) => invoke(Channels.agentOpen, projectId, provider, mode),
    list: () => invoke(Channels.agentList),
    get: (sessionId) => invoke(Channels.agentGet, sessionId),
    send: (sessionId, text) => invoke(Channels.agentSend, sessionId, text),
    cancel: (sessionId) => invoke(Channels.agentCancel, sessionId),
    setMode: (sessionId, mode) => invoke(Channels.agentSetMode, sessionId, mode),
    setModel: (sessionId, model) => invoke(Channels.agentSetModel, sessionId, model),
    close: (sessionId) => invoke(Channels.agentClose, sessionId)
  },
  on: {
    registryChanged: (cb) => subscribe(Events.registryChanged, cb),
    runnerOutput: (cb) => subscribe(Events.runnerOutput, cb),
    runnerExit: (cb) => subscribe(Events.runnerExit, cb),
    runnerStarted: (cb) => subscribe(Events.runnerStarted, cb),
    shellOutput: (cb) => subscribe(Events.shellOutput, cb),
    shellExit: (cb) => subscribe(Events.shellExit, cb),
    releaseChanged: (cb) => subscribe(Events.releaseChanged, cb),
    tapdUpdated: (cb) => subscribe(Events.tapdUpdated, cb),
    tapdFocus: (cb) => subscribe(Events.tapdFocus, cb),
    reportProgress: (cb) => subscribe(Events.reportProgress, cb),
    reportOpen: (cb) => subscribe(Events.reportOpen, cb),
    knowledgeProgress: (cb) => subscribe(Events.knowledgeProgress, cb),
    vaultSearchOpen: (cb) => subscribe(Events.vaultSearchOpen, cb),
    commandSearchToggle: (cb) => subscribe(Events.commandSearchToggle, cb),
    todoCompose: (cb) => subscribe(Events.todoCompose, cb),
    assistantOpen: (cb) => subscribe(Events.assistantOpen, cb),
    multicaOpen: (cb) => subscribe<string>(Events.multicaOpen, cb),
    multicaProject: (cb) => subscribe<string>(Events.multicaProject, cb),
    multicaIssue: (cb) => subscribe<{ identifier: string | null; url: string }>(Events.multicaIssue, cb),
    apifoxOpen: (cb) => subscribe<string>(Events.apifoxOpen, cb),
    apifoxPage: (cb) => subscribe<{ url: string; title: string }>(Events.apifoxPage, cb),
    apifoxApi: (cb) => subscribe<ApifoxApiRef | null>(Events.apifoxApi, cb),
    assistantProgress: (cb) => subscribe(Events.assistantProgress, cb),
    projectCloneProgress: (cb) => subscribe(Events.projectCloneProgress, cb),
    agentEvent: (cb) => subscribe(Events.agentEvent, cb)
  }
}

contextBridge.exposeInMainWorld('api', api)
