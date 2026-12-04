import { describe, expect, it } from "vitest";
import { normalizeHomeDesign, resolveHomeDesign } from "./home-design";

describe("home design", () => {
	it("keeps today's home when the selector flag is off, whatever the browser stored", () => {
		expect(resolveHomeDesign("b", false)).toBe("current");
		expect(resolveHomeDesign("b", true)).toBe("b");
	});

	it("falls back to today's home for a missing or unknown stored value", () => {
		expect(normalizeHomeDesign(null)).toBe("current");
		expect(normalizeHomeDesign("z")).toBe("current");
		expect(normalizeHomeDesign("c")).toBe("c");
	});
});
