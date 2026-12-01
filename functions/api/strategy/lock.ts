import type { Env } from '../../../server/gate.ts'
import { lockStrategy, strategyStatus } from '../../../server/strategyLock.ts'

export const onRequestGet = async (context: { request: Request; env: Env }): Promise<Response> => {
  return strategyStatus(context.env, context.request)
}

export const onRequestPost = async (context: { request: Request; env: Env }): Promise<Response> => {
  return lockStrategy(context.env, context.request)
}
