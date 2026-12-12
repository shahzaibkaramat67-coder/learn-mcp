export const sso = () => ({
  id: "sso-test-mock",
  schema: {
    ssoProvider: {
      modelName: "ssoProvider",
      fields: {
        issuer: { type: "string", required: true },
        oidcConfig: { type: "string", required: false },
        samlConfig: { type: "string", required: false },
        userId: { type: "string", required: true },
        providerId: { type: "string", required: true },
        organizationId: { type: "string", required: false },
        domain: { type: "string", required: true },
      },
    },
  },
});
