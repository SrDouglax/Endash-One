import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Client, type Status } from '@endash/protocol'
import type { Bridge } from '../preload/index.js'
import './style.css'

declare global {
  interface Window {
    endash: Bridge
  }
}

const labels: Record<Status, string> = {
  connecting: 'Connecting',
  connected: 'Connected',
  disconnected: 'Disconnected',
}

function App() {
  const [status, setStatus] = useState<Status>('connecting')
  useEffect(() => {
    let client: Client | undefined
    let disposed = false
    window.endash.connection().then(connection => {
      if (disposed) return
      client = new Client(connection, setStatus)
      return client.connect()
    }).catch(() => setStatus('disconnected'))
    return () => {
      disposed = true
      client?.close()
    }
  }, [])
  return (
    <>
      <h1>Endash One</h1>
      <p role="status" data-status={status}>{labels[status]}</p>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
