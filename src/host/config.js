/**
 * Validated configuration for DSH Conversation Kit.
 *
 * The plugin has no runtime dependencies. Cordis validates a plugin's
 * `Config` through the standard-schema interface, so this module implements
 * that tiny interface by hand and keeps all bounds explicit.
 */

export const DEFAULT_TRASH_RETENTION_DAYS = 0

/**
 * @typedef {{ trashRetentionDays: number }} ResolvedConfig
 */

/**
 * Validate one raw plugin config value.
 * @param {unknown} raw
 * @returns {ResolvedConfig}
 */
export function resolveConfig(raw) {
  if (raw === undefined || raw === null) return { trashRetentionDays: DEFAULT_TRASH_RETENTION_DAYS }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('conversation-kit: config must be an object')
  }
  const value = /** @type {{ trashRetentionDays?: unknown }} */ (raw)
  const days = value.trashRetentionDays
  if (days === undefined) return { trashRetentionDays: DEFAULT_TRASH_RETENTION_DAYS }
  if (typeof days !== 'number' || !Number.isSafeInteger(days) || days < 0 || days > 3650) {
    throw new TypeError('conversation-kit: config.trashRetentionDays must be an integer in [0, 3650] (0 disables automatic cleanup)')
  }
  return { trashRetentionDays: days }
}

/** Standard-schema shape Cordis reads from a plugin's `Config` export. */
export const Config = {
  '~standard': {
    version: 1,
    vendor: 'dsh-conversation-kit',
    validate: (value) => ({ value: resolveConfig(value) }),
  },
}
