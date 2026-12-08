import { SYSTEM_ROLES } from '@openldr/rbac';

type Translate = (key: string, opts?: { defaultValue?: string }) => string;

/** The name to show for a role. A built-in role that still has its seeded name shows in the reader's
 *  language (users.roleNames). A name an administrator changed, and every custom role, shows as stored. */
export function roleLabel(role: { slug: string; name: string; isSystem: boolean }, t: Translate): string {
  const seeded = role.isSystem ? SYSTEM_ROLES.find((r) => r.slug === role.slug) : undefined;
  return seeded && seeded.name === role.name ? t(`users.roleNames.${role.slug}`, { defaultValue: role.name }) : role.name;
}
