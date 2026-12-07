import { z } from 'zod'

export const deviceIdSchema = z.string().trim().min(8).max(128).regex(/^[A-Za-z0-9._:-]+$/, 'invalid device id')

export const redeemSchema = z.object({ code: z.string().trim().min(12).max(20), deviceId: deviceIdSchema })
export const refreshSchema = z.object({ refreshToken: z.string().min(20).max(200), deviceId: deviceIdSchema })

/** The desktop record a session belongs to (live session id or mock interview id). */
export const clientRefSchema = z.string().min(1).max(100).regex(/^[A-Za-z0-9._:-]+$/, 'invalid ref')
export const startSchema = z.object({ kind: z.enum(['live', 'mock']), title: z.string().max(200).default(''), ref: clientRefSchema.optional() })
export const usageIdSchema = z.object({ usageId: z.string().uuid() })
export const endSchema = usageIdSchema.extend({
  ref: clientRefSchema.optional(),
  answerCount: z.number().int().min(0).max(100_000).optional(),
  mockScore: z.number().int().min(0).max(100).optional(),
  mockReport: z.record(z.string(), z.unknown()).optional()
})

export const messageSchema = z.object({
  seq: z.number().int().min(0).max(10_000_000),
  type: z.enum(['transcript', 'answer']),
  speaker: z.enum(['them', 'you']).optional(),
  question: z.string().max(4000).optional(),
  text: z.string().min(1).max(20_000),
  at: z.string().datetime()
})
export const messagesSchema = z.object({ messages: z.array(messageSchema).min(1).max(200) })

export const speakSchema = z.object({
  text: z.string().trim().min(1).max(2000),
  voice: z.string().max(60).optional(),
  sampleRate: z.union([z.literal(16000), z.literal(24000), z.literal(48000)]).default(24000)
})

// ---------------------------------------------------------------- cross-device sync
export const SYNC_KINDS = ['session', 'doc', 'mock'] as const
export const syncIdSchema = z.string().min(1).max(100).regex(/^[A-Za-z0-9._:-]+$/, 'invalid id')
export const syncRecordSchema = z.object({
  kind: z.enum(SYNC_KINDS),
  id: syncIdSchema,
  updatedAt: z.number().int().min(0),
  deleted: z.boolean().default(false),
  data: z.record(z.string(), z.unknown()).optional()
})
export const syncPushSchema = z.object({ records: z.array(syncRecordSchema).min(1).max(100) })
export const syncFileSchema = z.object({ id: syncIdSchema, op: z.enum(['upload', 'download', 'uploaded']) })
