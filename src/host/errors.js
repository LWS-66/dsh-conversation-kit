/**
 * Stable, user-presentable failures for the Host HTTP API.
 *
 * `code` is the machine key a localized client maps to copy; `message` is the
 * canonical English explanation (also useful in logs and non-localized hosts).
 */
export class KitError extends Error {
  /**
   * @param {string} code
   * @param {string} message
   * @param {number} [status]
   * @param {Record<string, unknown>} [details]
   */
  constructor(code, message, status = 400, details) {
    super(message)
    this.name = 'KitError'
    this.code = code
    this.status = status
    this.details = details
  }
}

/** HTTP status for a stable error code. */
export function statusForCode(code) {
  switch (code) {
    case 'INVALID_REQUEST':
    case 'INVALID_SESSION_ID':
    case 'MESSAGE_NOT_FOUND':
    case 'MESSAGE_NOT_EDITABLE':
    case 'UNSUPPORTED_CONTENT':
    case 'INVALID_ENTRY':
      return 400
    case 'SESSION_NOT_FOUND':
    case 'ENTRY_NOT_FOUND':
      return 404
    case 'SESSION_BUSY':
    case 'SESSION_IN_USE':
    case 'GOAL_ACTIVE':
    case 'EDIT_IN_PROGRESS':
    case 'RESTORE_CONFLICT':
    case 'TRASH_CONFLICT':
      return 409
    case 'FORBIDDEN':
      return 403
    default:
      return 500
  }
}
