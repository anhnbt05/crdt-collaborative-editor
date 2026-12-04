/// <reference types="vite/client" />

declare const __APP_RELEASE__: {
  version?: string;
  buildId?: string;
  development: boolean;
};

interface ImportMetaEnv {
  readonly VITE_COLLABORATION_URL?: string;
}
