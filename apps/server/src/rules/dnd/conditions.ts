// The fifteen conditions of the D&D 5e 2024 rules (SRD 5.2, CC-BY-4.0),
// summarised. Used by the SRD importer to build rules/srd-5.2/conditions.json
// and by the sheet/combat code to know which conditions exist.

export interface SrdCondition {
  slug: string;
  name: string;
  summary: string;
  effects: string[];
}

export const SRD_CONDITIONS: SrdCondition[] = [
  {
    slug: "blinded", name: "Blinded", summary: "You can't see.",
    effects: [
      "You can't see, and you automatically fail any ability check that requires sight.",
      "Attack rolls against you have Advantage, and your attack rolls have Disadvantage.",
    ],
  },
  {
    slug: "charmed", name: "Charmed", summary: "You can't harm the creature that charmed you.",
    effects: [
      "You can't attack the charmer or target it with damaging abilities or magical effects.",
      "The charmer has Advantage on any ability check to interact with you socially.",
    ],
  },
  {
    slug: "deafened", name: "Deafened", summary: "You can't hear.",
    effects: ["You can't hear, and you automatically fail any ability check that requires hearing."],
  },
  {
    slug: "exhaustion", name: "Exhaustion", summary: "Cumulative fatigue measured in levels 1 to 6.",
    effects: [
      "Each time you gain this condition you gain 1 Exhaustion level; you die at level 6.",
      "Your D20 Tests are reduced by 2 times your Exhaustion level.",
      "Your Speed is reduced by 5 feet times your Exhaustion level.",
      "Finishing a Long Rest removes 1 Exhaustion level; the condition ends at level 0.",
    ],
  },
  {
    slug: "frightened", name: "Frightened", summary: "Fear of a source hampers you.",
    effects: [
      "You have Disadvantage on ability checks and attack rolls while the source of fear is within line of sight.",
      "You can't willingly move closer to the source of fear.",
    ],
  },
  {
    slug: "grappled", name: "Grappled", summary: "Something is holding you in place.",
    effects: [
      "Your Speed is 0 and can't increase.",
      "You have Disadvantage on attack rolls against any target other than the grappler.",
      "The grappler can drag or carry you when it moves, but every foot of movement costs it 1 extra foot unless you are Tiny or two or more sizes smaller than it.",
    ],
  },
  {
    slug: "incapacitated", name: "Incapacitated", summary: "You can't act.",
    effects: [
      "You can't take any action, Bonus Action or Reaction.",
      "Your Concentration is broken and you can't speak.",
      "If you're Incapacitated when you roll Initiative, you have Disadvantage on the roll.",
    ],
  },
  {
    slug: "invisible", name: "Invisible", summary: "You can't be seen.",
    effects: [
      "If you're Invisible when you roll Initiative, you have Advantage on the roll.",
      "You aren't affected by any effect that requires its target to be seen unless its creator can somehow see you; anything you wear or carry is also concealed.",
      "Attack rolls against you have Disadvantage, and your attack rolls have Advantage, unless the other creature can somehow see you.",
    ],
  },
  {
    slug: "paralyzed", name: "Paralyzed", summary: "You're frozen in place.",
    effects: [
      "You have the Incapacitated condition and your Speed is 0 and can't increase.",
      "You automatically fail Strength and Dexterity saving throws.",
      "Attack rolls against you have Advantage, and any hit from within 5 feet is a Critical Hit.",
    ],
  },
  {
    slug: "petrified", name: "Petrified", summary: "You've been turned to stone or another inanimate substance.",
    effects: [
      "You and your non-magical gear become a solid inanimate substance; your weight increases tenfold and you stop aging.",
      "You have the Incapacitated condition and your Speed is 0 and can't increase.",
      "Attack rolls against you have Advantage, and you automatically fail Strength and Dexterity saving throws.",
      "You have Resistance to all damage and Immunity to the Poisoned condition.",
    ],
  },
  {
    slug: "poisoned", name: "Poisoned", summary: "You feel sick.",
    effects: ["You have Disadvantage on attack rolls and ability checks."],
  },
  {
    slug: "prone", name: "Prone", summary: "You're lying on the ground.",
    effects: [
      "Your only movement options are to crawl or to spend half your Speed (rounded down) to stand up.",
      "You have Disadvantage on attack rolls.",
      "Attack rolls against you have Advantage if the attacker is within 5 feet of you; otherwise they have Disadvantage.",
    ],
  },
  {
    slug: "restrained", name: "Restrained", summary: "You're bound or entangled.",
    effects: [
      "Your Speed is 0 and can't increase.",
      "Attack rolls against you have Advantage, and your attack rolls have Disadvantage.",
      "You have Disadvantage on Dexterity saving throws.",
    ],
  },
  {
    slug: "stunned", name: "Stunned", summary: "You're reeling and can't act.",
    effects: [
      "You have the Incapacitated condition.",
      "You automatically fail Strength and Dexterity saving throws.",
      "Attack rolls against you have Advantage.",
    ],
  },
  {
    slug: "unconscious", name: "Unconscious", summary: "You're knocked out or asleep.",
    effects: [
      "You have the Incapacitated and Prone conditions, and you drop whatever you're holding.",
      "Your Speed is 0 and can't increase.",
      "Attack rolls against you have Advantage, and you automatically fail Strength and Dexterity saving throws.",
      "Any hit from within 5 feet of you is a Critical Hit, and you're unaware of your surroundings.",
    ],
  },
];

export const CONDITION_NAMES = SRD_CONDITIONS.map((c) => c.name);
