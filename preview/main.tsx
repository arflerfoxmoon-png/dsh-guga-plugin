import { createRoot } from 'react-dom/client'
import { GugaSection } from '../src/client/GugaSection.tsx'
import { BASE_URL, DIRECT_ENDPOINT, type Status } from '../src/protocol.ts'

const status: Status = {
  connected: true, baseURL: BASE_URL, directEndpoint: DIRECT_ENDPOINT, directLink: true,
  customEndpoint: { enabled: false, url: '' }, antiDegrade: true,
  announcement: 'Gemini 4 已加入国内高速直连线路。各分组倍率可在模型目录中查看。',
  wallet: {
    username: 'relay.operator', balance: 138.72, used: 41.83, requests: 1286,
    packages: [{ id: 'pass', name: 'Claude 周通行证', remaining: 32.4, total: 50, expiry: '2026-12-02' }],
    subscriptions: [],
  },
}
createRoot(document.getElementById('root')!).render(<GugaSection status={status}/>)
