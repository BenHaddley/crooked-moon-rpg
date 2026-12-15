<script setup lang="ts">
import { computed } from "vue";
import type { CompendiumEntry } from "@crooked-moon/schema";
import RichText from "./RichText.js";
import FeatureList from "./FeatureList.vue";
import SourceBadge from "./SourceBadge.vue";
import {
  abilityLabel, classData, entries, entryRoute, ordinal, signed, sourceOf, subclassData, summaryOf, titleize,
  type ClassTableRow,
} from "./compendium.js";

const props = defineProps<{ entry: CompendiumEntry }>();
const c = computed(() => classData(props.entry));

const KNOWN = new Set(["proficiencyBonus", "slots", "cantrips", "preparedSpells", "pactSlots", "pactSlotLevel"]);
const levels = computed(() =>
  Object.keys(c.value.table ?? {}).map(Number).filter((n) => !Number.isNaN(n)).sort((a, b) => a - b),
);
const rows = computed(() => levels.value.map((lvl) => ({ lvl, row: c.value.table[String(lvl)] as ClassTableRow })));
const extraColumns = computed(() => {
  const keys: string[] = [];
  for (const { row } of rows.value) for (const k of Object.keys(row)) if (!KNOWN.has(k) && !keys.includes(k)) keys.push(k);
  return keys;
});
const has = (key: string) => rows.value.some(({ row }) => row[key] != null && row[key] !== 0);
const slotLevels = computed(() => {
  const max = rows.value.reduce((acc, { row }) => {
    const slots = row.slots ?? [];
    let last = 0;
    slots.forEach((n, i) => { if (n) last = i + 1; });
    return Math.max(acc, last);
  }, 0);
  return Array.from({ length: max }, (_, i) => i + 1);
});
const isPact = computed(() => has("pactSlots"));
const featuresAt = (lvl: number) =>
  (c.value.features ?? [])
    .filter((f) => f.level === lvl || f.levels?.includes(lvl))
    .map((f) => f.name)
    .join(", ") || "—";
const subclasses = computed(() =>
  entries.value
    .filter((e) => e.type === "subclass" && subclassData(e).class === props.entry.slug)
    .sort((a, b) => a.name.localeCompare(b.name)),
);
const join = (v: string[] | undefined) => (v?.length ? v.map(titleize).join(", ") : "None");
const casterLabel: Record<string, string> = { full: "Full caster", half: "Half caster", pact: "Pact magic" };
</script>

<template>
  <div class="class-detail">
    <dl class="facts">
      <div><dt>Hit Die</dt><dd>d{{ c.hitDie }}</dd></div>
      <div><dt>Primary Ability</dt><dd>{{ (c.primaryAbility ?? []).map(abilityLabel).join(" or ") || "—" }}</dd></div>
      <div><dt>Saving Throws</dt><dd>{{ (c.savingThrows ?? []).map(abilityLabel).join(", ") }}</dd></div>
      <div v-if="c.skillChoices">
        <dt>Skills</dt><dd>Choose {{ c.skillChoices.count }}: {{ join(c.skillChoices.options) }}</dd>
      </div>
      <div><dt>Weapons</dt><dd>{{ join(c.weaponProficiencies) }}</dd></div>
      <div><dt>Armor Training</dt><dd>{{ join(c.armorTraining) }}</dd></div>
      <div><dt>Tools</dt><dd>{{ join(c.toolProficiencies) }}</dd></div>
      <div v-if="c.casterType && c.casterType !== 'none'">
        <dt>Spellcasting</dt>
        <dd>
          {{ casterLabel[c.casterType] ?? titleize(c.casterType) }}<template v-if="c.spellcastingAbility"> ({{ abilityLabel(c.spellcastingAbility) }})</template>
          · <RouterLink :to="{ name: 'compendium', query: { type: 'spell', class: entry.slug } }" class="cx-link">spell list</RouterLink>
        </dd>
      </div>
      <div><dt>Subclass</dt><dd>at level {{ c.subclassLevel }}</dd></div>
    </dl>

    <section v-if="c.startingEquipment" class="block">
      <h3>Starting Equipment</h3>
      <RichText :text="c.startingEquipment" :self-id="entry.id" />
    </section>

    <section v-if="rows.length" class="block">
      <h3>{{ entry.name }} Progression</h3>
      <div class="table-scroll">
        <table class="progression">
          <thead>
            <tr>
              <th>Lvl</th>
              <th>PB</th>
              <th class="wide">Features</th>
              <th v-for="k in extraColumns" :key="k">{{ k }}</th>
              <th v-if="has('cantrips')">Cantrips</th>
              <th v-if="has('preparedSpells')">Prepared</th>
              <template v-if="isPact">
                <th>Slots</th>
                <th>Slot Lvl</th>
              </template>
              <th v-for="s in isPact ? [] : slotLevels" :key="'s' + s" class="slot">{{ ordinal(s) }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="{ lvl, row } in rows" :key="lvl">
              <td>{{ lvl }}</td>
              <td>{{ signed(row.proficiencyBonus) }}</td>
              <td class="wide">{{ featuresAt(lvl) }}</td>
              <td v-for="k in extraColumns" :key="k">{{ row[k] ?? "—" }}</td>
              <td v-if="has('cantrips')">{{ row.cantrips ?? "—" }}</td>
              <td v-if="has('preparedSpells')">{{ row.preparedSpells ?? "—" }}</td>
              <template v-if="isPact">
                <td>{{ row.pactSlots ?? "—" }}</td>
                <td>{{ row.pactSlotLevel ? ordinal(row.pactSlotLevel) : "—" }}</td>
              </template>
              <td v-for="s in isPact ? [] : slotLevels" :key="'s' + s" class="slot">{{ row.slots?.[s - 1] || "—" }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <section class="block">
      <h3>Class Features</h3>
      <FeatureList :features="c.features ?? []" by-level :self-id="entry.id" />
    </section>

    <section v-if="subclasses.length" class="block">
      <h3>Subclasses</h3>
      <ul class="link-cards">
        <li v-for="s in subclasses" :key="s.id">
          <RouterLink :to="entryRoute(s)" class="cx-link">{{ s.name }}</RouterLink>
          <SourceBadge :source="sourceOf(s)" />
          <p v-if="summaryOf(s)" class="muted">{{ summaryOf(s) }}</p>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.progression th, .progression td { padding: 0.3rem 0.45rem; font-size: 0.8rem; text-align: center; white-space: nowrap; font-variant-numeric: tabular-nums; }
.progression .wide { text-align: left; white-space: normal; min-width: 12rem; }
.progression th { position: sticky; top: 0; background: #0d151b; }
.progression tbody tr:nth-child(even) { background: #ffffff05; }
</style>
