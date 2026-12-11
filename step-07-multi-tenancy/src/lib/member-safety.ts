export function hasMemberRole(role: string, expectedRole: string): boolean {
  return role
    .split(",")
    .map((entry) =>
      entry
        .trim()
        .replace(/\s+/g, "")
        .toLowerCase(),
    )
    .includes(expectedRole.trim().replace(/\s+/g, "").toLowerCase());
}

export function canRemoveMember(params: {
  targetRole: string;
  adminCount: number;
}): boolean {
  if (!hasMemberRole(params.targetRole, "admin")) {
    return true;
  }

  return params.adminCount > 1;
}
