import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { openLocalDraft } from '../../client/src/features/editor/infrastructure/localDraft';
import { draftContent, encodeDraftBackup } from '../../client/src/features/editor/infrastructure/draftBackup';
import { toMarkdown } from '../../client/src/shared/utils/markdown';
import { persistBeforeReload } from '../../client/src/features/editor/infrastructure/persistBeforeReload';
import { CURRENT_CONTRACT, PREVIOUS_CONTRACT } from '../../shared/compatibility';

describe('local drafts across app contracts', () => {
  it.each([{ protocolVersion: 2, schemaVersion: 1 }, PREVIOUS_CONTRACT])(
    'upgrades schema $schemaVersion drafts without changing content, verification or the restore generation', async contract => {
    const name = `additive-upgrade-${crypto.randomUUID()}`;
    const original = await openLocalDraft(name, contract);
    await original.bindGeneration(7);
    original.document.getText('content').insert(0, 'offline text');
    original.document.getMap('documentSettings').set('fontFamily', 'spectral');
    await original.verify();
    await persistBeforeReload(original.document, original.persistence);
    await original.close();
    const upgraded = await openLocalDraft(name, CURRENT_CONTRACT);
    expect(upgraded.blocked).toBe(false);
    expect(upgraded.reference).toMatchObject({ contract: CURRENT_CONTRACT, restoreGeneration: 7, verified: true });
    expect(upgraded.document.getText('content').toString()).toBe('offline text');
    expect(upgraded.document.getMap('documentSettings').get('fontFamily')).toBe('spectral');
    await upgraded.close();
    const olderApp = await openLocalDraft(name, contract);
    expect(olderApp.blocked).toBe(true);
    await olderApp.close();
  });

  it('never upgrades a quarantined draft into an active editor', async () => {
    const name = `quarantined-upgrade-${crypto.randomUUID()}`;
    const original = await openLocalDraft(name, PREVIOUS_CONTRACT);
    await original.bindGeneration(0);
    await original.verify();
    await original.quarantine();
    await original.close();
    const upgraded = await openLocalDraft(name, CURRENT_CONTRACT);
    expect(upgraded.blocked).toBe(true);
    expect(upgraded.reference.contract).toEqual(PREVIOUS_CONTRACT);
    await upgraded.close();
  });
  it('persists a draft restore generation and keeps it in an archived lossless backup', async () => {
    const name = `restore-generation-${crypto.randomUUID()}`;
    const draft = await openLocalDraft(name, { protocolVersion: 2, schemaVersion: 1 });
    await draft.bindGeneration(3);
    draft.document.getText('content').insert(0, 'before another restore');
    await draft.verify();
    await persistBeforeReload(draft.document, draft.persistence);
    await draft.close();
    const reloaded = await openLocalDraft(name, { protocolVersion: 2, schemaVersion: 1 });
    expect(reloaded.reference.restoreGeneration).toBe(3);
    expect(reloaded.blocked).toBe(false);
    await reloaded.quarantine();
    await reloaded.close();
    const fresh = await openLocalDraft(name, { protocolVersion: 2, schemaVersion: 1 }, true);
    try {
      expect(fresh.reference.restoreGeneration).toBeUndefined();
      expect(toMarkdown(await draftContent(fresh.backups[0]))).toBe('before another restore\n');
      const backup = JSON.parse(await encodeDraftBackup(name, fresh.backups[0]));
      expect(backup.restoreGeneration).toBe(3);
    } finally { await fresh.close(); }
  });
  it('keeps compatible offline edits across reload and isolates them after a schema change', async () => {
    const name = `schema-change-${crypto.randomUUID()}`;
    const original = await openLocalDraft(name, { protocolVersion: 1, schemaVersion: 1 });
    await original.bindGeneration(0);
    original.document.getText('content').insert(0, 'offline edit');
    await original.verify();
    await persistBeforeReload(original.document, original.persistence);
    await original.close();
    const reloaded = await openLocalDraft(name, { protocolVersion: 1, schemaVersion: 1 });
    expect(reloaded.blocked).toBe(false);
    expect(reloaded.document.getText('content').toString()).toBe('offline edit');
    await reloaded.close();
    const upgraded = await openLocalDraft(name, { protocolVersion: 1, schemaVersion: 2 });
    expect(upgraded.blocked).toBe(true);
    expect(upgraded.document.getText('content').toString()).toBe('offline edit');
    await upgraded.close();
    const fresh = await openLocalDraft(name, { protocolVersion: 1, schemaVersion: 2 }, true);
    try {
      expect(fresh.blocked).toBe(false);
      expect(fresh.document.getText('content').length).toBe(0);
      const backup = JSON.parse(await encodeDraftBackup(name, fresh.backups[0]));
      expect(backup.contract).toEqual({ protocolVersion: 1, schemaVersion: 1 });
      const recovered = new Y.Doc();
      Y.applyUpdate(recovered, Uint8Array.from(atob(backup.update), (char) => char.charCodeAt(0)));
      expect(recovered.getText('content').toString()).toBe('offline edit');
      recovered.destroy();
    } finally { await fresh.close(); }
  });

  it('remembers server rejection across reload without automatically trying the draft again', async () => {
    const name = `quarantined-${crypto.randomUUID()}`;
    const draft = await openLocalDraft(name, { protocolVersion: 1, schemaVersion: 1 });
    await draft.verify();
    await draft.quarantine();
    await draft.close();
    const reloaded = await openLocalDraft(name, { protocolVersion: 1, schemaVersion: 1 });
    expect(reloaded.blocked).toBe(true);
    await reloaded.close();
  });

  it('backs up the current in-memory draft even before its IndexedDB write completes', async () => {
    const name = `unsaved-${crypto.randomUUID()}`;
    const draft = await openLocalDraft(name, { protocolVersion: 1, schemaVersion: 1 });
    try {
      await draft.persistence.destroy();
      draft.document.getText('content').insert(0, 'latest local edit');
      expect(toMarkdown(await draftContent(draft.reference, draft.document))).toBe('latest local edit\n');
      const backup = JSON.parse(await encodeDraftBackup(name, draft.reference, draft.document));
      const recovered = new Y.Doc();
      Y.applyUpdate(recovered, Uint8Array.from(atob(backup.update), (char) => char.charCodeAt(0)));
      expect(recovered.getText('content').toString()).toBe('latest local edit');
      recovered.destroy();
    } finally { await draft.close(); }
  });

  it('quarantines unversioned content without normalizing unknown nodes and retains a lossless backup', async () => {
    const name = `legacy-${crypto.randomUUID()}`;
    const document = new Y.Doc();
    const persistence = new IndexeddbPersistence(name, document);
    await persistence.whenSynced;
    const unknown = new Y.XmlElement('future-widget');
    unknown.setAttribute('future-attribute', 'preserve me');
    document.getXmlFragment('default').insert(0, [unknown]);
    await persistBeforeReload(document, persistence);
    await persistence.destroy();
    document.destroy();

    const draft = await openLocalDraft(name, { protocolVersion: 1, schemaVersion: 1 });
    try {
      expect(draft.blocked).toBe(true);
      expect(draft.document.getXmlFragment('default').length).toBe(0);
      const backup = JSON.parse(await encodeDraftBackup(name, draft.backups[0]));
      const recovered = new Y.Doc();
      Y.applyUpdate(recovered, Uint8Array.from(atob(backup.update), (char) => char.charCodeAt(0)));
      expect(recovered.getXmlFragment('default').toString()).toBe('<future-widget future-attribute="preserve me"></future-widget>');
      recovered.destroy();
    } finally {
      await draft.close();
    }
  });
});
