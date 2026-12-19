import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { createTestContext, readManifest, runResolveUrl, runThread, runThreadList } from '@romtenma/siki-site-plugin-sdk/testing'
import plugin from '../src/index'

// The fixtures are small hand-written files in the shape of 4chan's JSON API (a.4cdn.org).
const fixture = (name: string) => readFileSync(join(__dirname, 'fixtures', name), 'utf8')
const { manifest } = readManifest(join(__dirname, '..'))
const domains = manifest?.domains ?? []

const API = 'https://a.4cdn.org'
const board = { type: 'board', host: 'boards.4chan.org', board: 'g' } as const
const thread = { type: 'thread', host: 'boards.4chan.org', board: 'g', threadkey: '110575292' } as const
const THREAD_JSON = `${API}/g/thread/110575292.json`

test('package.json is a valid manifest', () => {
  assert.deepEqual(readManifest(join(__dirname, '..')).errors, [])
  assert.deepEqual(domains, ['4chan.org', '4channel.org'])
})

test('board and thread URLs resolve without a request; 4channel.org maps to 4chan.org', async () => {
  const c = createTestContext()
  const resolve = async (url: string) => {
    const { ref, error } = await runResolveUrl(plugin, url, c, domains)
    assert.equal(error, undefined, url)
    return ref
  }
  assert.deepEqual(await resolve('https://boards.4chan.org/g/'), board)
  assert.deepEqual(await resolve('https://boards.4chan.org/g/catalog'), board)
  assert.deepEqual(await resolve('https://boards.4chan.org/g/2'), board)
  assert.deepEqual(await resolve('http://boards.4channel.org/g/'), board)
  assert.deepEqual(await resolve('https://boards.4chan.org/g/thread/110575292'), thread)
  assert.deepEqual(await resolve('https://boards.4chan.org/g/thread/110575292/lmg-local-models-general'), thread)
  assert.deepEqual(await resolve('https://boards.4chan.org/g/thread/110575292#p110575292'), thread, 'the opening post is the thread')
  assert.deepEqual(await resolve('https://boards.4chan.org/g/thread/110575292#p110575300'), { ...thread, postId: '110575300' })
  assert.deepEqual(await resolve('https://boards.4channel.org/g/thread/110575292/slug#q110575310'), { ...thread, postId: '110575310' })
  assert.equal(await resolve('https://boards.4chan.org/'), null)
  assert.equal(await resolve('https://boards.4chan.org/pass'), null)
  assert.equal(await resolve('https://www.4chan.org/rules'), null)
  assert.equal(await resolve('https://boards.4chan.org/g/thread/abc'), null)
  assert.deepEqual(c.requests, [])
})

test('buildUrl is the reverse of resolveUrl', () => {
  assert.equal(plugin.buildUrl(board), 'https://boards.4chan.org/g/')
  assert.equal(plugin.buildUrl(thread), 'https://boards.4chan.org/g/thread/110575292')
  assert.equal(plugin.buildUrl({ ...thread, postId: '110575300' }), 'https://boards.4chan.org/g/thread/110575292#p110575300')
  assert.equal(plugin.buildUrl({ ...thread, res: 3 }), 'https://boards.4chan.org/g/thread/110575292', 'a number alone has no 4chan URL')
})

test('board info names the board', async () => {
  const c = createTestContext({ routes: { [`${API}/boards.json`]: fixture('boards.json') } })
  assert.deepEqual(await plugin.getBoardInfo!(board, c), { title: 'Technology', noname: 'Anonymous' })
  assert.deepEqual(await plugin.getBoardInfo!({ ...board, board: 'a' }, c), { title: 'Anime & Manga', noname: 'Anonymous' })
  assert.deepEqual(await plugin.getBoardInfo!({ ...board, board: 'zz' }, c), { title: '/zz/', noname: 'Anonymous' })
})

test('the catalog becomes the thread list', async () => {
  const c = createTestContext({ routes: { [`${API}/g/catalog.json`]: fixture('catalog.json') } })
  const { rows, warnings } = await runThreadList(plugin, board, c)
  assert.deepEqual(warnings, [])
  assert.deepEqual(rows, [
    {
      threadkey: '105076684', title: 'The /g/ Wiki Read the rules & the wiki. https://wiki.example', resCount: 1,
      createdAt: 1745612650000, updatedAt: 1745612650000, thumbnail: 'https://i.4cdn.org/g/1745612650000001s.jpg',
    },
    {
      threadkey: '110575292', title: '/lmg/ - Local Models General A general for local models.', resCount: 458,
      createdAt: 1797018706000, updatedAt: 1797060279000, thumbnail: 'https://i.4cdn.org/g/1797018706123456s.jpg',
    },
    {
      threadkey: '110580001', title: 'No subject here, only a long comment that goes on and on bey', resCount: 4,
      createdAt: 1797058800000, updatedAt: 1797059000000, author: 'Kirk',
    },
  ])
})

test('a thread becomes numbered posts that keep their 4chan ids; quotes become Siki anchors', async () => {
  const c = createTestContext({ routes: { [THREAD_JSON]: fixture('thread.json') } })
  const { page, warnings } = await runThread(plugin, thread, c)
  assert.deepEqual(warnings, [])
  assert.deepEqual(c.requests[0].init, {}, 'the first fetch is unconditional')
  assert.equal(page.title, '/lmg/ - Local Models & More')
  assert.equal(page.archived, false)
  assert.deepEqual(page.posts, [
    {
      num: 1, name: 'Anonymous', postedAt: 1797018706000, postId: '110575292', id: 'Ab12Cd34',
      body: 'File: miku.png (765 KB)<br>https://i.4cdn.org/g/1797018706123456.png<br>'
        + 'Previous: https://boards.4chan.org/g/thread/110571563#p110571563<br>&gt;green &lt;text&gt;<br>See https://boards.4chan.org/v/',
    },
    { num: 2, name: 'Anonymous', postedAt: 1797018720000, postId: '110575300', id: 'Zz99Yy88', body: '&gt;&gt;1<br>firstreply' },
    { num: 3, name: 'Tom ## Mod </b>◆!Ep8pui8Vw2<b>', postedAt: 1797018780000, postId: '110575310', body: '&gt;&gt;2 &gt;&gt;No.110575305<br>ok' },
    { num: 4, name: 'Anonymous', postedAt: 1797018840000, postId: '110575320', body: '&gt;&gt;No.110575999 elsewhere' },
  ])
})

test('an update keeps stored numbers: a deleted post keeps its place and new posts follow', async () => {
  const c = createTestContext({ routes: { [THREAD_JSON]: fixture('thread.json') } })
  const knownPostIds = ['110575292', '110575295', '110575300']
  const { page, text } = await runThread(plugin, thread, c, { knownCount: 3, knownPostIds, lastFetchedAt: Date.UTC(2026, 11, 12, 1, 2, 3) })
  assert.deepEqual(c.requests[0].init, { headers: { 'if-modified-since': 'Sat, 12 Dec 2026 01:02:03 GMT' } })
  assert.deepEqual(page.posts.map(p => [p.num, p.postId]), [[1, '110575292'], [3, '110575300'], [4, '110575310'], [5, '110575320']])
  assert.equal(page.posts[2].body, '&gt;&gt;3 &gt;&gt;No.110575305<br>ok')
  assert.equal(text.split('\n')[1], '', 'the deleted post keeps its stored copy')
})

test('a thread stored without ids is renumbered from 1', async () => {
  const c = createTestContext({ routes: { [THREAD_JSON]: fixture('thread.json') } })
  const { page } = await runThread(plugin, thread, c, { knownCount: 5, knownPostIds: [undefined, undefined, undefined, undefined, undefined] })
  assert.deepEqual(page.posts.map(p => p.num), [1, 2, 3, 4])
})

test('no change, a pruned thread and an archived thread', async () => {
  const unchanged = createTestContext({ routes: { [THREAD_JSON]: { status: 304 } } })
  await assert.rejects(runThread(plugin, thread, unchanged, { knownCount: 4, lastFetchedAt: 1 }), (e: any) => e.code === 'unchanged')
  await assert.rejects(runThread(plugin, thread, createTestContext()), (e: any) => e.code === 'gone')
  const old = { ...thread, threadkey: '110500000' }
  const c = createTestContext({ routes: { [`${API}/g/thread/110500000.json`]: fixture('archived.json') } })
  const { page } = await runThread(plugin, old, c)
  assert.equal(page.archived, true)
  assert.equal(page.title, 'old')
})

test('getBoards groups boards from boards.json into Worksafe and NSFW categories', async () => {
  const payload = JSON.stringify({
    boards: [
      { board: 'a', title: 'Anime &amp; Manga', ws_board: 1 },
      { board: 'g', title: 'Technology', ws_board: 1 },
      { board: 'b', title: 'Random', ws_board: 0 },
      { board: 'pass', title: 'Pass', ws_board: 1 },
    ],
  })
  const c = createTestContext({ routes: { [`${API}/boards.json`]: payload } })
  assert.deepEqual(await plugin.getBoards!(c), [
    {
      category: 'Worksafe',
      boards: [
        { title: '/a/ - Anime & Manga', url: plugin.buildUrl({ type: 'board', host: 'boards.4chan.org', board: 'a' }) },
        { title: '/g/ - Technology', url: plugin.buildUrl({ type: 'board', host: 'boards.4chan.org', board: 'g' }) },
      ],
    },
    {
      category: 'NSFW',
      boards: [
        { title: '/b/ - Random', url: plugin.buildUrl({ type: 'board', host: 'boards.4chan.org', board: 'b' }) },
      ],
    },
  ])
})
