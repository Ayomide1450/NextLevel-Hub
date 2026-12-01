import { describe, it, expect } from "vitest";
import { stripJsonFences } from "@/lib/ai";

// The retry/fallback loop itself needs a live provider or a module mock, and
// mocking six HTTP providers to assert "it retried" tests the mock rather
// than the code. What IS worth pinning here are the pure pieces that broke
// in production before — both of which only ever misbehave on a fallback
// provider, i.e. exactly when something else has already gone wrong and
// nobody is watching closely.

describe("stripJsonFences", () => {
  it("leaves bare JSON alone", () => {
    expect(stripJsonFences('{"a":1}')).toBe('{"a":1}');
  });

  it("unwraps a ```json fence", () => {
    // Every provider in the chain supports a JSON response format and most
    // honour it — but the smaller models behind OpenRouter's free tier and
    // Workers AI fairly often return correct JSON wrapped in a fence
    // anyway. Throwing a SyntaxError on an otherwise perfect response is a
    // self-inflicted failure.
    expect(stripJsonFences('```json\n{"a":1}\n```')).toBe('{"a":1}');
  });

  it("unwraps an unlabelled fence", () => {
    expect(stripJsonFences('```\n{"a":1}\n```')).toBe('{"a":1}');
  });

  it("handles a fence with no trailing newline", () => {
    expect(stripJsonFences('```json{"a":1}```')).toBe('{"a":1}');
  });

  it("trims surrounding whitespace", () => {
    expect(stripJsonFences('  \n {"a":1} \n ')).toBe('{"a":1}');
  });

  it("survives an empty or missing response", () => {
    expect(stripJsonFences("")).toBe("");
    expect(stripJsonFences(undefined as unknown as string)).toBe("");
  });

  it("does not mangle a fence inside the JSON itself", () => {
    // A code-generation prompt legitimately returns a string containing
    // backticks. Only a LEADING fence is stripped.
    const payload = '{"code":"```ts\\nconst a = 1;\\n```"}';
    expect(stripJsonFences(payload)).toBe(payload);
  });
});

describe("the JSON-mode contract every caller has to honour", () => {
  it("is documented on generateJson", async () => {
    // Groq — the primary provider — returns HTTP 400 on JSON mode unless the
    // literal word "json" appears in the messages. Several callers invoke
    // generateJson fire-and-forget, so the only symptom is a feature that
    // silently never produces anything. That exact bug shipped once.
    //
    // There is no runtime check to test, because a caller could legitimately
    // have the word anywhere in a long prompt. What there IS is a
    // per-prompt regression test (see buildRubricPrompt in
    // assessment-scoring.test.ts) plus this note on the shared entry point.
    const source = await import("node:fs").then((fs) =>
      fs.readFileSync("src/lib/ai.ts", "utf8")
    );
    const generateJsonDoc = source.slice(
      source.indexOf("JSON-mode chat completion"),
      source.indexOf("export async function generateJson")
    );
    expect(generateJsonDoc.toLowerCase()).toContain('literal word "json"');
  });
});
