-- Actions left pending_approval by slice S3 have no approval row. Each gets one that expires at
-- its creation time plus the organization's approval lifetime; the expiry sweep then settles
-- those already past it. The required role is the one audited with the request.
INSERT INTO "approvals" ("id", "organization_id", "action_record_id", "required_role", "status", "expires_at", "created_at")
SELECT
	'apr_' || replace(gen_random_uuid()::text, '-', ''),
	a."organization_id",
	a."id",
	CASE requested."required_role" WHEN 'tier2' THEN 'tier2' ELSE 'manager' END,
	'pending',
	a."created_at" + coalesce(s."approval_ttl_ms", 86400000) * interval '1 millisecond',
	a."created_at"
FROM "actions" a
LEFT JOIN "organization_settings" s ON s."organization_id" = a."organization_id"
LEFT JOIN LATERAL (
	SELECT l."details" ->> 'requiredRole' AS "required_role"
	FROM "audit_log" l
	WHERE l."organization_id" = a."organization_id"
		AND l."type" = 'approval.requested'
		AND l."subject_type" = 'action'
		AND l."subject_id" = a."id"
	ORDER BY l."created_at"
	LIMIT 1
) requested ON true
WHERE a."status" = 'pending_approval'
	AND NOT EXISTS (
		SELECT 1 FROM "approvals" p
		WHERE p."organization_id" = a."organization_id" AND p."action_record_id" = a."id"
	);
