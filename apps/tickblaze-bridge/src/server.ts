import express from 'express'
import { Router } from 'express'
import { healthRoutes }      from './routes/health.js'
import { submitOrderRoutes } from './routes/submitOrder.js'
import { cancelOrderRoutes } from './routes/cancelOrder.js'
import { positionRoutes }    from './routes/positions.js'
import { orderRoutes }       from './routes/orders.js'
import { fillRoutes }        from './routes/fills.js'
import { flattenRoutes }     from './routes/flatten.js'

const PORT = parseInt(process.env['PORT'] ?? '7890', 10)

const app    = express()
const router = Router()

app.use(express.json())

// Auth middleware — enforce BRIDGE_API_KEY if set
const API_KEY = process.env['BRIDGE_API_KEY']
app.use((req, res, next) => {
  if (!API_KEY) return next() // no key configured = open (local-only use)
  const auth = req.headers['authorization']
  if (auth !== `Bearer ${API_KEY}`) {
    return res.status(401).json({ error: 'Unauthorized' })
  }
  return next()
})

healthRoutes(router)
submitOrderRoutes(router)
cancelOrderRoutes(router)
positionRoutes(router)
orderRoutes(router)
fillRoutes(router)
flattenRoutes(router)

app.use(router)

app.listen(PORT, '127.0.0.1', () => {
  const liveEnabled = process.env['LIVE_ENABLED'] === 'true'
  console.log(`[tickblaze-bridge] Listening on http://127.0.0.1:${PORT}`)
  console.log(`[tickblaze-bridge] Environment: ${liveEnabled ? 'LIVE' : 'SIM'}`)
  if (liveEnabled) {
    console.warn('[tickblaze-bridge] ⚠️  LIVE trading is enabled — use with caution')
  }
})
