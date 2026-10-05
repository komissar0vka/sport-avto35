import 'dotenv/config'
import express from 'express'
import cookieParser from 'cookie-parser'
import { authRouter } from './auth.js'
import { adminAuthRouter } from './adminAuth.js'
import { requireAdmin } from './adminAuth.js'
import { catalogRouter } from './catalog.js'
import { accountRouter } from './account.js'
import { adminRouter } from './admin.js'
import { employeesRouter } from './employees.js'
import { schedulesRouter } from './schedules.js'
import { vehicleCatalogRouter } from './vehicleCatalog.js'
import { onecOrdersRouter } from './onecOrdersApi.js'
import { paymentsWebhookRouter } from './paymentsWebhook.js'
import { managerRouter } from './manager.js'
import { stoDeskRouter } from './stoDesk.js'
import { usersRouter } from './users.js'

const app = express()
app.set('trust proxy', 1)
app.use(express.json())
app.use(cookieParser())

app.use('/api/auth', authRouter)
app.use('/api/admin', adminAuthRouter)
app.use('/api/admin', requireAdmin, adminRouter)
app.use('/api/admin/employees', employeesRouter)
app.use('/api/admin/schedules', schedulesRouter)
app.use('/api/admin/sto', requireAdmin, stoDeskRouter)
app.use('/api/admin/users', usersRouter)
app.use('/api/manager', managerRouter)
app.use('/api/vehicle-catalog', vehicleCatalogRouter)
app.use('/api', catalogRouter)
app.use('/api/account', accountRouter)
app.use('/api/1c', onecOrdersRouter)
app.use('/api/payments', paymentsWebhookRouter)

app.get('/api/health', (req, res) => res.json({ ok: true }))

const port = Number(process.env.PORT || 4000)
app.listen(port, '127.0.0.1', () => {
  console.log(`sport-avto35 backend listening on 127.0.0.1:${port}`)
})
