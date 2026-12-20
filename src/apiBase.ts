import { Capacitor } from '@capacitor/core'

/**
 * The APK serves the web bundle from the WebView's local origin, so relative
 * `/api/*` requests would hit `https://localhost`. Native builds therefore use
 * the deployed Worker for the feed, NYSE, history and news proxies. Web builds
 * keep same-origin paths; VITE_APP_ORIGIN overrides both.
 */
export const DEPLOYED_APP_ORIGIN = 'https://kestrel.r-nassiridjal.workers.dev'

function nativeWebView(): boolean {
  if (Capacitor.isNativePlatform()) return true
  if (typeof window === 'undefined') return false
  const injected = (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
    .Capacitor
  if (injected?.isNativePlatform?.()) return true
  // Capacitor Android serves the bundle from https://localhost. Local Vite
  // development uses http://localhost, so the protocol keeps them distinct.
  return window.location.protocol === 'capacitor:' || window.location.protocol === 'https:'
    ? window.location.hostname === 'localhost'
    : false
}

export function apiBase(): string {
  const configured = import.meta.env.VITE_APP_ORIGIN?.trim()
  if (configured) return configured.replace(/\/$/, '')
  return nativeWebView() ? DEPLOYED_APP_ORIGIN : ''
}

export function apiUrl(path: string): string {
  const base = apiBase()
  return base ? `${base}${path.startsWith('/') ? path : `/${path}`}` : path
}
