import { describe, expect, it, vi } from 'vitest'

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true },
}))

describe('native API base', () => {
  it('routes /api calls to the deployed Worker inside the APK WebView', async () => {
    const { apiUrl, DEPLOYED_APP_ORIGIN } = await import('../apiBase')
    expect(apiUrl('/api/feed')).toBe(`${DEPLOYED_APP_ORIGIN}/api/feed`)
    expect(apiUrl('api/news?symbol=AAPL')).toBe(`${DEPLOYED_APP_ORIGIN}/api/news?symbol=AAPL`)
  })
})
