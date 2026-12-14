# Spellbooks

[⬅ Home](../Home.md)

> Source: community Foundry VTT system [`DimitroffVodka/crows_playtest`](https://github.com/DimitroffVodka/crows_playtest) (`playtest-2` branch), `src/packs/crows-spellbooks/*.yaml` — 25 spells across the 6 disciplines. Like [Backgrounds](Backgrounds.md), this pack's last edit is dated 2026-05-26 (Playtest 1) and hasn't been independently reconfirmed against the Playtest 2 packet, though the core casting rules it depends on (Mind test, tiered effect bands, usage dice, rank 0–5) are confirmed current per [Core Rules](Core-Rules.md). **M** = Mind. AoE column blank means single-target/no area.

| Spell | Discipline | Rank | Cast Type | Target | Range | AoE | Duration | Tier 1 | Tier 2 | Tier 3 | UD | Cost |
|---|---|---:|---|---|---|---|---|---|---|---|---:|---:|
| Spark | Elemental | 0 | Attack | 2 targets | ranged 5 | — | instant | — | 1+M damage | 3+M damage | 1 | 250 gc |
| Fire Lance | Elemental | 0 | Attack | 1 creature | ranged 10 | — | instant | — | 4+M damage | 8+M damage | 1 | 250 gc |
| Fire Hands | Elemental | 0 | Attack | 1 creature | melee 1 | — | instant | — | 4+M damage | 8+M damage | 1 | 250 gc |
| Stream | Elemental | 0 | Attack | All creatures | ranged 1 | line 5×1 | instant | 0 damage | 2+M damage | 4+M damage | 1 | 250 gc |
| Thunder | Elemental | 0 | Attack | 1 creature | ranged 5 | — | instant | — | 2+M damage, push 1 | 4+M damage, push 2 | 1 | 250 gc |
| Create Water | Elemental | 0 | Maneuver | 1 vessel/area | ranged 10 | — | instant | 1 gallon | 5 gallons | 10 gallons | 1 | 250 gc |
| Bone Capture | Necromancy | 0 | Attack | 1 creature | ranged 5 | — | instant | No effect | 2+M damage | 4+M damage; Prone | 1 | 250 gc |
| Minor Curse | Necromancy | 0 | Action | 1 creature | melee 1 | — | instant | No effect | Boned | Twice Boned | 1 | 250 gc |
| Monster Sense | Necromancy | 0 | Maneuver | Self | self | aura 1 | 1 UD | Detect within 1 sq | Detect within 5 sq | Detect within 10 sq | 1 | 250 gc |
| Corrupt | Necromancy | 1 | Attack | 1 creature | ranged 5 | — | instant | — | 4+M damage; Boned | 8+M damage; Boned twice | 1 | 500 gc |
| Deadspeech | Necromancy | 1 | Maneuver | 1 corpse | melee 1 | — | end of DT | 1 honest answer | 3 honest answers | 5 honest answers | 1 | 500 gc |
| Minor Blessing | Benefaction | 0 | Action | 1 creature | melee 1 | — | instant | No effect | Blessed | Blessed twice | 1 | 250 gc |
| Minor Healing | Benefaction | 0 | Maneuver | 1 creature | melee 1 | — | instant | 1+M Stamina | 2+M Stamina | 4+M Stamina | 1 | 250 gc |
| Minor Ward | Benefaction | 0 | Maneuver | 1 creature | melee 1 | — | instant | No effect | 1+M AD | 3+M AD | 1 | 250 gc |
| Repair | Alteration | 0 | Maneuver | 1 object | melee 1 | — | instant | 1+M Stamina | 4+M Stamina | 8+M Stamina | 1 | 250 gc |
| Take Shape | Alteration | 0 | Maneuver | Self | self | — | 1 UD | Look-alike only, own size | Look-alike only, own size | Gain their size/speed/Stamina | 1 | 250 gc |
| Animal Form | Alteration | 0 | Maneuver | Self | self | — | 1 UD | Tier-0 animal form | Tier-2 animal form | Tier-4 animal form | 1 | 250 gc |
| Shrink | Alteration | 1 | Maneuver | 1 creature | melee 1 | — | 1 UD | No change | −1 size, weapon dmg −2 | −2 size, weapon dmg −4 | 1 | 500 gc |
| Stubborn Object | Alteration | 1 | Maneuver | 1 object | melee 1 | — | 1 UD | Fixed vs Str 2+ | Fixed vs Str 3+ | Fixed vs Str 4+ | 1 | 500 gc |
| Light | Illusion | 0 | Maneuver | 1 object | melee 1 | — | 1 UD | bright 0 / dim 5 | bright 5 / dim 5 | bright 10 / dim 10 | 1 | 250 gc |
| Minor Phantasm | Illusion | 0 | Maneuver | 1 space | ranged 10 | — | 1 UD | Tiny image | Small image | Medium image | 1 | 250 gc |
| Cacophony | Illusion | 0 | Maneuver | 1 square | ranged 10 | — | 1 UD | No effect | Heard 5+M sq away | Heard 10+M sq away | 1 | 250 gc |
| Jaunt | Conjuration | 0 | Maneuver | Self | self | — | instant | No effect | 5+M squares | 10+M squares | 1 | 250 gc |
| Teleport Object | Conjuration | 0 | Maneuver | 1 object | ranged 10 | — | instant | No effect | 5+M squares | 10+M squares | 1 | 250 gc |
| Summon Object | Conjuration | 0 | Maneuver | Self | self | — | 1 UD | Object ≤10 gc | Object ≤50 gc | Object ≤100 gc | 1 | 250 gc |

## Note on "Boned"

Bone Capture and Minor Curse (above) apply a condition called **Boned**. The current wiki's [Character and Inventory](Character-and-Inventory.md) page flags "Boned" as **not a real PT2 condition** ("a stray community-repo term" from an earlier, wrong-source draft of this wiki) — and the confirmed PT2-sourced condition list in [Core Rules](Core-Rules.md) (Blessed, Grabbed, Prone, Vulnerable, Unconscious, Weakened) backs that up; Boned isn't among them. The same community repo also carries a full PT1-era rules-reference entry defining Boned as a cumulative condition that cancels 1-for-1 with Blessed. Read together, this strongly suggests **Boned existed in Playtest 1 and was cut for Playtest 2** — and these two spell cards are stale PT1 text that hasn't been updated to whatever Playtest 2 replaced it with (unconfirmed — check the source PDF).
