import 'server-only'
import type { NextResponse } from 'next/server'
import { errorResponse } from '../http'
import { authenticateDesktop } from './auth'
import type { DesktopClaims } from './tokens'

type Ctx<P> = { params: Promise<P> }

/** Wraps a desktop API handler: bearer auth + uniform errors. */
export function desktopRoute<P = Record<string, never>>(
  handler: (req: Request, claims: DesktopClaims, ctx: Ctx<P>) => Promise<Response | NextResponse>
) {
  return async (req: Request, ctx: Ctx<P>): Promise<Response> => {
    try {
      const claims = await authenticateDesktop(req)
      return await handler(req, claims, ctx)
    } catch (err) {
      return errorResponse(err)
    }
  }
}
