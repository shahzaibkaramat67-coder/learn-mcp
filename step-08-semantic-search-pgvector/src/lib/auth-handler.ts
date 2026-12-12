
import { createAuth } from "./auth";

interface AuthHandlerEnv {
  STEP_08_AUTH_DB: D1Database;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
  APPLICATION_URL: string;
  MCP_RESOURCE_URL?: string;
  HYPERDRIVE?: Hyperdrive;
}

export async function handleAuthRequest(
  request: Request,
  env: AuthHandlerEnv,
): Promise<Response> {
  const auth = createAuth(env);
  return auth.handler(request);
}
