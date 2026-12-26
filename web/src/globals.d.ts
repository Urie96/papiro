export {};
declare global {
  interface Navigator {
    standalone?: boolean;
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  }
  interface Document {
    startViewTransition?: (cb: () => Promise<void> | void) => { finished: Promise<void> };
  }
  interface CSSStyleDeclaration { viewTransitionName: string; }
  interface HTMLElement { _fit?: ResizeObserver; }
  interface Window { webkitURL?: typeof URL; }
}
