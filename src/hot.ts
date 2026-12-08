// Hot-reload support for userscript-hot-reload (https://www.npmjs.com/package/userscript-hot-reload).
//
// During `npm run dev` the loader re-executes the whole bundle on the live page
// after every rebuild. Without cleanup that would stack another fetch/XHR patch
// on top of the previous one and lose state (captured auth, injected caption
// proxies) that the already-running player still depends on.
//
// In production the loader is absent and `hot` is null, so everything here
// degrades to plain module-level state with no cleanup.

interface HotContext {
  /** Survives reloads (like Vite's import.meta.hot.data). */
  data: Record<string, unknown>;
  /** Runs right before the next version executes. */
  onDispose(fn: () => void): void;
}

// Read synchronously at module evaluation: the loader sets this immediately
// before it evals the script.
const hot: HotContext | null = (window as any).__USERSCRIPT_HOT_RELOAD_CURRENT__ ?? null;

/** State that must outlive a hot reload. `init` runs only the first time. */
export function persistent<T>(key: string, init: () => T): T {
  if (!hot) return init();
  return ((hot.data[key] as T | undefined) ?? (hot.data[key] = init())) as T;
}

/** Register cleanup to run before the next hot-reloaded version starts. */
export function onDispose(fn: () => void): void {
  hot?.onDispose(fn);
}
