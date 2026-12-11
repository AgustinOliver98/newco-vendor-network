import type {VendorDraft} from '../../domain/types.js';
import type {ProviderConfig, TraceStep} from './agent.js';
import {postJson} from './postJson.js';
import {handleTool, MAX_TURNS, TOOLS} from './tools.js';

/** The agent loop over the Anthropic Messages API (tool_choice "any" forces a tool call every turn). */
export async function anthropicLoop(cfg: ProviderConfig, system: string, user: string, trace: TraceStep[]): Promise<VendorDraft> {
    const tools = TOOLS.map((t) => ({name: t.name, description: t.description, input_schema: t.schema}));
    const messages: any[] = [{role: 'user', content: user}];
    for (let turn = 0; turn < MAX_TURNS; turn++) {
        const res = await postJson(
            `${cfg.baseUrl}/v1/messages`,
            {'x-api-key': cfg.apiKey!, 'anthropic-version': '2023-06-01'},
            {model: cfg.model, max_tokens: 4096, system, tools, tool_choice: {type: 'any'}, messages},
        );
        messages.push({role: 'assistant', content: res.content});
        const results: any[] = [];
        for (const block of res.content ?? []) {
            if (block.type !== 'tool_use') continue;
            const {result, draft} = handleTool(block.name, block.input, trace);
            if (draft) return draft;
            results.push({type: 'tool_result', tool_use_id: block.id, content: JSON.stringify(result)});
        }
        if (results.length === 0) throw new Error('Model returned no tool call.');
        messages.push({role: 'user', content: results});
    }
    throw new Error(`Model did not submit a draft within ${MAX_TURNS} turns.`);
}
