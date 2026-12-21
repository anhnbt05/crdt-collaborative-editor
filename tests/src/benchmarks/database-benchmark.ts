import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { sql } from 'drizzle-orm';
import { connectDatabase } from '../../../server/src/infrastructure/database/connection';
import { workspaceDocuments } from '../../../server/src/infrastructure/persistence/workspaceDocuments';

const connection = process.env.TEST_DATABASE_URL;
if (!connection)
  throw new Error('Use a dedicated local TEST_DATABASE_URL for the database benchmark.');
const destination = new URL(connection);
if (
  !['localhost', '127.0.0.1', '[::1]'].includes(destination.hostname) ||
  destination.pathname !== '/syncwrite_test' ||
  destination.username !== 'syncwrite_test'
)
  throw new Error(
    'Database benchmark is restricted to the local syncwrite_test database and user.',
  );
const { db, pool } = connectDatabase(connection);
const run = `bench-${randomUUID()}`;
const rollback = new Error('benchmark-rollback');
const results: {
  name: string;
  executionMs: number;
  returnedRows: number;
  indexes: string[];
  nodes: string[];
}[] = [];
let current = '';
try {
  await db.transaction(async (tx) => {
    await tx.execute(sql`insert into syncwrite.users(id,name,email,email_verified)
      select ${run}||'-u-'||g::text,'Benchmark user',${run}||'-'||g::text||'@benchmark.invalid',true from generate_series(1,200) g`);
    await tx.execute(sql`insert into syncwrite.workspaces(id,owner_id,name)
      select ${run}||'-w-'||g::text,${run}||'-u-'||g::text,'Benchmark workspace' from generate_series(1,200) g`);
    await tx.execute(sql`insert into syncwrite.documents(id,storage_key,owner_id,workspace_id,title,updated_at,deleted_at)
      select ${run}||'-d-'||g::text,replace(replace(${run},'bench-',''),'-','')||lpad(g::text,32,'0'),
        ${run}||'-u-'||n::text,${run}||'-w-'||n::text,'Report '||lpad(g::text,6,'0'),
        now()-g*interval '1 second',case when g%11=0 then now() else null end
      from (select g,case when g<=10000 then 1 else 2+g%199 end n from generate_series(1,50000) g) source`);
    await tx.execute(sql`insert into syncwrite.document_members(document_id,user_id,role)
      select id,${run}||'-u-1','viewer' from syncwrite.documents
      where owner_id<>${run}||'-u-1' and id like ${run + '%'} and right(id,1) in ('0','5')`);
    await tx.execute(sql`analyze syncwrite.documents`);
    await tx.execute(sql`analyze syncwrite.document_members`);
    await tx.execute(sql`analyze syncwrite.users`);
    const explained = new Proxy(tx, {
      get(target, property, receiver) {
        if (property !== 'execute') return Reflect.get(target, property, receiver);
        return async (statement: ReturnType<typeof sql>) => {
          const plan = await target.execute(
            sql`explain (analyze, buffers, format json) ${statement}`,
          );
          const record = (plan.rows[0]['QUERY PLAN'] as Record<string, unknown>[])[0];
          const indexes = new Set<string>();
          const nodes = new Set<string>();
          const visit = (node: Record<string, unknown>) => {
            nodes.add(node['Node Type'] as string);
            if (node['Index Name']) indexes.add(node['Index Name'] as string);
            for (const child of (node.Plans || []) as Record<string, unknown>[]) visit(child);
          };
          visit(record.Plan as Record<string, unknown>);
          const value = await target.execute(statement);
          results.push({
            name: current,
            executionMs: record['Execution Time'] as number,
            returnedRows: value.rows.length,
            indexes: [...indexes],
            nodes: [...nodes],
          });
          return value;
        };
      },
    });
    const actor = `${run}-u-1`;
    current = 'previous_unbounded_dashboard';
    await explained.execute(sql`select d.id,d.title,d.updated_at,u.name,m.role
      from syncwrite.documents d join syncwrite.users u on u.id=d.owner_id
      left join syncwrite.document_members m on m.document_id=d.id and m.user_id=${actor}
      where d.deleted_at is null and (d.owner_id=${actor} or m.user_id=${actor}) order by d.updated_at desc`);
    for (const [name, section, sort] of [
      ['owned_recent', 'mine', 'recent'],
      ['owned_name', 'mine', 'name'],
      ['shared_recent', 'shared', 'recent'],
    ] as const) {
      current = name;
      const page = await workspaceDocuments(explained, actor, {
        section,
        sort,
        search: '',
        limit: 20,
      });
      if (page.items.length !== 20 || !page.nextCursor)
        throw new Error('Benchmark did not exercise a full document page.');
    }
    throw rollback;
  });
} catch (error) {
  if (error !== rollback) throw error;
} finally {
  await pool.end();
}
const directory = fileURLToPath(new URL('../../reports/', import.meta.url));
await mkdir(directory, { recursive: true });
const report = {
  dataset: { users: 200, documents: 50000, ownedByTarget: 10000 },
  transactionRolledBack: true,
  results,
};
await writeFile(
  fileURLToPath(new URL('../../reports/database-optimization.json', import.meta.url)),
  JSON.stringify(report, null, 2) + '\n',
);
console.log(JSON.stringify(report, null, 2));
