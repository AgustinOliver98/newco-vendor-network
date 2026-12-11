import {Router} from 'express';
import {z} from 'zod';
import type {DB} from '../db.js';
import {HttpError} from '../errors.js';
import {activeRuleVersion, RULE_VERSIONS} from '../extraction/ruleVersions.js';
import {requireStaff} from '../records/access.js';
import {
    approveRecord,
    createRecord,
    getRecordDetail,
    listApproved,
    listRecords,
    rerunExtraction,
    saveReview,
} from '../records/service.js';
import packets from '../../fixtures/vendor_packets.json' with {type: 'json'};
import {asyncHandler, bearerToken} from './middleware.js';

/**
 * Signed-in routes. Handlers stay thin: validate the request body, call one use case in
 * records/service.ts, return its result. Access rules live in the use cases, not here.
 */

const CreateRecordBody = z.object({
    vendorId: z.string().optional(),
    packetId: z.string().max(40).nullable().optional(),
    sourceType: z.string().max(80).optional(),
    sourceText: z.string().trim().min(20, 'Paste the full vendor packet (at least 20 characters)').max(20_000),
    mode: z.enum(['auto', 'fixture', 'model', 'manual']).default('auto'),
    ruleVersion: z.enum(['v1', 'v2']).optional(),
});

const RerunBody = z.object({
    mode: z.enum(['auto', 'fixture', 'model']).default('auto'),
    ruleVersion: z.enum(['v1', 'v2']),
});

export function signedInRoutes(db: DB) {
    const router = Router();

    // --- session -----------------------------------------------------------
    router.get('/me', (req, res) => res.json(req.user));

    router.post('/session/logout', (req, res) => {
        db.prepare('DELETE FROM sessions WHERE token = ?').run(bearerToken(req)!);
        res.status(204).end();
    });

    // --- reference data ----------------------------------------------------
    /** Synthetic sample packets so the demo needs no copy/paste; vendors only see their own. */
    router.get('/sample-packets', (req, res) => {
        const u = req.user!;
        res.json(packets.filter((p) => u.role === 'staff' || p.vendor_id === u.vendorId));
    });

    router.get('/rule-versions', (_req, res) =>
        res.json({
            active: activeRuleVersion(),
            versions: Object.values(RULE_VERSIONS).map(({id, summary, prompt}) => ({id, summary, prompt}))
        }),
    );

    // --- records -----------------------------------------------------------
    router.get('/records', (req, res) => res.json(listRecords(db, req.user!)));

    router.post(
        '/records',
        asyncHandler(async (req, res) => {
            const body = CreateRecordBody.safeParse(req.body);
            if (!body.success) throw new HttpError(400, body.error.issues[0]?.message ?? 'Invalid input', body.error.issues);
            const detail = await createRecord(db, req.user!, {
                ...body.data,
                ruleVersion: body.data.ruleVersion ?? activeRuleVersion()
            });
            res.status(201).json(detail);
        }),
    );

    router.get('/records/:id', (req, res) => res.json(getRecordDetail(db, req.user!, String(req.params.id))));
    router.put('/records/:id/review', (req, res) => res.json(saveReview(db, req.user!, String(req.params.id), req.body ?? {})));
    router.post('/records/:id/approve', (req, res) => res.json(approveRecord(db, req.user!, String(req.params.id))));
    router.post(
        '/records/:id/rerun',
        asyncHandler(async (req, res) => {
            requireStaff(req.user!);
            const body = RerunBody.safeParse(req.body);
            if (!body.success) throw new HttpError(400, 'Invalid rerun request', body.error.issues);
            res.status(201).json(await rerunExtraction(db, req.user!, String(req.params.id), body.data.mode, body.data.ruleVersion));
        }),
    );

    router.get('/approved-vendors', (req, res) => res.json(listApproved(db, req.user!)));

    return router;
}
