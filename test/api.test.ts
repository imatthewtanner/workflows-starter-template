import { beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../worker/index";

const create = vi.fn(async () => ({ id: "instance-1" }));
const status = vi.fn(async () => ({ status: "running" }));
const sendEvent = vi.fn(async () => undefined);
const fetchDurableObject = vi.fn(async () => new Response("websocket"));

const makeEnv = (overrides: Record<string, unknown> = {}) =>
	({
		API_TOKEN: "test-token",
		MY_WORKFLOW: {
			create,
			get: vi.fn(() => ({ status, sendEvent })),
		},
		WORKFLOW_STATUS: {
			idFromName: vi.fn(() => "id"),
			get: vi.fn(() => ({ fetch: fetchDurableObject })),
		},
		...overrides,
	}) as unknown as Env;

const authorizedHeaders = { authorization: "Bearer test-token" };

describe("workflow API", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("fails closed without a configured token", async () => {
		const response = await worker.fetch!(
			new Request("https://example.com/api/workflow/start", {
				method: "POST",
			}),
			makeEnv({ API_TOKEN: undefined }),
		);
		expect(response.status).toBe(503);
		expect(create).not.toHaveBeenCalled();
	});

	it("rejects missing and invalid bearer tokens", async () => {
		for (const headers of [
			{},
			{ authorization: "Bearer wrong-token" },
		] as HeadersInit[]) {
			const response = await worker.fetch!(
				new Request("https://example.com/api/workflow/start", {
					method: "POST",
					headers,
				}),
				makeEnv(),
			);
			expect(response.status).toBe(401);
		}
		expect(create).not.toHaveBeenCalled();
	});

	it("rejects request bodies on the start endpoint", async () => {
		const response = await worker.fetch!(
			new Request("https://example.com/api/workflow/start", {
				method: "POST",
				headers: authorizedHeaders,
				body: "{}",
			}),
			makeEnv(),
		);
		expect(response.status).toBe(413);
		expect(create).not.toHaveBeenCalled();
	});

	it("validates approval event shape and size", async () => {
		const bodies = [
			JSON.stringify({ approved: "yes" }),
			JSON.stringify({ approved: true, extra: true }),
			JSON.stringify({ approved: true, comment: "x".repeat(2_001) }),
		];
		for (const body of bodies) {
			const response = await worker.fetch!(
				new Request("https://example.com/api/workflow/event/instance-1", {
					method: "POST",
					headers: {
						...authorizedHeaders,
						"content-type": "application/json",
					},
					body,
				}),
				makeEnv(),
			);
			expect(response.status).toBeGreaterThanOrEqual(400);
		}
		expect(sendEvent).not.toHaveBeenCalled();
	});

	it("rejects unsafe instance IDs", async () => {
		const response = await worker.fetch!(
			new Request("https://example.com/api/workflow/status/bad.id", {
				headers: authorizedHeaders,
			}),
			makeEnv(),
		);
		expect(response.status).toBe(400);
		expect(status).not.toHaveBeenCalled();
	});

	it("authenticates WebSockets without putting the token in the URL", async () => {
		const encodedToken = btoa("test-token")
			.replace(/\+/g, "-")
			.replace(/\//g, "_")
			.replace(/=+$/g, "");
		const response = await worker.fetch!(
			new Request(
				"https://example.com/ws?instanceId=instance-1",
				{
					headers: {
						upgrade: "websocket",
						"sec-websocket-protocol": `cf-bearer-${encodedToken}`,
					},
				},
			),
			makeEnv(),
		);

		expect(response.status).toBe(200);
		expect(fetchDurableObject).toHaveBeenCalledOnce();
	});

	it("accepts a valid authenticated event", async () => {
		const response = await worker.fetch!(
			new Request("https://example.com/api/workflow/event/instance-1", {
				method: "POST",
				headers: {
					...authorizedHeaders,
					"content-type": "application/json",
				},
				body: JSON.stringify({ approved: true, comment: "looks good" }),
			}),
			makeEnv(),
		);
		expect(response.status).toBe(200);
		expect(sendEvent).toHaveBeenCalledWith({
			type: "user-approval",
			payload: { approved: true, comment: "looks good" },
		});
	});

	it("allows an unauthenticated demo only when explicitly configured", async () => {
		const response = await worker.fetch!(
			new Request("https://example.com/api/workflow/start", {
				method: "POST",
			}),
			makeEnv({ API_TOKEN: undefined, ALLOW_DEMO_ACCESS: "true" }),
		);
		expect(response.status).toBe(200);
	});
});
