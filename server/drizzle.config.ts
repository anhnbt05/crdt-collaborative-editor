export default {
  dialect: 'postgresql',
  schema: ['./src/infrastructure/database/schema.ts', './src/infrastructure/database/searchSchema.ts'],
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_DIRECT_URL ?? process.env.DATABASE_URL ?? '' },
  schemaFilter: ['syncwrite'],
};
