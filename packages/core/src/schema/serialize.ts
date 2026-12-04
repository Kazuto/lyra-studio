import { ProjectSchema, type Project } from '../model/schema';
import { migrate, MIGRATIONS, type Migration } from './migrations';

/** JSON text → migrated → validated project. Throws with Zod's issue list on invalid input. */
export function parseProjectJson(text: string, chain: readonly Migration[] = MIGRATIONS): Project {
  return ProjectSchema.parse(migrate(JSON.parse(text), chain));
}

/**
 * Stable output: parsing rebuilds every object in schema key order, so the same document always
 * serializes to the same bytes regardless of how it was edited.
 */
export function serializeProject(project: Project): string {
  return `${JSON.stringify(ProjectSchema.parse(project), null, 2)}\n`;
}
