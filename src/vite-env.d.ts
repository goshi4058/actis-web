declare module "*.jsx" {
  const component: any;
  export default component;
  export const DatasetProvider: any;
  export const ShareProvider: any;
  export const ShareGate: any;
  export const EventProvider: any;
}

// package.json の "version"（vite.config の define）
declare const __APP_VERSION__: string;

// β版（テスト用）のビルドかどうか（vite.config の define）
declare const __ACTIS_BETA__: boolean;
