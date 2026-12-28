import { checkPaper, type CheckInput, type CheckMessage } from './check'

const send = (message: CheckMessage) => self.postMessage(message)
self.onmessage = ({ data }: MessageEvent<CheckInput>) => {
  try {
    send({ report: checkPaper(data, (progress) => send({ progress })) })
  } catch (error) {
    send({ error: error instanceof Error ? error.message : 'The similarity check could not finish.' })
  }
}
