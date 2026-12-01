import type { Env } from '../../../server/gate.ts'
import { unlockStrategy } from '../../../server/strategyLock.ts'

export const onRequestPost = async (context: { request: Request; env: Env }): Promise<Response> => {
  return unlockStrategy(context.env, context.request)
}
