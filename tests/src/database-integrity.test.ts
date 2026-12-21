import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { connectDatabase } from '../../server/src/infrastructure/database/connection';
import { DatabaseMaintenance } from '../../server/src/infrastructure/database/maintenance';
import { documentStorageKey } from '../../server/src/infrastructure/persistence/documentStorageKey';

it.skipIf(!process.env.TEST_DATABASE_URL)(
  'enforces canonical identity, workspace ownership and valid states while retaining comment attribution',
  async () => {
    const { db, pool } = connectDatabase(process.env.TEST_DATABASE_URL!);
    const owner = randomUUID();
    const peer = randomUUID();
    const ownWorkspace = randomUUID();
    const otherWorkspace = randomUUID();
    const doc = randomUUID();
    const comment = randomUUID();
    const email = `integrity-${owner}@syncwrite.invalid`;
    const marker = `maintenance-${owner}`;
    try {
      await pool.query(
        'insert into syncwrite.users(id,name,email,email_verified) values ($1,$2,$3,true),($4,$5,$6,true)',
        [owner, 'Owner', email, peer, 'Peer', `integrity-${peer}@syncwrite.invalid`],
      );
      await pool.query(
        'insert into syncwrite.workspaces(id,owner_id,name) values ($1,$2,$3),($4,$5,$6)',
        [ownWorkspace, owner, 'Owner workspace', otherWorkspace, peer, 'Peer workspace'],
      );
      await pool.query(
        'insert into syncwrite.documents(id,storage_key,owner_id,workspace_id) values ($1,$2,$3,$4)',
        [doc, documentStorageKey(doc), owner, ownWorkspace],
      );
      await expect(
        pool.query('update syncwrite.documents set workspace_id=$1 where id=$2', [
          otherWorkspace,
          doc,
        ]),
      ).rejects.toMatchObject({ code: '23503' });
      await expect(
        pool.query('insert into syncwrite.users(id,name,email) values ($1,$2,$3)', [
          randomUUID(),
          'Duplicate',
          email,
        ]),
      ).rejects.toMatchObject({ code: '23505' });
      await expect(
        pool.query('insert into syncwrite.users(id,name,email) values ($1,$2,$3)', [
          randomUUID(),
          'Uppercase',
          email.toUpperCase(),
        ]),
      ).rejects.toMatchObject({ code: '23514' });
      await expect(
        pool.query("update syncwrite.workspaces set theme='unknown' where id=$1", [ownWorkspace]),
      ).rejects.toMatchObject({ code: '23514' });
      await expect(
        pool.query('update syncwrite.workspaces set revision=-1 where id=$1', [ownWorkspace]),
      ).rejects.toMatchObject({ code: '23514' });
      for (const [status, attempts] of [
        ['unknown', 0],
        ['pending', -1],
        ['pending', 6],
      ])
        await expect(
          pool.query(
            'insert into syncwrite.email_outbox(id,recipient,subject,content,status,attempts) values ($1,$2,$3,$4,$5,$6)',
            [randomUUID(), email, 'Invalid', '{}', status, attempts],
          ),
        ).rejects.toMatchObject({ code: '23514' });
      await pool.query(
        'insert into syncwrite.comments(id,document_id,author,author_user_id,text) values ($1,$2,$3,$4,$5)',
        [comment, doc, 'Peer snapshot', peer, 'Preserved comment'],
      );
      await pool.query('delete from syncwrite.users where id=$1', [peer]);
      expect(
        (
          await pool.query(
            'select author,author_user_id,text from syncwrite.comments where id=$1',
            [comment],
          )
        ).rows[0],
      ).toEqual({ author: 'Peer snapshot', author_user_id: null, text: 'Preserved comment' });
      const expiredSession = randomUUID();
      const liveSession = randomUUID();
      await pool.query(
        "insert into syncwrite.sessions(id,token,user_id,expires_at) values ($1,$2,$3,now()-interval '1 hour'),($4,$5,$3,now()+interval '1 hour')",
        [expiredSession, randomUUID(), owner, liveSession, randomUUID()],
      );
      await pool.query(
        "insert into syncwrite.verifications(id,identifier,value,expires_at) values ($1,$2,'expired',now()-interval '1 hour'),($3,$2,'live',now()+interval '1 hour')",
        [randomUUID(), marker, randomUUID()],
      );
      const maintenance = new DatabaseMaintenance(db);
      maintenance.run();
      await maintenance.close();
      expect(
        (await pool.query('select id from syncwrite.sessions where user_id=$1', [owner])).rows,
      ).toEqual([{ id: liveSession }]);
      expect(
        (
          await pool.query('select value from syncwrite.verifications where identifier=$1', [
            marker,
          ])
        ).rows,
      ).toEqual([{ value: 'live' }]);
    } finally {
      await pool.query('delete from syncwrite.verifications where identifier=$1', [marker]);
      await pool.query('delete from syncwrite.documents where id=$1', [doc]);
      await pool.query('delete from syncwrite.users where id=any($1::text[])', [[owner, peer]]);
      await pool.end();
    }
  },
);
