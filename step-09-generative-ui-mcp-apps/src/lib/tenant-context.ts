
export type TenantContext = {
  orgId: string;
  userId: string;
  role: "admin" | "member";
  tier: "shared" | "enterprise";
};

/**
 * Creates a company-scoped KV key.
 * Company settings are shared by all members of that company.
 */
export function tenantKey(
  ctx: Pick<TenantContext, "orgId">,
  ...parts: string[]
): string {
  if (!ctx.orgId || ctx.orgId.trim() === "") {
    throw new Error("A valid tenant organization ID is required.");
  }

  const segments = ["org", ctx.orgId, ...parts];

  if (segments.some((part) => !part || part.trim() === "")) {
    throw new Error("Tenant key segments cannot be empty.");
  }

  return segments.join(":");
}

/**
 * Creates a stable, company-scoped Durable Object name.
 */
export function tenantObjectName(
  ctx: Pick<TenantContext, "orgId">,
): string {
  if (!ctx.orgId || ctx.orgId.trim() === "") {
    throw new Error("A valid tenant organization ID is required.");
  }

  return `org:${ctx.orgId}`;
}

/**
 * Standard tenant identity for future queues, workflows and events.
 */
export type TenantEnvelope = {
  orgId: string;
  userId: string;
  requestId: string;
};

export function createTenantEnvelope(
  ctx: Pick<TenantContext, "orgId" | "userId">,
  requestId: string,
): TenantEnvelope {
  if (!ctx.orgId || ctx.orgId.trim() === "") {
    throw new Error("A valid tenant organization ID is required.");
  }

  if (!ctx.userId || ctx.userId.trim() === "") {
    throw new Error("A valid tenant user ID is required.");
  }

  if (!requestId || requestId.trim() === "") {
    throw new Error("A valid request ID is required.");
  }

  return {
    orgId: ctx.orgId,
    userId: ctx.userId,
    requestId,
  };
}

export function tenantResourceUri(
  ctx: Pick<TenantContext, "orgId">,
  resourceType: string,
  resourceId: string,
): string {
  if (!ctx.orgId || ctx.orgId.trim() === "") {
    throw new Error("A valid tenant organization ID is required.");
  }

  if (!resourceType || resourceType.trim() === "") {
    throw new Error("A resource type is required.");
  }

  if (!resourceId || resourceId.trim() === "") {
    throw new Error("A resource ID is required.");
  }

  return `stockroom://org/${encodeURIComponent(ctx.orgId)}/${encodeURIComponent(resourceType)}/${encodeURIComponent(resourceId)}`;
}

export function parseTenantRole(
  role: string,
): "admin" | "member" | null {
  if (role === "admin" || role === "member") {
    return role;
  }

  return null;
}
