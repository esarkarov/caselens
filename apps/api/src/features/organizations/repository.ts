import { eq, organization, organizationSettings, type Database, type Executor } from '@caselens/db';

export type OrganizationSettingsRow = typeof organizationSettings.$inferSelect;

export function createOrganizationsRepository(db: Database) {
  return {
    async findSlug(organizationId: string): Promise<string | undefined> {
      const [row] = await db
        .select({ slug: organization.slug })
        .from(organization)
        .where(eq(organization.id, organizationId))
        .limit(1);
      return row?.slug;
    },

    async findSettings(
      organizationId: string,
      executor: Executor = db,
    ): Promise<OrganizationSettingsRow | undefined> {
      const [row] = await executor
        .select()
        .from(organizationSettings)
        .where(eq(organizationSettings.organizationId, organizationId))
        .limit(1);
      return row;
    },
  };
}
