# Feature slice: policy

`GET /api/v1/policies` and `GET /api/v1/policies/:versionId` (any member). The service also exposes `getActiveVersion(orgId)` and `getRefundLimitMinor(orgId, role)`, which reads the per-role refund limits in minor units from the active version. A partial unique index allows one active version per organization.
