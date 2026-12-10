CREATE TABLE "approvals" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"action_record_id" text NOT NULL,
	"required_role" text NOT NULL,
	"status" text NOT NULL,
	"decided_by" text,
	"decided_at" timestamp (3) with time zone,
	"reason" text,
	"expires_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "approvals_organization_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "approvals_organization_action_uq" UNIQUE("organization_id","action_record_id")
);
--> statement-breakpoint
ALTER TABLE "audit_log" ALTER COLUMN "actor_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "approval_ttl_ms" integer DEFAULT 86400000 NOT NULL;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_action_fk" FOREIGN KEY ("organization_id","action_record_id") REFERENCES "public"."actions"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "approvals_organization_status_created_idx" ON "approvals" USING btree ("organization_id","status","created_at","id");--> statement-breakpoint
CREATE INDEX "approvals_organization_status_expires_idx" ON "approvals" USING btree ("organization_id","status","expires_at");