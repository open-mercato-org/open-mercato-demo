import { z } from 'zod'

export const draftInputSchema = z.object({
  subject: z.string().trim().min(1).max(300),
  body: z.string().trim().min(1).max(20000),
})

export const agentModeInputSchema = z.object({ mode: z.enum(['scripted', 'llm']) })

export const orderIdSchema = z.string().uuid()

export type DraftInput = z.infer<typeof draftInputSchema>
