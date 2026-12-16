<script setup lang="ts">
// Small form that writes an inline [[...]] journal check (see
// packages/schema/src/journal-checks.ts) so a GM never has to learn the
// syntax. Emits the finished snippet for the parent to insert.
import { ref } from "vue";
import { ABILITY_ABBREVIATIONS, ABILITY_NAMES, SKILLS, SKILL_NAMES, formatJournalCheck, type AbilityName, type SkillName } from "@crooked-moon/schema";

const emit = defineEmits<{ insert: [snippet: string]; cancel: [] }>();

const SRD_CONDITIONS = ["Blinded", "Charmed", "Deafened", "Exhaustion", "Frightened", "Grappled", "Incapacitated", "Invisible", "Paralyzed", "Petrified", "Poisoned", "Prone", "Restrained", "Stunned", "Unconscious"];

const roll = ref("skill:perception");
const dc = ref<number | "">(12);
const label = ref("");
const successText = ref("");
const failureText = ref("");
const condition = ref("");
const rounds = ref<number | "">("");

function skillName(skill: string): string {
  return skill.split("-").map((w) => (w === "of" ? w : w[0]!.toUpperCase() + w.slice(1))).join(" ");
}

function insert() {
  const [kind, name] = roll.value.split(":") as ["skill" | "save" | "ability", string];
  const skill = kind === "skill" ? (name as SkillName) : null;
  const dcNumber = Number(dc.value);
  emit("insert", formatJournalCheck({
    ability: (skill ? SKILLS[skill] : name) as AbilityName,
    skill,
    savingThrow: kind === "save",
    dc: dcNumber >= 1 && dcNumber <= 40 ? Math.round(dcNumber) : null,
    label: label.value.trim(),
    successText: successText.value.trim(),
    failureText: failureText.value.trim(),
    failureCondition: condition.value.trim() || null,
    failureConditionRounds: condition.value.trim() && Number(rounds.value) > 0 ? Math.round(Number(rounds.value)) : null,
  }));
}
</script>

<template>
  <div class="journal-check-builder">
    <div class="jcb-row">
      <label>Roll
        <select v-model="roll">
          <optgroup label="Skill checks">
            <option v-for="skill in SKILL_NAMES" :key="skill" :value="`skill:${skill}`">{{ skillName(skill) }} ({{ ABILITY_ABBREVIATIONS[SKILLS[skill]] }})</option>
          </optgroup>
          <optgroup label="Saving throws">
            <option v-for="ability in ABILITY_NAMES" :key="`save-${ability}`" :value="`save:${ability}`">{{ ABILITY_ABBREVIATIONS[ability] }} saving throw</option>
          </optgroup>
          <optgroup label="Ability checks">
            <option v-for="ability in ABILITY_NAMES" :key="`ability-${ability}`" :value="`ability:${ability}`">{{ ABILITY_ABBREVIATIONS[ability] }} check</option>
          </optgroup>
        </select>
      </label>
      <label class="jcb-narrow">DC <input v-model.number="dc" type="number" min="1" max="40" placeholder="none" /></label>
    </div>
    <label>Button label <input v-model="label" type="text" maxlength="80" placeholder="Search the desk" /></label>
    <label>On success <input v-model="successText" type="text" placeholder="Shown only to whoever rolled (and you)" /></label>
    <label>On failure <input v-model="failureText" type="text" /></label>
    <div class="jcb-row">
      <label>Condition on failure <input v-model="condition" type="text" list="jcb-conditions" placeholder="None" /></label>
      <label class="jcb-narrow">Rounds <input v-model.number="rounds" type="number" min="1" placeholder="∞" :disabled="!condition.trim()" /></label>
    </div>
    <datalist id="jcb-conditions"><option v-for="c in SRD_CONDITIONS" :key="c" :value="c" /></datalist>
    <div class="jcb-actions">
      <button type="button" class="secondary" @click="emit('cancel')">Cancel</button>
      <button type="button" @click="insert">Insert check</button>
    </div>
  </div>
</template>

<style scoped>
.journal-check-builder { display: flex; flex-direction: column; gap: .45rem; padding: .6rem; margin: .25rem 0 .6rem; border: 1px dashed color-mix(in srgb, var(--accent) 55%, transparent); border-radius: 8px; }
.journal-check-builder label { display: flex; flex-direction: column; gap: .2rem; font-size: .85rem; }
.jcb-row { display: flex; gap: .5rem; }
.jcb-row > label { flex: 1; min-width: 0; }
.jcb-row > .jcb-narrow { flex: 0 0 5rem; }
.jcb-actions { display: flex; justify-content: flex-end; gap: .4rem; }
</style>
