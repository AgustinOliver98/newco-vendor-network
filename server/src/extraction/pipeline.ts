import {emptyDraft, type ExtractionMode, type VendorDraft} from '../domain/types.js';
import {extractDeterministic} from './deterministic.js';
import {guardDraft} from './guard.js';
import {modelConfig, runModelAgent, type TraceStep} from './model/agent.js';
import type {RuleVersionId} from './ruleVersions.js';

export type RequestedMode = 'auto' | 'fixture' | 'model' | 'manual';

export interface ExtractionResult {
    mode: ExtractionMode;
    simulated: boolean;
    ruleVersion: RuleVersionId;
    provider: string | null;
    model: string | null;
    draft: VendorDraft;
    trace: TraceStep[];
    error: string | null;
}

/**
 * auto: use the configured model; fixture provider means deterministic simulated rules.
 * If the model fails for any reason we fall back to a MANUAL draft (empty, flagged), never
 * to simulated output, so staff are not shown fake data as if a model produced it.
 */
export async function runExtraction(text: string, requested: RequestedMode, version: RuleVersionId): Promise<ExtractionResult> {
    const cfg = modelConfig();
    const mode: RequestedMode = requested === 'auto' ? (cfg.provider === 'fixture' ? 'fixture' : 'model') : requested;

    if (mode === 'fixture') {
        return {
            mode: 'fixture', simulated: true, ruleVersion: version, provider: 'deterministic-rules', model: null,
            draft: guardDraft(extractDeterministic(text, version), text), trace: [], error: null,
        };
    }

    if (mode === 'model') {
        try {
            const run = await runModelAgent(text, version);
            return {
                mode: 'model', simulated: false, ruleVersion: version, provider: run.provider, model: run.model,
                draft: guardDraft(run.draft, text), trace: run.trace, error: null,
            };
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            const draft = emptyDraft();
            draft.flags.push({
                code: 'model_failed',
                severity: 'warning',
                field: 'packet',
                message: `AI draft unavailable (${message}). Enter fields manually from the source.`
            });
            return {
                mode: 'manual',
                simulated: false,
                ruleVersion: version,
                provider: cfg.provider,
                model: cfg.model ?? null,
                draft: guardDraft(draft, text),
                trace: [{at: new Date().toISOString(), type: 'error', data: message}],
                error: message,
            };
        }
    }

    return {
        mode: 'manual', simulated: false, ruleVersion: version, provider: null, model: null,
        draft: guardDraft(emptyDraft(), text), trace: [], error: null,
    };
}
