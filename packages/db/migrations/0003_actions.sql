CREATE TABLE "actions" (
	"id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"session_id" text NOT NULL,
	"surface_element_id" text NOT NULL,
	"action_id" text NOT NULL,
	"args" jsonb NOT NULL,
	"args_hash" text NOT NULL,
	"request_hash" text NOT NULL,
	"summary" text,
	"target_ref" text,
	"amount_minor" bigint,
	"currency" text,
	"requested_by" text NOT NULL,
	"status" text NOT NULL,
	"attempt" integer DEFAULT 1 NOT NULL,
	"denial_reason" text,
	"decision_reason" text,
	"idempotency_key" text NOT NULL,
	"result" jsonb,
	"executed_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "actions_organization_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "actions_session_idempotency_uq" UNIQUE("organization_id","session_id","idempotency_key")
);
--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_organization_id_organization_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "actions" ADD CONSTRAINT "actions_session_fk" FOREIGN KEY ("organization_id","session_id") REFERENCES "public"."sessions"("organization_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "actions_one_live_offer_uq" ON "actions" USING btree ("organization_id","session_id","action_id","args_hash") WHERE "actions"."status" in ('executing', 'pending_approval', 'executed');--> statement-breakpoint
CREATE INDEX "actions_organization_session_created_idx" ON "actions" USING btree ("organization_id","session_id","created_at");--> statement-breakpoint
CREATE INDEX "actions_organization_target_idx" ON "actions" USING btree ("organization_id","target_ref");