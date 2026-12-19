// Siki site plugin for 4chan (boards.4chan.org).
//
// Reads 4chan's read-only JSON API (a.4cdn.org). Posting is not supported.
//
//   https://boards.4chan.org/<board>/[catalog|<page>]            → board
//   https://boards.4chan.org/<board>/thread/<no>[/<slug>][#p<id>] → thread (post <id>)
//   boards.4channel.org URLs open the same board or thread on boards.4chan.org.
//
// 4chan posts have ids (`no`) but no numbers. Posts are numbered with numberPosts, so a
// number never moves once stored; the id is kept as the post's postId.

// Only types and the numbering helper come from the SDK, so the bundle holds this file's
// code and that one small module.
import { numberPosts } from '@romtenma/siki-site-plugin-sdk/numbering'
import type { BoardInfo, BoardMenuCategory, BoardMenuEntry, BoardRef, Post, SiteContext, SitePlugin, SiteRef, ThreadFetchOptions, ThreadPage, ThreadRef, ThreadRow } from '@romtenma/siki-site-plugin-sdk'

const HOST = 'boards.4chan.org'
const ORIGIN = `https://${HOST}`
const API = 'https://a.4cdn.org'
const MEDIA = 'https://i.4cdn.org'
const HOSTS = new Set([HOST, 'boards.4channel.org'])
/** Paths on the boards host that are not boards. */
const NOT_BOARDS = new Set(['pass', 'search', 'signin'])
/** Thread titles in the list are cut to this many characters, as before. */
const TITLE_MAX = 60

type ApiPost = {
  no: number
  resto?: number
  time: number
  name?: string
  trip?: string
  id?: string
  capcode?: string
  sub?: string
  com?: string
  filename?: string
  ext?: string
  tim?: number
  fsize?: number
  filedeleted?: number
  replies?: number
  last_modified?: number
  closed?: number
  archived?: number
}
type ApiBoard = { board: string, title: string, ws_board?: number }
type CatalogPage = { page: number, threads: ApiPost[] }

export const boardUrl = (board: string) => `${ORIGIN}/${board}/`

/** Turns 4chan's boards.json list into BBSMenu categories (Worksafe / NSFW). */
export function toBoardMenu(boards: ApiBoard[]): BoardMenuCategory[] {
  const worksafe: BoardMenuEntry[] = []
  const nsfw: BoardMenuEntry[] = []
  const seen = new Set<string>()
  for (const b of boards) {
    if (!b?.board || NOT_BOARDS.has(b.board) || seen.has(b.board)) continue
    seen.add(b.board)
    const title = b.title ? `/${b.board}/ - ${decodeEntities(b.title).trim()}` : `/${b.board}/`
    const entry: BoardMenuEntry = { title, url: boardUrl(b.board) }
    if (b.ws_board === 0) nsfw.push(entry)
    else worksafe.push(entry)
  }
  const categories: BoardMenuCategory[] = []
  if (worksafe.length) categories.push({ category: 'Worksafe', boards: worksafe })
  if (nsfw.length) categories.push({ category: 'NSFW', boards: nsfw })
  return categories
}
export const threadUrl = (board: string, threadkey: string) => `${ORIGIN}/${board}/thread/${threadkey}`

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }

/** Decodes character references. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, ref: string) => {
    if (ref[0] !== '#') return NAMED[ref.toLowerCase()] ?? all
    const code = ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all
  })
}

/** Plain text of a comment, for list titles. */
export function commentText(com: string | undefined): string {
  return decodeEntities((com ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<wbr>/gi, '').replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim()
}

/** List title: the subject and the start of the comment, as before. */
export function rowTitle(post: ApiPost): string {
  const text = [decodeEntities(post.sub ?? '').trim(), commentText(post.com)].filter(Boolean).join(' ')
  return [...text].slice(0, TITLE_MAX).join('').trim()
}

const fileSize = (bytes: number) => bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`

/**
 * Turns a 4chan comment into Siki body HTML. Quotes of posts in the thread become >>n with
 * the post's Siki number, so Siki links them and builds the reply tree; quotes of other
 * threads and boards become their URLs. Other markup is dropped, keeping the text.
 */
export function commentToHtml(com: string | undefined, board: string, numbers: Map<string, number>): string {
  let html = (com ?? '').replace(/<wbr>/gi, '')
  html = html.replace(/<a [^>]*?href="([^"]*)"[^>]*class="quotelink"[^>]*>[\s\S]*?<\/a>/g, (all, href: string) => {
    const inThread = href.match(/^#p(\d+)$/)
    if (inThread) {
      const n = numbers.get(inThread[1])
      // A post that is gone or not in this thread keeps its id, in a form Siki does not link.
      return n ? `&gt;&gt;${n}` : `&gt;&gt;No.${inThread[1]}`
    }
    const other = href.match(/^\/(\w+)\/thread\/(\d+)(?:#p(\d+))?$/)
    if (other) return `${threadUrl(other[1], other[2])}${other[3] ? `#p${other[3]}` : ''}`
    const boardLink = href.match(/^\/\/boards\.4chan(?:nel)?\.org\/(\w+)\/(?:catalog)?(?:#s=.*)?$/)
    if (boardLink) return boardUrl(boardLink[1])
    return all.replace(/<[^>]*>/g, '')
  })
  // A quote of a deleted post.
  html = html.replace(/<span class="deadlink">&gt;&gt;(\d+)<\/span>/g, '&gt;&gt;No.$1')
  html = html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '').replace(/\n/g, '<br>')
  return html
}

function postBody(post: ApiPost, board: string, numbers: Map<string, number>): string {
  const body = commentToHtml(post.com, board, numbers)
  if (post.tim === undefined || !post.ext || post.filedeleted) return body
  const name = commentText(`${post.filename ?? post.tim}${post.ext}`)
  const size = post.fsize ? ` (${fileSize(post.fsize)})` : ''
  const file = `File: ${name.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}${size}<br>${MEDIA}/${board}/${post.tim}${post.ext}`
  return body ? `${file}<br>${body}` : file
}

/** dat name: the name, a trip as Siki writes it, and a capcode such as "## Mod". */
export function postName(post: ApiPost): string {
  const escape = (s: string) => s.replace(/&(?![#\w]+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  let name = escape(post.name ?? 'Anonymous')
  if (post.capcode) name += ` ## ${escape(post.capcode[0].toUpperCase() + post.capcode.slice(1))}`
  if (post.trip) name += ` </b>◆${escape(post.trip)}<b>`
  return name
}

/** Turns the thread's posts into Siki posts, numbered so that stored numbers stay. */
export function toThreadPage(posts: ApiPost[], board: string, knownPostIds?: (string | undefined)[]): ThreadPage {
  const numbers = numberPosts(posts.map(p => String(p.no)), knownPostIds)
  const op = posts[0]
  const page: ThreadPage = {
    posts: posts.map((p): Post => {
      const post: Post = {
        num: numbers.get(String(p.no))!,
        name: postName(p),
        postedAt: p.time * 1000,
        body: postBody(p, board, numbers),
        postId: String(p.no),
      }
      if (p.id) post.id = p.id
      return post
    }),
  }
  if (op) {
    page.title = decodeEntities(op.sub ?? '').trim() || rowTitle(op) || `/${board}/ ${op.no}`
    page.archived = !!(op.archived || op.closed)
  }
  return page
}

export function toRows(pages: CatalogPage[], board: string): ThreadRow[] {
  const rows: ThreadRow[] = []
  for (const page of pages) {
    for (const t of page.threads ?? []) {
      const row: ThreadRow = {
        threadkey: String(t.no),
        title: rowTitle(t) || `No.${t.no}`,
        resCount: (t.replies ?? 0) + 1,
        createdAt: t.time * 1000,
      }
      if (t.last_modified) row.updatedAt = t.last_modified * 1000
      if (t.tim !== undefined) row.thumbnail = `${MEDIA}/${board}/${t.tim}s.jpg`
      if (t.name && t.name !== 'Anonymous') row.author = decodeEntities(t.name)
      rows.push(row)
    }
  }
  return rows
}

async function getJson<T>(ctx: SiteContext, url: string, headers?: Record<string, string>): Promise<T> {
  const res = await ctx.fetch(url, headers ? { headers } : undefined)
  if (res.status === 304) throw ctx.errors.unchanged()
  if (res.status === 404) throw ctx.errors.notFound(`${url} was not found`)
  if (res.status !== 200) throw new Error(`HTTP ${res.status} for ${url}`)
  try {
    return JSON.parse(res.text) as T
  } catch {
    throw new Error(`${url} did not return JSON`)
  }
}

const plugin: SitePlugin = {
  resolveUrl(url: URL): SiteRef | null {
    if (!HOSTS.has(url.hostname)) return null
    const thread = url.pathname.match(/^\/(\w+)\/thread\/(\d+)(?:\/[^/]*)?\/?$/)
    if (thread) {
      const ref: ThreadRef = { type: 'thread', host: HOST, board: thread[1], threadkey: thread[2] }
      const post = url.hash.match(/^#[pq](\d+)$/)?.[1]
      return post && post !== thread[2] ? { ...ref, postId: post } : ref
    }
    const board = url.pathname.match(/^\/(\w+)\/(?:catalog|archive|\d+)?$/)?.[1]
    return board && !NOT_BOARDS.has(board) ? { type: 'board', host: HOST, board } : null
  },

  buildUrl(ref: SiteRef): string {
    if (ref.type === 'board') return boardUrl(ref.board)
    const url = threadUrl(ref.board, ref.threadkey)
    return ref.postId && ref.postId !== ref.threadkey ? `${url}#p${ref.postId}` : url
  },

  async getBoards(ctx: SiteContext): Promise<BoardMenuCategory[]> {
    const { boards } = await getJson<{ boards?: ApiBoard[] }>(ctx, `${API}/boards.json`)
    return toBoardMenu(Array.isArray(boards) ? boards : [])
  },

  async getBoardInfo(ref: BoardRef, ctx: SiteContext): Promise<BoardInfo> {
    const { boards } = await getJson<{ boards: ApiBoard[] }>(ctx, `${API}/boards.json`)
    const title = boards?.find(b => b.board === ref.board)?.title
    return { title: title ? decodeEntities(title) : `/${ref.board}/`, noname: 'Anonymous' }
  },

  async getThreadList(ref: BoardRef, ctx: SiteContext): Promise<ThreadRow[]> {
    const pages = await getJson<CatalogPage[]>(ctx, `${API}/${ref.board}/catalog.json`)
    return toRows(Array.isArray(pages) ? pages : [], ref.board)
  },

  async getThread(ref: ThreadRef, opts: ThreadFetchOptions, ctx: SiteContext): Promise<ThreadPage> {
    const url = `${API}/${ref.board}/thread/${ref.threadkey}.json`
    // The API answers 304 when nothing changed since the last fetch.
    const headers = opts.knownCount > 0 && !opts.retry && opts.lastFetchedAt
      ? { 'if-modified-since': new Date(opts.lastFetchedAt).toUTCString() }
      : undefined
    let data: { posts?: ApiPost[] }
    try {
      data = await getJson(ctx, url, headers)
    } catch (e: any) {
      // A pruned thread is gone for good; a stored copy stays readable.
      if (e?.code === 'not_found') throw ctx.errors.gone(`/${ref.board}/ ${ref.threadkey} is no longer on 4chan`)
      throw e
    }
    if (!Array.isArray(data?.posts) || !data.posts.length) throw new Error(`${url} has no posts`)
    return toThreadPage(data.posts, ref.board, opts.knownPostIds)
  },
}

export default plugin
