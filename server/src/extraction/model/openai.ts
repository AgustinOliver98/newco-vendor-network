import type {VendorDraft} from '../../domain/types.js';
import type {ProviderConfig, TraceStep} from './agent.js';
import {postJson} from './postJson.js';
import {handleTool, MAX_TURNS, TOOLS} from './tools.js';

/**
 * The agent loop over any OpenAI-compatible chat/completions endpoint (OpenAI, Groq, Ollama...).
 * tool_choice "required" forces a tool call every turn where the endpoint supports it.
 */
export async function openaiLoop(cfg: ProviderConfig, system: string, user: string, trace: TraceStep[]): Promise<VendorDraft> {
    const tools = TOOLS.map((t) => ({
        type: 'function',
        function: {name: t.name, description: t.description, parameters: t.schema}
    }));
    const messages: any[] = [
        {role: 'system', content: system},
        {role: 'user', content: user},
    ];
    const headers: Record<string, string> = cfg.apiKey ? {authorization: `Bearer ${cfg.apiKey}`} : {};
    for (let turn = 0; turn < MAX_TURNS; turn++) {
        const res = await postJson(`${cfg.baseUrl}/chat/completions`, headers, {
            model: cfg.model,
            messages,
            tools,
            tool_choice: 'required',
        });
        const msg = res.choices?.[0]?.message;
        if (!msg?.tool_calls?.length) throw new Error('Model returned no tool call.');
        messages.push(msg);
        for (const call of msg.tool_calls) {
            let input: unknown = {};
            try {
                input = JSON.parse(call.function.arguments || '{}');
            } catch {
                input = {_unparseable: call.function.arguments};
            }
            const {result, draft} = handleTool(call.function.name, input, trace);
            if (draft) return draft;
            messages.push({role: 'tool', tool_call_id: call.id, content: JSON.stringify(result)});
        }
    }
    throw new Error(`Model did not submit a draft within ${MAX_TURNS} turns.`);
}
