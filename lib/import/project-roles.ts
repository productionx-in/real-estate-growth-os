// lib/import/project-roles.ts — who may use Import inventory and send setup requests (the same roles as today's
// inventory import). Kept tiny so pages and Rio's answers can check it without loading the importer.
export const PROJECT_IMPORT_ROLES = ['owner', 'admin', 'manager'] as const
export const canImportProjects = (role: string | null | undefined) => !!role && (PROJECT_IMPORT_ROLES as readonly string[]).includes(role)
