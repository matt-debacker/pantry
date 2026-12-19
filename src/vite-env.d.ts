/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string
  readonly VITE_SUPABASE_ANON_KEY: string
  /** Web push public key for the expiry digest; see docs/supabase-setup.md. */
  readonly VITE_VAPID_PUBLIC_KEY?: string
  /** The deployed web address, such as https://pantry.vercel.app; the iOS app builds invite links from it. */
  readonly VITE_PUBLIC_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
