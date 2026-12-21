/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_STANDALONE_SIM?: string;
  readonly VITE_BASE_PATH?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
