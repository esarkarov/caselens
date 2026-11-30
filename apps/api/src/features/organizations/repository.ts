import { eq, organizationSettings, type Database } from '@caselens/db';

export type OrganizationSettingsRow = typeof organizationSettings.$inferSelect;

export function createOrganizationsRepository(db: Database) {
  return {
    async findSettings(organizationId: string): Promise<OrganizationSettingsRow | undefined> {
      const [row] = await db
        .select()
        .from(organizationSettings)
        .where(eq(organizationSettings.organizationId, organizationId))
        .limit(1);
      return row;
    },
  };
}
