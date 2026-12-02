// Export the Workflow and Durable Object classes
export { MyWorkflow } from "./workflow";
export { WorkflowStatusDO } from "./durable-object";
import {
	authorizeRequest,
	readApprovalEvent,
	rejectRequestBody,
	RequestError,
	type SecurityBindings,
	validateInstanceId,
} from "./security";

/**
 * Main Worker fetch handler
 *
 * Handles API routes and WebSocket upgrade requests for workflow management:
 * - POST /api/workflow/start - Create new workflow instance
 * - GET /api/workflow/status/:id - Get workflow status
 * - POST /api/workflow/event/:id - Send events to workflow
 * - GET /ws - WebSocket connection for real-time updates
 */
export default {
	async fetch(request: Request, env: Env): Promise<Response> {
		const url = new URL(request.url);
		const securityEnv = env as Env & SecurityBindings;

		// API: Start a new workflow instance
		if (url.pathname === "/api/workflow/start" && request.method === "POST") {
			const authorizationError = await authorizeRequest(request, securityEnv);
			if (authorizationError) return authorizationError;
			try {
				rejectRequestBody(request);
				const instance = await env.MY_WORKFLOW.create({
					params: {
						timestamp: Date.now(),
					},
				});

				return Response.json({
					instanceId: instance.id,
					message: "Workflow started successfully",
				});
			} catch (error) {
				if (error instanceof RequestError) {
					return Response.json({ error: error.message }, { status: error.status });
				}
				return Response.json(
					{ error: "Failed to start workflow" },
					{ status: 500 },
				);
			}
		}

		// API: Get workflow status
		const statusMatch = url.pathname.match(
			/^\/api\/workflow\/status\/([^/]+)$/,
		);
		if (statusMatch && request.method === "GET") {
			const authorizationError = await authorizeRequest(request, securityEnv);
			if (authorizationError) return authorizationError;

			try {
				const instanceId = validateInstanceId(statusMatch[1]);
				const instance = await env.MY_WORKFLOW.get(instanceId);
				const status = await instance.status();
				return Response.json(status);
			} catch (error) {
				if (error instanceof RequestError) {
					return Response.json({ error: error.message }, { status: error.status });
				}
				return Response.json(
					{ error: "Failed to get workflow status" },
					{ status: 500 },
				);
			}
		}

		// API: Send event to workflow instance
		const eventMatch = url.pathname.match(
			/^\/api\/workflow\/event\/([^/]+)$/,
		);
		if (eventMatch && request.method === "POST") {
			const authorizationError = await authorizeRequest(request, securityEnv);
			if (authorizationError) return authorizationError;

			try {
				const instanceId = validateInstanceId(eventMatch[1]);
				const body = await readApprovalEvent(request);
				const instance = await env.MY_WORKFLOW.get(instanceId);

				await instance.sendEvent({
					type: "user-approval",
					payload: body,
				});

				return Response.json({
					success: true,
					message: "Event sent successfully",
				});
			} catch (error) {
				if (error instanceof RequestError) {
					return Response.json({ error: error.message }, { status: error.status });
				}
				return Response.json(
					{ error: "Failed to send event" },
					{ status: 500 },
				);
			}
		}

		// WebSocket: Connect to workflow status updates
		if (url.pathname === "/ws") {
			const authorizationError = await authorizeRequest(
				request,
				securityEnv,
				true,
			);
			if (authorizationError) return authorizationError;
			const instanceId = url.searchParams.get("instanceId");

			const upgradeHeader = request.headers.get("Upgrade");
			if (upgradeHeader !== "websocket") {
				return new Response("Expected Upgrade: websocket", { status: 426 });
			}

			try {
				const validatedInstanceId = validateInstanceId(instanceId ?? undefined);
				const doId = env.WORKFLOW_STATUS.idFromName(validatedInstanceId);
				const stub = env.WORKFLOW_STATUS.get(doId);
				return stub.fetch(request);
			} catch (error) {
				if (error instanceof RequestError) {
					return new Response(error.message, { status: error.status });
				}
				return new Response("Failed to establish WebSocket connection", {
					status: 500,
				});
			}
		}

		if (
			url.pathname === "/api/workflow/start" ||
			statusMatch ||
			eventMatch
		) {
			return Response.json(
				{ error: "Method not allowed" },
				{
					status: 405,
					headers: {
						Allow: url.pathname === "/api/workflow/start" ? "POST" : statusMatch ? "GET" : "POST",
					},
				},
			);
		}

		return Response.json({ error: "Not Found" }, { status: 404 });
	},
} satisfies ExportedHandler<Env>;
