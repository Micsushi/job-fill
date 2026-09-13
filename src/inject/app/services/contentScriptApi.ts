import { ResponseBody } from '@src/shared/utils/types'
import { storeRequest } from '@src/shared/utils/storage/storeClient'

// Runs only in Chrome's isolated world. No DOM request/response bus.
export const contentScriptAPI = {
  async send<T = any>(method: string, data?: any): Promise<ResponseBody<T>> {
    return { ok: true, data: await storeRequest<T>(method, data) }
  },
}
