import './config/env.js';
import {loadSettings} from './services/settings.service.js';
loadSettings();

import express from 'express';
import cors from 'cors';
import morgan from 'morgan';
import path from 'path';
import { fileURLToPath } from 'url';

console.log('[BOOT 1] app.js loaded');

const app = express();
const RELEASE = 'shiftcare-v12-care-workflow-r11';
let bootState = 'STARTING';
let settingsMounted = false;

const PORT = Number(process.env.PORT || 8788);
const HOST = process.env.HOST || (process.env.NODE_ENV==='production'?'127.0.0.1':'0.0.0.0');
if(process.env.NODE_ENV==='production' && (!process.env.DATABASE_URL || !process.env.JWT_SECRET || process.env.JWT_SECRET.length<32 || process.env.ALLOW_BCARE_MOCK!=='false')) throw new Error('Production requires DATABASE_URL, JWT_SECRET (32+ chars), ALLOW_BCARE_MOCK=false');

app.disable('x-powered-by');

app.use(
  cors({
    origin: process.env.NODE_ENV==='production' ? (process.env.APP_ORIGIN || false) : true,
    credentials: true
  })
);

app.use(
  express.json({
    limit: process.env.JSON_BODY_LIMIT || '12mb'
  })
);

app.use(
  express.urlencoded({
    extended: true,
    limit: process.env.JSON_BODY_LIMIT || '12mb'
  })
);

app.use(morgan('dev'));

console.log('[BOOT 2] middleware ready');

/* =========================================================
 * HEALTH - LUÔN HOẠT ĐỘNG
 * ========================================================= */

// Readiness reflects the actual mounted application, not just an open TCP port.
function readiness(_req, res) {
  const ready = bootState === 'UP';
  res.set('Cache-Control', 'no-store').status(ready ? 200 : 503).json({
    ok: ready,
    service: 'shiftcare-bcare-middleware',
    status: bootState,
    release: RELEASE,
    features: { careWorkflow: ready, settings: ready && settingsMounted, assistantAvatar: ready && settingsMounted, aiPersonality: ready && settingsMounted, bcareRosterSync: ready, bcareRosterBatch: ready, aiVoice: ready && settingsMounted },
    port: PORT,
    environment: process.env.NODE_ENV || 'development',
    time: new Date().toISOString()
  });
}
app.get('/api/health', readiness);
app.get('/api/health/ready', readiness);
app.use('/api', (_req, res, next) => {
  if (bootState === 'UP') return next();
  return res.status(503).json({ success: false, code: 'APP_NOT_READY', message: 'Máy chủ chưa sẵn sàng. Vui lòng thử lại.' });
});

/* =========================================================
 * SERVER START TRƯỚC
 * ========================================================= */

const server = app.listen(PORT, HOST, () => {
  console.log('');
  console.log('========================================');
  console.log(' BCARE CARE / SHIFTCARE API');
  console.log('========================================');
  console.log(` Host      : ${HOST}`);
  console.log(` Port      : ${PORT}`);
  console.log(` Health    : http://127.0.0.1:${PORT}/api/health`);
  console.log('========================================');
  console.log('');

  loadApplicationModules();
});

server.on('error', error => {
  console.error('[SERVER ERROR]', error);

  if (error?.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} đang bị chiếm.`);
  }
});

/* =========================================================
 * LOAD MODULE TỪNG CÁI
 * ========================================================= */

async function loadApplicationModules() {
  try {
    console.log('[IMPORT 1] auth.routes.js...');
    const { default: authRoutes } =
      await import('./routes/auth.routes.js');
    console.log('[IMPORT 1] auth.routes.js OK');

    app.use('/api/auth', authRoutes);


    console.log('[IMPORT 2] bcare.routes.js...');
    const { default: bcareRoutes } =
      await import('./routes/bcare.routes.js');
    console.log('[IMPORT 2] bcare.routes.js OK');

    app.use('/api/bcare', bcareRoutes);


    console.log('[IMPORT 3] users.routes.js...');
    const { default: usersRoutes } =
      await import('./routes/users.routes.js');
    console.log('[IMPORT 3] users.routes.js OK');

    app.use('/api/users', usersRoutes);


    console.log('[IMPORT 4] ai.routes.js...');
    const { default: aiRoutes } =
      await import('./routes/ai.routes.js');
    console.log('[IMPORT 4] ai.routes.js OK');

    app.use('/api/ai', aiRoutes);
    const {default: settingsRoutes}=await import('./routes/settings.routes.js');
    app.use('/api/settings', settingsRoutes);
    settingsMounted = true;
    console.log('[IMPORT SETTINGS] settings.routes.js OK');


    console.log('[IMPORT 5] medication.routes.js...');
    const { default: medicationRoutes } =
      await import('./routes/medication.routes.js');
    console.log('[IMPORT 5] medication.routes.js OK');

    if(process.env.ENABLE_LEGACY_MEDICATION==='true') app.use('/api/medication', medicationRoutes);


    console.log('[IMPORT 6] media.routes.js...');
    const { default: mediaRoutes } =
      await import('./routes/media.routes.js');
    console.log('[IMPORT 6] media.routes.js OK');

    app.use('/api/media', mediaRoutes);


    console.log('[IMPORT 7] core.routes.js...');
    const { default: coreRoutes } =
      await import('./routes/core.routes.js');
    console.log('[IMPORT 7] core.routes.js OK');

    /*
     * Database health chỉ import sau khi server đã sống.
     */
    console.log('[IMPORT 8] db.service.js...');
    const { databaseHealth } =
      await import('./services/db.service.js');
    console.log('[IMPORT 8] db.service.js OK');

    app.get('/api/health/database', async (_req, res) => {
      try {
        const database = await databaseHealth();

        return res.status(database.ok && (database.mode === 'JSON_FILE_DEMO' || database.middlewareSchemaReady) ? 200 : 503).json({
          ok: database.ok && (database.mode === 'JSON_FILE_DEMO' || database.middlewareSchemaReady),
          database,
          time: new Date().toISOString()
        });
      } catch (error) {
        console.error('[DATABASE HEALTH]', error);

        return res.status(503).json({
          ok: false,
          message:
            error?.message ||
            'Không thể kiểm tra database'
        });
      }
    });

    // CSKH, reporting, follow-ups and operations APIs must be mounted before API 404.
    console.log('[IMPORT OPERATIONS] operations.routes.js...');
    const { default: operationsRoutes } =
      await import('./routes/operations.routes.js');
    console.log('[IMPORT OPERATIONS] operations.routes.js OK');
    app.use('/api', operationsRoutes);

    const { default: shiftHistoryRoutes } =
      await import('./routes/shift-history.routes.js');
    app.use('/api/shift-history', shiftHistoryRoutes);

    // Register the authenticated catch-all router after the public DB health route.
    const {default:careProfileRoutes}=await import('./routes/care-profile.routes.js');
    app.use('/api/care-profile',careProfileRoutes);
    app.use('/api', coreRoutes);


    /*
     * Retention chạy cuối cùng.
     */
    console.log(
      '[IMPORT 9] media-retention.service.js...'
    );

    const { startMediaRetentionCleanup } =
      await import(
        './services/media-retention.service.js'
      );

    console.log(
      '[IMPORT 9] media-retention.service.js OK'
    );

    try {
      startMediaRetentionCleanup();
      console.log('[MEDIA] retention started');
    } catch (error) {
      console.error(
        '[MEDIA] retention start failed:',
        error
      );
    }


    /* =====================================================
     * API 404
     * ===================================================== */

    app.use('/api', (req, res) => {
      return res.status(404).json({
        success: false,
        message:
          `Không tìm thấy API: ` +
          `${req.method} ${req.originalUrl}`
      });
    });


    /* =====================================================
     * GLOBAL EXPRESS ERROR -> LUÔN TRẢ JSON CHO /api
     * ===================================================== */

    app.use((error, req, res, _next) => {
      console.error('[API ERROR]', {
        method: req.method,
        url: req.originalUrl,
        message: error?.message,
        stack: error?.stack
      });

      if (res.headersSent) {
        return;
      }

      const rawStatus = Number(
        error?.status ||
        error?.statusCode ||
        500
      );

      const status =
        rawStatus >= 400 &&
        rawStatus <= 599
          ? rawStatus
          : 500;

      return res.status(status).json({
        success: false,
        message:
          error?.message ||
          'Lỗi máy chủ',
        code:
          error?.code ||
          'INTERNAL_SERVER_ERROR',
        detail:
          process.env.NODE_ENV === 'development'
            ? String(error?.stack || '')
            : undefined
      });
    });


    /* =====================================================
     * PRODUCTION FRONTEND
     * ===================================================== */

    if (process.env.NODE_ENV === 'production') {
      const __dirname = path.dirname(
        fileURLToPath(import.meta.url)
      );

      const dist = path.resolve(
        __dirname,
        '../../client/dist'
      );

      console.log(
        `[STATIC] serving frontend: ${dist}`
      );

      app.use(
        express.static(dist, {
          maxAge: '1h',
          setHeaders(res, file) {
            if (['index.html','sw.js'].includes(path.basename(file))) res.set('Cache-Control', 'no-cache');
          }
        })
      );

      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/')) {
          return next();
        }

        res.set('Cache-Control', 'no-cache');
        return res.sendFile(
          path.join(dist, 'index.html')
        );
      });
    }


    console.log('');
    console.log('========================================');
    const {startRosterScheduler}=await import('./services/roster-job.service.js');
    bootState = 'UP';
    startRosterScheduler();
    console.log(' ALL APPLICATION MODULES READY', RELEASE);
    console.log('========================================');
    console.log('');

  } catch (error) {
    bootState = 'FAILED';
    console.error('');
    console.error('========================================');
    console.error(' MODULE LOAD FAILED');
    console.error('========================================');
    console.error(error);
    console.error('========================================');
    console.error('');

    /*
     * Không kill server.
     * /api/health vẫn dùng được để debug.
     */
  }
}

/* =========================================================
 * GLOBAL ERROR
 * ========================================================= */

process.on('uncaughtException', error => {
  console.error('[UNCAUGHT EXCEPTION]');
  console.error(error);
});

process.on('unhandledRejection', reason => {
  console.error('[UNHANDLED REJECTION]');
  console.error(reason);
});

/* =========================================================
 * SHUTDOWN
 * ========================================================= */

function shutdown(signal) {
  console.log(`\n[${signal}] shutting down...`);

  server.close(() => {
    console.log('[SERVER] closed');
    process.exit(0);
  });

  setTimeout(() => {
    process.exit(1);
  }, 5000).unref();
}

process.on(
  'SIGINT',
  () => shutdown('SIGINT')
);

process.on(
  'SIGTERM',
  () => shutdown('SIGTERM')
);

export default app;
