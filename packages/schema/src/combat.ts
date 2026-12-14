import { z } from "zod";

export const CombatParticipantSchema = z.object({
  id: z.string().uuid(),
  encounterId: z.string().uuid(),
  tokenId: z.string().uuid(),
  initiative: z.number().int(),
});
export type CombatParticipant = z.infer<typeof CombatParticipantSchema>;

export const CombatEncounterSchema = z.object({
  id: z.string().uuid(),
  sceneId: z.string().uuid(),
  round: z.number().int().min(1),
  turnIndex: z.number().int().min(0),
  status: z.enum(["active", "ended"]),
  createdAt: z.string().datetime(),
});
export type CombatEncounter = z.infer<typeof CombatEncounterSchema>;

export const CombatEncounterWithParticipantsSchema = CombatEncounterSchema.extend({
  // Sorted by initiative descending - index 0 always acts first each round.
  participants: z.array(CombatParticipantSchema),
});
export type CombatEncounterWithParticipants = z.infer<typeof CombatEncounterWithParticipantsSchema>;

// initiative is optional on input - when omitted, the server rolls it
// (1d20 + the linked character's real initiative bonus), same as a real
// tabletop "roll initiative" call. Still accepted explicitly so a GM can
// override a specific combatant's result if the table wants that.
export const StartCombatInputSchema = z.object({
  participants: z
    .array(z.object({ tokenId: z.string().uuid(), initiative: z.number().int().optional() }))
    .min(1),
});
export type StartCombatInput = z.infer<typeof StartCombatInputSchema>;

export const AddCombatParticipantInputSchema = z.object({
  tokenId: z.string().uuid(),
  initiative: z.number().int().optional(),
});
export type AddCombatParticipantInput = z.infer<typeof AddCombatParticipantInputSchema>;
