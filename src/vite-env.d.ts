declare module "*.jsx" {
  const component: any;
  export default component;
  export const DatasetProvider: any;
  export const ShareProvider: any;
  export const ShareGate: any;
}

// package.json の "version"（vite.config の define）
declare const __APP_VERSION__: string;
