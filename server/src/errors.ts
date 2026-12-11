/**
 * An expected, user-facing failure with an HTTP status. Thrown from anywhere in the app;
 * http/middleware.ts turns it into a JSON response. Anything else becomes a generic 500.
 */
export class HttpError extends Error {
    constructor(public status: number, message: string, public details?: unknown) {
        super(message);
    }
}
