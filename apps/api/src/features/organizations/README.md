# Feature slice: organizations

`getSettings(orgId)` reads `organization_settings` and falls back to `DEFAULT_ORGANIZATION_SETTINGS` from `@caselens/contracts` when the row is missing. No route. Organizations and members themselves belong to Better Auth (`platform/auth`).
