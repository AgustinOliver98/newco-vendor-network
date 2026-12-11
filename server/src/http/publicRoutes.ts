import {randomBytes} from 'node:crypto';
import {Router} from 'express';
import {z} from 'zod';
import {DEMO_USERS, type DB} from '../db.js';
import {policy} from '../domain/policy.js';
import {modelConfig} from '../extraction/model/agent.js';
import {activeRuleVersion} from '../extraction/ruleVersions.js';

/** Routes that work without a session: health, the demo user picker, and signing in. */
export function publicRoutes(db: DB) {
    const router = Router();

    router.get('/health', (_req, res) => {
        const cfg = modelConfig();
        res.json({
            ok: true,
            modelProvider: cfg.provider,
            model: cfg.model ?? null,
            ruleVersion: activeRuleVersion(),
            policyDate: policy.asOfDate
        });
    });

    /** Demo sessions only: pick a seeded user. No signup or password reset by design. */
    router.get('/demo-users', (_req, res) => res.json(DEMO_USERS));

    router.post('/session', (req, res) => {
        const userId = z.object({userId: z.string()}).safeParse(req.body);
        const user = userId.success ? db.prepare('SELECT id FROM users WHERE id = ?').get(userId.data.userId) : undefined;
        if (!user) return res.status(400).json({error: 'Unknown demo user'});
        const token = randomBytes(24).toString('hex');
        db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(token, userId.data!.userId, new Date().toISOString());
        res.json({token});
    });

    return router;
}
