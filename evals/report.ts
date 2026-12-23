import { z } from 'zod';

export const areas = [
 'Evidence retrieval', 'Legal retrieval', 'Medical extraction', 'Client intake',
 'Intake summary', 'Matter AI', 'Legal drafting', 'Workflow safeguards',
] as const;

export const reportSchema = z.object({
 schemaVersion: z.literal(1),
 id: z.string(),
 at: z.iso.datetime(),
 mode: z.enum(['offline', 'live']),
 dataset: z.string(),
 sourceDigest: z.string(),
 corpus: z.string(),
 model: z.string(),
 cases: z.array(z.object({
  id: z.string(),
  title: z.string(),
  area: z.enum(areas),
  status: z.enum(['pass', 'fail', 'blocked', 'error', 'skipped']),
  input: z.unknown(),
  output: z.unknown().optional(),
  checks: z.array(z.object({ name: z.string(), expected: z.unknown(), observed: z.unknown(), pass: z.boolean() })),
  metrics: z.record(z.string(), z.number()).optional(),
  error: z.string().optional(),
  rubric: z.array(z.string()).optional(),
 })).max(300),
});

export type EvalReport = z.infer<typeof reportSchema>;
export type EvalCase = EvalReport['cases'][number];
export type Check = EvalCase['checks'][number];
