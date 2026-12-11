import type {NextFunction, Request, RequestHandler, Response} from 'express';
import type {DB} from '../db.js';
import type {User} from '../domain/types.js';
import {HttpError} from '../errors.js';

declare global {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace Express {
        interface Request {
            user?: User;
        }
    }
}

export const bearerToken = (req: Request) => req.header('authorization')?.replace(/^Bearer\s+/i, '');

/** Lets an async route handler throw: the rejection goes to errorHandler instead of being lost. */
export const asyncHandler =
    (fn: (req: Request, res: Response) => unknown): RequestHandler =>
        (req, res, next) =>
            Promise.resolve(fn(req, res)).catch(next);

/** Resolves the demo session token to `req.user`, or answers 401. Everything mounted after it is signed-in only. */
export function requireSession(db: DB): RequestHandler {
    return (req, _res, next) => {
        const token = bearerToken(req);
        const row = token
            ? (db
                .prepare('SELECT u.id, u.name, u.role, u.vendor_id AS vendorId FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?')
                .get(token) as User | undefined)
            : undefined;
        if (!row) return next(new HttpError(401, 'Sign in with a demo session'));
        req.user = {...row};
        next();
    };
}

/** HttpError -> its status and message; anything else -> a generic 500 (details only in the server log). */
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
    if (err instanceof HttpError) return res.status(err.status).json({error: err.message, details: err.details});
    console.error(err);
    res.status(500).json({error: 'Unexpected server error'});
}
