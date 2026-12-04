/// <reference types="vite/client" />

declare const __APP_RELEASE__: {
  version?: string;
  buildId?: string;
  development: boolean;
};

declare const __COLLABORATION_CONTRACT__: import('../../shared/compatibility').CollaborationContract;

interface ImportMetaEnv {
  readonly VITE_COLLABORATION_URL?: string;
}
