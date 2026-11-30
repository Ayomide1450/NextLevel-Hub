export async function readApiJson<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
  if (!contentType.includes("application/json")) {
    throw new Error(apiErrorMessage(response.status));
  }
  try {
    const data = (await response.json()) as T & { error?: unknown };
    const message = typeof data.error === "string" ? data.error.trim() : "";
    if ((response.status === 401 || response.status === 403) && /^(unauthorized|forbidden)$/i.test(message)) {
      throw new Error(apiErrorMessage(response.status));
    }
    return data;
  } catch {
    throw new Error(apiErrorMessage(response.status));
  }
}

function apiErrorMessage(status: number): string {
  if (status === 404) return "This link or interview could not be found. Please check the link and try again.";
  if (status === 401 || status === 403) return "Your session has expired. Please re-open the link from your invite email.";
  if (status === 429) return "Too many requests — please wait a moment and try again.";
  if (status >= 500) return "The interview service is temporarily unavailable. Please try again.";
  return "Something went wrong. Please try again.";
}
