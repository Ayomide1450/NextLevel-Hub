/**
 * Minimal Tavily search client — no SDK needed, it's a plain REST API.
 * Returns null (rather than throwing) if TAVILY_API_KEY isn't set, same
 * fail-open pattern as the other optional integrations (Turnstile, etc.) —
 * lets the rest of the app keep working in any environment without this key.
 */
export function isTavilyConfigured(): boolean {
  return Boolean(process.env.TAVILY_API_KEY);
}

export type TavilyResult = { title: string; url: string; content: string };

export async function tavilySearch(query: string, maxResults = 5): Promise<TavilyResult[]> {
  const apiKey = process.env.TAVILY_API_KEY;
  if (!apiKey) throw new Error("TAVILY_API_KEY is not set.");

  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: maxResults,
      search_depth: "basic", // "advanced" costs more credits per search — basic is enough to find candidate listings
    }),
  });

  if (!res.ok) {
    throw new Error(`Tavily search failed: ${res.status}`);
  }

  const data = await res.json();
  return (data.results ?? []).map((r: { title: string; url: string; content: string }) => ({
    title: r.title,
    url: r.url,
    content: r.content,
  }));
}
