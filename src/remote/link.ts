/**
 * Peer-to-peer link between the trainee's device and the instructor's phone.
 *
 * Uses WebRTC data channels through PeerJS. A public PeerJS signalling server is used
 * only to introduce the two browsers to each other; after that all traffic goes
 * directly between them. No accounts and no backend of our own.
 *
 * For a self-hosted signalling server (or local testing), add
 * `?peer=https://host:port/path` to the page URL. The join link carries it along.
 */
import type { DataConnection, Peer, PeerOptions } from 'peerjs'
import type { Simulator } from '../engine/simulator'
import {
  applyCommand,
  buildStatus,
  newRoomCode,
  parseCommand,
  peerIdForRoom,
  PROTOCOL_VERSION,
  classPeerId,
  type CommandContext,
  type RemoteCommand,
  type RemoteStatus,
} from './protocol'

const STATUS_INTERVAL_MS = 250
const RETRY_MS = 3000
const CLASS_STATUS_MS = 500

/** Custom signalling server from `?peer=`, if any. */
export function peerServerParam(): string | null {
  return new URLSearchParams(location.search).get('peer')
}

function peerOptions(): PeerOptions {
  const opts: PeerOptions = { debug: 1 }
  const custom = peerServerParam()
  if (custom) {
    try {
      const u = new URL(custom)
      opts.host = u.hostname
      opts.secure = u.protocol === 'https:'
      opts.port = u.port ? Number(u.port) : opts.secure ? 443 : 80
      opts.path = u.pathname || '/'
    } catch {
      // ignore a malformed override and use the public server
    }
  }
  return opts
}

async function makePeer(id?: string): Promise<Peer> {
  const { Peer } = await import('peerjs')
  return id ? new Peer(id, peerOptions()) : new Peer(peerOptions())
}

/** Link the instructor opens on their phone. */
export function joinUrl(code: string): string {
  const u = new URL(location.href)
  u.search = ''
  u.hash = ''
  u.searchParams.set('join', code)
  const custom = peerServerParam()
  if (custom) u.searchParams.set('peer', custom)
  return u.toString()
}

function errorText(err: unknown, code: string): string {
  const type = (err as { type?: string })?.type
  switch (type) {
    case 'peer-unavailable':
      return `No trainee screen is showing code ${code}. Check the code, and that the trainee screen still shows it.`
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return 'Could not reach the pairing service. Check the internet connection.'
    case 'browser-incompatible':
      return 'This browser does not support peer-to-peer connections.'
    default:
      return (err as Error)?.message || 'Connection failed.'
  }
}

class Observable<S> {
  private listeners = new Set<() => void>()
  protected state: S
  constructor(state: S) {
    this.state = state
  }
  getState = () => this.state
  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => {
      this.listeners.delete(l)
    }
  }
  protected set(patch: Partial<S>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((l) => l())
  }
}

// ---------------------------------------------------------------- trainee side

export interface HostState {
  phase: 'off' | 'opening' | 'open' | 'error'
  code: string | null
  instructors: number
  error: string | null
}

/** Runs on the trainee's device: opens a room and takes commands from instructors. */
export class RoomHost extends Observable<HostState> {
  private peer: Peer | null = null
  private conns = new Set<DataConnection>()
  private timer: ReturnType<typeof setInterval> | null = null
  private sim: Simulator
  private ctx: CommandContext

  constructor(sim: Simulator, ctx: CommandContext) {
    super({ phase: 'off', code: null, instructors: 0, error: null })
    this.sim = sim
    this.ctx = ctx
  }

  async open(attempt = 0) {
    this.teardown()
    const code = newRoomCode()
    this.set({ phase: 'opening', code, instructors: 0, error: null })
    let peer: Peer
    try {
      peer = await makePeer(peerIdForRoom(code))
    } catch (e) {
      this.set({ phase: 'error', error: errorText(e, code) })
      return
    }
    if (this.state.code !== code) {
      peer.destroy() // closed or reopened while loading
      return
    }
    this.peer = peer
    peer.on('open', () => {
      if (this.peer !== peer) return
      this.set({ phase: 'open' })
      this.timer = setInterval(() => this.broadcast(), STATUS_INTERVAL_MS)
    })
    peer.on('error', (err) => {
      if (this.peer !== peer) return
      if (err.type === 'unavailable-id' && attempt < 5) {
        void this.open(attempt + 1) // code already taken: pick another
      } else if (err.type !== 'peer-unavailable') {
        this.set({ phase: 'error', error: errorText(err, code) })
      }
    })
    peer.on('disconnected', () => {
      // Lost the signalling server; open data channels keep working. Re-register for new joiners.
      if (this.peer === peer && !peer.destroyed) peer.reconnect()
    })
    peer.on('connection', (conn) => this.accept(conn))
  }

  private accept(conn: DataConnection) {
    conn.on('open', () => {
      this.conns.add(conn)
      this.set({ instructors: this.conns.size })
      this.sim.addLog('scenario', 'Instructor remote connected')
      conn.send(buildStatus(this.sim))
    })
    conn.on('data', (data) => {
      const cmd = parseCommand(data)
      if (!cmd) return
      applyCommand(this.sim, cmd, this.ctx)
      this.broadcast()
    })
    const drop = () => {
      if (!this.conns.delete(conn)) return
      this.set({ instructors: this.conns.size })
      this.sim.addLog('scenario', 'Instructor remote disconnected')
    }
    conn.on('close', drop)
    conn.on('error', drop)
  }

  private broadcast() {
    if (!this.conns.size) return
    const status = buildStatus(this.sim)
    for (const c of this.conns) if (c.open) c.send(status)
  }

  private teardown() {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
    this.conns.forEach((c) => c.close())
    this.conns.clear()
    this.peer?.destroy()
    this.peer = null
  }

  close() {
    this.teardown()
    this.set({ phase: 'off', code: null, instructors: 0, error: null })
  }
}

// ---------------------------------------------------------------- instructor side

export interface RemoteState {
  phase: 'idle' | 'connecting' | 'connected' | 'lost' | 'error'
  code: string | null
  status: RemoteStatus | null
  error: string | null
  versionMismatch: boolean
}

/** Runs on the instructor's phone: joins a room and sends commands. */
export class RoomRemote extends Observable<RemoteState> {
  private peer: Peer | null = null
  private conn: DataConnection | null = null
  private retry: ReturnType<typeof setTimeout> | null = null

  constructor() {
    super({ phase: 'idle', code: null, status: null, error: null, versionMismatch: false })
  }

  async connect(code: string) {
    this.teardown()
    this.set({ phase: 'connecting', code, error: null })
    let peer: Peer
    try {
      peer = this.peer && !this.peer.destroyed ? this.peer : await makePeer()
    } catch (e) {
      this.set({ phase: 'error', error: errorText(e, code) })
      return
    }
    if (this.state.code !== code) return
    this.peer = peer
    const dial = () => {
      if (this.peer !== peer || this.state.code !== code) return
      const conn = peer.connect(peerIdForRoom(code), { serialization: 'json', reliable: true })
      this.conn = conn
      conn.on('open', () => this.set({ phase: 'connected', error: null }))
      conn.on('data', (data) => {
        const st = data as RemoteStatus
        if (st?.t === 'status') this.set({ status: st, versionMismatch: st.v !== PROTOCOL_VERSION })
      })
      conn.on('close', () => {
        if (this.conn !== conn) return
        this.set({ phase: 'lost' })
        this.scheduleRetry()
      })
    }
    peer.removeAllListeners()
    peer.on('error', (err) => {
      if (this.peer !== peer) return
      this.set({ phase: 'error', error: errorText(err, code) })
      if (err.type !== 'peer-unavailable' && err.type !== 'browser-incompatible') this.scheduleRetry()
    })
    peer.on('disconnected', () => {
      if (this.peer === peer && !peer.destroyed) peer.reconnect()
    })
    if (peer.open) dial()
    else peer.on('open', dial)
  }

  private scheduleRetry() {
    if (this.retry) return
    this.retry = setTimeout(() => {
      this.retry = null
      if (this.state.code && this.state.phase !== 'connected') void this.connect(this.state.code)
    }, RETRY_MS)
  }

  send(cmd: RemoteCommand) {
    if (this.conn?.open) this.conn.send(cmd)
  }

  private teardown() {
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
    const c = this.conn
    this.conn = null
    c?.close()
  }

  disconnect() {
    this.teardown()
    this.peer?.destroy()
    this.peer = null
    this.set({ phase: 'idle', code: null, status: null, error: null })
  }
}

// ---------------------------------------------------------------- class mode

/**
 * Class mode turns the link around: the instructor's phone opens a class, and
 * every trainee tablet joins it. Tablets stream their status to the phone, which
 * shows a leaderboard and can command one tablet or all of them.
 */

export interface ClassMemberInfo {
  id: string
  name: string
  status: RemoteStatus | null
}

export interface ClassHostState {
  phase: 'off' | 'opening' | 'open' | 'error'
  code: string | null
  members: ClassMemberInfo[]
  error: string | null
}

const cleanName = (x: unknown) => (typeof x === 'string' ? x.replace(/\s+/g, ' ').trim().slice(0, 24) : '') || 'Trainee'

/** Runs on the instructor's phone. */
export class ClassHost extends Observable<ClassHostState> {
  private peer: Peer | null = null
  private conns = new Map<string, DataConnection>()

  constructor() {
    super({ phase: 'off', code: null, members: [], error: null })
  }

  async open(attempt = 0) {
    this.teardown()
    const code = newRoomCode()
    this.set({ phase: 'opening', code, members: [], error: null })
    let peer: Peer
    try {
      peer = await makePeer(classPeerId(code))
    } catch (e) {
      this.set({ phase: 'error', error: errorText(e, code) })
      return
    }
    if (this.state.code !== code) {
      peer.destroy()
      return
    }
    this.peer = peer
    peer.on('open', () => this.peer === peer && this.set({ phase: 'open' }))
    peer.on('error', (err) => {
      if (this.peer !== peer) return
      if (err.type === 'unavailable-id' && attempt < 5) void this.open(attempt + 1)
      else if (err.type !== 'peer-unavailable') this.set({ phase: 'error', error: errorText(err, code) })
    })
    peer.on('disconnected', () => {
      if (this.peer === peer && !peer.destroyed) peer.reconnect()
    })
    peer.on('connection', (conn) => this.accept(conn))
  }

  private accept(conn: DataConnection) {
    const id = conn.connectionId
    conn.on('open', () => {
      this.conns.set(id, conn)
      this.upsert(id, { name: cleanName((conn.metadata as { name?: unknown })?.name) })
    })
    conn.on('data', (data) => {
      const st = data as RemoteStatus
      if (st?.t === 'status' && st.v === PROTOCOL_VERSION) this.upsert(id, { status: st })
    })
    const drop = () => {
      if (!this.conns.delete(id)) return
      this.set({ members: this.state.members.filter((m) => m.id !== id) })
    }
    conn.on('close', drop)
    conn.on('error', drop)
  }

  private upsert(id: string, patch: Partial<ClassMemberInfo>) {
    const exists = this.state.members.some((m) => m.id === id)
    const members = exists
      ? this.state.members.map((m) => (m.id === id ? { ...m, ...patch } : m))
      : [...this.state.members, { id, name: 'Trainee', status: null, ...patch }]
    this.set({ members })
  }

  /** Send to one tablet, or to every tablet with `to = 'all'`. */
  send(cmd: RemoteCommand, to: string | 'all' = 'all') {
    for (const [id, c] of this.conns) if ((to === 'all' || to === id) && c.open) c.send(cmd)
  }

  private teardown() {
    this.conns.forEach((c) => c.close())
    this.conns.clear()
    this.peer?.destroy()
    this.peer = null
  }

  close() {
    this.teardown()
    this.set({ phase: 'off', code: null, members: [], error: null })
  }
}

export interface ClassMemberState {
  phase: 'off' | 'connecting' | 'connected' | 'lost' | 'error'
  code: string | null
  name: string
  error: string | null
}

/** Runs on a trainee tablet that has joined a class. */
export class ClassMember extends Observable<ClassMemberState> {
  private peer: Peer | null = null
  private conn: DataConnection | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private retry: ReturnType<typeof setTimeout> | null = null
  private sim: Simulator
  private ctx: CommandContext

  constructor(sim: Simulator, ctx: CommandContext) {
    super({ phase: 'off', code: null, name: '', error: null })
    this.sim = sim
    this.ctx = ctx
  }

  async join(code: string, name: string) {
    this.teardown()
    this.set({ phase: 'connecting', code, name: cleanName(name), error: null })
    let peer: Peer
    try {
      peer = this.peer && !this.peer.destroyed ? this.peer : await makePeer()
    } catch (e) {
      this.set({ phase: 'error', error: errorText(e, code) })
      return
    }
    if (this.state.code !== code) return
    this.peer = peer
    const dial = () => {
      if (this.peer !== peer || this.state.code !== code) return
      const conn = peer.connect(classPeerId(code), { serialization: 'json', reliable: true, metadata: { name: this.state.name } })
      this.conn = conn
      conn.on('open', () => {
        this.set({ phase: 'connected', error: null })
        this.sim.addLog('scenario', `Joined class ${code}`)
        this.sendStatus()
        if (this.timer) clearInterval(this.timer)
        this.timer = setInterval(() => this.sendStatus(), CLASS_STATUS_MS)
      })
      conn.on('data', (data) => {
        const cmd = parseCommand(data)
        if (!cmd) return
        applyCommand(this.sim, cmd, this.ctx)
        this.sendStatus()
      })
      conn.on('close', () => {
        if (this.conn !== conn) return
        this.set({ phase: 'lost' })
        this.scheduleRetry()
      })
    }
    peer.removeAllListeners()
    peer.on('error', (err) => {
      if (this.peer !== peer) return
      this.set({ phase: 'error', error: errorText(err, code).replace('trainee screen', 'class') })
      if (err.type !== 'browser-incompatible') this.scheduleRetry()
    })
    peer.on('disconnected', () => {
      if (this.peer === peer && !peer.destroyed) peer.reconnect()
    })
    if (peer.open) dial()
    else peer.on('open', dial)
  }

  private sendStatus() {
    if (this.conn?.open) this.conn.send(buildStatus(this.sim))
  }

  private scheduleRetry() {
    if (this.retry) return
    this.retry = setTimeout(() => {
      this.retry = null
      const { code, name, phase } = this.state
      if (code && phase !== 'connected' && phase !== 'off') void this.join(code, name)
    }, RETRY_MS)
  }

  private teardown() {
    if (this.retry) clearTimeout(this.retry)
    if (this.timer) clearInterval(this.timer)
    this.retry = null
    this.timer = null
    const c = this.conn
    this.conn = null
    c?.close()
  }

  leave() {
    this.teardown()
    this.peer?.destroy()
    this.peer = null
    this.set({ phase: 'off', code: null, error: null })
  }
}

/** Link a tablet opens to join a class. */
export function classJoinUrl(code: string): string {
  const u = new URL(location.href)
  u.search = ''
  u.hash = ''
  u.searchParams.set('class', code)
  const custom = peerServerParam()
  if (custom) u.searchParams.set('peer', custom)
  return u.toString()
}
