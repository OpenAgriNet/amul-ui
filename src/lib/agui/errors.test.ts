import { describe, expect, it } from "vitest";
import bn from "../../../translations/bn.json";
import en from "../../../translations/en.json";
import gu from "../../../translations/gu.json";
import hi from "../../../translations/hi.json";
import mr from "../../../translations/mr.json";
import pa from "../../../translations/pa.json";
import { aguiErrorText, GENERIC_CHAT_ERROR } from "./errors";

// Every language in the app's language picker (config.json).
const translations = { en, gu, hi, bn, mr, pa };
const LANGUAGES = Object.keys(translations) as Array<keyof typeof translations>;

/** "a.b.c" keys of a nested label tree, with their text. */
function flatten(tree: object, prefix = ""): Array<[string, string]> {
	return Object.entries(tree).flatMap(([key, value]) =>
		typeof value === "object" && value !== null ? flatten(value, `${prefix}${key}.`) : [[`${prefix}${key}`, String(value)] as [string, string]]
	);
}

// Codes the backend raises in OpenAgriNet/amul-oan-api#628 (app/agui/service.py).
const BACKEND_CODES = [
	"SESSION_LIMIT",
	"COMPONENT_NOT_FOUND",
	"STALE_COMPONENT",
	"UNSUPPORTED_ACTION",
	"INVALID_OPTION",
	"STALE_STATE",
	"ACCOUNTS_UNAVAILABLE",
	"MILK_UNAVAILABLE",
	"NO_FARMER_ACCOUNT",
	"STATE_UNAVAILABLE",
	"RUN_IN_PROGRESS",
	"SESSION_BUSY",
	"FARMER_SIGN_IN_REQUIRED",
	// AI booking, OpenAgriNet/amul-oan-api#637. AI_BOOKING_NOT_ALLOWED is left to
	// the backend's own localised union-policy message.
	"BOOKING_CONTEXT_UNAVAILABLE",
	"TECHNICIANS_UNAVAILABLE",
	"NO_AI_TECHNICIANS",
	"AI_BOOKING_REJECTED",
	"AI_BOOKING_NOT_SENT",
	"AI_BOOKING_UNCONFIRMED",
	"AI_BOOKING_ALREADY_REQUESTED",
	// Mandi and scheme sources, OpenAgriNet/amul-oan-api#640.
	"MANDI_LOCATION_UNSUPPORTED",
	"MANDI_UNAVAILABLE",
	"SCHEMES_UNAVAILABLE",
	"SCHEME_ACCESS_CHANGED",
	// Cattle and fodder listings, OpenAgriNet/amul-oan-api#641.
	"LISTINGS_UNAVAILABLE",
	"INVALID_LISTING",
	"INVALID_FILTERS"
];

describe("aguiErrorText", () => {
	it("has a translation for every backend code in every language we ship", () => {
		for (const lang of LANGUAGES) {
			for (const code of BACKEND_CODES) {
				expect((translations[lang].agui.errors as Record<string, string>)[code], `${lang} ${code}`).toBeTruthy();
			}
		}
	});

	it("uses the frontend translation over the backend message", () => {
		expect(aguiErrorText(translations, "gu", "STALE_COMPONENT", "This control was used or changed.")).toBe(
			gu.agui.errors.STALE_COMPONENT
		);
	});

	it("falls back to English for a language without the key", () => {
		expect(aguiErrorText(translations, "ta", "SESSION_BUSY", "backend text")).toBe(en.agui.errors.SESSION_BUSY);
	});

	it("falls back to the backend message for an unknown code", () => {
		expect(aguiErrorText(translations, "gu", "SOMETHING_NEW", "Backend says no.")).toBe("Backend says no.");
	});

	it("falls back to the generic text when there is nothing else", () => {
		expect(aguiErrorText(translations, "gu", null, null)).toBe(GENERIC_CHAT_ERROR);
	});
});

describe("AG-UI labels", () => {
	// Missing keys fall back to English silently, so a language would show
	// English cards without anyone noticing. Placeholders like [count] must stay.
	it("every language has every English label, with the same placeholders", () => {
		const english = flatten(en.agui);
		for (const lang of LANGUAGES) {
			const labels = new Map(flatten(translations[lang].agui));
			for (const [key, text] of english) {
				const translated = labels.get(key);
				expect(translated, `${lang} agui.${key}`).toBeTruthy();
				const placeholders = (value: string) => (value.match(/\[\w+\]/g) ?? []).sort();
				expect(placeholders(translated!), `${lang} agui.${key}`).toEqual(placeholders(text));
			}
		}
	});
});
