<script setup lang="ts">
// Extra decisions some origin feats ask for. The compendium lists no
// structured choices for feats, so the builder knows the two SRD origin
// feats that need them: Magic Initiate (spell list, ability, 2 cantrips,
// 1 level 1 spell) and Skilled (3 skills or tools). Answers are stored on
// the character's feat as `choices`.
import { computed, onMounted, ref, watch } from "vue";
import type { CompendiumEntry } from "@crooked-moon/schema";
import { SKILL_NAMES } from "@crooked-moon/schema";
import { abilityLabel, loadCompendium, prettySlug, spellData, spellListFor, toolNames } from "./dnd.js";

const props = defineProps<{ featSlug: string; modelValue: Record<string, unknown>; presetList?: string | null }>();
const emit = defineEmits<{ (e: "update:modelValue", value: Record<string, unknown>): void }>();

const MAGIC_LISTS = ["cleric", "druid", "wizard"];
const spells = ref<CompendiumEntry[]>([]);
const listSlugs = ref<Set<string>>(new Set());
const tools = ref<string[]>([]);

const value = computed(() => props.modelValue ?? {});
function set(key: string, v: unknown) { emit("update:modelValue", { ...value.value, [key]: v }); }
const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

const spellList = computed(() => (typeof value.value.spellList === "string" ? value.value.spellList : props.presetList ?? ""));
const cantrips = computed(() => strArr(value.value.cantrips));
const proficiencies = computed(() => strArr(value.value.proficiencies));

onMounted(async () => {
  if (props.featSlug === "magic-initiate") spells.value = await loadCompendium("spell").catch(() => []);
  if (props.featSlug === "skilled") tools.value = toolNames(await loadCompendium("item").catch(() => []));
  if (props.featSlug === "magic-initiate" && props.presetList && value.value.spellList !== props.presetList) set("spellList", props.presetList);
});
watch(spellList, async (list) => { listSlugs.value = list ? await spellListFor(list) : new Set(); }, { immediate: true });

const cantripOptions = computed(() => spells.value.filter((s) => listSlugs.value.has(s.slug) && spellData(s).level === 0));
const spellOptions = computed(() => spells.value.filter((s) => listSlugs.value.has(s.slug) && spellData(s).level === 1));

function toggleCantrip(slug: string) {
  const cur = cantrips.value;
  if (cur.includes(slug)) set("cantrips", cur.filter((c) => c !== slug));
  else if (cur.length < 2) set("cantrips", [...cur, slug]);
}
function setProficiency(i: number, v: string) {
  const next = [...proficiencies.value];
  next[i] = v;
  set("proficiencies", next.filter(Boolean));
}
</script>

<template>
  <div v-if="featSlug === 'magic-initiate'" class="feat-fields">
    <label class="mini-field">Spell list
      <select :value="spellList" :disabled="!!presetList" @change="emit('update:modelValue', { spellList: ($event.target as HTMLSelectElement).value, spellcastingAbility: value.spellcastingAbility })">
        <option value="" disabled>Choose…</option>
        <option v-for="l in MAGIC_LISTS" :key="l" :value="l">{{ prettySlug(l) }}</option>
      </select>
    </label>
    <label class="mini-field">Spellcasting ability
      <select :value="value.spellcastingAbility ?? ''" @change="set('spellcastingAbility', ($event.target as HTMLSelectElement).value)">
        <option value="" disabled>Choose…</option>
        <option v-for="a in ['intelligence', 'wisdom', 'charisma']" :key="a" :value="a">{{ abilityLabel(a) }}</option>
      </select>
    </label>
    <template v-if="spellList">
      <p class="mini-label">Two cantrips ({{ cantrips.length }}/2)</p>
      <div class="chip-row">
        <button v-for="s in cantripOptions" :key="s.slug" type="button" class="chip" :class="{ active: cantrips.includes(s.slug) }" :disabled="!cantrips.includes(s.slug) && cantrips.length >= 2" @click="toggleCantrip(s.slug)">{{ s.name }}</button>
      </div>
      <label class="mini-field">Level 1 spell
        <select :value="value.spell ?? ''" @change="set('spell', ($event.target as HTMLSelectElement).value)">
          <option value="" disabled>Choose…</option>
          <option v-for="s in spellOptions" :key="s.slug" :value="s.slug">{{ s.name }}</option>
        </select>
      </label>
    </template>
  </div>
  <div v-else-if="featSlug === 'skilled'" class="feat-fields">
    <p class="mini-label">Three skills or tools</p>
    <select v-for="i in [0, 1, 2]" :key="i" :value="proficiencies[i] ?? ''" @change="setProficiency(i, ($event.target as HTMLSelectElement).value)">
      <option value="">Choose…</option>
      <optgroup label="Skills"><option v-for="s in SKILL_NAMES" :key="s" :value="`skill:${s}`" :disabled="proficiencies.includes(`skill:${s}`) && proficiencies[i] !== `skill:${s}`">{{ prettySlug(s) }}</option></optgroup>
      <optgroup label="Tools"><option v-for="t in tools" :key="t" :value="`tool:${t}`" :disabled="proficiencies.includes(`tool:${t}`) && proficiencies[i] !== `tool:${t}`">{{ t }}</option></optgroup>
    </select>
  </div>
</template>

<style scoped>
.feat-fields { display: grid; gap: 0.45rem; margin-top: 0.5rem; padding: 0.6rem 0.7rem; border: 1px dashed var(--border); border-radius: 6px; }
.mini-field { display: grid; gap: 0.25rem; font-size: 0.8rem; color: var(--text-muted); max-width: 320px; }
.mini-label { margin: 0.2rem 0 0; font-size: 0.78rem; color: var(--text-muted); }
.chip-row { display: flex; flex-wrap: wrap; gap: 0.35rem; max-height: 180px; overflow-y: auto; }
.chip { padding: 0.3rem 0.6rem; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-size: 0.78rem; }
.chip.active { border-color: var(--accent); color: var(--accent); background: rgba(210, 154, 58, 0.1); }
.chip:disabled { opacity: 0.4; }
</style>
