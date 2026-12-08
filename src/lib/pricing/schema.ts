import { z } from 'zod';
import { allowedFeatureKeys, type ComplexityLevel, type ProjectType } from './config';
import { MAX_CHAT_MESSAGES, MAX_USER_MESSAGE_CHARS, MAX_ASSISTANT_MESSAGE_CHARS, MAX_CONVERSATION_CHARS } from '@/lib/chat/history';

export const projectTypeSchema = z.enum([
  'landing_page',
  'company_profile',
  'portfolio',
  'web_app',
  'mobile_app',
  'ai_chatbot',
]);

export const complexitySchema = z.enum(['simple', 'medium', 'complex']);

export const projectAnalysisSchema = z.object({
  project_type: projectTypeSchema,
  complexity: complexitySchema,
  features: z.array(z.string().max(160)).max(32).default([]),
  detected_feature_keys: z.array(z.enum(allowedFeatureKeys)).max(32).default([]),
  summary: z.string().max(2000),
  questions: z.array(z.string().max(300)).max(6).default([]),
}).strict();

export type ProjectAnalysis = z.infer<typeof projectAnalysisSchema> & {
  project_type: ProjectType;
  complexity: ComplexityLevel;
};

export const contactSchema = z.object({
  name: z.string().trim().min(2, 'Nama minimal 2 karakter.').max(120, 'Nama maksimal 120 karakter.'),
  email: z.string().trim().email('Email tidak valid.').max(180, 'Email terlalu panjang.'),
  subject: z.string().trim().min(3, 'Subject minimal 3 karakter.').max(160, 'Subject maksimal 160 karakter.'),
  message: z.string().trim().min(10, 'Pesan minimal 10 karakter.').max(3000, 'Pesan maksimal 3000 karakter.'),
});

export type ContactPayload = z.infer<typeof contactSchema>;

export const contactRequestSchema = contactSchema.extend({
  company: z.string().max(200).optional(),
  formStartedAt: z.number().int().positive().refine(value => {
    const elapsed = Date.now() - value;
    return elapsed >= 2500 && elapsed <= 86_400_000;
  }, 'Timestamp form tidak valid.'),
}).strict();

export const chatRequestSchema = z.object({
  message: z.string().trim().min(3).max(MAX_USER_MESSAGE_CHARS).optional(),
  messages: z.array(z.discriminatedUnion('role', [
    z.object({ role: z.literal('user'), content: z.string().trim().min(1).max(MAX_USER_MESSAGE_CHARS) }).strict(),
    z.object({ role: z.literal('assistant'), content: z.string().trim().min(1).max(MAX_ASSISTANT_MESSAGE_CHARS) }).strict(),
  ])).min(1).max(MAX_CHAT_MESSAGES).optional(),
  language: z.enum(['id', 'en']).optional(),
}).strict().superRefine((body, context) => {
  if ((!body.message && !body.messages) || (body.message && body.messages)) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Isi message atau messages.' });
  }
  if (body.messages && body.messages.at(-1)?.role !== 'user') {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Pesan terakhir harus dari user.' });
  }
  if ((body.messages?.reduce((total, message) => total + message.content.length, 0) ?? 0) > MAX_CONVERSATION_CHARS) {
    context.addIssue({ code: z.ZodIssueCode.custom, message: 'Riwayat percakapan terlalu panjang.' });
  }
});
