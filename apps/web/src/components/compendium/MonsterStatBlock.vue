<script setup lang="ts">
import { computed } from "vue";
import type { CompendiumEntry } from "@crooked-moon/schema";
import RichText from "./RichText.js";
import EntryLink from "./EntryLink.vue";
import { ABILITY_NAMES, abilityAbbr, abilityMod, monsterData, signed, titleize, type NamedText } from "./compendium.js";

const props = defineProps<{ entry: CompendiumEntry }>();
const m = computed(() => monsterData(props.entry));

const typeLine = computed(() => {
  const d = m.value;
  const tags = d.creatureTags?.length ? ` (${d.creatureTags.join(", ")})` : "";
  return `${d.size} ${d.creatureType}${tags}, ${d.alignment}`;
});
const speed = computed(() => {
  const s = m.value.speed ?? {};
  const parts = Object.entries(s).map(([k, v]) => (k === "walk" ? `${v} ft.` : `${k} ${v} ft.`));
  if (!("walk" in s) && parts.length) parts.unshift("0 ft.");
  return parts.join(", ") || "—";
});
const abilityRows = computed(() =>
  ABILITY_NAMES.map((a) => {
    const score = m.value.abilities?.[a] ?? 10;
    const mod = abilityMod(score);
    return { a, score, mod, save: m.value.savingThrows?.[a] ?? mod };
  }),
);
const skills = computed(() =>
  Object.entries(m.value.skills ?? {}).map(([k, v]) => `${titleize(k)} ${signed(v)}`).join(", "),
);
const initiative = computed(() => {
  const bonus = m.value.initiativeBonus ?? abilityMod(m.value.abilities?.dexterity ?? 10);
  return `${signed(bonus)} (${10 + bonus})`;
});
const list = (v: string[] | undefined) => (v ?? []).map(titleize).join(", ");
const sections = computed(() => {
  const d = m.value;
  const out: { title: string; intro?: string; items: NamedText[] }[] = [];
  if (d.traits?.length) out.push({ title: "Traits", items: d.traits });
  if (d.actions?.length) out.push({ title: "Actions", items: d.actions });
  if (d.bonusActions?.length) out.push({ title: "Bonus Actions", items: d.bonusActions });
  if (d.reactions?.length) out.push({ title: "Reactions", items: d.reactions });
  if (d.legendaryActions?.actions?.length || d.legendaryActions?.text) {
    out.push({
      title: "Legendary Actions",
      intro: d.legendaryActions.text || `Legendary Action Uses: ${d.legendaryActions.uses}.`,
      items: d.legendaryActions.actions ?? [],
    });
  }
  if (d.lair && (d.lair.text || d.lair.actions?.length)) out.push({ title: "Lair", intro: d.lair.text, items: d.lair.actions ?? [] });
  return out;
});
</script>

<template>
  <div class="stat-block">
    <p class="sb-type">{{ typeLine }}</p>
    <div class="sb-rule" />
    <dl class="sb-core">
      <div><dt>Armor Class</dt><dd>{{ m.armorClass }}<span v-if="m.armorDetail"> ({{ m.armorDetail }})</span></dd></div>
      <div><dt>Initiative</dt><dd>{{ initiative }}</dd></div>
      <div><dt>Hit Points</dt><dd>{{ m.hitPoints }}<span v-if="m.hitDice"> ({{ m.hitDice }})</span></dd></div>
      <div><dt>Speed</dt><dd>{{ speed }}<span v-if="m.speedNote">; {{ m.speedNote }}</span></dd></div>
    </dl>
    <div class="sb-rule" />
    <div class="sb-abilities" role="table" aria-label="Ability scores">
      <div v-for="n in 3" :key="'legend' + n" class="sb-ability-legend muted" aria-hidden="true"><span /><span /><span>mod</span><span>save</span></div>
      <div v-for="row in abilityRows" :key="row.a" class="sb-ability" role="row">
        <span class="sb-abbr" role="rowheader">{{ abilityAbbr(row.a) }}</span>
        <span class="sb-score" role="cell" :title="`Score ${row.score}`">{{ row.score }}</span>
        <span class="sb-mod" role="cell" title="Modifier">{{ signed(row.mod) }}</span>
        <span class="sb-save" role="cell" title="Saving throw" :class="{ prof: row.save !== row.mod }">{{ signed(row.save) }}</span>
      </div>
    </div>
    <div class="sb-rule" />
    <dl class="sb-details">
      <div v-if="skills"><dt>Skills</dt><dd>{{ skills }}</dd></div>
      <div v-if="m.damageVulnerabilities?.length"><dt>Vulnerabilities</dt><dd>{{ list(m.damageVulnerabilities) }}</dd></div>
      <div v-if="m.damageResistances?.length || m.resistanceNote">
        <dt>Resistances</dt><dd>{{ list(m.damageResistances) }}<span v-if="m.resistanceNote"> ({{ m.resistanceNote }})</span></dd>
      </div>
      <div v-if="m.damageImmunities?.length || m.conditionImmunities?.length">
        <dt>Immunities</dt>
        <dd>
          {{ list(m.damageImmunities) }}<template v-if="m.damageImmunities?.length && m.conditionImmunities?.length">; </template>
          <template v-for="(c, i) in m.conditionImmunities ?? []" :key="c"><template v-if="i">, </template><EntryLink type="condition" :slug="c" :label="titleize(c)" /></template>
          <span v-if="m.conditionImmunityNote"> ({{ m.conditionImmunityNote }})</span>
        </dd>
      </div>
      <div><dt>Senses</dt><dd>{{ m.senses || "—" }}</dd></div>
      <div><dt>Languages</dt><dd>{{ m.languages || "—" }}</dd></div>
      <div>
        <dt>CR</dt>
        <dd>{{ m.challengeRating }} (XP {{ m.experiencePoints?.toLocaleString() }}; PB {{ signed(m.proficiencyBonus ?? 2) }})</dd>
      </div>
    </dl>

    <section v-for="s in sections" :key="s.title" class="sb-section">
      <h3>{{ s.title }}</h3>
      <RichText v-if="s.intro" class="sb-intro" :text="s.intro" :self-id="entry.id" />
      <RichText v-for="(a, i) in s.items" :key="a.name + i" class="sb-action" :lead="a.name + '.'" :text="a.text" :self-id="entry.id" />
    </section>

    <section v-if="m.familiar || m.familiarRules" class="sb-section sb-familiar">
      <h3>Familiar</h3>
      <p v-if="m.familiar && !m.familiarRules">This creature can be bonded as a familiar.</p>
      <RichText v-if="m.familiarRules" :text="m.familiarRules" :self-id="entry.id" />
    </section>
  </div>
</template>

<style scoped>
.stat-block {
  padding: 1rem 1.1rem 1.2rem;
  border: 1px solid #5b4323;
  border-top: 3px solid #a3702a;
  border-bottom: 3px solid #a3702a;
  border-radius: 4px;
  background: linear-gradient(170deg, #15100b, #0b0f12 60%);
}
.sb-type { margin: 0; font-style: italic; color: #c5b9a6; }
.sb-rule { height: 2px; margin: 0.6rem 0; background: linear-gradient(90deg, #a3702a, #a3702a55 70%, transparent); }
dl { margin: 0; }
dl > div { margin: 0.18rem 0; line-height: 1.4; }
dt { display: inline; font-weight: 700; color: #e3b65f; }
dt::after { content: " "; }
dd { display: inline; margin: 0; }
.sb-core { display: grid; grid-template-columns: 1fr 1fr; gap: 0 1rem; }
.sb-abilities {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.3rem 0.5rem;
}
.sb-ability, .sb-ability-legend {
  display: grid;
  grid-template-columns: 2.6rem 1fr 1fr 1fr;
  align-items: center;
  padding: 0.25rem 0.35rem;
  border-radius: 4px;
  background: #1d1710;
  text-align: center;
  font-variant-numeric: tabular-nums;
}
.sb-ability-legend { background: none; padding-top: 0; padding-bottom: 0; font-size: 0.62rem; text-transform: uppercase; letter-spacing: 0.06em; }
.sb-abbr { font-weight: 700; color: #e3b65f; text-align: left; font-size: 0.8rem; }
.sb-score { color: #ece3d6; }
.sb-mod, .sb-save { color: #b9ae9e; font-size: 0.88rem; }
.sb-save.prof { color: #e3b65f; font-weight: 700; }
.sb-section h3 {
  margin: 1rem 0 0.4rem;
  padding-bottom: 0.15rem;
  border-bottom: 1px solid #a3702a;
  color: #e3b65f;
  font-size: 1.05rem;
  font-variant: small-caps;
  letter-spacing: 0.05em;
}
.sb-action, .sb-intro { margin: 0.35rem 0; }
.sb-intro { color: #c5b9a6; font-style: italic; }
.sb-familiar { margin-top: 0.4rem; }
@media (max-width: 560px) {
  .sb-core { grid-template-columns: 1fr; }
  .sb-abilities { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sb-ability-legend:nth-child(3) { display: none; }
}
</style>
