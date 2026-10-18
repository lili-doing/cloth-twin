/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_AI_GATEWAY?: string
  readonly VITE_AI_TOKEN?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
