const path = require('path');
const dotenv = require('dotenv');
const { z } = require('zod');

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const isProduction = process.env.NODE_ENV === 'production';
const parseBoolean = (value, fallback) => value === undefined
  ? fallback
  : ['true', '1', 'yes', 'on'].includes(String(value).trim().toLowerCase());
const demoPasswordSchema = z.string().default('').refine(
  (value) => value.length === 0 || value.length >= 6,
  'Demo passwords must be empty or at least 6 characters long.',
);

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  JWT_SECRET: z.string().default(''),
  DB_PATH: z.string().min(1).default('urbanpulse.db'),
  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
  GEOCODER_USER_AGENT: z.string().trim().min(10).max(200)
    .default('UrbanPulse/1.0 (civic public-space mapping)'),
  ROUTING_BASE_URL: z.string().url().default('https://routing.openstreetmap.de/routed-foot'),
  AI_PROVIDER: z.enum(['rules', 'gemini']).default('rules'),
  GEMINI_API_KEY: z.string().default(''),
  DEMO_CITIZEN_PASSWORD: demoPasswordSchema,
  DEMO_NGO_PASSWORD: demoPasswordSchema,
  DEMO_AUTHORITY_PASSWORD: demoPasswordSchema,
  ADMIN_EMAIL: z.string().trim().email().default('admin@urbanpulse.com'),
  DEMO_ADMIN_PASSWORD: demoPasswordSchema,
  SEED_DEMO_DATA: z.preprocess(
    (value) => parseBoolean(value, !isProduction),
    z.boolean(),
  ),
  SEED_DEMO_ACCOUNTS: z.preprocess(
    (value) => parseBoolean(value, !isProduction),
    z.boolean(),
  ),
});

const result = envSchema.safeParse(process.env);
if (!result.success) {
  console.error('Invalid environment configuration:', result.error.issues);
  throw new Error('Please correct the environment configuration before starting UrbanPulse.');
}

const env = result.data;
if (env.JWT_SECRET.length < 32) {
  const message = isProduction
    ? 'Production JWT_SECRET must be at least 32 characters long.'
    : 'JWT_SECRET must be at least 32 characters long.';
  console.error(message);
  throw new Error(message);
}
const projectRoot = path.resolve(__dirname, '..');

module.exports = {
  isProduction,
  port: env.PORT,
  jwtSecret: env.JWT_SECRET,
  databasePath: path.isAbsolute(env.DB_PATH)
    ? env.DB_PATH
    : path.resolve(projectRoot, env.DB_PATH),
  frontendUrl: env.FRONTEND_URL,
  geocoderUserAgent: env.GEOCODER_USER_AGENT,
  routingBaseUrl: env.ROUTING_BASE_URL,
  aiProvider: env.AI_PROVIDER,
  geminiApiKey: env.GEMINI_API_KEY,
  demoPasswords: {
    citizen: env.DEMO_CITIZEN_PASSWORD,
    ngo: env.DEMO_NGO_PASSWORD,
    authority: env.DEMO_AUTHORITY_PASSWORD,
    admin: env.DEMO_ADMIN_PASSWORD,
  },
  adminEmail: env.ADMIN_EMAIL.toLowerCase(),
  seedDemoData: env.SEED_DEMO_DATA,
  seedDemoAccounts: env.SEED_DEMO_ACCOUNTS,
};
