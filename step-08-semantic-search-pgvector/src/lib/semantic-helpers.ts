import postgres from "postgres";
import type { TenantContext } from "./tenant-context";
import { EMBEDDING_DIMENSIONS } from "./embeddings";

export async function withTenantTransaction<T>(
  sql: ReturnType<typeof postgres>,
  orgId: string,
  callback: (tx: any) => Promise<T>,
): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`
      SELECT set_config('app.current_org_id', ${orgId}, true)
    `;

    return callback(tx);
  });
}

export function formatVector(vector: number[]): string {
  if (
    vector.length !== EMBEDDING_DIMENSIONS ||
    !vector.every(Number.isFinite)
  ) {
    throw new Error("Invalid embedding vector.");
  }

  return `[${vector.join(",")}]`;
}

export function requireAdmin(identity: TenantContext): void {
  if (identity.role !== "admin") {
    throw new Error(
      "Administrator permission is required for this operation.",
    );
  }
}