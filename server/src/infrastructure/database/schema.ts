import {
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import { THEME_IDS } from '../../../../shared/themes';
import { MAX_IMAGE_BYTES } from '../../../../shared/images';
import { BACKGROUNDS } from '../../../../shared/workspace';

const literalList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(', '));

export const appSchema = pgSchema('syncwrite');
const dates = () => ({
  createdAt: timestamp('created_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .defaultNow()
    .notNull(),
});
const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => 'bytea' });
export const user = appSchema.table(
  'users',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    email: text('email').notNull().unique(),
    emailVerified: boolean('email_verified').default(false).notNull(),
    image: text('image'),
    systemRole: text('system_role').notNull().default('user'),
    username: text('username').unique(),
    ...dates(),
  },
  (t) => [
    check('users_email_normalized', sql`${t.email} = lower(btrim(${t.email}))`),
    check('users_system_role', sql`${t.systemRole} in ('user', 'admin')`),
    check(
      'users_username',
      sql`${t.username} is null or (${t.username} = lower(${t.username}) and ${t.username} ~ '^[a-z0-9_.]{3,30}$')`,
    ),
  ],
);
export const session = appSchema.table(
  'sessions',
  {
    id: text('id').primaryKey(),
    token: text('token').notNull().unique(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    ...dates(),
  },
  (t) => [
    index('sessions_user').on(t.userId),
    index('sessions_expiry').on(t.expiresAt),
  ],
);
export const account = appSchema.table(
  'accounts',
  {
    id: text('id').primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at', {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at', {
      withTimezone: true,
    }),
    scope: text('scope'),
    password: text('password'),
    ...dates(),
  },
  (t) => [
    uniqueIndex('accounts_provider_identity').on(t.providerId, t.accountId),
    index('accounts_user').on(t.userId),
  ],
);
export const verification = appSchema.table(
  'verifications',
  {
    id: text('id').primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    ...dates(),
  },
  (t) => [
    index('verifications_identifier').on(t.identifier),
    index('verifications_expiry').on(t.expiresAt),
  ],
);
export const workspaces = appSchema.table(
  'workspaces',
  {
    id: text('id').primaryKey(),
    ownerId: text('owner_id')
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    theme: text('theme').notNull().default('light'),
    background: text('background').notNull().default('default'),
    backgroundImage: text('background_image'),
    revision: integer('revision').notNull().default(0),
    ...dates(),
  },
  (t) => [
    uniqueIndex('workspaces_id_owner').on(t.id, t.ownerId),
    check('workspaces_theme', sql`${t.theme} in (${literalList(THEME_IDS)})`),
    check(
      'workspaces_background',
      sql`${t.background} in (${literalList(BACKGROUNDS)})`,
    ),
    check('workspaces_revision', sql`${t.revision} >= 0`),
  ],
);
export const workspaceBackgroundImages = appSchema.table(
  'workspace_background_images',
  {
    storageKey: text('storage_key').notNull(),
    filename: text('filename').notNull(),
    workspaceId: text('workspace_id').notNull().references(() => workspaces.id, { onDelete: 'cascade' }),
    contentType: text('content_type').notNull(),
    bytes: bytea('bytes').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.storageKey, t.filename] }),
    index('workspace_background_images_workspace').on(t.workspaceId),
    check('workspace_background_images_size', sql`octet_length(${t.bytes}) between 1 and ${sql.raw(String(MAX_IMAGE_BYTES))}`),
    check('workspace_background_images_type', sql`${t.contentType} in ('image/png', 'image/jpeg', 'image/gif', 'image/webp')`),
  ],
);
export const documents = appSchema.table(
  'documents',
  {
    id: text('id').primaryKey(),
    storageKey: text('storage_key').notNull().unique(),
    workspaceId: text('workspace_id')
      .notNull()
      .references(() => workspaces.id),
    ownerId: text('owner_id')
      .notNull()
      .references(() => user.id),
    title: text('title').notNull().default('Tài liệu chưa đặt tên'),
    linkRole: text('link_role'),
    legacy: boolean('legacy').notNull().default(false),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    ...dates(),
  },
  (t) => [
    foreignKey({
      name: 'documents_workspace_owner_fk',
      columns: [t.workspaceId, t.ownerId],
      foreignColumns: [workspaces.id, workspaces.ownerId],
    }),
    index('documents_owner_updated').on(t.ownerId, t.updatedAt),
    index('documents_owner_recent_live')
      .on(t.ownerId, t.updatedAt.desc(), t.id.desc())
      .where(sql`${t.deletedAt} is null`),
    index('documents_owner_name_live')
      .on(t.ownerId, sql`lower(${t.title})`, t.id)
      .where(sql`${t.deletedAt} is null`),
    check(
      'documents_link_role',
      sql`${t.linkRole} is null or ${t.linkRole} in ('editor','commenter','viewer')`,
    ),
  ],
);
/** Distinct words only; the text itself stays in the document files. */
export const documentSearch = appSchema.table('document_search', {
  documentId: text('document_id')
    .primaryKey()
    .references(() => documents.id, { onDelete: 'cascade' }),
  sourceUpdatedAt: timestamp('source_updated_at', { withTimezone: true }).notNull(),
  terms: text('terms').array().notNull(),
});
export const documentMembers = appSchema.table(
  'document_members',
  {
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.documentId, t.userId] }),
    index('document_members_user_document').on(t.userId, t.documentId),
    check(
      'document_members_role',
      sql`${t.role} in ('editor','commenter','viewer')`,
    ),
  ],
);
export const invitations = appSchema.table(
  'document_invitations',
  {
    id: text('id').primaryKey(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role').notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex('invitations_document_email').on(t.documentId, t.email),
    index('invitations_recipient').on(t.email, t.expiresAt),
    check(
      'invitations_role',
      sql`${t.role} in ('editor','commenter','viewer')`,
    ),
  ],
);
export const comments = appSchema.table(
  'comments',
  {
    id: text('id').primaryKey(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    author: text('author').notNull(),
    authorUserId: text('author_user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    text: text('text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index('comments_document_created').on(t.documentId, t.createdAt, t.id),
    index('comments_author').on(t.authorUserId),
  ],
);
// Rollback compatibility only. Retirement: docs/adr/0003-retire-workspace-notifications.md.
export const notifications = appSchema.table(
  'notifications',
  {
    id: text('id').primaryKey(),
    email: text('email').notNull(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    read: boolean('read').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [index('notifications_recipient_created').on(t.email, t.createdAt)],
);
export const emailOutbox = appSchema.table(
  'email_outbox',
  {
    documentId: text('document_id').references(() => documents.id, {
      onDelete: 'cascade',
    }),
    id: text('id').primaryKey(),
    recipient: text('recipient').notNull(),
    subject: text('subject').notNull(),
    content: jsonb('content').$type<{ html: string; text: string }>().notNull(),
    attempts: integer('attempts').notNull().default(0),
    status: text('status').notNull().default('pending'),
    availableAt: timestamp('available_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    index('email_outbox_pending')
      .on(t.availableAt, t.createdAt, t.id)
      .where(sql`${t.status} in ('pending', 'sending')`),
    index('email_outbox_document').on(t.documentId),
    index('email_outbox_created').on(t.createdAt),
    check(
      'email_outbox_status',
      sql`${t.status} in ('pending', 'sending', 'sent', 'failed', 'cancelled')`,
    ),
    check(
      'email_outbox_attempts',
      sql`${t.attempts} >= 0 and ${t.attempts} <= 5`,
    ),
  ],
);

export const aiSharingReceipts = appSchema.table(
  'ai_sharing_receipts',
  {
    actorId: text('actor_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    actionId: text('action_id').notNull(),
    documentId: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    fingerprint: text('fingerprint').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.actorId, table.actionId] }),
    index('ai_sharing_receipts_expiry').on(table.expiresAt),
  ],
);
