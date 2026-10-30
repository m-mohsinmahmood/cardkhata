import { migrate } from './migrations';
import { Repo } from './repo';
import { setSqlJsWasmBase, SqlJsDb } from './sqljs-db';

setSqlJsWasmBase('/base/node_modules/sql.js/dist/');

/** A fresh, fully migrated in-memory database for unit tests. */
export async function openTestRepo(now: () => number = Date.now): Promise<Repo> {
  const db = await SqlJsDb.open();
  await migrate(db);
  return new Repo(db, now);
}
