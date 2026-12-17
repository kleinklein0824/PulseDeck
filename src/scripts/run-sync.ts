import { eq } from 'drizzle-orm';
import { db, ensureSchema } from '@/db';
import { projects } from '@/db/schema';
import { runSync } from '@/collectors/sync-orchestrator';

function getArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

async function main() {
  await ensureSchema();

  const backfill = process.argv.includes('--backfill');
  const forceCatalog = process.argv.includes('--refresh-catalog');
  const targetId = getArgValue('--target');
  const projectSlug = getArgValue('--project');

  let projectId: string | undefined;
  if (projectSlug) {
    const [proj] = await db
      .select()
      .from(projects)
      .where(eq(projects.slug, projectSlug))
      .limit(1);
    if (!proj) {
      throw new Error(`Project slug "${projectSlug}" not found.`);
    }
    projectId = proj.id;
  }

  console.log(
    `Starting PulseDeck sync (backfill=${backfill}, project=${projectSlug ?? 'all'}, target=${targetId ?? 'all'})...`
  );

  const summary = await runSync({
    projectId,
    targetId,
    backfill,
    forceCatalogRefresh: forceCatalog,
    triggerType: backfill ? 'backfill' : 'cron',
  });

  console.log(JSON.stringify(summary, null, 2));

  if (summary.totalTargets > 0 && summary.succeeded === 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Sync runner failed:', err);
  process.exit(1);
});
