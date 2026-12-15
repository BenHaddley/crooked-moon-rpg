<script setup lang="ts">
// 5e (2024) level 1 character builder. Options come from the compendium;
// the server (rules/dnd/creation.ts) validates everything again and its
// error message is shown verbatim on the review step.
import { computed, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { AbilityName, AbilityScores, CharacterSheet, Choice, CompendiumEntry, CreateCharacterInput } from "@crooked-moon/schema";
import { ABILITY_ABBREVIATIONS, ABILITY_NAMES, RARE_LANGUAGES, STANDARD_LANGUAGES } from "@crooked-moon/schema";
import { api } from "../api/client.js";
import { apiUrl, backendAssetUrl } from "../api/urls.js";
import FeatChoiceFields from "../components/character/FeatChoiceFields.vue";
import {
  ALIGNMENTS, POINT_BUY_BUDGET, POINT_BUY_COSTS, STANDARD_ARRAY,
  abilityLabel, abilityModifier, backgroundData, classData, equipmentOptions, errorMessage, featData, fmtMod, isAbilityName,
  loadCompendium, normalizeSkillOptions, prettySlug, speciesData, spellData, spellListFor, toolNames, toolsMatching,
} from "../components/character/dnd.js";

const route = useRoute();
const router = useRouter();
const campaignId = typeof route.query.campaignId === "string" ? route.query.campaignId : null;
const campaignName = ref<string | null>(null);
if (campaignId) api.get<{ name: string }>(`/campaigns/${campaignId}`).then((c) => (campaignName.value = c.name)).catch(() => {});

// --- Compendium ---
const classes = ref<CompendiumEntry[]>([]);
const backgrounds = ref<CompendiumEntry[]>([]);
const speciesList = ref<CompendiumEntry[]>([]);
const feats = ref<CompendiumEntry[]>([]);
const spells = ref<CompendiumEntry[]>([]);
const tools = ref<string[]>([]);
const loadError = ref<string | null>(null);
const loadingOptions = ref(true);
async function loadOptions() {
  loadingOptions.value = true;
  loadError.value = null;
  try {
    const [c, b, s, f, items] = await Promise.all([loadCompendium("class"), loadCompendium("background"), loadCompendium("species"), loadCompendium("feat"), loadCompendium("item")]);
    classes.value = c; backgrounds.value = b; speciesList.value = s; feats.value = f; tools.value = toolNames(items);
  } catch (err) {
    loadError.value = errorMessage(err, "Couldn't load the compendium.");
  } finally {
    loadingOptions.value = false;
  }
}
onMounted(loadOptions);

// --- Draft ---
type IncreaseMode = "2-1" | "1-1-1";
const draft = reactive({
  classSlug: "",
  backgroundSlug: "",
  speciesSlug: "",
  originFeat: "",
  originFeatChoices: {} as Record<string, unknown>,
  speciesFeat: "",
  speciesFeatChoices: {} as Record<string, unknown>,
  size: "",
  lineage: "",
  speciesSpellcastingAbility: "",
  abilityMethod: "point-buy" as CreateCharacterInput["abilityMethod"],
  abilities: { strength: 8, dexterity: 8, constitution: 8, intelligence: 8, wisdom: 8, charisma: 8 } as AbilityScores,
  arrayAssignment: { strength: 0, dexterity: 0, constitution: 0, intelligence: 0, wisdom: 0, charisma: 0 } as Record<AbilityName, number>,
  increaseMode: "2-1" as IncreaseMode,
  plusTwo: "" as AbilityName | "",
  plusOne: "" as AbilityName | "",
  plusOnes: [] as AbilityName[],
  classSkills: [] as string[],
  poolPicks: {} as Record<string, string[]>,
  languages: [] as string[],
  extraLanguages: [] as string[],
  toolPicks: {} as Record<string, string>,
  cantrips: [] as string[],
  spells: [] as string[],
  classEquipment: "A" as CreateCharacterInput["classEquipment"],
  backgroundEquipment: "A" as CreateCharacterInput["backgroundEquipment"],
  name: "",
  image: null as string | null,
  alignment: "",
  notes: "",
});

const klass = computed(() => classes.value.find((c) => c.slug === draft.classSlug) ?? null);
const background = computed(() => backgrounds.value.find((b) => b.slug === draft.backgroundSlug) ?? null);
const species = computed(() => speciesList.value.find((s) => s.slug === draft.speciesSlug) ?? null);
const cls = computed(() => (klass.value ? classData(klass.value) : null));
const bg = computed(() => (background.value ? backgroundData(background.value) : null));
const sp = computed(() => (species.value ? speciesData(species.value) : null));

watch(() => draft.classSlug, () => {
  draft.classSkills = []; draft.cantrips = []; draft.spells = []; draft.classEquipment = "A";
});
watch(() => draft.backgroundSlug, () => {
  draft.originFeat = ""; draft.originFeatChoices = {}; draft.backgroundEquipment = "A";
  resetIncreases(); clearPools("background");
});
watch(() => draft.speciesSlug, () => {
  const s = sp.value;
  draft.size = s && s.size.length === 1 ? s.size[0]! : "";
  draft.lineage = "";
  draft.speciesSpellcastingAbility = s?.spellcastingAbility?.length === 1 ? s.spellcastingAbility[0]! : "";
  draft.speciesFeat = ""; draft.speciesFeatChoices = {};
  draft.extraLanguages = [];
  if (!bg.value?.abilityScores?.length) resetIncreases();
  clearPools("species");
});
function clearPools(prefix: string) {
  for (const key of Object.keys(draft.poolPicks)) if (key.startsWith(prefix)) delete draft.poolPicks[key];
  for (const key of Object.keys(draft.toolPicks)) if (key.startsWith(prefix)) delete draft.toolPicks[key];
  draft.extraLanguages = [];
}
function resetIncreases() { draft.plusTwo = ""; draft.plusOne = ""; draft.plusOnes = []; }

// --- Class helpers ---
const classSkillOptions = computed(() => (cls.value ? normalizeSkillOptions(cls.value.skillChoices.options) : []));
const classSkillCount = computed(() => cls.value?.skillChoices.count ?? 0);
const level1Row = computed(() => cls.value?.table["1"]);
const cantripCap = computed(() => Number(level1Row.value?.cantrips ?? 0));
const leveledCap = computed(() => (draft.classSlug === "wizard" ? 6 : Number(level1Row.value?.preparedSpells ?? 0)));
const isCaster = computed(() => !!cls.value && cls.value.casterType !== "none" && (cantripCap.value > 0 || leveledCap.value > 0));
const classSummary = (c: CompendiumEntry) => {
  const d = classData(c);
  return `d${d.hitDie} · ${d.primaryAbility.map(abilityLabel).join(" / ")}${d.casterType !== "none" ? ` · ${d.casterType === "pact" ? "Pact magic" : `${d.casterType} caster`}` : ""}`;
};

// --- Origin feats ---
const bgFeatChoice = computed<Choice | null>(() => background.value?.choices.find((c) => c.kind === "feat") ?? null);
const speciesFeatChoice = computed<Choice | null>(() => species.value?.choices.find((c) => c.kind === "feat") ?? null);
const originFeatSlug = computed(() => bg.value?.feat ?? (draft.originFeat || null));
const featBySlug = (slug: string | null | undefined) => (slug ? feats.value.find((f) => f.slug === slug.replace(/-(cleric|druid|wizard)$/, "")) ?? null : null);
const presetFeatList = computed(() => {
  const m = /\((Cleric|Druid|Wizard)\)/.exec(bg.value?.featDetail ?? "");
  return m ? m[1]!.toLowerCase() : null;
});
const choiceOptions = (c: Choice | null) => (c && Array.isArray(c.options) ? c.options : []);

// --- Species helpers ---
const lineageChoice = computed<Choice | null>(() => species.value?.choices.find((c) => c.kind === "lineage") ?? null);
const lineageLabel = computed(() => String(lineageChoice.value?.params?.trait ?? "Lineage"));

// --- Abilities ---
const pointBuyCost = computed(() => ABILITY_NAMES.reduce((sum, a) => sum + (POINT_BUY_COSTS[draft.abilities[a]] ?? 99), 0));
const pointsLeft = computed(() => POINT_BUY_BUDGET - pointBuyCost.value);
function setMethod(method: CreateCharacterInput["abilityMethod"]) {
  draft.abilityMethod = method;
  if (method === "point-buy") for (const a of ABILITY_NAMES) draft.abilities[a] = 8;
  if (method === "standard-array") for (const a of ABILITY_NAMES) { draft.arrayAssignment[a] = 0; draft.abilities[a] = 8; }
  if (method === "manual") for (const a of ABILITY_NAMES) draft.abilities[a] = 10;
}
function bump(a: AbilityName, delta: number) {
  const next = draft.abilities[a] + delta;
  if (next < 8 || next > 15) return;
  const cost = pointBuyCost.value - POINT_BUY_COSTS[draft.abilities[a]]! + POINT_BUY_COSTS[next]!;
  if (cost > POINT_BUY_BUDGET) return;
  draft.abilities[a] = next;
}
function assignArray(a: AbilityName, value: number) {
  for (const other of ABILITY_NAMES) if (other !== a && draft.arrayAssignment[other] === value) draft.arrayAssignment[other] = 0;
  draft.arrayAssignment[a] = value;
  for (const x of ABILITY_NAMES) draft.abilities[x] = draft.arrayAssignment[x] || 8;
}
const arrayComplete = computed(() => ABILITY_NAMES.every((a) => draft.arrayAssignment[a] > 0));
function roll4d6() {
  for (const a of ABILITY_NAMES) {
    const dice = Array.from({ length: 4 }, () => 1 + Math.floor(Math.random() * 6)).sort((x, y) => y - x);
    draft.abilities[a] = dice[0]! + dice[1]! + dice[2]!;
  }
}
const baseValid = computed(() => {
  const scores = ABILITY_NAMES.map((a) => draft.abilities[a]);
  if (draft.abilityMethod === "point-buy") return scores.every((s) => s >= 8 && s <= 15) && pointsLeft.value >= 0;
  if (draft.abilityMethod === "standard-array") return arrayComplete.value;
  return scores.every((s) => Number.isInteger(s) && s >= 3 && s <= 18);
});

const increaseOptions = computed<AbilityName[]>(() => {
  const fromBg = bg.value?.abilityScores ?? [];
  if (fromBg.length) return fromBg;
  const choice = species.value?.choices.find((c) => c.kind === "ability_score_increase");
  if (choice && Array.isArray(choice.options)) return choice.options.filter(isAbilityName);
  return [...ABILITY_NAMES];
});
const increaseSource = computed(() => (bg.value?.abilityScores?.length ? background.value?.name : species.value?.name) ?? "your origin");
const abilityIncreases = computed<Partial<Record<AbilityName, number>>>(() => {
  if (draft.increaseMode === "2-1") {
    const out: Partial<Record<AbilityName, number>> = {};
    if (draft.plusTwo) out[draft.plusTwo] = 2;
    if (draft.plusOne && draft.plusOne !== draft.plusTwo) out[draft.plusOne] = 1;
    return out;
  }
  return Object.fromEntries(draft.plusOnes.map((a) => [a, 1]));
});
const increasesValid = computed(() => {
  const vals = Object.values(abilityIncreases.value).filter((v) => (v ?? 0) > 0).sort((a, b) => b! - a!).join(",");
  return (vals === "2,1" || vals === "1,1,1") && Object.keys(abilityIncreases.value).every((a) => increaseOptions.value.includes(a as AbilityName));
});
function togglePlusOne(a: AbilityName) {
  if (draft.plusOnes.includes(a)) draft.plusOnes = draft.plusOnes.filter((x) => x !== a);
  else if (draft.plusOnes.length < 3) draft.plusOnes = [...draft.plusOnes, a];
}
const finalScores = computed<AbilityScores>(() => {
  const out = { ...draft.abilities };
  for (const [a, v] of Object.entries(abilityIncreases.value)) out[a as AbilityName] = Math.min(20, out[a as AbilityName] + (v ?? 0));
  return out;
});
const maxHp = computed(() => (cls.value ? Math.max(1, cls.value.hitDie + abilityModifier(finalScores.value.constitution)) : 0));

// --- Skills ---
interface Pool { key: string; source: string; label: string; count: number; options: string[]; required: boolean; skillOrTool: boolean }
function poolsFrom(entry: CompendiumEntry | null, prefix: string): Pool[] {
  if (!entry) return [];
  const out: Pool[] = [];
  entry.choices.forEach((c, i) => {
    if (c.kind === "skill_proficiency") {
      out.push({ key: `${prefix}-${i}`, source: entry.name, label: String(c.params?.trait ?? `${entry.name} skill`), count: c.count, options: normalizeSkillOptions(c.options), required: c.params?.deferred !== true, skillOrTool: false });
    } else if (c.kind === "skill_or_tool_proficiency" && Array.isArray(c.options)) {
      out.push({ key: `${prefix}-${i}`, source: entry.name, label: `${entry.name} skill or tool`, count: c.count, options: c.options, required: false, skillOrTool: true });
    }
  });
  return out;
}
const originPools = computed(() => [...poolsFrom(species.value, "species"), ...poolsFrom(background.value, "background")]);
const grantedSkills = computed(() => {
  const out = new Set<string>(bg.value?.skillProficiencies ?? []);
  for (const g of [...(species.value?.grants ?? []), ...(background.value?.grants ?? [])]) if (g.kind === "skill_proficiency") out.add(String(g.params.skill));
  return out;
});
const poolSkillPicks = computed(() => originPools.value.flatMap((p) => (draft.poolPicks[p.key] ?? []).filter((v) => !v.startsWith("tool:")).map((v) => v.replace(/^skill:/, ""))));
const poolToolPicks = computed(() => originPools.value.flatMap((p) => (draft.poolPicks[p.key] ?? []).filter((v) => v.startsWith("tool:")).map((v) => prettySlug(v.slice(5)))));
function skillTaken(skill: string, exceptPool: string | null): boolean {
  if (grantedSkills.value.has(skill)) return true;
  if (exceptPool !== "class" && draft.classSkills.includes(skill)) return true;
  return originPools.value.some((p) => p.key !== exceptPool && (draft.poolPicks[p.key] ?? []).some((v) => v.replace(/^skill:/, "") === skill));
}
function toggleClassSkill(skill: string) {
  if (draft.classSkills.includes(skill)) draft.classSkills = draft.classSkills.filter((s) => s !== skill);
  else if (draft.classSkills.length < classSkillCount.value && !skillTaken(skill, "class")) draft.classSkills = [...draft.classSkills, skill];
}
function togglePool(pool: Pool, option: string) {
  const cur = draft.poolPicks[pool.key] ?? [];
  if (cur.includes(option)) draft.poolPicks[pool.key] = cur.filter((o) => o !== option);
  else if (cur.length < pool.count) draft.poolPicks[pool.key] = [...cur, option];
}
const poolOptionLabel = (o: string) => (o.startsWith("tool:") ? `${prettySlug(o.slice(5))} (tool)` : prettySlug(o.replace(/^skill:/, "")));
const poolOptionDisabled = (pool: Pool, o: string) => {
  const picked = (draft.poolPicks[pool.key] ?? []).includes(o);
  if (picked) return false;
  if ((draft.poolPicks[pool.key] ?? []).length >= pool.count) return true;
  return !o.startsWith("tool:") && skillTaken(o.replace(/^skill:/, ""), pool.key);
};

// --- Languages ---
const langKey = (l: string) => l.toLowerCase().replace(/-/g, " ").trim();
const grantedLanguages = computed(() => {
  const out = ["Common"];
  for (const g of [...(species.value?.grants ?? []), ...(background.value?.grants ?? [])]) {
    if (g.kind === "language") {
      const name = prettySlug(String(g.params.language));
      if (!out.some((l) => langKey(l) === langKey(name))) out.push(name);
    }
  }
  return out;
});
const extraLanguageCount = computed(() => [...(species.value?.choices ?? []), ...(background.value?.choices ?? [])].filter((c) => c.kind === "language").reduce((s, c) => s + c.count, 0));
const languageNotes = computed(() => [...(species.value?.choices ?? []), ...(background.value?.choices ?? [])]
  .filter((c) => c.kind === "language" && Array.isArray(c.params?.recommended))
  .flatMap((c) => (c.params.recommended as string[]).map(prettySlug)));
const isFixedLanguage = (l: string) => grantedLanguages.value.some((g) => langKey(g) === langKey(l));
function toggleLanguage(list: "languages" | "extraLanguages", l: string, max: number) {
  const cur = draft[list];
  if (cur.includes(l)) draft[list] = cur.filter((x) => x !== l);
  else if (cur.length < max) draft[list] = [...cur, l];
}
const standardLanguages = STANDARD_LANGUAGES.filter((l) => l !== "Common");
const allLanguages = [...standardLanguages, ...RARE_LANGUAGES];

// --- Tools ---
interface ToolPool { key: string; label: string; options: string[]; required: boolean }
const toolPools = computed<ToolPool[]>(() => {
  const out: ToolPool[] = [];
  const add = (entry: CompendiumEntry | null, prefix: string) => {
    entry?.choices.forEach((c, i) => {
      if (c.kind !== "tool_proficiency") return;
      const hint = c.options === "any" ? "any" : c.options.join(" ");
      for (let n = 0; n < c.count; n += 1) out.push({ key: `${prefix}-${i}-${n}`, label: `${entry.name} tool${c.params?.deferred ? " (can be recalled later)" : ""}`, options: toolsMatching(tools.value, hint), required: false });
    });
  };
  add(species.value, "species");
  add(background.value, "background");
  const text = bg.value?.toolProficiency ?? "";
  if (/^choose/i.test(text) && !background.value?.choices.some((c) => c.kind === "tool_proficiency")) {
    out.push({ key: "background-text", label: `${background.value?.name} tool: ${text}`, options: toolsMatching(tools.value, text), required: false });
  }
  return out;
});
const fixedTools = computed(() => {
  const out = [...(cls.value?.toolProficiencies ?? [])];
  const text = bg.value?.toolProficiency;
  if (text && !/^choose/i.test(text)) out.push(text);
  for (const g of [...(species.value?.grants ?? []), ...(background.value?.grants ?? [])]) if (g.kind === "tool_proficiency") out.push(String(g.params.tool));
  return [...new Set(out)];
});

// --- Spells ---
const classSpellSlugs = ref<Set<string>>(new Set());
const spellSearch = ref("");
watch(() => draft.classSlug, async (slug) => {
  classSpellSlugs.value = new Set();
  if (!slug || !isCaster.value) return;
  try {
    if (!spells.value.length) spells.value = await loadCompendium("spell");
    classSpellSlugs.value = await spellListFor(slug);
  } catch (err) { loadError.value = errorMessage(err, "Couldn't load spells."); }
});
const spellMatches = (s: CompendiumEntry) => !spellSearch.value.trim() || s.name.toLowerCase().includes(spellSearch.value.trim().toLowerCase());
const cantripOptions = computed(() => spells.value.filter((s) => classSpellSlugs.value.has(s.slug) && spellData(s).level === 0));
const level1Options = computed(() => spells.value.filter((s) => classSpellSlugs.value.has(s.slug) && spellData(s).level === 1));
function toggleSpell(list: "cantrips" | "spells", slug: string, cap: number) {
  const cur = draft[list];
  if (cur.includes(slug)) draft[list] = cur.filter((x) => x !== slug);
  else if (cur.length < cap) draft[list] = [...cur, slug];
}
const spellName = (slug: string) => spells.value.find((s) => s.slug === slug)?.name ?? prettySlug(slug);

// --- Equipment ---
const classEquipmentOptions = computed(() => equipmentOptions(cls.value?.startingEquipment));
const backgroundEquipmentOptions = computed(() => equipmentOptions(bg.value?.equipment));

// --- Portrait ---
const portraitInput = ref<HTMLInputElement | null>(null);
const imageUploading = ref(false);
const imageUploadError = ref<string | null>(null);
const portraitUrl = computed(() => backendAssetUrl(draft.image));
async function handleImageUpload(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  imageUploadError.value = null;
  imageUploading.value = true;
  try {
    const formData = new FormData();
    formData.append("file", file);
    const response = await fetch(apiUrl("/uploads/image"), { method: "POST", body: formData, credentials: "include" });
    const body = await response.json();
    if (!response.ok) throw new Error(body.error ?? body.message ?? "Upload failed");
    draft.image = body.url;
  } catch (err) {
    imageUploadError.value = err instanceof Error ? err.message : "Upload failed";
  } finally {
    imageUploading.value = false;
    input.value = "";
  }
}
const initials = (v: string) => v.split(/\s+/).filter(Boolean).map((p) => p[0]).join("").slice(0, 2).toUpperCase() || "?";

// --- Steps ---
type StepId = "class" | "background" | "species" | "abilities" | "proficiencies" | "spells" | "equipment" | "details";
const ALL_STEPS: { id: StepId; label: string }[] = [
  { id: "class", label: "Class" },
  { id: "background", label: "Background" },
  { id: "species", label: "Species" },
  { id: "abilities", label: "Ability Scores" },
  { id: "proficiencies", label: "Skills & Languages" },
  { id: "spells", label: "Spells" },
  { id: "equipment", label: "Equipment" },
  { id: "details", label: "Details & Review" },
];
const steps = computed(() => ALL_STEPS.filter((s) => s.id !== "spells" || isCaster.value));
const stepIndex = ref(0);
const step = computed(() => steps.value[Math.min(stepIndex.value, steps.value.length - 1)]!);
const maxUnlocked = ref(0);
watch(stepIndex, (i) => { if (i > maxUnlocked.value) maxUnlocked.value = i; });

const problems = computed<Record<StepId, string | null>>(() => ({
  class: klass.value ? null : "Choose a class.",
  background: !background.value ? "Choose a background." : bgFeatChoice.value && !draft.originFeat ? "Choose an origin feat." : null,
  species: !species.value ? "Choose a species."
    : sp.value!.size.length > 1 && !draft.size ? "Choose a size."
    : lineageChoice.value && !draft.lineage ? `Choose your ${lineageLabel.value}.`
    : (sp.value!.spellcastingAbility?.length ?? 0) > 1 && !draft.speciesSpellcastingAbility ? "Choose a spellcasting ability for your species."
    : speciesFeatChoice.value && !draft.speciesFeat ? "Choose your species' origin feat." : null,
  abilities: !baseValid.value ? (draft.abilityMethod === "point-buy" ? "Spend at most 27 points (scores 8–15)." : draft.abilityMethod === "standard-array" ? "Assign each standard array value once." : "Scores must be 3–18.")
    : !increasesValid.value ? "Choose your origin ability increases." : null,
  proficiencies: draft.classSkills.length < classSkillCount.value ? `Choose ${classSkillCount.value} class skills.`
    : originPools.value.some((p) => p.required && (draft.poolPicks[p.key] ?? []).length < p.count) ? "Finish your species/background skill choices."
    : draft.languages.length < 2 ? "Choose two languages." : null,
  spells: draft.cantrips.length > cantripCap.value || draft.spells.length > leveledCap.value ? "Too many spells selected." : null,
  equipment: null,
  details: draft.name.trim() ? null : "Give your character a name.",
}));
const canAdvance = computed(() => !problems.value[step.value.id]);
const firstProblem = computed(() => steps.value.map((s) => problems.value[s.id]).find(Boolean) ?? null);
function goToStep(i: number) { if (i <= maxUnlocked.value) stepIndex.value = i; }
function goNext() {
  if (!canAdvance.value) return;
  if (stepIndex.value < steps.value.length - 1) stepIndex.value += 1;
  else void submit();
}

// --- Submit ---
const submitting = ref(false);
const submitError = ref<string | null>(null);
const payload = computed<CreateCharacterInput>(() => {
  const choices: Record<string, unknown> = {};
  if (draft.size) choices.size = draft.size;
  if (draft.lineage) choices.lineage = draft.lineage;
  if (draft.speciesSpellcastingAbility) choices.speciesSpellcastingAbility = draft.speciesSpellcastingAbility;
  if (draft.originFeat) choices.originFeat = draft.originFeat;
  if (Object.keys(draft.originFeatChoices).length) choices.originFeatChoices = draft.originFeatChoices;
  if (draft.speciesFeat) choices.speciesFeat = draft.speciesFeat;
  if (Object.keys(draft.speciesFeatChoices).length) choices.speciesFeatChoices = draft.speciesFeatChoices;
  return {
    name: draft.name.trim(),
    campaignId,
    image: draft.image,
    speciesId: draft.speciesSlug,
    backgroundId: draft.backgroundSlug,
    classId: draft.classSlug,
    abilityMethod: draft.abilityMethod,
    abilities: { ...draft.abilities },
    abilityIncreases: abilityIncreases.value,
    skillProficiencies: [...new Set([...draft.classSkills, ...poolSkillPicks.value])],
    languages: [...draft.languages, ...draft.extraLanguages],
    toolProficiencies: [...new Set([...Object.values(draft.toolPicks).filter(Boolean), ...poolToolPicks.value])],
    choices,
    classEquipment: draft.classEquipment,
    backgroundEquipment: draft.backgroundEquipment,
    cantrips: isCaster.value ? draft.cantrips : [],
    spells: isCaster.value ? draft.spells : [],
    alignment: draft.alignment || null,
  };
});
async function submit() {
  if (firstProblem.value || submitting.value) { submitError.value = firstProblem.value; return; }
  submitError.value = null;
  submitting.value = true;
  try {
    const sheet = await api.post<CharacterSheet>("/characters", payload.value);
    if (draft.notes.trim()) await api.patch(`/characters/${sheet.id}`, { notes: draft.notes.trim() }).catch(() => {});
    await router.push({ name: "character-sheet", params: { id: sheet.id } });
  } catch (err) {
    submitError.value = errorMessage(err, "The character couldn't be created.");
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <section class="creator-page">
    <header class="creator-header">
      <div>
        <h1>Create a Character</h1>
        <p>A level 1 adventurer for the 2024 rules.<template v-if="campaignId"> For {{ campaignName ?? "…" }}.</template></p>
      </div>
      <div class="creator-step-badge">Step {{ stepIndex + 1 }} of {{ steps.length }}</div>
    </header>

    <p v-if="loadingOptions" class="muted">Opening the compendium…</p>
    <div v-else-if="loadError && !classes.length" class="card">
      <p class="error-text">{{ loadError }}</p>
      <button @click="loadOptions">Retry</button>
    </div>

    <div v-else class="creator-workspace-3col">
      <nav class="creator-steps" aria-label="Creation steps">
        <button v-for="(s, i) in steps" :key="s.id" type="button" class="creator-step-item"
          :class="{ current: i === stepIndex, done: i < stepIndex && !problems[s.id], warn: i < maxUnlocked && i !== stepIndex && !!problems[s.id], locked: i > maxUnlocked }"
          :disabled="i > maxUnlocked" @click="goToStep(i)">
          <span class="step-marker">{{ i < stepIndex && !problems[s.id] ? "✓" : String(i + 1).padStart(2, "0") }}</span>
          <span>{{ s.label }}</span>
        </button>
      </nav>

      <main class="creator-step-content">
        <!-- Class -->
        <section v-if="step.id === 'class'" class="step-panel">
          <h2>Choose a class</h2>
          <p class="muted step-intro">Your class sets your Hit Points, saving throws, skills and the shape of your power.</p>
          <div class="pick-grid">
            <button v-for="c in classes" :key="c.slug" type="button" class="pick-card" :class="{ selected: draft.classSlug === c.slug }" @click="draft.classSlug = c.slug">
              <h4>{{ c.name }}</h4>
              <small>{{ classSummary(c) }}</small>
              <p>{{ (c.data.summary as string | undefined) ?? "" }}</p>
            </button>
          </div>
          <div v-if="cls" class="detail-box">
            <p><b>Saving throws:</b> {{ cls.savingThrows.map(abilityLabel).join(", ") }}</p>
            <p><b>Armor:</b> {{ cls.armorTraining.join(", ") || "None" }} · <b>Weapons:</b> {{ cls.weaponProficiencies.join(", ") || "None" }}</p>
            <p v-if="cls.toolProficiencies.length"><b>Tools:</b> {{ cls.toolProficiencies.join(", ") }}</p>
            <p><b>Level 1 features:</b> {{ cls.features.filter((f) => (f.level ?? 1) <= 1).map((f) => f.name).join(", ") }}</p>
          </div>
        </section>

        <!-- Background -->
        <section v-else-if="step.id === 'background'" class="step-panel">
          <h2>Choose a background</h2>
          <p class="muted step-intro">Your background gives skills, a tool, an origin feat and starting gear{{ backgrounds.some((b) => backgroundData(b).abilityScores?.length) ? " — and, for SRD backgrounds, which abilities your origin can raise" : "" }}.</p>
          <div class="pick-grid">
            <button v-for="b in backgrounds" :key="b.slug" type="button" class="pick-card" :class="{ selected: draft.backgroundSlug === b.slug }" @click="draft.backgroundSlug = b.slug">
              <h4>{{ b.name }}</h4>
              <small>{{ b.data.source === "crooked-moon" ? "Crooked Moon" : "SRD" }}<template v-if="backgroundData(b).feat"> · {{ featBySlug(backgroundData(b).feat)?.name ?? prettySlug(backgroundData(b).feat) }}</template></small>
              <p>{{ backgroundData(b).skillProficiencies.map(prettySlug).join(", ") }}</p>
            </button>
          </div>
          <div v-if="bg && background" class="detail-box">
            <p v-if="bg.abilityScores?.length"><b>Ability scores:</b> {{ bg.abilityScores.map(abilityLabel).join(", ") }}</p>
            <p v-else><b>Ability scores:</b> set by your species</p>
            <p><b>Skills:</b> {{ [...grantedSkills].map(prettySlug).join(", ") || "Chosen below" }}</p>
            <p v-if="bg.toolProficiency"><b>Tool:</b> {{ bg.toolProficiency }}</p>
            <template v-if="bgFeatChoice">
              <label class="field">Origin feat
                <select v-model="draft.originFeat">
                  <option value="" disabled>Choose…</option>
                  <option v-for="f in choiceOptions(bgFeatChoice)" :key="f" :value="f">{{ featBySlug(f)?.name ?? prettySlug(f) }}</option>
                </select>
              </label>
            </template>
            <div v-if="originFeatSlug" class="feat-box">
              <b>{{ featBySlug(originFeatSlug)?.name ?? prettySlug(originFeatSlug) }}</b>
              <small v-if="bg.featDetail"> ({{ bg.featDetail }})</small>
              <ul v-if="featBySlug(originFeatSlug)" class="plain-list">
                <li v-for="(b, i) in featData(featBySlug(originFeatSlug)!).benefits" :key="i"><b v-if="b.name">{{ b.name }}.</b> {{ b.text }}</li>
              </ul>
              <FeatChoiceFields :key="`origin-${originFeatSlug}`" v-model="draft.originFeatChoices" :feat-slug="featBySlug(originFeatSlug)?.slug ?? originFeatSlug" :preset-list="presetFeatList" />
            </div>
            <details v-for="f in bg.features ?? []" :key="f.name" class="feature-detail"><summary>{{ f.name }}</summary><p>{{ f.text }}</p></details>
          </div>
        </section>

        <!-- Species -->
        <section v-else-if="step.id === 'species'" class="step-panel">
          <h2>Choose a species</h2>
          <p class="muted step-intro">Species sets your size, speed and innate traits.</p>
          <div class="pick-grid">
            <button v-for="s in speciesList" :key="s.slug" type="button" class="pick-card" :class="{ selected: draft.speciesSlug === s.slug }" @click="draft.speciesSlug = s.slug">
              <h4>{{ s.name }}</h4>
              <small>{{ s.data.source === "crooked-moon" ? "Crooked Moon" : "SRD" }} · {{ speciesData(s).size.join("/") }} · {{ speciesData(s).speed }} ft<template v-if="speciesData(s).darkvision"> · Darkvision {{ speciesData(s).darkvision }} ft</template></small>
              <p>{{ (s.data.summary as string | undefined) ?? "" }}</p>
            </button>
          </div>
          <div v-if="sp && species" class="detail-box">
            <div class="inline-fields">
              <label v-if="sp.size.length > 1" class="field">Size
                <select v-model="draft.size"><option value="" disabled>Choose…</option><option v-for="s in sp.size" :key="s" :value="s">{{ s }}</option></select>
              </label>
              <label v-if="lineageChoice" class="field">{{ lineageLabel }}
                <select v-model="draft.lineage"><option value="" disabled>Choose…</option><option v-for="o in choiceOptions(lineageChoice)" :key="o" :value="o">{{ prettySlug(o) }}</option></select>
              </label>
              <label v-if="(sp.spellcastingAbility?.length ?? 0) > 1" class="field">Spellcasting ability for species magic
                <select v-model="draft.speciesSpellcastingAbility"><option value="" disabled>Choose…</option><option v-for="a in sp.spellcastingAbility" :key="a" :value="a">{{ abilityLabel(a) }}</option></select>
              </label>
              <label v-if="speciesFeatChoice" class="field">{{ String(speciesFeatChoice.params?.trait ?? "Origin feat") }}
                <select v-model="draft.speciesFeat"><option value="" disabled>Choose…</option><option v-for="f in choiceOptions(speciesFeatChoice)" :key="f" :value="f">{{ featBySlug(f)?.name ?? prettySlug(f) }}</option></select>
              </label>
            </div>
            <FeatChoiceFields v-if="draft.speciesFeat" :key="`species-${draft.speciesFeat}`" v-model="draft.speciesFeatChoices" :feat-slug="draft.speciesFeat" />
            <p v-if="originPools.some((p) => p.key.startsWith('species'))" class="muted step-note">Species skill picks are made on the Skills step.</p>
            <details v-for="t in sp.traits" :key="t.name" class="feature-detail"><summary>{{ t.name }}</summary><p>{{ t.text }}</p></details>
          </div>
        </section>

        <!-- Abilities -->
        <section v-else-if="step.id === 'abilities'" class="step-panel">
          <h2>Ability scores</h2>
          <div class="choice-row">
            <button type="button" class="choice-btn" :class="{ active: draft.abilityMethod === 'point-buy' }" @click="setMethod('point-buy')">Point buy</button>
            <button type="button" class="choice-btn" :class="{ active: draft.abilityMethod === 'standard-array' }" @click="setMethod('standard-array')">Standard array</button>
            <button type="button" class="choice-btn" :class="{ active: draft.abilityMethod === 'manual' }" @click="setMethod('manual')">Rolled / manual</button>
          </div>
          <p v-if="draft.abilityMethod === 'point-buy'" class="muted step-note">27 points; scores from 8 to 15. <b :class="{ 'error-text': pointsLeft < 0 }">{{ pointsLeft }} points left.</b></p>
          <p v-else-if="draft.abilityMethod === 'standard-array'" class="muted step-note">Assign 15, 14, 13, 12, 10 and 8, once each.</p>
          <p v-else class="muted step-note">Enter scores from 3 to 18, or <button type="button" class="link-btn" @click="roll4d6">roll 4d6, drop the lowest</button>.</p>
          <div class="ability-grid">
            <div v-for="a in ABILITY_NAMES" :key="a" class="ability-cell" :class="{ primary: cls?.primaryAbility.includes(a) }">
              <small>{{ abilityLabel(a) }}</small>
              <div v-if="draft.abilityMethod === 'point-buy'" class="stepper">
                <button type="button" :disabled="draft.abilities[a] <= 8" @click="bump(a, -1)">−</button>
                <b>{{ draft.abilities[a] }}</b>
                <button type="button" :disabled="draft.abilities[a] >= 15 || POINT_BUY_COSTS[draft.abilities[a] + 1]! - POINT_BUY_COSTS[draft.abilities[a]]! > pointsLeft" @click="bump(a, 1)">+</button>
              </div>
              <select v-else-if="draft.abilityMethod === 'standard-array'" :value="draft.arrayAssignment[a]" @change="assignArray(a, Number(($event.target as HTMLSelectElement).value))">
                <option :value="0" disabled>—</option>
                <option v-for="v in STANDARD_ARRAY" :key="v" :value="v">{{ v }}{{ ABILITY_NAMES.some((o) => o !== a && draft.arrayAssignment[o] === v) ? " (used)" : "" }}</option>
              </select>
              <input v-else v-model.number="draft.abilities[a]" type="number" min="3" max="18" inputmode="numeric" />
              <span class="final">{{ finalScores[a] }} <em>{{ fmtMod(abilityModifier(finalScores[a])) }}</em></span>
              <span v-if="abilityIncreases[a]" class="bonus">+{{ abilityIncreases[a] }}</span>
            </div>
          </div>
          <h3 class="sub-heading">Origin increase ({{ increaseSource }})</h3>
          <p class="muted step-note">Allowed: {{ increaseOptions.map(abilityLabel).join(", ") }}. No score can go above 20.</p>
          <div class="choice-row">
            <button type="button" class="choice-btn" :class="{ active: draft.increaseMode === '2-1' }" @click="draft.increaseMode = '2-1'; resetIncreases()">+2 and +1</button>
            <button type="button" class="choice-btn" :class="{ active: draft.increaseMode === '1-1-1' }" @click="draft.increaseMode = '1-1-1'; resetIncreases()">+1 to three</button>
          </div>
          <div v-if="draft.increaseMode === '2-1'" class="inline-fields">
            <label class="field">+2 to
              <select v-model="draft.plusTwo"><option value="" disabled>Choose…</option><option v-for="a in increaseOptions" :key="a" :value="a" :disabled="a === draft.plusOne">{{ abilityLabel(a) }}</option></select>
            </label>
            <label class="field">+1 to
              <select v-model="draft.plusOne"><option value="" disabled>Choose…</option><option v-for="a in increaseOptions" :key="a" :value="a" :disabled="a === draft.plusTwo">{{ abilityLabel(a) }}</option></select>
            </label>
          </div>
          <div v-else class="choice-row">
            <button v-for="a in increaseOptions" :key="a" type="button" class="choice-btn" :class="{ active: draft.plusOnes.includes(a) }" :disabled="!draft.plusOnes.includes(a) && draft.plusOnes.length >= 3" @click="togglePlusOne(a)">{{ abilityLabel(a) }}</button>
          </div>
        </section>

        <!-- Proficiencies -->
        <section v-else-if="step.id === 'proficiencies'" class="step-panel">
          <h2>Skills, languages and tools</h2>
          <p v-if="grantedSkills.size" class="muted step-note">Already proficient: {{ [...grantedSkills].map(prettySlug).join(", ") }}.</p>
          <h3 class="sub-heading">{{ klass?.name }} skills ({{ draft.classSkills.length }}/{{ classSkillCount }})</h3>
          <div class="choice-row">
            <button v-for="s in classSkillOptions" :key="s" type="button" class="choice-btn" :class="{ active: draft.classSkills.includes(s) }"
              :disabled="!draft.classSkills.includes(s) && (draft.classSkills.length >= classSkillCount || skillTaken(s, 'class'))" @click="toggleClassSkill(s)">{{ prettySlug(s) }}</button>
          </div>
          <template v-for="pool in originPools" :key="pool.key">
            <h3 class="sub-heading">{{ pool.label }} ({{ (draft.poolPicks[pool.key] ?? []).length }}/{{ pool.count }}){{ pool.required ? "" : " — optional" }}</h3>
            <div class="choice-row">
              <button v-for="o in pool.options" :key="o" type="button" class="choice-btn" :class="{ active: (draft.poolPicks[pool.key] ?? []).includes(o) }" :disabled="poolOptionDisabled(pool, o)" @click="togglePool(pool, o)">{{ poolOptionLabel(o) }}</button>
            </div>
          </template>

          <h3 class="sub-heading">Languages ({{ draft.languages.length }}/2)</h3>
          <p class="muted step-note">You know {{ grantedLanguages.join(", ") }}. Choose two standard languages.</p>
          <div class="choice-row">
            <button v-for="l in standardLanguages" :key="l" type="button" class="choice-btn" :class="{ active: draft.languages.includes(l) || isFixedLanguage(l) }"
              :disabled="isFixedLanguage(l) || draft.extraLanguages.includes(l) || (!draft.languages.includes(l) && draft.languages.length >= 2)" @click="toggleLanguage('languages', l, 2)">{{ l }}</button>
          </div>
          <template v-if="extraLanguageCount">
            <h3 class="sub-heading">Origin languages ({{ draft.extraLanguages.length }}/{{ extraLanguageCount }}) — optional</h3>
            <p class="muted step-note">Agree these with your GM.<template v-if="languageNotes.length"> Suggested: {{ languageNotes.join(", ") }}.</template></p>
            <div class="choice-row">
              <button v-for="l in allLanguages" :key="l" type="button" class="choice-btn" :class="{ active: draft.extraLanguages.includes(l) || isFixedLanguage(l) }"
                :disabled="isFixedLanguage(l) || draft.languages.includes(l) || (!draft.extraLanguages.includes(l) && draft.extraLanguages.length >= extraLanguageCount)" @click="toggleLanguage('extraLanguages', l, extraLanguageCount)">{{ l }}</button>
            </div>
          </template>

          <h3 class="sub-heading">Tools</h3>
          <p v-if="fixedTools.length" class="muted step-note">Proficient: {{ fixedTools.join(", ") }}.</p>
          <div class="inline-fields">
            <label v-for="tp in toolPools" :key="tp.key" class="field">{{ tp.label }}
              <select v-model="draft.toolPicks[tp.key]">
                <option :value="undefined">None yet</option>
                <option v-for="t in tp.options" :key="t" :value="t">{{ t }}</option>
              </select>
            </label>
          </div>
          <p v-if="!toolPools.length && !fixedTools.length" class="muted step-note">No tool choices.</p>
        </section>

        <!-- Spells -->
        <section v-else-if="step.id === 'spells'" class="step-panel">
          <h2>Spells</h2>
          <p class="muted step-intro">
            {{ klass?.name }}s start with {{ cantripCap }} cantrip{{ cantripCap === 1 ? "" : "s" }}<template v-if="leveledCap"> and {{ leveledCap }} level 1 spell{{ leveledCap === 1 ? "" : "s" }}{{ draft.classSlug === "wizard" ? " in their spellbook (4 prepared)" : " prepared" }}</template>.
          </p>
          <input v-model="spellSearch" class="bg-search" placeholder="Search spells…" />
          <template v-if="cantripCap">
            <h3 class="sub-heading">Cantrips ({{ draft.cantrips.length }}/{{ cantripCap }})</h3>
            <div class="spell-grid">
              <button v-for="s in cantripOptions.filter(spellMatches)" :key="s.slug" type="button" class="spell-pick" :class="{ selected: draft.cantrips.includes(s.slug) }"
                :disabled="!draft.cantrips.includes(s.slug) && draft.cantrips.length >= cantripCap" @click="toggleSpell('cantrips', s.slug, cantripCap)">
                <b>{{ s.name }}</b><small>{{ prettySlug(spellData(s).school) }}{{ spellData(s).concentration ? " · C" : "" }}</small><span>{{ spellData(s).summary ?? "" }}</span>
              </button>
            </div>
          </template>
          <template v-if="leveledCap">
            <h3 class="sub-heading">Level 1 spells ({{ draft.spells.length }}/{{ leveledCap }})</h3>
            <div class="spell-grid">
              <button v-for="s in level1Options.filter(spellMatches)" :key="s.slug" type="button" class="spell-pick" :class="{ selected: draft.spells.includes(s.slug) }"
                :disabled="!draft.spells.includes(s.slug) && draft.spells.length >= leveledCap" @click="toggleSpell('spells', s.slug, leveledCap)">
                <b>{{ s.name }}</b><small>{{ prettySlug(spellData(s).school) }}{{ spellData(s).concentration ? " · C" : "" }}{{ spellData(s).ritual ? " · R" : "" }}</small><span>{{ spellData(s).summary ?? "" }}</span>
              </button>
            </div>
          </template>
        </section>

        <!-- Equipment -->
        <section v-else-if="step.id === 'equipment'" class="step-panel">
          <h2>Starting equipment</h2>
          <h3 class="sub-heading">{{ klass?.name }}</h3>
          <div class="option-list">
            <label v-for="(text, key) in classEquipmentOptions" :key="key" class="option-row" :class="{ active: draft.classEquipment === key }">
              <input v-model="draft.classEquipment" type="radio" :value="key" /> <b>{{ key }}</b> <span>{{ text }}</span>
            </label>
          </div>
          <h3 class="sub-heading">{{ background?.name }}</h3>
          <div class="option-list">
            <label v-for="(text, key) in backgroundEquipmentOptions" :key="key" class="option-row" :class="{ active: draft.backgroundEquipment === key }">
              <input v-model="draft.backgroundEquipment" type="radio" :value="key" /> <b>{{ key }}</b> <span>{{ text }}</span>
            </label>
          </div>
          <p class="muted step-note">Listed items go into your inventory; coins become your starting gold.</p>
        </section>

        <!-- Details & review -->
        <section v-else class="step-panel">
          <h2>Name and review</h2>
          <label class="field">Character name<input v-model="draft.name" maxlength="80" placeholder="Name your character" /></label>
          <div class="portrait-row">
            <div class="portrait-upload" :class="{ 'has-image': !!draft.image }" :style="portraitUrl ? { backgroundImage: `url(${portraitUrl})` } : {}" @click="portraitInput?.click()">
              <span v-if="!draft.image">{{ initials(draft.name || "New Hero") }}</span>
              <input ref="portraitInput" type="file" accept="image/jpeg,image/png,image/webp" :disabled="imageUploading" style="display: none" @change="handleImageUpload" />
            </div>
            <div class="portrait-actions">
              <button type="button" class="secondary" :disabled="imageUploading" @click="portraitInput?.click()">{{ imageUploading ? "Uploading…" : "Upload portrait" }}</button>
              <button v-if="draft.image" type="button" class="link-btn" @click="draft.image = null">Remove portrait</button>
              <p v-if="imageUploadError" class="error-text">{{ imageUploadError }}</p>
            </div>
          </div>
          <label class="field">Alignment
            <select v-model="draft.alignment"><option value="">—</option><option v-for="a in ALIGNMENTS" :key="a" :value="a">{{ a }}</option></select>
          </label>
          <label class="field wide">Notes<textarea v-model="draft.notes" rows="4" maxlength="20000" placeholder="Backstory, ties, secrets…" /></label>

          <dl class="review-grid">
            <div><dt>Class</dt><dd>{{ klass?.name ?? "—" }}</dd></div>
            <div><dt>Background</dt><dd>{{ background?.name ?? "—" }}</dd></div>
            <div><dt>Species</dt><dd>{{ species?.name ?? "—" }}<template v-if="draft.lineage"> ({{ prettySlug(draft.lineage) }})</template></dd></div>
            <div><dt>Size</dt><dd>{{ draft.size || "—" }}</dd></div>
            <div><dt>Hit Points</dt><dd>{{ maxHp || "—" }}</dd></div>
            <div><dt>Origin feat</dt><dd>{{ originFeatSlug ? featBySlug(originFeatSlug)?.name ?? prettySlug(originFeatSlug) : "—" }}<template v-if="draft.speciesFeat">, {{ featBySlug(draft.speciesFeat)?.name ?? prettySlug(draft.speciesFeat) }}</template></dd></div>
            <div class="span2"><dt>Skills</dt><dd>{{ [...grantedSkills, ...payload.skillProficiencies].map(prettySlug).join(", ") || "—" }}</dd></div>
            <div class="span2"><dt>Languages</dt><dd>{{ [...grantedLanguages, ...payload.languages].join(", ") }}</dd></div>
            <div v-if="payload.toolProficiencies.length || fixedTools.length" class="span2"><dt>Tools</dt><dd>{{ [...fixedTools, ...payload.toolProficiencies].join(", ") }}</dd></div>
            <div v-if="isCaster" class="span2"><dt>Spells</dt><dd>{{ [...draft.cantrips, ...draft.spells].map(spellName).join(", ") || "None chosen" }}</dd></div>
            <div><dt>Equipment</dt><dd>{{ klass?.name }} {{ draft.classEquipment }} · {{ background?.name }} {{ draft.backgroundEquipment }}</dd></div>
          </dl>
          <p v-if="firstProblem" class="error-text">Still to do: {{ firstProblem }}</p>
        </section>

        <p v-if="!canAdvance && step.id !== 'details'" class="muted step-hint">{{ problems[step.id] }}</p>
        <div v-if="submitError" class="server-error" role="alert"><b>The server refused this character:</b> {{ submitError }}</div>
      </main>

      <aside class="creator-preview-panel">
        <h3>✦ Preview</h3>
        <div class="creator-preview-portrait" :class="{ 'has-image': !!draft.image }" :style="portraitUrl ? { backgroundImage: `url(${portraitUrl})` } : {}">{{ draft.image ? "" : initials(draft.name || "New Hero") }}</div>
        <h2>{{ draft.name || "Unnamed" }}</h2>
        <p class="muted preview-background">{{ [species?.name, klass?.name && `${klass.name} 1`, background?.name].filter(Boolean).join(" · ") || "—" }}</p>
        <div class="preview-divider" />
        <div class="creator-preview-scores">
          <span v-for="a in ABILITY_NAMES" :key="a"><small>{{ ABILITY_ABBREVIATIONS[a] }}</small><b>{{ finalScores[a] }}</b><em>{{ fmtMod(abilityModifier(finalScores[a])) }}</em></span>
        </div>
        <dl class="preview-facts">
          <div><dt>Hit Points</dt><dd>{{ maxHp || "—" }}</dd></div>
          <div><dt>Hit Die</dt><dd>{{ cls ? `d${cls.hitDie}` : "—" }}</dd></div>
          <div><dt>Speed</dt><dd>{{ sp ? `${sp.speed} ft` : "—" }}</dd></div>
          <div><dt>Size</dt><dd>{{ draft.size || "—" }}</dd></div>
          <div><dt>Campaign</dt><dd>{{ campaignName ?? (campaignId ? "…" : "None") }}</dd></div>
        </dl>
      </aside>
    </div>

    <footer class="creator-sticky-footer">
      <button class="secondary" @click="router.back()">Cancel</button>
      <div class="footer-nav">
        <button v-if="stepIndex > 0" class="secondary" @click="stepIndex -= 1">← Back</button>
        <button :disabled="!canAdvance || submitting || loadingOptions" @click="goNext">
          {{ stepIndex === steps.length - 1 ? (submitting ? "Creating…" : "Create character") : "Continue →" }}
        </button>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.creator-page { max-width: 1400px; margin: 0 auto; padding: 1.5rem 1.5rem 5.5rem; }
.creator-header { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; margin-bottom: 1.2rem; }
.creator-header p { color: var(--text-muted); margin: 0.2rem 0 0; }
.creator-step-badge { color: var(--text-muted); font-size: 0.85rem; letter-spacing: 0.03em; white-space: nowrap; }
.creator-workspace-3col { display: grid; grid-template-columns: 200px minmax(0, 1fr) 280px; gap: 1.5rem; align-items: start; }
.creator-steps { display: flex; flex-direction: column; gap: 0.2rem; position: sticky; top: 1rem; }
.creator-step-item { display: flex; align-items: center; gap: 0.6rem; text-align: left; background: none; border: none; color: var(--text-muted); padding: 0.55rem 0.5rem; border-radius: 6px; cursor: pointer; font-size: 0.9rem; }
.creator-step-item:not(:disabled):hover { background: var(--bg-elevated); }
.creator-step-item.current { color: var(--accent); background: var(--bg-elevated); font-weight: 600; }
.creator-step-item.done { color: var(--text); }
.creator-step-item.warn .step-marker { border-color: var(--danger); color: var(--danger); }
.creator-step-item.locked { opacity: 0.4; cursor: not-allowed; }
.step-marker { display: inline-flex; align-items: center; justify-content: center; width: 1.6rem; height: 1.6rem; border-radius: 50%; border: 1px solid var(--border); font-size: 0.72rem; flex-shrink: 0; }
.creator-step-item.current .step-marker { border-color: var(--accent); color: var(--accent); }
.creator-step-item.done .step-marker { border-color: var(--success); color: var(--success); }
.creator-step-content { min-width: 0; }
.step-panel { display: grid; gap: 0.6rem; }
.step-panel h2 { margin: 0; }
.step-intro { margin: 0 0 0.4rem; }
.step-note { font-size: 0.8rem; margin: 0.1rem 0; }
.step-hint { margin-top: 1rem; font-size: 0.85rem; color: var(--accent); }
.sub-heading { margin: 0.7rem 0 0.1rem; font-size: 0.95rem; }
.field { display: grid; gap: 0.35rem; max-width: 420px; font-size: 0.85rem; color: var(--text-muted); }
.field.wide { max-width: 640px; }
.field textarea { width: 100%; resize: vertical; }
.inline-fields { display: flex; flex-wrap: wrap; gap: 0.8rem; }
.inline-fields .field { min-width: 200px; flex: 1; }

.pick-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 0.6rem; max-height: 440px; overflow-y: auto; padding: 0.15rem; }
.pick-card { text-align: left; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: 8px; padding: 0.65rem 0.75rem; cursor: pointer; display: grid; gap: 0.25rem; align-content: start; color: var(--text); }
.pick-card:hover { border-color: var(--accent-hover); }
.pick-card.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.pick-card h4 { margin: 0; font-size: 0.95rem; }
.pick-card small { color: var(--accent); font-size: 0.7rem; text-transform: capitalize; }
.pick-card p { margin: 0; font-size: 0.76rem; color: var(--text-muted); display: -webkit-box; -webkit-line-clamp: 3; line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.detail-box { border: 1px solid var(--border); border-radius: 8px; padding: 0.8rem 1rem; background: rgba(5, 10, 14, 0.45); display: grid; gap: 0.4rem; font-size: 0.86rem; }
.detail-box p { margin: 0; }
.feat-box { border-top: 1px solid var(--border); padding-top: 0.5rem; }
.feature-detail summary { cursor: pointer; color: var(--accent); font-size: 0.85rem; }
.feature-detail p { white-space: pre-line; margin: 0.3rem 0 0.4rem; color: var(--text-muted); font-size: 0.82rem; }

.choice-row { display: flex; gap: 0.4rem; flex-wrap: wrap; }
.choice-btn { padding: 0.4rem 0.75rem; border-radius: 6px; border: 1px solid var(--border); background: transparent; color: var(--text); cursor: pointer; font-size: 0.85rem; min-height: 36px; }
.choice-btn.active { border-color: var(--accent); color: var(--accent); background: rgba(210, 154, 58, 0.08); }
.choice-btn:disabled:not(.active) { opacity: 0.4; cursor: not-allowed; }

.ability-grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 0.5rem; }
.ability-cell { position: relative; display: grid; gap: 0.35rem; justify-items: center; padding: 0.6rem 0.3rem; border: 1px solid var(--border); border-radius: 6px; background: var(--bg-elevated); }
.ability-cell.primary { border-color: #6b5530; }
.ability-cell small { color: var(--text-muted); font-size: 0.7rem; text-transform: uppercase; }
.ability-cell input, .ability-cell select { width: 100%; max-width: 80px; text-align: center; }
.ability-cell .final { font-size: 1.15rem; font-weight: 600; }
.ability-cell .final em { font-style: normal; font-size: 0.8rem; color: var(--accent); }
.ability-cell .bonus { position: absolute; top: 0.3rem; right: 0.35rem; font-size: 0.68rem; color: var(--success); }
.stepper { display: flex; align-items: center; gap: 0.35rem; }
.stepper button { width: 30px; height: 30px; padding: 0; }
.stepper b { min-width: 1.6rem; text-align: center; }

.bg-search { max-width: 320px; }
.spell-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 0.5rem; max-height: 360px; overflow-y: auto; padding: 0.15rem; }
.spell-pick { text-align: left; display: grid; gap: 0.15rem; padding: 0.55rem 0.65rem; border: 1px solid var(--border); border-radius: 6px; background: var(--bg-elevated); color: var(--text); }
.spell-pick.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.spell-pick:disabled:not(.selected) { opacity: 0.45; }
.spell-pick small { color: var(--accent); font-size: 0.68rem; }
.spell-pick span { font-size: 0.74rem; color: var(--text-muted); display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

.option-list { display: grid; gap: 0.4rem; }
.option-row { display: flex; gap: 0.5rem; align-items: baseline; padding: 0.6rem 0.75rem; border: 1px solid var(--border); border-radius: 6px; cursor: pointer; font-size: 0.86rem; }
.option-row.active { border-color: var(--accent); background: rgba(210, 154, 58, 0.06); }
.option-row input { width: auto; }
.option-row span { color: var(--text-muted); }

.portrait-row { display: flex; gap: 1.2rem; align-items: center; }
.portrait-upload, .creator-preview-portrait { width: 88px; height: 88px; border-radius: 50%; background: radial-gradient(circle, #24170e, #0a1116); border: 1px solid #654d27; display: grid; place-items: center; flex-shrink: 0; background-size: cover; background-position: center; font-size: 1.4rem; color: var(--accent); cursor: pointer; }
.portrait-actions { display: grid; gap: 0.4rem; align-items: start; }
.link-btn { background: none; border: none; color: var(--accent); text-decoration: underline; cursor: pointer; padding: 0; font-size: inherit; text-align: left; }
.plain-list { margin: 0.3rem 0; padding-left: 1.2rem; font-size: 0.82rem; color: var(--text-muted); }
.review-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.3rem 1.5rem; margin: 0.6rem 0 0; }
.review-grid div { display: flex; justify-content: space-between; gap: 1rem; border-bottom: 1px dashed var(--border); padding: 0.3rem 0; font-size: 0.86rem; }
.review-grid div.span2 { grid-column: 1 / -1; }
.review-grid dt { color: var(--text-muted); flex-shrink: 0; }
.review-grid dd { margin: 0; text-align: right; }
.server-error { margin-top: 1rem; padding: 0.75rem 0.9rem; border: 1px solid var(--danger); border-radius: 6px; background: rgba(209, 96, 96, 0.1); color: #f0b4b0; font-size: 0.88rem; }
.error-text { color: var(--danger); }

.creator-preview-panel { border: 1px solid var(--border); border-radius: 8px; padding: 1.2rem; text-align: center; background: var(--bg-elevated); position: sticky; top: 1rem; }
.creator-preview-panel > h3 { margin: 0 0 0.8rem; color: var(--accent); font-size: 0.8rem; text-align: left; }
.creator-preview-panel h2 { margin: 0.3rem 0; }
.preview-background { margin: -0.1rem 0 0.4rem; font-size: 0.85rem; }
.creator-preview-portrait { width: 96px; height: 96px; margin: 0 auto 0.6rem; cursor: default; }
.preview-divider { height: 1px; background: var(--border); margin: 0.8rem 0; }
.creator-preview-scores { display: grid; grid-template-columns: repeat(6, 1fr); gap: 0.25rem; margin-bottom: 0.8rem; }
.creator-preview-scores span { display: grid; padding: 0.3rem 0.1rem; border: 1px solid var(--border); border-radius: 4px; }
.creator-preview-scores small { color: var(--text-muted); font-size: 0.55rem; }
.creator-preview-scores em { font-style: normal; color: var(--accent); font-size: 0.7rem; }
.preview-facts { display: grid; gap: 0.4rem; text-align: left; font-size: 0.85rem; margin: 0; }
.preview-facts div { display: flex; justify-content: space-between; }
.preview-facts dt { color: var(--text-muted); }
.preview-facts dd { margin: 0; }
.creator-sticky-footer { position: sticky; bottom: 0; margin-top: 1.5rem; background: var(--bg-elevated); border-top: 1px solid var(--border); border-radius: 8px; padding: 0.8rem 1.2rem; display: flex; justify-content: space-between; align-items: center; gap: 0.6rem; z-index: 5; }
.footer-nav { display: flex; gap: 0.6rem; }

@media (max-width: 1000px) {
  .creator-workspace-3col { grid-template-columns: 1fr; }
  .creator-steps { position: static; flex-direction: row; overflow-x: auto; gap: 0.3rem; }
  .creator-step-item { flex-direction: column; gap: 0.25rem; font-size: 0.72rem; flex-shrink: 0; text-align: center; }
  .creator-preview-panel { position: static; }
}
@media (max-width: 640px) {
  .creator-page { padding: 1rem 0.75rem 5rem; }
  .creator-header { flex-direction: column; gap: 0.3rem; }
  .ability-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .pick-grid, .spell-grid { grid-template-columns: 1fr; max-height: none; }
  .review-grid { grid-template-columns: 1fr; }
  .review-grid div.span2 { grid-column: auto; }
  .inline-fields .field { min-width: 100%; }
  .creator-sticky-footer { padding: 0.6rem; }
  .creator-sticky-footer button { padding-left: 0.8rem; padding-right: 0.8rem; }
  .creator-preview-panel { display: none; }
}
</style>
