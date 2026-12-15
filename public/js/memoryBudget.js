/**
 * Centralized runtime memory budget profiles and lifecycle trim/purge coordinator.
 * Kept dependency-free so settings, boot, audio, UI renderers, and assets can
 * share tier limits without introducing eager cross-module imports.
 * @module memoryBudget
 */

/** @typedef {'low' | 'balanced' | 'high'} MemoryTier */

/**
 * @typedef {Object} MemoryProfile
 * @property {MemoryTier} tier
 * @property {number} assistantMaxDim
 * @property {number} assistantMax
 * @property {number} assistantIdleGraceMs
 * @property {number} assistantMaxDpr
 * @property {number} imageCacheMax
 * @property {number} imageCacheBytesMax
 * @property {number} spineIdleBytes
 * @property {number} groundTexMax
 * @property {number} downLabelMax
 * @property {number} diamondMax
 * @property {number} boardSceneMax
 * @property {number} boardThemeMax
 * @property {number} boardMaxDpr
 * @property {number} fieldMaxDpr
 * @property {number} vfxGpuBytes
 * @property {number} audioBufferMax
 * @property {number} audioBufferBytesMax
 * @property {number} workerIdleMs
 */

/**
 * @typedef {Object} MemoryModuleHooks
 * @property {(reason: string, opts: Record<string, unknown>, profile: MemoryProfile) => void} [trim]
 * @property {(scope: string, opts: Record<string, unknown>, profile: MemoryProfile) => void} [purge]
 * @property {(profile: MemoryProfile, tier: MemoryTier) => void} [onProfile]
 * @property {() => unknown} [stats]
 */

/** @type {readonly MemoryTier[]} */
export const MEMORY_TIERS = Object.freeze(['low', 'balanced', 'high']);

const MiB = 1024 * 1024;

/** @type {Readonly<Record<MemoryTier, MemoryProfile>>} */
export const MEMORY_PROFILES = Object.freeze({
  low: Object.freeze({
    tier: 'low',
    assistantMaxDim: 1024,
    assistantMax: 1,
    assistantIdleGraceMs: 150,
    assistantMaxDpr: 1.25,
    imageCacheMax: 64,
    imageCacheBytesMax: 24 * MiB,
    spineIdleBytes: 8 * MiB,
    groundTexMax: 8,
    downLabelMax: 8,
    diamondMax: 48,
    boardSceneMax: 1,
    boardThemeMax: 1,
    boardMaxDpr: 1.25,
    fieldMaxDpr: 1.25,
    vfxGpuBytes: 12 * MiB,
    audioBufferMax: 20,
    audioBufferBytesMax: 16 * MiB,
    workerIdleMs: 15000,
  }),
  balanced: Object.freeze({
    tier: 'balanced',
    assistantMaxDim: 2048,
    assistantMax: 2,
    assistantIdleGraceMs: 350,
    assistantMaxDpr: 1.5,
    imageCacheMax: 128,
    imageCacheBytesMax: 48 * MiB,
    spineIdleBytes: 20 * MiB,
    groundTexMax: 16,
    downLabelMax: 16,
    diamondMax: 64,
    boardSceneMax: 2,
    boardThemeMax: 2,
    boardMaxDpr: 1.75,
    fieldMaxDpr: 1.75,
    vfxGpuBytes: 24 * MiB,
    audioBufferMax: 32,
    audioBufferBytesMax: 32 * MiB,
    workerIdleMs: 30000,
  }),
  high: Object.freeze({
    tier: 'high',
    assistantMaxDim: 4096,
    assistantMax: 2,
    assistantIdleGraceMs: 600,
    assistantMaxDpr: 2,
    imageCacheMax: 180,
    imageCacheBytesMax: 96 * MiB,
    spineIdleBytes: 32 * MiB,
    groundTexMax: 24,
    downLabelMax: 24,
    diamondMax: 160,
    boardSceneMax: 2,
    boardThemeMax: 2,
    boardMaxDpr: 2,
    fieldMaxDpr: 2,
    vfxGpuBytes: 40 * MiB,
    audioBufferMax: 48,
    audioBufferBytesMax: 64 * MiB,
    workerIdleMs: 60000,
  }),
});

/**
 * Normalizes any candidate tier value to a valid memory tier.
 * @param {unknown} tier
 * @returns {MemoryTier}
 */
export function normalizeMemoryTier(tier) {
  return tier === 'low' || tier === 'balanced' || tier === 'high' ? tier : 'balanced';
}

/**
 * Creates a standalone memory budget coordinator instance.
 * @param {MemoryTier} [initialTier='balanced']
 */
export function createMemoryBudget(initialTier = 'balanced') {
  /** @type {MemoryTier} */
  let tier = normalizeMemoryTier(initialTier);
  /** @type {Set<(profile: MemoryProfile, tier: MemoryTier) => void>} */
  const listeners = new Set();
  /** @type {Map<string, MemoryModuleHooks>} */
  const modules = new Map();
  /** @type {{ kind: 'trim' | 'purge', reason?: string, scope?: string, at: number } | null} */
  let lastTrigger = null;
  /** @type {(() => void) | null} */
  let hookCleanup = null;

  /** @returns {MemoryTier} */
  function getTier() {
    return tier;
  }

  /** @returns {MemoryProfile} */
  function getProfile() {
    return MEMORY_PROFILES[tier];
  }

  /**
   * @param {unknown} nextTier
   * @returns {MemoryProfile}
   */
  function setTier(nextTier) {
    const normalized = normalizeMemoryTier(nextTier);
    const profile = MEMORY_PROFILES[normalized];
    if (normalized === tier) return profile;
    tier = normalized;
    for (const hooks of modules.values()) {
      try {
        hooks.onProfile?.(profile, tier);
      } catch {
        // Isolate subscriber failures so other subsystems stay consistent.
      }
    }
    for (const fn of listeners) {
      try {
        fn(profile, tier);
      } catch {
        // Ignore broken UI listener during tier switches.
      }
    }
    return profile;
  }

  /**
   * @param {(profile: MemoryProfile, tier: MemoryTier) => void} fn
   * @param {{ immediate?: boolean }} [opts]
   * @returns {() => void}
   */
  function subscribe(fn, opts = {}) {
    if (typeof fn !== 'function') return () => {};
    listeners.add(fn);
    if (opts.immediate) {
      try {
        fn(getProfile(), tier);
      } catch {
        // Ignore initial callback error.
      }
    }
    return () => {
      listeners.delete(fn);
    };
  }

  /**
   * Registers trim/purge/profile hooks for a subsystem and pushes the active profile.
   * @param {string} name
   * @param {MemoryModuleHooks} hooks
   * @returns {() => void}
   */
  function register(name, hooks) {
    if (!name || !hooks) return () => {};
    modules.set(name, hooks);
    try {
      hooks.onProfile?.(getProfile(), tier);
    } catch {
      // Do not fail subsystem initialization on profile notification.
    }
    return () => {
      if (modules.get(name) === hooks) {
        modules.delete(name);
      }
    };
  }

  /**
   * @param {string} [reason='manual']
   * @param {Record<string, unknown>} [opts]
   */
  function trim(reason = 'manual', opts = {}) {
    const profile = getProfile();
    lastTrigger = { kind: 'trim', reason, at: Date.now() };
    for (const hooks of modules.values()) {
      try {
        hooks.trim?.(reason, opts, profile);
      } catch {
        // Keep trimming remaining subsystems even if one throws.
      }
    }
    return { tier, reason, modules: modules.size };
  }

  /**
   * @param {string} [scope='all']
   * @param {Record<string, unknown>} [opts]
   */
  function purge(scope = 'all', opts = {}) {
    const profile = getProfile();
    lastTrigger = { kind: 'purge', scope, at: Date.now() };
    for (const hooks of modules.values()) {
      try {
        hooks.purge?.(scope, opts, profile);
      } catch {
        // Keep purging remaining subsystems even if one throws.
      }
    }
    return { tier, scope, modules: modules.size };
  }

  function snapshot() {
    /** @type {Record<string, unknown>} */
    const moduleStats = {};
    for (const [name, hooks] of modules.entries()) {
      if (typeof hooks.stats !== 'function') continue;
      try {
        moduleStats[name] = hooks.stats();
      } catch (err) {
        moduleStats[name] = { error: err instanceof Error ? err.message : String(err) };
      }
    }
    return {
      tier,
      profile: getProfile(),
      lastTrigger,
      registered: [...modules.keys()],
      modules: moduleStats,
    };
  }

  /**
   * Attaches debounced background trim (`visibilitychange`) and exit purge (`pagehide`).
   * @param {{ doc?: Document | null, win?: Window | null, hiddenDelayMs?: number }} [opts]
   * @returns {() => void}
   */
  function installBrowserHooks(opts = {}) {
    if (hookCleanup) {
      hookCleanup();
      hookCleanup = null;
    }
    const doc = opts.doc !== undefined ? opts.doc : (typeof document !== 'undefined' ? document : null);
    const win = opts.win !== undefined ? opts.win : (typeof window !== 'undefined' ? window : null);
    const hiddenDelayMs = Number.isFinite(opts.hiddenDelayMs) ? Math.max(0, Number(opts.hiddenDelayMs)) : 1500;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let hiddenTimer = null;

    const clearHiddenTimer = () => {
      if (hiddenTimer === null) return;
      clearTimeout(hiddenTimer);
      hiddenTimer = null;
    };

    const onVisibilityChange = () => {
      if (!doc) return;
      if (doc.visibilityState === 'hidden') {
        clearHiddenTimer();
        hiddenTimer = setTimeout(() => {
          hiddenTimer = null;
          trim('background', { aggressive: true });
        }, hiddenDelayMs);
      } else {
        clearHiddenTimer();
      }
    };

    const onPageHide = () => {
      clearHiddenTimer();
      purge('background', { aggressive: true });
    };

    doc?.addEventListener?.('visibilitychange', onVisibilityChange);
    win?.addEventListener?.('pagehide', onPageHide);

    const cleanup = () => {
      clearHiddenTimer();
      doc?.removeEventListener?.('visibilitychange', onVisibilityChange);
      win?.removeEventListener?.('pagehide', onPageHide);
      if (hookCleanup === cleanup) {
        hookCleanup = null;
      }
    };
    hookCleanup = cleanup;
    return cleanup;
  }

  return {
    getTier,
    getProfile,
    setTier,
    subscribe,
    register,
    trim,
    purge,
    snapshot,
    installBrowserHooks,
  };
}

export const memoryBudget = createMemoryBudget('balanced');

try {
  /** @type {any} */ (globalThis).__SP_MEM__ = memoryBudget;
} catch {
  // Ignore frozen globalThis in restricted test environments.
}
