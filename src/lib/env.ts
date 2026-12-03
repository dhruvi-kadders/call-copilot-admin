import 'server-only'
import { z } from 'zod'

const schema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  APP_JWT_SECRET: z.string().min(32, 'APP_JWT_SECRET must be at least 32 characters'),
  APP_URL: z.string().url().default('http://localhost:3000'),
  CRON_SECRET: z.string().min(16).optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().optional(),
  // SMTP (used instead of the Resend API when SMTP_HOST is set)
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  /** "true" for port 465 (implicit TLS). Defaults to true on 465, false otherwise (STARTTLS). */
  SMTP_SECURE: z.enum(['true', 'false']).optional()
})

export type ServerEnv = z.infer<typeof schema>

let cached: ServerEnv | undefined

/** Validated server configuration. Throws a readable error on the first bad value. */
export function serverEnv(): ServerEnv {
  if (cached) return cached
  const parsed = schema.safeParse({
    ...process.env,
    RESEND_API_KEY: process.env.RESEND_API_KEY || undefined,
    EMAIL_FROM: process.env.EMAIL_FROM || undefined,
    SMTP_HOST: process.env.SMTP_HOST || undefined,
    SMTP_PORT: process.env.SMTP_PORT || undefined,
    SMTP_USER: process.env.SMTP_USER || undefined,
    SMTP_PASS: process.env.SMTP_PASS || undefined,
    SMTP_SECURE: process.env.SMTP_SECURE || undefined,
    CRON_SECRET: process.env.CRON_SECRET || undefined,
    APP_URL: process.env.APP_URL || undefined
  })
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
    throw new Error(`Invalid server configuration (${fields})`)
  }
  cached = parsed.data
  return cached
}
