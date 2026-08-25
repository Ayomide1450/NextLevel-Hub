import { describe, it, expect } from "vitest";
import { buildOrganizationJsonLd } from "@/lib/structured-data";

describe("buildOrganizationJsonLd", () => {
  it("identifies the site as a WebSite with an Organization publisher", () => {
    const jsonLd = buildOrganizationJsonLd() as Record<string, unknown>;
    expect(jsonLd["@context"]).toBe("https://schema.org");
    expect(jsonLd["@type"]).toBe("WebSite");
    expect(jsonLd.name).toBe("NextLevel Hub");
    expect(typeof jsonLd.url).toBe("string");
    expect(typeof jsonLd.description).toBe("string");

    const publisher = jsonLd.publisher as Record<string, unknown>;
    expect(publisher["@type"]).toBe("Organization");
    expect(publisher.name).toBe("NextLevel Hub");
  });

  it("is JSON-serializable with no undefined/circular values", () => {
    expect(() => JSON.stringify(buildOrganizationJsonLd())).not.toThrow();
  });
});
