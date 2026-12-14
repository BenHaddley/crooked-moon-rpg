# Known Issues and Errata

[⬅ Home](../Home.md)

> Source: community Foundry VTT system [`DimitroffVodka/crows_playtest`](https://github.com/DimitroffVodka/crows_playtest) (`playtest-2` branch) — its developer cross-validated 437 transcribed YAML documents against the official card/book markdown and kept a discrepancy log (`docs/discrepancies/`), plus a separate log of places the **Playtest 2 rulebook disagrees with itself** (`docs/discrepancies/playtest-2-source-issues.md`, dated 2026-08-20) and a rules-breakdown "Ambiguities and source errors" section (`docs/RULES-BREAKDOWN.md` §12, dated 2026-08-22, sourced from the actual PT2 rulebook master markdown). This page collects the parts of that log worth knowing when building the app — genuine rulebook bugs/ambiguities, not just transcription slips. Citations (`R:`, `C:`, `L####`) are to the rulebook line numbers as that repo's own docs cite them; verify against the real PDF where it matters.

## PT2 rulebook self-contradictions (highest confidence — found by directly comparing the PT2 book to itself)

**Chaos Count is dead terminology.** Playtest 1 tracked backlash risk with a GM-secret, world-level accumulating "chaos count." Playtest 2 replaced it with a **per-cast chaos roll**: on a non-doom tier-1 casting, roll 1d6, and a 1 triggers a backlash (see [Core Rules](Core-Rules.md) / Magic). But all **six Discipline Mastery traits** in the Characters Book (Alteration, Benefaction, Conjuration, Elemental, Illusion, Necromancy Mastery) still reference "the chaos count" by name in their printed text — stale PT1 phrasing MCDM didn't update. The intended PT2 reading: *rank 0–1 spells of your discipline don't trigger a chaos roll* (their second clause, about treating higher-rank spells as lower-rank for backlash purposes, still applies as written).

**Elemental Mastery names the wrong discipline — and has for two playtests running.** Its body text grants a bonus to "conjuration spells," not elemental ones — the only one of the six Mastery traits with a mismatched discipline name. This exact bug was flagged after Playtest 1 and **MCDM did not fix it for Playtest 2**. Taken literally it's a trait that does nothing for the elementalist who takes it — recommend implementing it as **elemental** (matching the trait's own name/tree) rather than preserving the typo, unlike the project's usual "preserve MCDM's canonical typos" policy.

## Ambiguities (rules text is unclear, needs a ruling)

- **Wound/speed penalty (`R:524`, `L538`).** *"For each slot occupied by a wound and an item, your speed is reduced by 1 (to a minimum of 0)."* Read as "every occupied slot," a fully-packed but unwounded PC would already be at 0 speed (5 base, 10 backpack slots) — almost certainly not intended. The wound-only reading (only wounded slots reduce speed) is the sane interpretation, but the sentence doesn't say that outright.
- **Travel role naming.** The travel procedure calls it "**providers**," the role list calls it "**Tracker**," and the Miasma effects table calls it "the **forage** role" — three names for what appears to be the same one role.
- **Expertise vs. double bane ordering.** A double bane shifts a result down one tier; an expertise shifts it up one tier. No rule text says whether they simply cancel out when both apply to the same test.
- **Background expertise-use count.** The general creation rule says "each background gives you 1 use in some expertises," but individual background entries print parentheticals like "Benefaction (2 uses)" — unclear whether that's the *total* granted or an *addition* on top of the base 1.
- **Counter damage vs. Armor Defense.** The Counter reaction deals "the tier 2 result of the weapon" — the text doesn't say whether the target's AD applies to it normally.
- **Greed Bonus scope.** The bonus (+30%/+20%/+10% treasure value in a dungeon's first 3 DTs) explicitly extends to "another group of PCs played by the same players" — implying it's tracked per-player-group across characters and campaigns, not just per active party, which has UI/data-model implications if implemented literally.
- **Harvest yield.** The rest-activity rule describes corpse harvesting as yielding generic "parts," but the crafting section still describes "monster organs and vials of blood" — the changelog says parts are now generic, so the crafting-section wording looks like unrevised leftover text.

## Source typos (preserve or note, per the project's copyright-safe policy — see [Home](../Home.md))

- `L2709` — a trait-tree heading is spelled "**Blackmsithing**" (should be Blacksmithing).
- Backlash table (`L1587–1673`): row `62–64` overlaps row `61–62` (likely meant `63–64`); the row at `51–52` references a "**Might** RR" — Might isn't one of the three characteristics (Agility/Mind/Strength) in this edition, most likely meant to be Strength.
- `unarmed-t4-c1` trait name: printed as "Bashing Benefts" in at least one markdown extraction pass — almost certainly "Bashing Benefits" (missing letter).
- `slashing-t2-c3` trait name: extraction discrepancy between "Intercepting Blade" and "Interceding Blade" — needs a direct PDF check, not yet resolved either way.

## Historical (Playtest 1) issues — likely already fixed, listed for awareness only

The developer's original PT1 cross-validation pass (2026-05-26) also caught several **mechanical** (not just spelling) bugs in the transcribed data itself, separate from rulebook-authoring bugs above: `bone-capture`/`minor-curse` tier effects reported as swapped between the two spell cards, `minor-healing`/`repair`/`light` spell effect-band values reported wrong, and a `rage-potion` cost reported as 50 gc instead of the correct 250 gc. **The [Spellbooks](Spellbooks.md) and [Gear/Consumables](Gear-Consumables-and-Loot.md) pages in this wiki reflect the current state of that data as of the `playtest-2` branch**, which already shows the corrected values (Rage Potion is listed there at 250 gc, and the bone-capture/minor-curse effects read as distinct rather than obviously swapped) — so these look resolved, but weren't independently re-verified against the source PDF in this pass.

## This app's own trait data is corrupted (not from the community-repo log above — found directly in this repo's `rules/playtest2/traits.json`)

Separate from everything above: roughly **115 of the 276 trait entries already seeded into this app's compendium (~42%, spread across 23 of the 26 trait trees) have garbled `effect` text** — the classic "two-column PDF, single-column OCR" artifact, where lines from adjacent columns get interleaved character-by-character instead of read in order. Confirmed by direct inspection, e.g. the Unarmed tree's own starting trait:

> `trait.unarmed-pack-a-punch` ("Pack a Punch"), stored effect text: *"r you, an empty hand slot is n unarmed strike that deals 2 S or A dam on a tier 2 result the nd 4 + S or A dam on a tier 3 c sult. This unarmed strike has the Light weapon property."*

De-garbled by hand it clearly reads as something like *"While you have an empty hand slot free, your unarmed strike deals 2 + S or A damage on a tier 2 result and 4 + S or A damage on a tier 3 result. This unarmed strike has the Light weapon property."* — but that's an inference, not a verified transcription; don't trust it as gospel. Notably this is a **third, different** set of numbers from both the PT1 community-repo wording quoted in [Weapons](Weapons.md) ("adds bonus damage = Agility or Strength on a tier-3 hit only") and this repo's own tree-name typo "Blackmsithing" already documented above under source typos — the same typo shows up verbatim as this JSON's own `tree` field for the Blacksmithing entries, strongly suggesting this JSON was built from the same/a similar OCR pass that produced that error, not hand-transcribed.

**Scope by tree** (entries with the interleaving pattern, out of however many that tree has): Pets 10, Camping 9, Thievery 8, Alteration 7, Necromancy 7, Unarmed 7, Leverage 6, Travel 6, Bashing 5, Benefaction 5, Blacksmithing 5, Illusion 5, Stabbing 5, Alchemy 4, Archery 4, Armor 4, Elemental 4, Knowledge 4, Chopping 3, Conjuration 2, Reputation 2, Slashing 2, Enchantment 1.

This wasn't caught earlier because nothing in the app currently displays raw `effect` text prominently enough for a garbled string to be obviously wrong at a glance - a spot-check like the one that found "Pack a Punch" above is the only way it surfaces. Regenerating `traits.json` cleanly from this wiki's own carefully-paraphrased [Trait Trees](Trait-Trees.md) page (rather than re-running whatever OCR pass produced the original JSON) is the real fix, once that page is settled - it's a big, mechanical re-derivation task in its own right, not something to fold into a quick pass.

## What this means for the app

None of the above blocks implementation — each has a clear intended reading. But don't hardcode "chaos count" as a mechanic, implement Elemental Mastery against "elemental" rather than the printed "conjuration," and flag the ambiguous items above (wound/speed, expertise-vs-bane ordering, background expertise counts) as places to special-case or make configurable rather than assuming a single obviously-correct behavior. And don't trust `rules/playtest2/traits.json`'s `effect` text at face value for any trait until it's been re-derived from this wiki's Trait Trees page — treat a garbled-looking string as a sign to go check the real source, not as the source itself.
