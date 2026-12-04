import { decodeJwt } from "jose";
import { create } from "zustand";
import { getUiFlags } from "@/lib/ui-flags";

// Testers sign in to the Keycloak realm the backend names in its UI flags (amul-oan-api
// app/auth/tester_auth.py), with the authorization code flow and PKCE. It happens in a small
// window, so the chat and the drafts on this page stay as they are: the window lands on
// /test-cases-signed-in.html, which hands the answer back over a BroadcastChannel. The tokens
// are kept in this tab's sessionStorage, so a reload stays signed in, and the access token is
// renewed with the refresh token when it runs out.

export type Tester = { id: string; name: string };
type Tokens = { access: string; refresh: string; expiresAt: number };

const STORAGE_KEY = "test-case-sign-in";
const CHANNEL = "test-case-sign-in";
const CALLBACK_PATH = "/test-cases-signed-in.html";

function stored(): Tokens | null {
	try {
		const raw = sessionStorage.getItem(STORAGE_KEY);
		return raw ? (JSON.parse(raw) as Tokens) : null;
	} catch {
		return null;
	}
}

// The server files cases under the username, which is unique in the realm; the screen shows
// the first name.
function testerFrom(tokens: Tokens | null): Tester | null {
	if (!tokens) return null;
	try {
		const claims = decodeJwt(tokens.access);
		const username = String(claims.preferred_username || "").trim();
		const name = String(claims.given_name || username).trim();
		return username ? { id: username.toLowerCase(), name } : null;
	} catch {
		return null;
	}
}

let tokens = stored();

export const useTester = create<{ tester: Tester | null }>(() => ({ tester: testerFrom(tokens) }));

function keep(next: Tokens | null) {
	tokens = next;
	try {
		if (next) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
		else sessionStorage.removeItem(STORAGE_KEY);
	} catch {
		// Kept in memory only, so a reload asks to sign in again.
	}
	useTester.setState({ tester: testerFrom(next) });
}

function realm() {
	const login = getUiFlags().testCaseLogin;
	if (!login) throw new Error("Sign-in is not set up on this server.");
	return {
		endpoint: (path: string) => `${login.issuer}/protocol/openid-connect/${path}`,
		clientId: login.clientId
	};
}

const base64url = (bytes: Uint8Array) =>
	btoa(String.fromCharCode(...bytes))
		.replace(/\+/g, "-")
		.replace(/\//g, "_")
		.replace(/=+$/, "");

// from: the sign-in this asks for. If it ended or changed while the answer was on its way (a
// sign-out during a renewal), the answer is dropped.
async function requestTokens(form: Record<string, string>, from: Tokens | null): Promise<void> {
	const { endpoint, clientId } = realm();
	const response = await fetch(endpoint("token"), {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({ ...form, client_id: clientId })
	});
	const body = (await response.json().catch(() => ({}))) as {
		access_token?: string;
		refresh_token?: string;
		expires_in?: number;
	};
	if (!response.ok || !body.access_token || !body.refresh_token) {
		throw new Error("Sign-in did not finish. Try again.");
	}
	if (tokens !== from) return;
	keep({
		access: body.access_token,
		refresh: body.refresh_token,
		expiresAt: Date.now() + (body.expires_in ?? 60) * 1000
	});
}

// What the sign-in window came back with, once it carries this sign-in's state.
function answer(popup: Window, state: string): Promise<URLSearchParams> {
	return new Promise((resolve, reject) => {
		const channel = new BroadcastChannel(CHANNEL);
		const done = () => {
			channel.close();
			clearInterval(watch);
			popup.close();
		};
		channel.onmessage = (event) => {
			const params = new URLSearchParams(String(event.data));
			if (params.get("state") !== state) return;
			done();
			resolve(params);
		};
		const watch = setInterval(() => {
			if (!popup.closed) return;
			done();
			reject(new Error("The sign-in window was closed before signing in."));
		}, 500);
	});
}

export async function signIn(): Promise<void> {
	const { endpoint, clientId } = realm();
	// Opened while the click still allows a new window, then pointed at Keycloak.
	const popup = window.open("", CHANNEL, "width=480,height=680");
	if (!popup) throw new Error("Allow pop-ups for this site, then sign in again.");
	try {
		const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
		const state = base64url(crypto.getRandomValues(new Uint8Array(16)));
		const challenge = base64url(
			new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)))
		);
		const redirectUri = `${window.location.origin}${CALLBACK_PATH}`;
		popup.location.href = `${endpoint("auth")}?${new URLSearchParams({
			client_id: clientId,
			redirect_uri: redirectUri,
			response_type: "code",
			scope: "openid",
			state,
			code_challenge: challenge,
			code_challenge_method: "S256"
		})}`;
		const params = await answer(popup, state);
		const code = params.get("code");
		if (!code) {
			throw new Error(params.get("error_description") || "Sign-in did not finish. Try again.");
		}
		await requestTokens(
			{
				grant_type: "authorization_code",
				code,
				redirect_uri: redirectUri,
				code_verifier: verifier
			},
			tokens
		);
	} catch (error) {
		popup.close();
		throw error;
	}
}

let renewing: Promise<void> | null = null;

// The access token for the test-case API, renewed when it is about to run out. Null when
// signed out, or when the sign-in ended: the screen then asks to sign in again.
export async function testerToken(): Promise<string | null> {
	if (!tokens) return null;
	if (tokens.expiresAt - Date.now() > 30_000) return tokens.access;
	const from = tokens;
	renewing ??= requestTokens({ grant_type: "refresh_token", refresh_token: from.refresh }, from)
		.catch(() => {
			if (tokens === from) keep(null);
		})
		.finally(() => {
			renewing = null;
		});
	await renewing;
	return tokens?.access ?? null;
}

export function signOut(): void {
	const ended = tokens;
	keep(null);
	if (!ended) return;
	// Ends the Keycloak session too, so the next sign-in can be someone else. Nothing waits on it.
	const { endpoint, clientId } = realm();
	void fetch(endpoint("logout"), {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded" },
		body: new URLSearchParams({ client_id: clientId, refresh_token: ended.refresh })
	}).catch(() => {});
}
