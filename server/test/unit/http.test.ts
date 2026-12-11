import express from 'express';
import request from 'supertest';
import {describe, expect, it, vi} from 'vitest';
import {HttpError} from '../../src/errors.js';
import {asyncHandler, errorHandler} from '../../src/http/middleware.js';

function appThatThrows(err: unknown) {
    const app = express();
    app.get('/sync', () => {
        throw err;
    });
    app.get('/async', asyncHandler(async () => {
        throw err;
    }));
    app.use(errorHandler);
    return app;
}

describe('http: errors become JSON responses', () => {
    it('maps an HttpError to its status, message and details', async () => {
        const app = appThatThrows(new HttpError(422, 'Approval blocked by policy', {blockers: ['x']}));

        for (const path of ['/sync', '/async']) {
            const res = await request(app).get(path).expect(422);
            expect(res.body).toEqual({error: 'Approval blocked by policy', details: {blockers: ['x']}});
        }
    });

    it('hides unexpected errors behind a generic 500', async () => {
        const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        const app = appThatThrows(new Error('database exploded'));

        const res = await request(app).get('/async').expect(500);

        expect(res.body).toEqual({error: 'Unexpected server error'});
        quiet.mockRestore();
    });
});
