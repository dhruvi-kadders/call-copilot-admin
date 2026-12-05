/** An error that is safe to show to the caller. */
export class AppError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string
  ) {
    super(message)
  }
}

const DB_ERRORS: Record<string, [number, string]> = {
  not_allowed: [403, 'You do not have permission to do that.'],
  candidate_not_found: [404, 'Candidate not found.'],
  admin_not_found: [404, 'Admin not found.'],
  usage_not_found: [404, 'Session not found.'],
  email_taken: [409, 'A candidate with this email already exists.'],
  invalid_minutes: [400, 'Enter a valid number of hours.'],
  insufficient_minutes: [402, 'Not enough hours left.'],
  invalid_code: [401, 'This access code is invalid or has expired.'],
  device_mismatch: [403, 'This account is already linked to another computer. Ask your admin to reset the device.'],
  invalid_refresh: [401, 'Your sign-in has expired. Enter a new access code.'],
  session_running: [409, 'Another session is already running.'],
  cannot_change_self: [400, 'You cannot change your own role.'],
  last_super_admin: [400, 'There must always be at least one super admin.'],
  invalid_role: [400, 'Invalid role.'],
  invalid_key: [400, 'That key looks too short.'],
  invalid_permission: [400, 'Unknown permission.']
}

/** Turns a Postgres/PostgREST error raised by our SQL functions into an AppError. */
export function fromDbError(err: { message?: string } | null | undefined): AppError {
  const msg = err?.message ?? ''
  const key = Object.keys(DB_ERRORS).find((k) => msg === k || msg.includes(k))
  if (key) {
    const [status, text] = DB_ERRORS[key]!
    return new AppError(key, status, text)
  }
  return new AppError('internal', 500, 'Something went wrong. Please try again.')
}
