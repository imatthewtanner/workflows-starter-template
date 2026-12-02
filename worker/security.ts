export const MAX_EVENT_BYTES = 4 * 1024;
const MAX_TOKEN_CHARS = 4_096;
const MAX_COMMENT_CHARS = 2_000;
const WEBSOCKET_TOKEN_PREFIX = "cf-bearer-";

export interface SecurityBindings {
	API_TOKEN?: string;
	ALLOW_DEMO_ACCESS?: string;
}

export class RequestError extends Error {
	readonly status: number;

	constructor(message: string, status: number) {
		super(message);
		this.status = status;
	}
}

export async function authorizeRequest(
	request: Request,
	env: SecurityBindings,
	isWebSocket = false,
): Promise<Response | null> {
	if (!env.API_TOKEN) {
		return env.ALLOW_DEMO_ACCESS === "true"
			? null
			: Response.json(
					{ error: "Workflow API is not configured" },
					{ status: 503 },
				);
	}

	const suppliedToken = isWebSocket
		? webSocketToken(request)
		: bearerToken(request);
	if (
		!suppliedToken ||
		suppliedToken.length > MAX_TOKEN_CHARS ||
		!(await constantTimeEqual(suppliedToken, env.API_TOKEN))
	) {
		return unauthorized();
	}
	return null;
}

export async function readApprovalEvent(
	request: Request,
): Promise<{ approved: boolean; comment?: string }> {
	const contentType = request.headers.get("content-type");
	if (!contentType || contentType.split(";", 1)[0].trim() !== "application/json") {
		throw new RequestError("Content-Type must be application/json", 415);
	}

	const text = await readBodyBounded(request, MAX_EVENT_BYTES);
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		throw new RequestError("Request body must be valid JSON", 400);
	}
	if (
		!isRecord(value) ||
		Object.keys(value).some(
			(key) => key !== "approved" && key !== "comment",
		) ||
		typeof value.approved !== "boolean" ||
		(value.comment !== undefined && typeof value.comment !== "string")
	) {
		throw new RequestError(
			"Event must contain a boolean approved field and optional string comment",
			400,
		);
	}
	if (
		typeof value.comment === "string" &&
		value.comment.length > MAX_COMMENT_CHARS
	) {
		throw new RequestError(
			`Comment must be at most ${MAX_COMMENT_CHARS} characters`,
			413,
		);
	}

	return {
		approved: value.approved,
		...(typeof value.comment === "string" ? { comment: value.comment } : {}),
	};
}

export function validateInstanceId(id: string | undefined): string {
	if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) {
		throw new RequestError("Invalid workflow instance ID", 400);
	}
	return id;
}

export function rejectRequestBody(request: Request): void {
	const declaredLength = request.headers.get("content-length");
	if (
		request.body ||
		(declaredLength !== null &&
			(!/^\d+$/.test(declaredLength) ||
				Number.parseInt(declaredLength, 10) !== 0))
	) {
		throw new RequestError("This endpoint does not accept a request body", 413);
	}
}

export function selectedWebSocketProtocol(request: Request): string | undefined {
	return request.headers
		.get("Sec-WebSocket-Protocol")
		?.split(",")
		.map((protocol) => protocol.trim())
		.find((protocol) => protocol.startsWith(WEBSOCKET_TOKEN_PREFIX));
}

async function readBodyBounded(
	request: Request,
	maxBytes: number,
): Promise<string> {
	const declaredLength = request.headers.get("content-length");
	if (
		declaredLength !== null &&
		(!/^\d+$/.test(declaredLength) ||
			Number.parseInt(declaredLength, 10) > maxBytes)
	) {
		throw new RequestError("Request body is too large", 413);
	}
	if (!request.body) {
		throw new RequestError("Request body is required", 400);
	}

	const reader = request.body.getReader();
	const chunks: Uint8Array[] = [];
	let bytes = 0;
	while (true) {
		const { done, value } = await reader.read();
		if (done) break;
		bytes += value.byteLength;
		if (bytes > maxBytes) {
			await reader.cancel();
			throw new RequestError("Request body is too large", 413);
		}
		chunks.push(value);
	}

	const joined = new Uint8Array(bytes);
	let offset = 0;
	for (const chunk of chunks) {
		joined.set(chunk, offset);
		offset += chunk.byteLength;
	}
	try {
		return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(
			joined,
		);
	} catch {
		throw new RequestError("Request body must be UTF-8 JSON", 400);
	}
}

function bearerToken(request: Request): string | null {
	const authorization = request.headers.get("Authorization");
	return authorization?.startsWith("Bearer ")
		? authorization.slice("Bearer ".length)
		: null;
}

function webSocketToken(request: Request): string | null {
	const protocol = selectedWebSocketProtocol(request);
	if (!protocol) return null;
	const encoded = protocol.slice(WEBSOCKET_TOKEN_PREFIX.length);
	try {
		const base64 = encoded.replace(/-/g, "+").replace(/_/g, "/");
		const binary = atob(base64);
		return new TextDecoder().decode(
			Uint8Array.from(binary, (character) => character.charCodeAt(0)),
		);
	} catch {
		return null;
	}
}

function unauthorized(): Response {
	return Response.json(
		{ error: "Unauthorized" },
		{
			status: 401,
			headers: {
				"WWW-Authenticate": 'Bearer realm="workflow"',
				"Cache-Control": "no-store",
			},
		},
	);
}

async function constantTimeEqual(a: string, b: string): Promise<boolean> {
	const encoder = new TextEncoder();
	const [left, right] = await Promise.all([
		crypto.subtle.digest("SHA-256", encoder.encode(a)),
		crypto.subtle.digest("SHA-256", encoder.encode(b)),
	]);
	const leftBytes = new Uint8Array(left);
	const rightBytes = new Uint8Array(right);
	let difference = leftBytes.length ^ rightBytes.length;
	for (let index = 0; index < leftBytes.length; index++) {
		difference |= leftBytes[index] ^ rightBytes[index];
	}
	return difference === 0;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
