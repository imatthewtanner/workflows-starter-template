const STORAGE_KEY = "workflow-api-token";

export async function apiFetch(
	input: RequestInfo | URL,
	init?: RequestInit,
): Promise<Response> {
	const response = await fetch(input, addAuthorization(init));
	if (response.status !== 401) return response;

	const token = window.prompt("Enter your workflow API access token:");
	if (!token) return response;
	localStorage.setItem(STORAGE_KEY, token);
	return fetch(input, addAuthorization(init));
}

export function webSocketProtocols(): string[] {
	const token = localStorage.getItem(STORAGE_KEY);
	if (!token) return [];

	const bytes = new TextEncoder().encode(token);
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	const encoded = btoa(binary)
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/g, "");
	return [`cf-bearer-${encoded}`];
}

function addAuthorization(init: RequestInit | undefined): RequestInit {
	const token = localStorage.getItem(STORAGE_KEY);
	const headers = new Headers(init?.headers);
	if (token) headers.set("Authorization", `Bearer ${token}`);
	return { ...init, headers };
}
