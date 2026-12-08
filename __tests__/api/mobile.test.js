import { GET as getFollowingFeed } from '@/app/api/users/feed/route'
import { POST as registerDevice, DELETE as removeDevice } from '@/app/api/devices/route'
import { hydratePostSummaries } from '@/app/lib/postData'
import Feed from '@/app/models/Feed.model'
import Posts from '@/app/models/Posts.model'
import Like from '@/app/models/Like.model'
import Bookmark from '@/app/models/Bookmark.model'
import Device from '@/app/models/Device.model'
import { auth } from '@clerk/nextjs/server'

jest.mock('@/app/lib/db', () => ({
  connectdb: jest.fn(),
  connectDB: jest.fn(),
}))

jest.mock('@/app/lib/profileData', () => ({
  getProfileMapByUserIds: jest.fn().mockResolvedValue(new Map()),
}))

const leanQuery = (value) => ({ lean: jest.fn().mockResolvedValue(value) })

jest.mock('@/app/models/Feed.model', () => ({ __esModule: true, default: { findOne: jest.fn() } }))
jest.mock('@/app/models/Posts.model', () => ({ __esModule: true, default: { find: jest.fn() } }))
jest.mock('@/app/models/Like.model', () => ({ __esModule: true, default: { find: jest.fn() } }))
jest.mock('@/app/models/Bookmark.model', () => ({ __esModule: true, default: { find: jest.fn() } }))
jest.mock('@/app/models/Device.model', () => ({
  __esModule: true,
  default: { updateOne: jest.fn(), deleteOne: jest.fn() },
}))
jest.mock('@clerk/nextjs/server', () => ({ auth: jest.fn() }))

const post = (id) => ({ _id: id, userid: 'author_1', title: `Post ${id}`, content: '<p>Hi</p>' })

describe('Viewer state on posts', () => {
  beforeEach(() => jest.clearAllMocks())

  it('marks posts the viewer liked and saved', async () => {
    Like.find.mockReturnValue(leanQuery([{ postId: 'p1' }]))
    Bookmark.find.mockReturnValue(leanQuery([{ postId: 'p2' }]))

    const [first, second] = await hydratePostSummaries([post('p1'), post('p2')], { viewerId: 'viewer_1' })

    expect(first).toMatchObject({ viewerHasLiked: true, viewerHasSaved: false })
    expect(second).toMatchObject({ viewerHasLiked: false, viewerHasSaved: true })
    expect(Like.find).toHaveBeenCalledWith({ userId: 'viewer_1', postId: { $in: ['p1', 'p2'] } }, { postId: 1 })
  })

  it('leaves the fields out when there is no viewer', async () => {
    const [summary] = await hydratePostSummaries([post('p1')])

    expect(summary).not.toHaveProperty('viewerHasLiked')
    expect(Like.find).not.toHaveBeenCalled()
  })
})

describe('GET /api/users/feed', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    auth.mockResolvedValue({ userId: 'viewer_1' })
    Like.find.mockReturnValue(leanQuery([]))
    Bookmark.find.mockReturnValue(leanQuery([]))
    Feed.findOne.mockReturnValue(
      leanQuery({ items: ['p1', 'p2', 'p1', 'p3'].map((postId) => ({ postId })) })
    )
    Posts.find.mockImplementation((filter) => leanQuery(filter._id.$in.map(post)))
  })

  const request = (query = '') => ({ nextUrl: new URL(`http://localhost/api/users/feed${query}`) })

  it('keeps returning a plain array without a page parameter', async () => {
    const response = await getFollowingFeed(request())
    const payload = await response.json()

    expect(Array.isArray(payload)).toBe(true)
    expect(payload.map((item) => item._id)).toEqual(['p1', 'p2', 'p3'])
  })

  it('pages the feed and reports totals when a page is requested', async () => {
    const response = await getFollowingFeed(request('?page=2&limit=2'))
    const payload = await response.json()

    expect(payload.posts.map((item) => item._id)).toEqual(['p3'])
    expect(payload.pagination).toEqual({ page: 2, limit: 2, total: 3, pages: 2 })
  })
})

describe('/api/devices', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    auth.mockResolvedValue({ userId: 'viewer_1' })
  })

  const body = (value) => ({ json: jest.fn().mockResolvedValue(value) })

  it('registers an Expo push token for the signed-in user', async () => {
    const response = await registerDevice(
      body({ token: 'ExponentPushToken[abc123]', platform: 'ios', appVersion: '0.1.0' })
    )

    expect(response.status).toBe(200)
    expect(Device.updateOne).toHaveBeenCalledWith(
      { token: 'ExponentPushToken[abc123]' },
      { $set: expect.objectContaining({ userId: 'viewer_1', platform: 'ios', appVersion: '0.1.0' }) },
      { upsert: true }
    )
  })

  it('rejects tokens that are not Expo push tokens', async () => {
    const response = await registerDevice(body({ token: 'not-a-token', platform: 'ios' }))

    expect(response.status).toBe(400)
    expect(Device.updateOne).not.toHaveBeenCalled()
  })

  it('requires sign-in', async () => {
    auth.mockResolvedValue({ userId: null })
    const response = await registerDevice(body({ token: 'ExponentPushToken[abc123]', platform: 'ios' }))

    expect(response.status).toBe(401)
  })

  it('only removes the token for its own user', async () => {
    const response = await removeDevice(body({ token: 'ExponentPushToken[abc123]' }))

    expect(response.status).toBe(200)
    expect(Device.deleteOne).toHaveBeenCalledWith({ token: 'ExponentPushToken[abc123]', userId: 'viewer_1' })
  })
})
