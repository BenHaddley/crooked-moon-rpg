import { ABILITY_NAMES, SKILLS, SKILL_NAMES, type AbilityName, type SkillName } from "./character.js";

// Inline checks in a journal entry's body, written by the GM as
//
//   [[Investigation DC 13 | Search the desk | You find a brass key. | The drawer snaps shut on your fingers. | Poisoned 10]]
//
// i.e. roll and DC | label | success text | failure text | condition on
// failure (optional rounds). Everything after the roll is optional, so
// [[Perception DC 14]], [[DEX save DC 15 | Dodge the falling beam]] and
// [[STR check]] all work. A bracketed bit that doesn't start with a
// recognisable roll stays plain text.
//
// Players never receive the DC, the outcome texts or the condition: the
// journal route rewrites each check to its public form (roll and label)
// and the server resolves rolls against the stored body by index.

export interface JournalCheck {
  // Position among the valid checks in the body - how a roll names it.
  index: number;
  ability: AbilityName;
  skill: SkillName | null;
  savingThrow: boolean;
  dc: number | null;
  label: string;
  successText: string;
  failureText: string;
  failureCondition: string | null;
  failureConditionRounds: number | null;
}

export type JournalBodyPart = { type: "text"; text: string } | { type: "check"; check: JournalCheck };

const CHECK_PATTERN = /\[\[([^\[\]]+?)\]\]/g;

const ABILITY_ALIASES: Record<string, AbilityName> = Object.fromEntries(
  ABILITY_NAMES.flatMap((ability) => [
    [ability, ability],
    [ability.slice(0, 3), ability],
  ]),
);

function normalize(text: string): string {
  return text.toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ").trim();
}

export function parseRollSpec(spec: string): Pick<JournalCheck, "ability" | "skill" | "savingThrow" | "dc"> | null {
  let text = normalize(spec);
  let dc: number | null = null;
  const dcMatch = /(?:\bdc\s*)?(\d{1,2})$/.exec(text);
  if (dcMatch) {
    dc = Number(dcMatch[1]);
    if (dc < 1 || dc > 40) return null;
    text = text.slice(0, dcMatch.index).trim();
  }
  text = text.replace(/\bdc$/, "").trim();
  let savingThrow = false;
  if (/\b(save|saving throw)$/.test(text)) {
    savingThrow = true;
    text = text.replace(/\b(save|saving throw)$/, "").trim();
  } else {
    text = text.replace(/\bcheck$/, "").trim();
  }
  text = text.replace(/\s*\((str|dex|con|int|wis|cha)\)$/, "").trim();
  if (!text) return null;
  const ability = ABILITY_ALIASES[text];
  if (ability) return { ability, skill: null, savingThrow, dc };
  if (savingThrow) return null;
  const slug = text.replace(/ /g, "-");
  const skill = SKILL_NAMES.find((name) => name === slug);
  if (!skill) return null;
  return { ability: SKILLS[skill], skill, savingThrow: false, dc };
}

function stripPrefix(text: string, prefixes: string[]): string {
  const trimmed = text.trim();
  for (const prefix of prefixes) {
    if (trimmed.toLowerCase().startsWith(`${prefix}:`)) return trimmed.slice(prefix.length + 1).trim();
  }
  return trimmed;
}

function parseCondition(text: string): { name: string | null; rounds: number | null } {
  const cleaned = stripPrefix(text, ["condition", "effect"]);
  if (!cleaned || /^none$/i.test(cleaned)) return { name: null, rounds: null };
  const match = /^(.*?)(?:\s+(\d{1,4})(?:\s*rounds?)?)?$/i.exec(cleaned);
  const name = (match?.[1] ?? cleaned).trim().slice(0, 60);
  const rounds = match?.[2] ? Number(match[2]) : null;
  return { name: name || null, rounds: rounds && rounds > 0 ? rounds : null };
}

export function rollSpecName(check: Pick<JournalCheck, "ability" | "skill" | "savingThrow">): string {
  const abbr = check.ability.slice(0, 3).toUpperCase();
  if (check.savingThrow) return `${abbr} save`;
  if (check.skill) return check.skill.split("-").map((w) => (w === "of" ? w : w[0]!.toUpperCase() + w.slice(1))).join(" ");
  return `${abbr} check`;
}

export function splitJournalBody(body: string): JournalBodyPart[] {
  const parts: JournalBodyPart[] = [];
  let last = 0;
  let index = 0;
  for (const match of body.matchAll(CHECK_PATTERN)) {
    const [spec = "", label = "", success = "", failure = "", condition = ""] = match[1]!.split("|");
    const roll = parseRollSpec(spec);
    if (!roll) continue;
    if (match.index! > last) parts.push({ type: "text", text: body.slice(last, match.index) });
    const { name, rounds } = parseCondition(condition);
    parts.push({
      type: "check",
      check: {
        index: index++,
        ...roll,
        label: label.trim().slice(0, 80) || rollSpecName(roll),
        successText: stripPrefix(success, ["success", "on success"]),
        failureText: stripPrefix(failure, ["failure", "fail", "on failure"]),
        failureCondition: name,
        failureConditionRounds: name ? rounds : null,
      },
    });
    last = match.index! + match[0].length;
  }
  if (last < body.length) parts.push({ type: "text", text: body.slice(last) });
  return parts;
}

export function parseJournalChecks(body: string): JournalCheck[] {
  return splitJournalBody(body).flatMap((part) => (part.type === "check" ? [part.check] : []));
}

export function formatJournalCheck(check: Omit<JournalCheck, "index">): string {
  const segments = [`${rollSpecName(check)}${check.dc ? ` DC ${check.dc}` : ""}`, check.label, check.successText, check.failureText];
  if (check.failureCondition) segments.push(`${check.failureCondition}${check.failureConditionRounds ? ` ${check.failureConditionRounds}` : ""}`);
  while (segments.length > 1 && !segments[segments.length - 1]) segments.pop();
  return `[[${segments.map((s) => s.replace(/[|\[\]]/g, " ").replace(/\s*\n\s*/g, " ").trim()).join(" | ")}]]`;
}

// What players receive: each check keeps its roll and label (so it renders
// and keeps its index) but loses the DC, outcomes and condition.
export function publicJournalBody(body: string): string {
  return splitJournalBody(body)
    .map((part) => (part.type === "text" ? part.text : `[[${rollSpecName(part.check)} | ${part.check.label.replace(/[|\[\]]/g, " ")}]]`))
    .join("");
}
