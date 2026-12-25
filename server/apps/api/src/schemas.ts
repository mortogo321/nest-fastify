import { z } from 'zod';

// ---------- Requests ----------

/** PostgreSQL cannot save a text with a NUL character */
const Text = z.string().refine((text) => !text.includes('\0'), 'Must not contain NUL characters');

const Email = z.email().max(254);

export const Id = z.uuid();

export const Page = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  before: z.uuid().optional().describe('Only what is older than the one with this ID'),
});
export type Page = z.infer<typeof Page>;

export const SignUp = z.strictObject({
  email: Email,
  password: z.string().min(8).max(200),
  name: Text.trim().min(1).max(100),
});
export type SignUp = z.infer<typeof SignUp>;

export const SignIn = z.strictObject({
  email: Email,
  password: z.string().max(200),
});
export type SignIn = z.infer<typeof SignIn>;

export const Refresh = z.strictObject({ refreshToken: z.string().max(200) });
export type Refresh = z.infer<typeof Refresh>;

export const NewPayment = z.strictObject({
  amount: z.int().min(1).max(100_000_000).describe('In cents'),
  currency: z.enum(['USD', 'EUR', 'GBP', 'THB']),
  source: z.enum(['tok_visa', 'tok_declined']).describe('What to charge'),
  description: Text.max(200).default(''),
});
export type NewPayment = z.infer<typeof NewPayment>;

// ---------- Answers, for the documentation ----------

export const Tokens = z.object({
  accessToken: z.string(),
  refreshToken: z.string().describe('Works once'),
  expiresIn: z.int().describe('Seconds until the access token expires'),
});

export const User = z.object({
  id: z.uuid(),
  email: z.email(),
  name: z.string(),
  createdAt: z.iso.datetime(),
});

export const Payment = z.object({
  id: z.uuid(),
  status: z.enum(['pending', 'succeeded', 'declined', 'refunded']),
  amount: z.int().describe('In cents'),
  currency: z.string(),
  description: z.string(),
  createdAt: z.iso.datetime(),
});

export const Report = z.object({
  id: z.uuid(),
  status: z.enum(['pending', 'ready']),
  createdAt: z.iso.datetime(),
});

export const Notification = z.object({
  id: z.uuid(),
  subject: z.string(),
  text: z.string(),
  sentAt: z.iso.datetime(),
});
