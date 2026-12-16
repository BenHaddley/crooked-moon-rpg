import { z } from "zod";
import { AbilityNameSchema, SkillNameSchema } from "./character.js";

// A clickable spot on a scene's map ("Search the desk", "Force the door",
// "Resist the spores") that a player rolls a check or saving throw against.
// The DC, the outcome texts and the failure condition are GM-only until a
// roll reveals the outcome to whoever made it - players only ever receive
// the PublicSceneCheck shape.
export const SceneCheckSchema = z.object({
  id: z.string().uuid(),
  sceneId: z.string().uuid(),
  // Map cell coordinates, same space as tokens and dropped items.
  x: z.number(),
  y: z.number(),
  label: z.string().trim().min(1).max(80),
  // What players see before rolling ("A heavy oak desk, drawers locked").
  prompt: z.string().max(2000),
  ability: AbilityNameSchema,
  skill: SkillNameSchema.nullable(),
  savingThrow: z.boolean(),
  dc: z.number().int().min(1).max(40),
  successText: z.string().max(4000),
  failureText: z.string().max(4000),
  // A condition put on the roller's character when the check fails, e.g.
  // "Poisoned" for 10 rounds (null rounds = until removed).
  failureCondition: z.string().trim().max(60).nullable(),
  failureConditionRounds: z.number().int().min(1).max(1000).nullable(),
  // Hidden checks are GM-only: not drawn or sent to players until revealed.
  hidden: z.boolean(),
  // How close (in feet) a token must stand to try the check or help with
  // it; null = from anywhere on the map.
  rangeFeet: z.number().int().min(1).max(500).nullable(),
  // A hidden check that reveals itself when a character who can see it
  // comes within PASSIVE_NOTICE_FEET and has a passive score (10 + the
  // check's bonus) that meets its DC. GM-only.
  passiveReveal: z.boolean(),
  // Everyone in the party rolls once; the party succeeds if at least half
  // do (2024 group check). The outcome text then goes to the whole party.
  groupCheck: z.boolean(),
  // Set once the check is done with: the first success of an individual
  // check, or a group check's party result.
  resolvedAt: z.string().nullable(),
  resolvedSuccess: z.boolean().nullable(),
  createdAt: z.string(),
});
export type SceneCheck = z.infer<typeof SceneCheckSchema>;

// Passive Perception (or any passive skill) notices hidden checks with
// passiveReveal on from this close.
export const PASSIVE_NOTICE_FEET = 30;

// One character's try at a check - who and whether it worked. Public: the
// table sees who has searched what, never the DC or outcome text.
export const SceneCheckAttemptSchema = z.object({
  tokenId: z.string().uuid(),
  tokenName: z.string(),
  success: z.boolean().nullable(),
  at: z.string(),
});
export type SceneCheckAttempt = z.infer<typeof SceneCheckAttemptSchema>;

// What a player receives: enough to show the marker and roll it.
export const PublicSceneCheckSchema = SceneCheckSchema.pick({
  id: true,
  sceneId: true,
  x: true,
  y: true,
  label: true,
  prompt: true,
  ability: true,
  skill: true,
  savingThrow: true,
  rangeFeet: true,
  groupCheck: true,
  resolvedAt: true,
  resolvedSuccess: true,
}).extend({ attempts: z.array(SceneCheckAttemptSchema) });
export type PublicSceneCheck = z.infer<typeof PublicSceneCheckSchema>;

// The over-the-wire union: GMs get every field, players the public subset.
export const SceneCheckViewSchema = PublicSceneCheckSchema.merge(
  SceneCheckSchema.omit({ id: true, sceneId: true, x: true, y: true, label: true, prompt: true, ability: true, skill: true, savingThrow: true, rangeFeet: true, groupCheck: true, resolvedAt: true, resolvedSuccess: true }).partial(),
);
export type SceneCheckView = z.infer<typeof SceneCheckViewSchema>;

export const CreateSceneCheckInputSchema = z.object({
  x: z.number(),
  y: z.number(),
  label: z.string().trim().min(1).max(80),
  prompt: z.string().max(2000).default(""),
  ability: AbilityNameSchema,
  skill: SkillNameSchema.nullable().default(null),
  savingThrow: z.boolean().default(false),
  dc: z.number().int().min(1).max(40),
  successText: z.string().max(4000).default(""),
  failureText: z.string().max(4000).default(""),
  failureCondition: z.string().trim().max(60).nullable().default(null),
  failureConditionRounds: z.number().int().min(1).max(1000).nullable().default(null),
  hidden: z.boolean().default(false),
  rangeFeet: z.number().int().min(1).max(500).nullable().default(null),
  passiveReveal: z.boolean().default(false),
  groupCheck: z.boolean().default(false),
});
export type CreateSceneCheckInput = z.input<typeof CreateSceneCheckInputSchema>;

export const UpdateSceneCheckInputSchema = z.object({
  x: z.number(),
  y: z.number(),
  label: z.string().trim().min(1).max(80),
  prompt: z.string().max(2000),
  ability: AbilityNameSchema,
  skill: SkillNameSchema.nullable(),
  savingThrow: z.boolean(),
  dc: z.number().int().min(1).max(40),
  successText: z.string().max(4000),
  failureText: z.string().max(4000),
  failureCondition: z.string().trim().max(60).nullable(),
  failureConditionRounds: z.number().int().min(1).max(1000).nullable(),
  hidden: z.boolean(),
  rangeFeet: z.number().int().min(1).max(500).nullable(),
  passiveReveal: z.boolean(),
  groupCheck: z.boolean(),
}).partial();
export type UpdateSceneCheckInput = z.infer<typeof UpdateSceneCheckInputSchema>;

export function toPublicSceneCheck(check: SceneCheck, attempts: SceneCheckAttempt[]): PublicSceneCheck {
  const { id, sceneId, x, y, label, prompt, ability, skill, savingThrow, rangeFeet, groupCheck, resolvedAt, resolvedSuccess } = check;
  return { id, sceneId, x, y, label, prompt, ability, skill, savingThrow, rangeFeet, groupCheck, resolvedAt, resolvedSuccess, attempts };
}

// The GM's view: everything, plus the attempts.
export function toGmSceneCheck(check: SceneCheck, attempts: SceneCheckAttempt[]): SceneCheckView {
  return { ...check, attempts };
}

// The discovery log: every roll made against a map or journal check,
// newest first, shown in the Journal tab so clues aren't forgotten between
// sessions. outcomeText is only filled in for the GM, the player who made
// the roll, and (for a group check's party result) everyone.
export const CheckLogEntrySchema = z.object({
  id: z.string().uuid(),
  sceneId: z.string().uuid(),
  sceneName: z.string().nullable(),
  checkId: z.string(),
  label: z.string(),
  tokenName: z.string(),
  total: z.number().int().nullable(),
  dc: z.number().int().nullable(),
  success: z.boolean().nullable(),
  outcomeText: z.string().nullable(),
  conditionApplied: z.string().nullable(),
  helpedBy: z.string().nullable(),
  // A group check's party result rather than one character's roll.
  partyResult: z.boolean(),
  at: z.string(),
});
export type CheckLogEntry = z.infer<typeof CheckLogEntrySchema>;
