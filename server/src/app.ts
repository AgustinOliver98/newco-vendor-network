import express from 'express';
import type {DB} from './db.js';
import {errorHandler, requireSession} from './http/middleware.js';
import {publicRoutes} from './http/publicRoutes.js';
import {signedInRoutes} from './http/routes.js';

/**
 * Composition root. Order matters: public routes first, then the session check,
 * then everything that needs a signed-in user, then the error handler.
 */
export function createApp(db: DB) {
    const app = express();
    app.use(express.json({limit: '200kb'}));

    app.use('/api', publicRoutes(db));
    app.use('/api', requireSession(db));
    app.use('/api', signedInRoutes(db));

    app.use(errorHandler);
    return app;
}
