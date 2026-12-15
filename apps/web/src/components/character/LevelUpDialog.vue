<script setup lang="ts">
// Level-up dialog: pick a class (current or a new multiclass), then answer
// whatever GET /characters/:id/level-up-options says that level needs.
import { computed, onMounted, ref, watch } from "vue";
import type { AbilityName, CharacterSheet, CompendiumEntry, LevelUpInput } from "@crooked-moon/schema";
import { ABILITY_NAMES } from "@crooked-moon/schema";
import { api } from "../../api/client.js";
import {
  MULTICLASS_SKILLS, abilityLabel, classData, errorMessage, featData, loadCompendium, normalizeSkillOptions, prettySlug, spellData, spellListFor, toSlug,
} from "./dnd.js";

interface LevelUpOptions {
  classId: string;
  className: string;
  newClassLevel: number;
  multiclass: boolean;
  hitDie: number;
  averageHp: number;
  subclassOptions: { id: string; name: string; source?: unknown }[];
  featKind: "asi" | "epic-boon" | null;
  newFeatures: string[];
  newCantrips: number;
  newSpells: number;
  maxSpellLevel: number;
}

const props = defineProps<{ character: CharacterSheet }>();
const emit = defineEmits<{ (e: "close"): void; (e: "done", sheet: CharacterSheet, message: string): void }>();

const classes = ref<CompendiumEntry[]>([]);
const feats = ref<CompendiumEntry[]>([]);
const spells = ref<CompendiumEntry[]>([]);
const classSpellSlugs = ref<Set<string>>(new Set());
const classId = ref(props.character.classLevels[0]?.classId ?? "");
const options = ref<LevelUpOptions | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);
const submitting = ref(false);

const hitPoints = ref<"average" | "roll">("average");
const subclassId = ref("");
const featSlug = ref("");
const asiMode = ref<"two" | "split">("two");
const asiA = ref<AbilityName | "">("");
const asiB = ref<AbilityName | "">("");
const featPlusOne = ref<AbilityName | "">("");
const newSpells = ref<string[]>([]);
const skillPicks = ref<string[]>([]);
const spellSearch = ref("");

onMounted(async () => {
  try {
    [classes.value, feats.value] = await Promise.all([loadCompendium("class"), loadCompendium("feat")]);
  } catch (err) { error.value = errorMessage(err, "Couldn't load classes."); }
});

const ownedClassIds = computed(() => props.character.classLevels.map((cl) => cl.classId));
const classEntry = computed(() => classes.value.find((c) => c.id === classId.value || c.slug === toSlug(classId.value)) ?? null);

watch(classId, async (id) => {
  options.value = null;
  error.value = null;
  subclassId.value = ""; featSlug.value = ""; asiA.value = ""; asiB.value = ""; featPlusOne.value = ""; newSpells.value = []; skillPicks.value = [];
  if (!id) return;
  loading.value = true;
  try {
    options.value = await api.get<LevelUpOptions>(`/characters/${props.character.id}/level-up-options?classId=${encodeURIComponent(id)}`);
    if (options.value.newCantrips || options.value.newSpells) {
      if (!spells.value.length) spells.value = await loadCompendium("spell");
      classSpellSlugs.value = await spellListFor(toSlug(options.value.classId));
    }
  } catch (err) {
    error.value = errorMessage(err, "Couldn't load level-up options.");
  } finally {
    loading.value = false;
  }
}, { immediate: true });

const allowedFeatCategories = computed(() => (options.value?.featKind === "epic-boon" ? ["epic-boon", "general", "dark-bargain"] : ["general", "origin", "fighting-style", "dark-bargain"]));
const featOptions = computed(() => feats.value.filter((f) => {
  const d = featData(f);
  if (!allowedFeatCategories.value.includes(d.category)) return false;
  if (!d.repeatable && f.slug !== "ability-score-improvement" && props.character.feats.some((owned) => owned.slug === f.slug)) return false;
  return true;
}));
const selectedFeat = computed(() => feats.value.find((f) => f.slug === featSlug.value) ?? null);
const isAsi = computed(() => featSlug.value === "ability-score-improvement");
const abilityIncreases = computed<Partial<Record<AbilityName, number>>>(() => {
  if (isAsi.value) {
    if (asiMode.value === "two") return asiA.value ? { [asiA.value]: 2 } : {};
    const out: Partial<Record<AbilityName, number>> = {};
    if (asiA.value) out[asiA.value] = 1;
    if (asiB.value && asiB.value !== asiA.value) out[asiB.value] = 1;
    return out;
  }
  return featPlusOne.value ? { [featPlusOne.value]: 1 } : {};
});
const cap = computed(() => (options.value?.featKind === "epic-boon" ? 30 : 20));
const atCap = (a: AbilityName, amount: number) => props.character[a] + amount > cap.value;

const cantripChoices = computed(() => spells.value.filter((s) => classSpellSlugs.value.has(s.slug) && spellData(s).level === 0 && !props.character.knownSpells.includes(s.slug)));
const leveledChoices = computed(() => spells.value.filter((s) => {
  const lvl = spellData(s).level;
  return classSpellSlugs.value.has(s.slug) && lvl >= 1 && lvl <= (options.value?.maxSpellLevel ?? 0) && !props.character.knownSpells.includes(s.slug);
}).sort((a, b) => spellData(a).level - spellData(b).level || a.name.localeCompare(b.name)));
const matches = (s: CompendiumEntry) => !spellSearch.value.trim() || s.name.toLowerCase().includes(spellSearch.value.trim().toLowerCase());
const pickedCantrips = computed(() => newSpells.value.filter((slug) => cantripChoices.value.some((s) => s.slug === slug)));
const pickedLeveled = computed(() => newSpells.value.filter((slug) => leveledChoices.value.some((s) => s.slug === slug)));
function toggleSpell(slug: string, cantrip: boolean) {
  if (newSpells.value.includes(slug)) { newSpells.value = newSpells.value.filter((s) => s !== slug); return; }
  const limit = cantrip ? options.value?.newCantrips ?? 0 : options.value?.newSpells ?? 0;
  const count = cantrip ? pickedCantrips.value.length : pickedLeveled.value.length;
  if (count < limit) newSpells.value = [...newSpells.value, slug];
}

const multiclassSkillCount = computed(() => (options.value?.multiclass ? MULTICLASS_SKILLS[toSlug(options.value.classId)] ?? 0 : 0));
const multiclassSkillOptions = computed(() => {
  if (!classEntry.value) return [];
  const opts = classEntry.value.slug === "bard" ? normalizeSkillOptions("any") : normalizeSkillOptions(classData(classEntry.value).skillChoices.options);
  return opts.filter((s) => !props.character.skillProficiencies.includes(s));
});
function toggleSkill(s: string) {
  if (skillPicks.value.includes(s)) skillPicks.value = skillPicks.value.filter((x) => x !== s);
  else if (skillPicks.value.length < multiclassSkillCount.value) skillPicks.value = [...skillPicks.value, s];
}

const problem = computed(() => {
  const o = options.value;
  if (!o) return "Choose a class.";
  if (o.subclassOptions.length && !subclassId.value) return "Choose a subclass.";
  if (o.featKind && !featSlug.value) return "Choose a feat.";
  if (isAsi.value) {
    if (asiMode.value === "two" && !asiA.value) return "Choose an ability to raise by 2.";
    if (asiMode.value === "split" && (!asiA.value || !asiB.value || asiA.value === asiB.value)) return "Choose two different abilities.";
  }
  return null;
});

async function submit() {
  if (problem.value || !options.value) return;
  submitting.value = true;
  error.value = null;
  const body: LevelUpInput = {
    classId: options.value.classId,
    hitPoints: hitPoints.value,
    newSpells: newSpells.value,
    skillProficiencies: skillPicks.value,
  };
  if (subclassId.value) body.subclassId = subclassId.value;
  if (featSlug.value) body.feat = { slug: featSlug.value, abilityIncreases: abilityIncreases.value, choices: {} };
  try {
    const res = await api.post<{ character: CharacterSheet; hpGained: number; hitDieRoll: number | null }>(`/characters/${props.character.id}/level-up`, body);
    const rolled = res.hitDieRoll !== null ? ` (rolled ${res.hitDieRoll} on a d${options.value.hitDie})` : "";
    emit("done", res.character, `${options.value.className} ${options.value.newClassLevel}: +${res.hpGained} HP${rolled}.`);
  } catch (err) {
    error.value = errorMessage(err, "Level up failed.");
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('close')">
    <div class="modal level-up-modal" role="dialog" aria-label="Level up">
      <header class="lu-head">
        <h2>Level up to {{ character.computed.level + 1 }}</h2>
        <button type="button" class="secondary close-btn" aria-label="Close" @click="emit('close')">✕</button>
      </header>
      <p v-if="!character.computed.canLevelUp && character.computed.nextLevelXp !== null" class="muted note">
        {{ character.experiencePoints.toLocaleString() }} / {{ character.computed.nextLevelXp.toLocaleString() }} XP. In a campaign, only the GM can level you up early (milestones).
      </p>

      <label class="lu-field">Class
        <select v-model="classId">
          <optgroup label="Your classes">
            <option v-for="cl in character.classLevels" :key="cl.classId" :value="cl.classId">{{ classes.find((c) => c.id === cl.classId)?.name ?? prettySlug(cl.classId) }} {{ cl.levels }} → {{ cl.levels + 1 }}</option>
          </optgroup>
          <optgroup label="Multiclass into">
            <option v-for="c in classes.filter((c) => !ownedClassIds.includes(c.id))" :key="c.id" :value="c.id">{{ c.name }} (needs {{ classData(c).primaryAbility.map(abilityLabel).join(" & ") }} 13+)</option>
          </optgroup>
        </select>
      </label>

      <p v-if="loading" class="muted">Reading the class table…</p>
      <template v-else-if="options">
        <div class="lu-section">
          <p class="lu-label">New at {{ options.className }} {{ options.newClassLevel }}</p>
          <p class="note">{{ options.newFeatures.join(", ") || "No new class features." }}</p>
        </div>

        <div class="lu-section">
          <p class="lu-label">Hit Points (d{{ options.hitDie }})</p>
          <div class="seg">
            <label :class="{ active: hitPoints === 'average' }"><input v-model="hitPoints" type="radio" value="average" /> Take average (+{{ options.averageHp }})</label>
            <label :class="{ active: hitPoints === 'roll' }"><input v-model="hitPoints" type="radio" value="roll" /> Roll d{{ options.hitDie }} + CON</label>
          </div>
        </div>

        <div v-if="options.subclassOptions.length" class="lu-section">
          <label class="lu-field">Subclass
            <select v-model="subclassId"><option value="" disabled>Choose…</option><option v-for="s in options.subclassOptions" :key="s.id" :value="s.id">{{ s.name }}{{ s.source === "crooked-moon" ? " (Crooked Moon)" : "" }}</option></select>
          </label>
        </div>

        <div v-if="options.featKind" class="lu-section">
          <label class="lu-field">{{ options.featKind === "epic-boon" ? "Epic Boon" : "Feat or Ability Score Improvement" }}
            <select v-model="featSlug">
              <option value="" disabled>Choose…</option>
              <option v-for="f in featOptions" :key="f.slug" :value="f.slug">{{ f.name }} · {{ prettySlug(featData(f).category) }}</option>
            </select>
          </label>
          <p v-if="selectedFeat?.data && featData(selectedFeat).prerequisite" class="note">Prerequisite: {{ featData(selectedFeat).prerequisite }}</p>
          <details v-if="selectedFeat && !isAsi" class="note"><summary>What it does</summary><p v-for="(b, i) in featData(selectedFeat).benefits" :key="i">{{ b.name ? `${b.name}. ` : "" }}{{ b.text }}</p></details>
          <template v-if="isAsi">
            <div class="seg">
              <label :class="{ active: asiMode === 'two' }"><input v-model="asiMode" type="radio" value="two" @change="asiB = ''" /> +2 to one</label>
              <label :class="{ active: asiMode === 'split' }"><input v-model="asiMode" type="radio" value="split" /> +1 to two</label>
            </div>
            <div class="row">
              <select v-model="asiA"><option value="" disabled>Ability…</option><option v-for="a in ABILITY_NAMES" :key="a" :value="a" :disabled="atCap(a, asiMode === 'two' ? 2 : 1)">{{ abilityLabel(a) }} ({{ character[a] }})</option></select>
              <select v-if="asiMode === 'split'" v-model="asiB"><option value="" disabled>Ability…</option><option v-for="a in ABILITY_NAMES" :key="a" :value="a" :disabled="a === asiA || atCap(a, 1)">{{ abilityLabel(a) }} ({{ character[a] }})</option></select>
            </div>
          </template>
          <label v-else-if="featSlug" class="lu-field">If this feat raises an ability, choose it
            <select v-model="featPlusOne"><option value="">None</option><option v-for="a in ABILITY_NAMES" :key="a" :value="a" :disabled="atCap(a, 1)">+1 {{ abilityLabel(a) }} ({{ character[a] }})</option></select>
          </label>
        </div>

        <div v-if="multiclassSkillCount" class="lu-section">
          <p class="lu-label">Multiclass skill ({{ skillPicks.length }}/{{ multiclassSkillCount }})</p>
          <div class="chips">
            <button v-for="s in multiclassSkillOptions" :key="s" type="button" class="chip" :class="{ active: skillPicks.includes(s) }" @click="toggleSkill(s)">{{ prettySlug(s) }}</button>
          </div>
        </div>

        <div v-if="options.newCantrips || options.newSpells" class="lu-section">
          <p class="lu-label">New spells<template v-if="options.newCantrips"> · cantrips {{ pickedCantrips.length }}/{{ options.newCantrips }}</template><template v-if="options.newSpells"> · spells (up to level {{ options.maxSpellLevel }}) {{ pickedLeveled.length }}/{{ options.newSpells }}</template></p>
          <input v-model="spellSearch" placeholder="Search spells…" />
          <div class="chips spell-chips">
            <template v-if="options.newCantrips">
              <button v-for="s in cantripChoices.filter(matches)" :key="s.slug" type="button" class="chip" :class="{ active: newSpells.includes(s.slug) }" @click="toggleSpell(s.slug, true)">{{ s.name }} <small>cantrip</small></button>
            </template>
            <template v-if="options.newSpells">
              <button v-for="s in leveledChoices.filter(matches)" :key="s.slug" type="button" class="chip" :class="{ active: newSpells.includes(s.slug) }" @click="toggleSpell(s.slug, false)">{{ s.name }} <small>L{{ spellData(s).level }}</small></button>
            </template>
          </div>
        </div>
      </template>

      <p v-if="error" class="lu-error" role="alert">{{ error }}</p>
      <footer class="lu-actions">
        <span class="muted note">{{ problem ?? "" }}</span>
        <button type="button" class="secondary" @click="emit('close')">Cancel</button>
        <button type="button" :disabled="!!problem || submitting || loading" @click="submit">{{ submitting ? "Levelling…" : "Level up" }}</button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.level-up-modal { width: min(640px, 96vw); max-height: 90dvh; overflow-y: auto; display: grid; gap: 0.7rem; }
.lu-head { display: flex; justify-content: space-between; align-items: center; }
.lu-head h2 { margin: 0; color: #eadfcd; font-weight: 500; }
.close-btn { padding: 0.3rem 0.6rem; }
.lu-section { border-top: 1px solid var(--border); padding-top: 0.6rem; display: grid; gap: 0.45rem; }
.lu-label { margin: 0; color: var(--accent); font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.05em; }
.lu-field { display: grid; gap: 0.3rem; font-size: 0.85rem; color: var(--text-muted); }
.note { margin: 0; font-size: 0.82rem; color: var(--text-muted); }
.note p { margin: 0.3rem 0; }
.seg { display: flex; flex-wrap: wrap; gap: 0.4rem; }
.seg label { display: flex; align-items: center; gap: 0.35rem; padding: 0.45rem 0.7rem; border: 1px solid var(--border); border-radius: 6px; font-size: 0.85rem; cursor: pointer; }
.seg label.active { border-color: var(--accent); color: var(--accent); }
.seg input { width: auto; }
.row { display: flex; gap: 0.5rem; flex-wrap: wrap; }
.row select { flex: 1; min-width: 140px; }
.chips { display: flex; flex-wrap: wrap; gap: 0.35rem; }
.spell-chips { max-height: 220px; overflow-y: auto; }
.chip { padding: 0.35rem 0.65rem; border-radius: 999px; border: 1px solid var(--border); background: transparent; color: var(--text); font-size: 0.8rem; min-height: 34px; }
.chip.active { border-color: var(--accent); color: var(--accent); background: rgba(210, 154, 58, 0.1); }
.chip small { color: var(--text-muted); font-size: 0.65rem; }
.lu-error { margin: 0; padding: 0.6rem 0.75rem; border: 1px solid var(--danger); border-radius: 6px; color: #f0b4b0; background: rgba(209, 96, 96, 0.1); font-size: 0.85rem; }
.lu-actions { display: flex; align-items: center; justify-content: flex-end; gap: 0.5rem; flex-wrap: wrap; border-top: 1px solid var(--border); padding-top: 0.7rem; }
.lu-actions .note { margin-right: auto; }
</style>
