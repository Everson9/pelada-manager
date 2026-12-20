// supabase-js's FunctionsHttpError.message is a generic "Edge Function
// returned a non-2xx status code" — the actual `{ error: "..." }` body our
// functions send back lives on `.context` (the raw fetch Response), one
// extra await away. Falls back to the generic message if that shape isn't
// there (e.g. a network-level FunctionsFetchError instead).
export async function functionErrorMessage(error: { message: string; context?: Response }): Promise<string> {
  try {
    const body = await error.context?.clone().json();
    if (body?.error) return body.error;
  } catch {
    // context wasn't JSON, or already consumed — fall through
  }
  return error.message;
}
