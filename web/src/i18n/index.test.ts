import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("web locale selection", () => {
	beforeEach(() => {
		vi.resetModules();
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllGlobals();
	});

	it("applies the stored locale only once across route mounts", async () => {
		const getItem = vi.fn().mockReturnValueOnce("ja").mockReturnValue("fr");
		vi.stubGlobal("window", {
			localStorage: { getItem },
			navigator: { language: "en-US" },
		});
		const document = { documentElement: { lang: "en" } };
		vi.stubGlobal("document", document);
		const { applyStoredWebLocale, i18n } = await import("./index");
		await i18n.changeLanguage("en");
		const changeLanguage = vi.spyOn(i18n, "changeLanguage");

		applyStoredWebLocale();
		applyStoredWebLocale();

		expect(getItem).toHaveBeenCalledTimes(1);
		expect(changeLanguage).toHaveBeenCalledOnce();
		expect(changeLanguage).toHaveBeenCalledWith("ja");
		expect(document.documentElement.lang).toBe("ja");
	});

	it("preserves a user selection when storage is unavailable", async () => {
		const getItem = vi.fn().mockReturnValue("ja");
		const setItem = vi.fn(() => {
			throw new Error("storage unavailable");
		});
		vi.stubGlobal("window", {
			localStorage: { getItem, setItem },
			navigator: { language: "en-US" },
		});
		const document = { documentElement: { lang: "en" } };
		vi.stubGlobal("document", document);
		const { applyStoredWebLocale, i18n, setWebLocale } = await import(
			"./index"
		);
		await i18n.changeLanguage("en");
		const changeLanguage = vi.spyOn(i18n, "changeLanguage");

		setWebLocale("fr");
		applyStoredWebLocale();

		expect(changeLanguage).toHaveBeenCalledOnce();
		expect(changeLanguage).toHaveBeenCalledWith("fr");
		expect(getItem).not.toHaveBeenCalled();
		expect(document.documentElement.lang).toBe("fr");
	});
});
