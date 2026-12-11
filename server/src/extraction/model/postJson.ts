/** POSTs JSON to a model API with the configured timeout; non-2xx responses throw with the API's message. */
export async function postJson(url: string, headers: Record<string, string>, body: unknown) {
    const res = await fetch(url, {
        method: 'POST',
        headers: {'content-type': 'application/json', ...headers},
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Number(process.env.MODEL_TIMEOUT_MS || 90_000)),
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok) throw new Error(`Model API ${res.status}: ${json?.error?.message ?? res.statusText}`);
    return json;
}
