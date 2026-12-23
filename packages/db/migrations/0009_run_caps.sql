ALTER TABLE "organization_settings" ADD COLUMN "daily_run_cap" integer DEFAULT 200 NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD COLUMN "monthly_spend_ceiling_micros" bigint DEFAULT 50000000 NOT NULL;--> statement-breakpoint
ALTER TABLE "organization_settings" ADD CONSTRAINT "organization_settings_daily_run_cap_ck" CHECK ("organization_settings"."daily_run_cap" >= 0);--> statement-breakpoint
ALTER TABLE "organization_settings" ADD CONSTRAINT "organization_settings_monthly_spend_ceiling_ck" CHECK ("organization_settings"."monthly_spend_ceiling_micros" >= 0);