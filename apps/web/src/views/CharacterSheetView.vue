<script setup lang="ts">
// 5e (2024) character sheet. Everything derived (bonuses, AC, slots, hit
// dice) comes from the server's `computed` block; compendium entries are
// fetched only to show feature and spell text.
import { computed, onMounted, reactive, ref } from "vue";
import type { AbilityName, CharacterSheet, CompendiumEntry, SkillName } from "@crooked-moon/schema";
import { ABILITY_ABBREVIATIONS, ABILITY_NAMES, SKILLS, SKILL_NAMES } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";
import { backendAssetUrl } from "../api/urls.js";
import LevelUpDialog from "../components/character/LevelUpDialog.vue";
import {
  ALIGNMENTS, abilityLabel, backgroundData, classData, errorMessage, featData, featureLevel, fmtMod, loadCompendium, loadEntry,
  prettySlug, speciesData, spellData, subclassData, toSlug, type Feature,
} from "../components/character/dnd.js";

// `rollable` is set when the sheet is shown over the game board: abilities,
// saves and skills become buttons that emit `roll`, and the board sends the
// roll to the table. `updated` hands every changed sheet back to the board.
const props = defineProps<{ id: string; rollable?: boolean }>();
interface SheetRoll { label: string; ability: AbilityName; skill?: SkillName; savingThrow: boolean }
const emit = defineEmits<{ roll: [roll: SheetRoll]; updated: [sheet: CharacterSheet] }>();
function emitRoll(roll: SheetRoll) {
  if (!props.rollable || isDead.value) return;
  emit("roll", roll);
}

const sheet = ref<CharacterSheet | null>(null);
const loading = ref(true);
const loadError = ref<string | null>(null);
const busy = ref(false);
const message = ref<{ kind: "ok" | "error"; text: string } | null>(null);

// Compendium context.
const species = ref<CompendiumEntry | null>(null);
const background = ref<CompendiumEntry | null>(null);
const classEntries = ref<Record<string, CompendiumEntry>>({});
const subclassEntries = ref<Record<string, CompendiumEntry>>({});
const featEntries = ref<Record<string, CompendiumEntry>>({});
const spellEntries = ref<Record<string, CompendiumEntry>>({});
const conditionNames = ref<string[]>([]);

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    sheet.value = await api.get<CharacterSheet>(`/characters/${props.id}`);
    syncForms();
    void loadContext();
  } catch (err) {
    loadError.value = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  } finally {
    loading.value = false;
  }
}
onMounted(() => {
  void load();
  loadCompendium("condition").then((list) => (conditionNames.value = list.map((c) => c.name))).catch(() => {});
});

async function loadContext() {
  const c = sheet.value;
  if (!c) return;
  const [sp, bg] = await Promise.all([loadEntry("species", c.speciesId), loadEntry("background", c.backgroundId)]);
  species.value = sp;
  background.value = bg;
  const fetchAll = async (type: "class" | "subclass" | "feat" | "spell", ids: string[], target: typeof classEntries) => {
    const missing = [...new Set(ids)].filter((id) => !target.value[id]);
    const entries = await Promise.all(missing.map((id) => loadEntry(type, id)));
    const next = { ...target.value };
    missing.forEach((id, i) => { if (entries[i]) next[id] = entries[i]!; });
    target.value = next;
  };
  await Promise.all([
    fetchAll("class", c.classLevels.map((cl) => cl.classId), classEntries),
    fetchAll("subclass", c.classLevels.map((cl) => cl.subclassId).filter((s): s is string => !!s), subclassEntries),
    fetchAll("feat", c.feats.map((f) => f.slug), featEntries),
    fetchAll("spell", [...c.knownSpells, ...c.computed.alwaysPreparedSpells], spellEntries),
  ]);
}

// Applies a mutating call that returns the updated sheet.
async function act(fn: () => Promise<CharacterSheet | void>, okText?: string) {
  if (busy.value) return;
  busy.value = true;
  message.value = null;
  try {
    const next = await fn();
    if (next) { sheet.value = next; emit("updated", next); }
    if (okText) message.value = { kind: "ok", text: okText };
    void loadContext();
  } catch (err) {
    message.value = { kind: "error", text: errorMessage(err, "That didn't work.") };
  } finally {
    busy.value = false;
  }
}
const path = (suffix = "") => `/characters/${props.id}${suffix}`;
const patch = (body: Record<string, unknown>, okText?: string) => act(() => api.patch<CharacterSheet>(path(), body), okText);

const c = computed(() => sheet.value!);
const comp = computed(() => sheet.value!.computed);
const isDead = computed(() => !!sheet.value && (sheet.value.lifecycleStatus === "dead" || sheet.value.computed.isDead));

const className = (id: string) => classEntries.value[id]?.name ?? prettySlug(id);
const classLine = computed(() => sheet.value?.classLevels.map((cl) => `${className(cl.classId)} ${cl.levels}${cl.subclassId ? ` (${subclassEntries.value[cl.subclassId]?.name ?? prettySlug(cl.subclassId)})` : ""}`).join(" / ") ?? "");
const speciesName = computed(() => {
  if (!sheet.value) return "";
  const lineage = sheet.value.creationChoices.lineage;
  return `${species.value?.name ?? prettySlug(sheet.value.speciesId)}${typeof lineage === "string" ? ` (${prettySlug(lineage)})` : ""}`;
});
const initials = (v: string) => v.split(/\s+/).filter(Boolean).map((p) => p[0]).join("").slice(0, 2).toUpperCase() || "?";

// --- Hit points ---
const hpAmount = ref<number | null>(null);
const damageType = ref("");
const critical = ref(false);
function hpAction(kind: "damage" | "heal" | "temporary-hp") {
  const amount = Math.max(0, Math.floor(Number(hpAmount.value ?? 0)));
  if (!amount) { message.value = { kind: "error", text: "Enter an amount first." }; return; }
  const body: Record<string, unknown> = { amount };
  if (kind === "damage") { if (damageType.value) body.type = damageType.value; body.critical = critical.value; }
  void act(() => api.post<CharacterSheet>(path(`/${kind}`), body), kind === "damage" ? `Took ${amount} damage.` : kind === "heal" ? `Healed ${amount}.` : `Set ${amount} temporary HP.`).then(() => { hpAmount.value = null; critical.value = false; });
}
const hpPercent = computed(() => (sheet.value ? Math.round((100 * sheet.value.currentHp) / Math.max(1, sheet.value.maxHp)) : 0));
function rollDeathSave() {
  void act(async () => {
    const res = await api.post<{ character: CharacterSheet; roll: number; result: string }>(path("/death-save"), {});
    message.value = { kind: res.result === "dead" ? "error" : "ok", text: `Death save: rolled ${res.roll} — ${prettySlug(res.result)}.` };
    return res.character;
  });
}

// --- Rests & hit dice ---
const spendDice = reactive<Record<string, number>>({});
const restResult = ref<string | null>(null);
function shortRest() {
  const hitDice = Object.fromEntries(Object.entries(spendDice).filter(([, n]) => n > 0));
  void act(async () => {
    const res = await api.post<{ character: CharacterSheet; rolls: { die: string; roll: number }[]; healed: number }>(path("/short-rest"), { hitDice });
    restResult.value = res.rolls.length ? `Short rest: rolled ${res.rolls.map((r) => `${r.roll} (${r.die})`).join(", ")} — regained ${res.healed} HP (with CON).` : "Short rest finished.";
    for (const k of Object.keys(spendDice)) spendDice[k] = 0;
    return res.character;
  });
}
function longRest() {
  if (!window.confirm("Take a long rest? HP, hit dice and spell slots are restored and Exhaustion drops by 1.")) return;
  restResult.value = null;
  void act(() => api.post<CharacterSheet>(path("/long-rest"), {}), "Long rest finished.");
}

// --- XP ---
const xpAmount = ref<number | null>(null);
const xpReason = ref("");
const xpError = ref<string | null>(null);
const showLevelUp = ref(false);
async function awardXp() {
  const amount = Math.floor(Number(xpAmount.value ?? 0));
  if (amount < 1) return;
  xpError.value = null;
  try {
    sheet.value = await api.post<CharacterSheet>(path("/xp"), { amount, reason: xpReason.value.trim() });
    emit("updated", sheet.value);
    xpAmount.value = null; xpReason.value = "";
    message.value = { kind: "ok", text: `Awarded ${amount} XP.` };
  } catch (err) {
    xpError.value = err instanceof ApiError && err.status === 403 ? "Only the campaign's GM can award experience." : errorMessage(err, "XP couldn't be awarded.");
  }
}
const xpProgress = computed(() => {
  const s = sheet.value;
  if (!s || s.computed.nextLevelXp === null) return 100;
  return Math.min(100, Math.round((100 * s.experiencePoints) / Math.max(1, s.computed.nextLevelXp)));
});
function onLevelledUp(next: CharacterSheet, text: string) {
  sheet.value = next;
  emit("updated", next);
  showLevelUp.value = false;
  message.value = { kind: "ok", text: `Level up! ${text}` };
  syncForms();
  void loadContext();
}

// --- Skills & saves ---
const skillRows = computed(() => SKILL_NAMES.map((s: SkillName) => ({
  name: s,
  ability: SKILLS[s] as AbilityName,
  bonus: sheet.value?.computed.skillBonuses[s] ?? 0,
  expertise: !!sheet.value?.skillExpertises.includes(s),
  proficient: !!sheet.value?.skillProficiencies.includes(s),
})));

// --- Spells ---
const spellName = (slug: string) => spellEntries.value[slug]?.name ?? prettySlug(slug);
const spellLevel = (slug: string) => (spellEntries.value[slug] ? spellData(spellEntries.value[slug]!).level : 99);
const slotKeys = computed(() => Object.keys(sheet.value?.computed.spellSlotMaxima ?? {}).filter((k) => (sheet.value!.computed.spellSlotMaxima[k] ?? 0) > 0).sort((a, b) => (a === "pact" ? 10 : Number(a)) - (b === "pact" ? 10 : Number(b))));
const slotsLeft = (k: string) => sheet.value?.spellSlotsRemaining[k] ?? 0;
const slotLabel = (k: string) => (k === "pact" ? `Pact (level ${sheet.value?.computed.pactSlotLevel})` : `Level ${k}`);
function useSlot(level: string, delta: number) { void act(() => api.post<CharacterSheet>(path("/spell-slots"), { level, delta })); }
const spellGroups = computed(() => {
  const s = sheet.value;
  if (!s) return [];
  const always = new Set(s.computed.alwaysPreparedSpells);
  const all = [...new Set([...s.knownSpells, ...always])];
  const groups = new Map<number, string[]>();
  for (const slug of all) {
    const lvl = spellLevel(slug);
    groups.set(lvl, [...(groups.get(lvl) ?? []), slug]);
  }
  return [...groups.entries()].sort((a, b) => a[0] - b[0]).map(([level, slugs]) => ({ level, slugs: slugs.sort((x, y) => spellName(x).localeCompare(spellName(y))) }));
});
const preparedLimit = computed(() => sheet.value?.computed.spellcasting.reduce((sum, sc) => sum + sc.preparedSpells, 0) ?? 0);
const preparedCount = computed(() => sheet.value?.preparedSpells.filter((s) => !sheet.value!.computed.alwaysPreparedSpells.includes(s)).length ?? 0);
function togglePrepared(slug: string) {
  const s = sheet.value;
  if (!s) return;
  const prepared = s.preparedSpells.includes(slug) ? s.preparedSpells.filter((x) => x !== slug) : [...s.preparedSpells, slug];
  void patch({ preparedSpells: prepared });
}
const casterName = (id: string) => (id.startsWith("class.") ? className(id) : id.startsWith("species.") ? `${species.value?.name ?? prettySlug(id)} traits` : prettySlug(id));
const spellMeta = (slug: string) => {
  const e = spellEntries.value[slug];
  if (!e) return "";
  const d = spellData(e);
  return [prettySlug(d.school), d.castingTime, d.range, d.duration, d.concentration ? "Concentration" : "", d.ritual ? "Ritual" : ""].filter(Boolean).join(" · ");
};

// --- Conditions ---
const conditionName = ref("");
const conditionRounds = ref<number | null>(null);
async function addCondition() {
  const name = conditionName.value.trim();
  if (!name) return;
  const rounds = Math.floor(Number(conditionRounds.value ?? 0));
  await act(async () => {
    await api.post(path("/conditions"), rounds > 0 ? { name, durationType: "rounds", remainingRounds: rounds } : { name });
    return api.get<CharacterSheet>(path());
  });
  conditionName.value = ""; conditionRounds.value = null;
}
function removeCondition(id: string) {
  void act(async () => { await api.delete(path(`/conditions/${id}`)); return api.get<CharacterSheet>(path()); });
}

// --- Features ---
interface FeatureGroup { title: string; features: (Feature & { meta?: string })[] }
const featureGroups = computed<FeatureGroup[]>(() => {
  const s = sheet.value;
  if (!s) return [];
  const groups: FeatureGroup[] = [];
  for (const cl of s.classLevels) {
    const entry = classEntries.value[cl.classId];
    if (entry) groups.push({ title: `${entry.name} ${cl.levels}`, features: classData(entry).features.filter((f) => featureLevel(f) <= cl.levels).map((f) => ({ ...f, meta: `Level ${featureLevel(f)}` })) });
    const sub = cl.subclassId ? subclassEntries.value[cl.subclassId] : null;
    if (sub) groups.push({ title: sub.name, features: subclassData(sub).features.filter((f) => featureLevel(f) <= cl.levels).map((f) => ({ ...f, meta: `Level ${featureLevel(f)}` })) });
  }
  if (species.value) groups.push({ title: species.value.name, features: speciesData(species.value).traits ?? [] });
  if (background.value) {
    const feats = backgroundData(background.value).features ?? [];
    if (feats.length) groups.push({ title: background.value.name, features: feats });
  }
  return groups.filter((g) => g.features.length);
});
const featRows = computed(() => (sheet.value?.feats ?? []).map((f, i) => {
  const entry = featEntries.value[f.slug];
  const choices = Object.entries(f.choices ?? {}).filter(([, v]) => v !== null && v !== "" && !(typeof v === "object" && !Array.isArray(v) && !Object.keys(v as object).length));
  const describe = (v: unknown): string => Array.isArray(v) ? v.map((x) => prettySlug(String(x).replace(/^(skill|tool):/, ""))).join(", ")
    : typeof v === "object" && v ? Object.entries(v as Record<string, unknown>).map(([k, n]) => `${abilityLabel(k)} +${n}`).join(", ") : prettySlug(String(v));
  return {
    key: `${f.slug}-${i}`,
    name: entry?.name ?? prettySlug(f.slug),
    meta: [prettySlug(f.source), f.level ? `level ${f.level}` : "", entry ? prettySlug(featData(entry).category) : ""].filter(Boolean).join(" · "),
    choices: choices.map(([k, v]) => `${prettySlug(k.replace(/([A-Z])/g, "-$1").toLowerCase())}: ${describe(v)}`),
    benefits: entry ? featData(entry).benefits : [],
  };
}));

// --- Editable details ---
const currency = reactive({ currencyPp: 0, currencyGp: 0, currencyEp: 0, currencySp: 0, currencyCp: 0 });
const details = reactive({ name: "", alignment: "", notes: "" });
function syncForms() {
  const s = sheet.value;
  if (!s) return;
  currency.currencyPp = s.currencyPp; currency.currencyGp = s.currencyGp; currency.currencyEp = s.currencyEp; currency.currencySp = s.currencySp; currency.currencyCp = s.currencyCp;
  details.name = s.name; details.alignment = s.alignment ?? ""; details.notes = s.notes;
}
const currencyDirty = computed(() => !!sheet.value && (Object.keys(currency) as (keyof typeof currency)[]).some((k) => currency[k] !== sheet.value![k]));
const detailsDirty = computed(() => !!sheet.value && (details.name !== sheet.value.name || details.alignment !== (sheet.value.alignment ?? "") || details.notes !== sheet.value.notes));
function saveCurrency() {
  const body = Object.fromEntries((Object.keys(currency) as (keyof typeof currency)[]).map((k) => [k, Math.max(0, Math.floor(Number(currency[k]) || 0))]));
  void patch(body, "Coins saved.").then(syncForms);
}
function saveDetails() {
  if (!details.name.trim()) { message.value = { kind: "error", text: "A character needs a name." }; return; }
  void patch({ name: details.name.trim(), alignment: details.alignment || null, notes: details.notes }, "Saved.").then(syncForms);
}
function setLifecycle(status: "active" | "dead") {
  if (status === "dead" && !window.confirm("Mark this character as dead?")) return;
  void patch(status === "dead" ? { lifecycleStatus: "dead" } : { lifecycleStatus: "active", currentHp: Math.max(1, sheet.value?.currentHp ?? 1), deathSaveFailures: 0, deathSaveSuccesses: 0 }, status === "dead" ? "Marked as dead." : "Returned to the living.");
}
const proficiencyLines = computed(() => {
  const s = sheet.value;
  if (!s) return [];
  return [
    { label: "Armor", value: s.armorTraining.map(prettySlug).join(", ") },
    { label: "Weapons", value: s.weaponProficiencies.map(prettySlug).join(", ") },
    { label: "Tools", value: s.toolProficiencies.join(", ") },
    { label: "Languages", value: s.languageProficiencies.join(", ") },
  ];
});
</script>

<template>
  <p v-if="loading" class="muted">Loading…</p>
  <div v-else-if="loadError" class="card">
    <h2>This character couldn't be loaded</h2>
    <p class="muted">{{ loadError }}</p>
    <button @click="load">Retry</button>
  </div>
  <div v-else-if="sheet" class="sheet" :class="{ dead: isDead }">
    <!-- Header -->
    <header class="sheet-head card">
      <div class="portrait" :style="sheet.image ? { backgroundImage: `url(${backendAssetUrl(sheet.image)})` } : {}">{{ sheet.image ? "" : initials(sheet.name) }}</div>
      <div class="ident">
        <h1>{{ sheet.name }}</h1>
        <p class="muted">Level {{ comp.level }} · {{ speciesName }} · {{ classLine }}</p>
        <p class="muted small">{{ background?.name ?? prettySlug(sheet.backgroundId) }}<template v-if="sheet.alignment"> · {{ sheet.alignment }}</template></p>
        <div class="xp">
          <div class="xp-bar"><span :style="{ width: `${xpProgress}%` }" /></div>
          <small>{{ sheet.experiencePoints.toLocaleString() }}<template v-if="comp.nextLevelXp !== null"> / {{ comp.nextLevelXp.toLocaleString() }}</template> XP</small>
        </div>
      </div>
      <div class="head-actions">
        <button type="button" class="inspiration" :class="{ on: sheet.heroicInspiration }" :disabled="busy" :title="sheet.heroicInspiration ? 'Spend Heroic Inspiration' : 'Gain Heroic Inspiration'" @click="patch({ heroicInspiration: !sheet.heroicInspiration })">
          ✦ Inspiration {{ sheet.heroicInspiration ? "on" : "off" }}
        </button>
        <button v-if="comp.level < 20 && !isDead" type="button" :class="{ secondary: !comp.canLevelUp, glow: comp.canLevelUp }" @click="showLevelUp = true">⬆ Level up</button>
      </div>
    </header>

    <div v-if="isDead" class="banner dead-banner">
      <b>Dead.</b> This character has fallen.
      <button type="button" class="secondary" :disabled="busy" @click="setLifecycle('active')">Return to life</button>
    </div>
    <div v-if="message" class="banner" :class="message.kind" role="status">{{ message.text }} <button type="button" class="link" @click="message = null">✕</button></div>

    <!-- Core stats -->
    <section class="stat-strip">
      <div class="stat"><small>Armor Class</small><b>{{ comp.armorClass }}</b></div>
      <div class="stat"><small>Initiative</small><b>{{ fmtMod(comp.initiativeBonus) }}</b></div>
      <div class="stat"><small>Speed</small><b>{{ comp.speed }} ft</b></div>
      <div class="stat"><small>Proficiency</small><b>{{ fmtMod(comp.proficiencyBonus) }}</b></div>
      <div class="stat"><small>Size</small><b class="sm">{{ comp.size }}</b></div>
      <div class="stat"><small>Passive Perception</small><b>{{ comp.passivePerception }}</b></div>
      <div class="stat"><small>Passive Insight</small><b>{{ comp.passiveInsight }}</b></div>
      <div class="stat"><small>Passive Investigation</small><b>{{ comp.passiveInvestigation }}</b></div>
      <div v-if="comp.darkvision" class="stat"><small>Darkvision</small><b>{{ comp.darkvision }} ft</b></div>
    </section>

    <div class="sheet-grid">
      <!-- Left column -->
      <div class="col">
        <section class="card hp-card">
          <h3>Hit Points</h3>
          <div class="hp-line">
            <b class="hp-now">{{ sheet.currentHp }}</b><span class="muted">/ {{ sheet.maxHp }}</span>
            <span v-if="sheet.temporaryHp" class="temp">+{{ sheet.temporaryHp }} temp</span>
          </div>
          <div class="hp-bar"><span :style="{ width: `${hpPercent}%` }" :class="{ low: hpPercent < 34 }" /></div>
          <div class="hp-controls">
            <input v-model.number="hpAmount" type="number" min="0" inputmode="numeric" placeholder="Amount" aria-label="Amount" />
            <button type="button" class="danger-button" :disabled="busy" @click="hpAction('damage')">Damage</button>
            <button type="button" :disabled="busy || isDead" @click="hpAction('heal')">Heal</button>
            <button type="button" class="secondary" :disabled="busy" @click="hpAction('temporary-hp')">Temp HP</button>
          </div>
          <div class="hp-options">
            <input v-model="damageType" placeholder="Damage type (optional)" maxlength="40" />
            <label class="check"><input v-model="critical" type="checkbox" /> Critical hit</label>
          </div>
          <div v-if="comp.isDying || comp.isStable" class="death-saves">
            <p><b>{{ comp.isStable ? "Stable at 0 HP" : "Dying" }}</b></p>
            <div class="pips-row"><span>Successes</span><i v-for="n in 3" :key="`s${n}`" class="pip ok" :class="{ on: sheet.deathSaveSuccesses >= n }" /></div>
            <div class="pips-row"><span>Failures</span><i v-for="n in 3" :key="`f${n}`" class="pip bad" :class="{ on: sheet.deathSaveFailures >= n }" /></div>
            <button v-if="comp.isDying" type="button" :disabled="busy" @click="rollDeathSave">Roll death save</button>
          </div>
        </section>

        <section class="card">
          <h3>Abilities &amp; Saves</h3>
          <div class="abilities">
            <div v-for="a in ABILITY_NAMES" :key="a" class="ability">
              <small>{{ ABILITY_ABBREVIATIONS[a] }}</small>
              <button v-if="rollable" type="button" class="roll-hit mod" :disabled="isDead" :title="`Roll a ${abilityLabel(a)} check`" @click="emitRoll({ label: `${abilityLabel(a)} check`, ability: a, savingThrow: false })">{{ fmtMod(comp.abilityModifiers[a] ?? 0) }}</button>
              <b v-else>{{ fmtMod(comp.abilityModifiers[a] ?? 0) }}</b>
              <span class="score">{{ sheet[a] }}</span>
              <button v-if="rollable" type="button" class="roll-hit save" :class="{ prof: sheet.savingThrowProficiencies.includes(a) }" :disabled="isDead" :title="`Roll a ${abilityLabel(a)} saving throw`" @click="emitRoll({ label: `${abilityLabel(a)} saving throw`, ability: a, savingThrow: true })">{{ sheet.savingThrowProficiencies.includes(a) ? "●" : "○" }} Save {{ fmtMod(comp.savingThrowBonuses[a] ?? 0) }}</button>
              <span v-else class="save" :class="{ prof: sheet.savingThrowProficiencies.includes(a) }" :title="sheet.savingThrowProficiencies.includes(a) ? 'Proficient' : ''">{{ sheet.savingThrowProficiencies.includes(a) ? "●" : "○" }} Save {{ fmtMod(comp.savingThrowBonuses[a] ?? 0) }}</span>
            </div>
          </div>
        </section>

        <section class="card">
          <h3>Skills</h3>
          <ul class="skills">
            <li v-for="s in skillRows" :key="s.name" :class="{ prof: s.proficient, exp: s.expertise }">
              <component
                :is="rollable ? 'button' : 'div'"
                class="skill-row"
                :class="{ 'roll-hit': rollable }"
                v-bind="rollable ? { type: 'button', disabled: isDead, title: `Roll a ${prettySlug(s.name)} check` } : {}"
                @click="emitRoll({ label: `${prettySlug(s.name)} check`, ability: s.ability, skill: s.name, savingThrow: false })"
              >
                <span class="mark" :title="s.expertise ? 'Expertise' : s.proficient ? 'Proficient' : ''">{{ s.expertise ? "◆" : s.proficient ? "●" : "○" }}</span>
                <span class="skill-name">{{ prettySlug(s.name) }} <small>{{ ABILITY_ABBREVIATIONS[s.ability] }}</small></span>
                <b>{{ fmtMod(s.bonus) }}</b>
              </component>
            </li>
          </ul>
          <p class="muted legend">● proficient · ◆ expertise<template v-if="rollable"> · click a modifier, save or skill to roll it</template></p>
        </section>

        <section class="card">
          <h3>Proficiencies</h3>
          <dl class="kv">
            <div v-for="row in proficiencyLines" :key="row.label"><dt>{{ row.label }}</dt><dd>{{ row.value || "—" }}</dd></div>
          </dl>
        </section>
      </div>

      <!-- Middle column -->
      <div class="col">
        <section class="card">
          <h3>Attacks</h3>
          <div class="attacks">
            <div v-for="atk in comp.attacks" :key="`${atk.inventoryItemId}-${atk.name}`" class="attack">
              <div class="atk-main"><b>{{ atk.name }}</b><span class="atk-bonus">{{ fmtMod(atk.attackBonus) }}</span><span>{{ atk.damage }}{{ atk.damageType ? ` ${atk.damageType}` : "" }}</span></div>
              <small class="muted">{{ [atk.range, ...atk.properties, atk.mastery ? `Mastery: ${atk.mastery}` : "", atk.proficient ? "" : "not proficient"].filter(Boolean).join(" · ") }}</small>
            </div>
          </div>
        </section>

        <section class="card">
          <h3>Hit Dice &amp; Rest</h3>
          <div class="hit-dice">
            <div v-for="(total, die) in comp.hitDice" :key="die" class="die-row">
              <span><b>{{ comp.hitDiceRemaining[die] ?? 0 }}</b> / {{ total }} {{ die }}</span>
              <label>Spend <input v-model.number="spendDice[die]" type="number" min="0" :max="comp.hitDiceRemaining[die] ?? 0" inputmode="numeric" /></label>
            </div>
          </div>
          <div class="row-buttons">
            <button type="button" :disabled="busy || isDead" @click="shortRest">Short rest</button>
            <button type="button" class="secondary" :disabled="busy || isDead" @click="longRest">Long rest</button>
          </div>
          <p v-if="restResult" class="muted small">{{ restResult }}</p>
          <div class="exhaustion">
            <span>Exhaustion <b>{{ sheet.exhaustion }}</b> / 6</span>
            <button type="button" class="secondary small-btn" :disabled="busy || sheet.exhaustion <= 0" aria-label="Reduce exhaustion" @click="patch({ exhaustion: sheet.exhaustion - 1 })">−</button>
            <button type="button" class="secondary small-btn" :disabled="busy || sheet.exhaustion >= 6" aria-label="Increase exhaustion" @click="patch({ exhaustion: sheet.exhaustion + 1 })">+</button>
          </div>
          <p v-if="sheet.exhaustion" class="muted small">−{{ 2 * sheet.exhaustion }} to d20 tests, −{{ 5 * sheet.exhaustion }} ft speed.</p>
        </section>

        <section class="card">
          <h3>Conditions</h3>
          <div v-if="sheet.conditions.length" class="chips">
            <span v-for="cond in sheet.conditions" :key="cond.id" class="chip">
              {{ cond.name }}<small v-if="cond.durationType === 'rounds'"> · {{ cond.remainingRounds }} rnd</small>
              <button type="button" class="chip-x" :aria-label="`Remove ${cond.name}`" :disabled="busy" @click="removeCondition(cond.id)">×</button>
            </span>
          </div>
          <p v-else class="muted small">None.</p>
          <form class="inline-form" @submit.prevent="addCondition">
            <input v-model="conditionName" list="condition-names" placeholder="Condition" maxlength="80" />
            <datalist id="condition-names"><option v-for="n in conditionNames" :key="n" :value="n" /></datalist>
            <input v-model.number="conditionRounds" class="narrow" type="number" min="0" placeholder="Rounds" inputmode="numeric" />
            <button type="submit" :disabled="busy || !conditionName.trim()">Add</button>
          </form>
        </section>

        <section v-if="comp.spellcasting.length || slotKeys.length || spellGroups.length" class="card">
          <h3>Spellcasting</h3>
          <div class="casters">
            <div v-for="sc in comp.spellcasting" :key="sc.classId" class="caster">
              <b>{{ casterName(sc.classId) }}</b>
              <span>{{ abilityLabel(sc.ability) }} · DC {{ sc.saveDc }} · Attack {{ fmtMod(sc.attackBonus) }}</span>
            </div>
          </div>
          <div v-if="slotKeys.length" class="slots">
            <div v-for="k in slotKeys" :key="k" class="slot-row">
              <span class="slot-label">{{ slotLabel(k) }}</span>
              <span class="pips">
                <i v-for="n in comp.spellSlotMaxima[k]" :key="n" class="pip slot" :class="{ on: n <= slotsLeft(k) }" />
              </span>
              <span class="slot-count">{{ slotsLeft(k) }}/{{ comp.spellSlotMaxima[k] }}</span>
              <button type="button" class="secondary small-btn" :disabled="busy || slotsLeft(k) <= 0" @click="useSlot(k, -1)">Use</button>
              <button type="button" class="secondary small-btn" :disabled="busy || slotsLeft(k) >= (comp.spellSlotMaxima[k] ?? 0)" @click="useSlot(k, 1)">Restore</button>
            </div>
          </div>
          <p v-if="preparedLimit" class="muted small">Prepared {{ preparedCount }} / {{ preparedLimit }} (always-prepared spells don't count).</p>
          <div v-for="g in spellGroups" :key="g.level" class="spell-group">
            <h4>{{ g.level === 0 ? "Cantrips" : g.level === 99 ? "Other" : `Level ${g.level}` }}</h4>
            <details v-for="slug in g.slugs" :key="slug" class="spell">
              <summary>
                <span>{{ spellName(slug) }}</span>
                <span v-if="comp.alwaysPreparedSpells.includes(slug)" class="tag">always</span>
                <label v-else-if="g.level > 0 && g.level !== 99" class="prep" @click.stop>
                  <input type="checkbox" :checked="sheet.preparedSpells.includes(slug)" :disabled="busy" @change="togglePrepared(slug)" /> prepared
                </label>
              </summary>
              <p class="muted small">{{ spellMeta(slug) }}</p>
              <p class="spell-text">{{ spellEntries[slug] ? spellData(spellEntries[slug]!).description ?? spellData(spellEntries[slug]!).summary : "" }}</p>
              <p v-if="spellEntries[slug] && spellData(spellEntries[slug]!).higherLevels" class="spell-text muted">{{ spellData(spellEntries[slug]!).higherLevels }}</p>
            </details>
          </div>
        </section>
      </div>

      <!-- Right column -->
      <div class="col">
        <section class="card">
          <h3>Experience</h3>
          <p class="small">{{ sheet.experiencePoints.toLocaleString() }} XP<template v-if="comp.nextLevelXp !== null"> · next level at {{ comp.nextLevelXp.toLocaleString() }}</template><template v-if="comp.canLevelUp"> · <b class="accent">ready to level up</b></template></p>
          <details>
            <summary>Award XP</summary>
            <form class="inline-form" @submit.prevent="awardXp">
              <input v-model.number="xpAmount" class="narrow" type="number" min="1" placeholder="XP" inputmode="numeric" />
              <input v-model="xpReason" maxlength="180" placeholder="Reason (optional)" />
              <button type="submit" :disabled="!xpAmount">Award</button>
            </form>
            <p v-if="xpError" class="error-text small">{{ xpError }}</p>
          </details>
        </section>

        <section class="card">
          <h3>Feats</h3>
          <p v-if="!featRows.length" class="muted small">None.</p>
          <details v-for="f in featRows" :key="f.key" class="feature">
            <summary><b>{{ f.name }}</b> <small class="muted">{{ f.meta }}</small></summary>
            <p v-for="ch in f.choices" :key="ch" class="small accent">{{ ch }}</p>
            <p v-for="(b, i) in f.benefits" :key="i" class="feature-text">{{ b.name ? `${b.name}. ` : "" }}{{ b.text }}</p>
          </details>
        </section>

        <section v-for="g in featureGroups" :key="g.title" class="card">
          <h3>{{ g.title }}</h3>
          <details v-for="(f, i) in g.features" :key="`${f.name}-${i}`" class="feature">
            <summary><b>{{ f.name }}</b> <small v-if="f.meta" class="muted">{{ f.meta }}</small></summary>
            <p class="feature-text">{{ f.text }}</p>
          </details>
        </section>

        <section class="card">
          <h3>Coins</h3>
          <form class="coins" @submit.prevent="saveCurrency">
            <label v-for="[key, label] in ([['currencyPp', 'PP'], ['currencyGp', 'GP'], ['currencyEp', 'EP'], ['currencySp', 'SP'], ['currencyCp', 'CP']] as const)" :key="key">
              <small>{{ label }}</small><input v-model.number="currency[key]" type="number" min="0" inputmode="numeric" />
            </label>
            <button type="submit" :disabled="busy || !currencyDirty">Save</button>
          </form>
        </section>

        <section class="card">
          <h3>Details &amp; Notes</h3>
          <form class="details-form" @submit.prevent="saveDetails">
            <label>Name<input v-model="details.name" maxlength="80" /></label>
            <label>Alignment
              <select v-model="details.alignment"><option value="">—</option><option v-for="a in ALIGNMENTS" :key="a" :value="a">{{ a }}</option><option v-if="details.alignment && !ALIGNMENTS.includes(details.alignment)" :value="details.alignment">{{ details.alignment }}</option></select>
            </label>
            <label>Notes<textarea v-model="details.notes" rows="6" maxlength="20000" /></label>
            <button type="submit" :disabled="busy || !detailsDirty">Save</button>
          </form>
          <details v-if="!isDead" class="danger-zone">
            <summary>Character status</summary>
            <button type="button" class="danger-button" :disabled="busy" @click="setLifecycle('dead')">Mark as dead</button>
          </details>
        </section>
      </div>
    </div>

    <LevelUpDialog v-if="showLevelUp" :character="sheet" @close="showLevelUp = false" @done="onLevelledUp" />
  </div>
</template>

<style scoped>
.sheet { max-width: 1400px; margin: 0 auto; display: grid; gap: 0.9rem; }
.sheet.dead .sheet-head { filter: grayscale(0.7); }
.card h3 { margin: 0 0 0.6rem; color: var(--accent); font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.06em; }
.card { margin: 0; }
.small { font-size: 0.82rem; }
.accent { color: var(--accent); }
.error-text { color: var(--danger); }

.sheet-head { display: flex; gap: 1.1rem; align-items: center; flex-wrap: wrap; }
.portrait { width: 92px; height: 92px; border-radius: 50%; border: 2px solid #a7782e; background: #111a20 center/cover; display: grid; place-items: center; color: var(--accent); font-size: 1.5rem; flex-shrink: 0; box-shadow: 0 0 0 5px rgba(210, 154, 58, 0.07), inset 0 0 20px #000; }
.ident { flex: 1; min-width: 220px; }
.ident h1 { margin: 0; font-weight: 500; color: #eee6d9; }
.ident p { margin: 0.15rem 0; }
.xp { display: flex; align-items: center; gap: 0.6rem; margin-top: 0.4rem; max-width: 420px; }
.xp-bar { flex: 1; height: 6px; border-radius: 3px; background: #1b252c; overflow: hidden; }
.xp-bar span { display: block; height: 100%; background: linear-gradient(90deg, #a66e1f, #e4ad4f); }
.xp small { color: var(--text-muted); white-space: nowrap; }
.head-actions { display: flex; gap: 0.5rem; flex-wrap: wrap; }
.inspiration { background: transparent; border: 1px solid var(--border); color: var(--text-muted); }
.inspiration.on { border-color: var(--accent); color: var(--accent); background: rgba(210, 154, 58, 0.12); box-shadow: 0 0 12px rgba(210, 154, 58, 0.25); }
.glow { box-shadow: 0 0 14px rgba(210, 154, 58, 0.4); }

.banner { display: flex; align-items: center; gap: 0.7rem; flex-wrap: wrap; padding: 0.6rem 0.9rem; border-radius: 6px; border: 1px solid var(--border); font-size: 0.88rem; }
.banner.ok { border-color: #3d6b47; background: rgba(106, 196, 122, 0.08); }
.banner.error, .dead-banner { border-color: var(--danger); background: rgba(209, 96, 96, 0.1); color: #f0b4b0; }
.banner .link { margin-left: auto; background: none; border: none; color: inherit; padding: 0 0.3rem; }

.stat-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 0.5rem; }
.stat { display: grid; gap: 0.15rem; justify-items: center; padding: 0.6rem 0.4rem; border: 1px solid var(--border); border-radius: 6px; background: var(--bg-elevated); text-align: center; }
.stat small { color: var(--text-muted); font-size: 0.62rem; text-transform: uppercase; letter-spacing: 0.04em; }
.stat b { font-size: 1.35rem; color: #eadfcd; }
.stat b.sm { font-size: 1rem; }

.sheet-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.9rem; align-items: start; }
.col { display: grid; gap: 0.9rem; min-width: 0; }

.hp-line { display: flex; align-items: baseline; gap: 0.4rem; }
.hp-now { font-size: 2.2rem; color: #eee6d9; }
.temp { margin-left: auto; color: #7fb5e0; font-size: 0.9rem; }
.hp-bar { height: 8px; border-radius: 4px; background: #1b252c; overflow: hidden; margin: 0.4rem 0 0.7rem; }
.hp-bar span { display: block; height: 100%; background: linear-gradient(90deg, #3f8a4f, #6ac47a); }
.hp-bar span.low { background: linear-gradient(90deg, #8e3434, #d16060); }
.hp-controls { display: grid; grid-template-columns: minmax(70px, 1fr) repeat(3, auto); gap: 0.4rem; }
.hp-controls input { min-width: 0; }
.hp-options { display: flex; gap: 0.5rem; align-items: center; margin-top: 0.45rem; flex-wrap: wrap; }
.hp-options input:not([type="checkbox"]) { flex: 1; min-width: 140px; }
.check { display: flex; align-items: center; gap: 0.3rem; font-size: 0.82rem; color: var(--text-muted); white-space: nowrap; }
.check input { width: auto; }
.death-saves { margin-top: 0.8rem; padding-top: 0.6rem; border-top: 1px solid var(--border); display: grid; gap: 0.35rem; }
.death-saves p { margin: 0; color: var(--danger); }
.pips-row { display: flex; align-items: center; gap: 0.4rem; font-size: 0.8rem; color: var(--text-muted); }
.pips-row span { width: 80px; }
.pip { display: inline-block; width: 14px; height: 14px; border-radius: 50%; border: 1px solid var(--border); }
.pip.ok.on { background: var(--success); border-color: var(--success); }
.pip.bad.on { background: var(--danger); border-color: var(--danger); }
.pip.slot { border-color: #7b6132; }
.pip.slot.on { background: var(--accent); border-color: var(--accent); }

.abilities { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.45rem; }
.ability { display: grid; justify-items: center; gap: 0.1rem; padding: 0.55rem 0.3rem; border: 1px solid var(--border); border-radius: 6px; background: rgba(5, 10, 14, 0.45); }
.ability small { color: var(--text-muted); font-size: 0.65rem; letter-spacing: 0.06em; }
.ability b { font-size: 1.4rem; color: #eee6d9; }
.ability .score { font-size: 0.78rem; padding: 0 0.5rem; border: 1px solid var(--border); border-radius: 999px; }
.ability .save { font-size: 0.72rem; color: var(--text-muted); margin-top: 0.2rem; }
.ability .save.prof { color: var(--accent); }

/* Rollable stats (sheet shown over the game board). */
.roll-hit { background: none; border: 1px solid transparent; border-radius: 4px; cursor: pointer; box-shadow: none; transition: border-color 0.12s, background 0.12s; }
.roll-hit:hover:not(:disabled), .roll-hit:focus-visible { border-color: var(--accent); background: rgba(210, 154, 58, 0.12); transform: none; }
.roll-hit:disabled { cursor: not-allowed; opacity: 0.6; }
.ability .roll-hit.mod { font-size: 1.4rem; font-weight: 700; color: #eee6d9; padding: 0 0.45rem; line-height: 1.3; }
.ability .roll-hit.save { padding: 0.05rem 0.35rem; }

.skills { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.1rem; }
.skills li { padding: 0; border-bottom: 1px solid rgba(37, 48, 58, 0.6); font-size: 0.86rem; color: var(--text-muted); }
.skill-row { display: grid; grid-template-columns: 1.2rem 1fr auto; align-items: center; width: 100%; padding: 0.22rem 0.2rem; text-align: left; font: inherit; color: inherit; }
.skills li.prof, .skills li.exp { color: var(--text); }
.skills .mark { color: var(--accent); font-size: 0.75rem; }
.skills small { font-size: 0.62rem; color: var(--text-muted); }
.legend { font-size: 0.7rem; margin: 0.4rem 0 0; }
.kv { margin: 0; display: grid; gap: 0.4rem; }
.kv div { display: grid; grid-template-columns: 90px 1fr; gap: 0.5rem; font-size: 0.84rem; }
.kv dt { color: var(--text-muted); }
.kv dd { margin: 0; }

.attacks { display: grid; gap: 0.4rem; }
.attack { padding: 0.45rem 0.55rem; border: 1px solid var(--border); border-radius: 6px; background: rgba(5, 10, 14, 0.4); }
.atk-main { display: flex; gap: 0.6rem; align-items: baseline; flex-wrap: wrap; }
.atk-main b { flex: 1; min-width: 120px; }
.atk-bonus { color: var(--accent); font-weight: 600; }
.attack small { font-size: 0.72rem; text-transform: capitalize; }

.hit-dice { display: grid; gap: 0.4rem; }
.die-row { display: flex; justify-content: space-between; align-items: center; gap: 0.6rem; }
.die-row label { display: flex; align-items: center; gap: 0.35rem; font-size: 0.8rem; color: var(--text-muted); }
.die-row input { width: 70px; }
.row-buttons { display: flex; gap: 0.5rem; margin-top: 0.6rem; flex-wrap: wrap; }
.exhaustion { display: flex; align-items: center; gap: 0.5rem; margin-top: 0.8rem; padding-top: 0.6rem; border-top: 1px solid var(--border); }
.exhaustion span { flex: 1; }
.small-btn { padding: 0.3rem 0.6rem; font-size: 0.8rem; min-width: 34px; min-height: 32px; }

.chips { display: flex; flex-wrap: wrap; gap: 0.35rem; margin-bottom: 0.6rem; }
.chip { display: inline-flex; align-items: center; gap: 0.25rem; padding: 0.25rem 0.3rem 0.25rem 0.6rem; border: 1px solid #6b5530; border-radius: 999px; font-size: 0.8rem; background: rgba(210, 154, 58, 0.08); }
.chip small { color: var(--text-muted); }
.chip-x { background: none; border: none; color: inherit; padding: 0 0.35rem; font-size: 1rem; min-height: 28px; }
.inline-form { display: flex; gap: 0.4rem; flex-wrap: wrap; max-width: none; margin-top: 0.4rem; }
.inline-form input { flex: 1; min-width: 120px; }
.inline-form .narrow { flex: 0 0 90px; min-width: 0; }

.casters { display: grid; gap: 0.3rem; margin-bottom: 0.6rem; }
.caster { display: flex; justify-content: space-between; gap: 0.5rem; flex-wrap: wrap; font-size: 0.84rem; }
.caster span { color: var(--text-muted); }
.slots { display: grid; gap: 0.35rem; margin-bottom: 0.6rem; }
.slot-row { display: grid; grid-template-columns: 7rem 1fr auto auto auto; gap: 0.4rem; align-items: center; font-size: 0.82rem; }
.pips { display: flex; gap: 0.25rem; flex-wrap: wrap; }
.slot-count { color: var(--text-muted); }
.spell-group h4 { margin: 0.7rem 0 0.25rem; font-size: 0.75rem; color: var(--text-muted); text-transform: uppercase; letter-spacing: 0.05em; }
.spell { border-bottom: 1px solid rgba(37, 48, 58, 0.6); }
.spell summary { display: flex; align-items: center; gap: 0.5rem; padding: 0.35rem 0; cursor: pointer; font-size: 0.88rem; }
.spell summary > span:first-child { flex: 1; }
.tag { font-size: 0.65rem; padding: 0.1rem 0.4rem; border-radius: 999px; border: 1px solid var(--accent); color: var(--accent); }
.prep { display: flex; align-items: center; gap: 0.25rem; font-size: 0.72rem; color: var(--text-muted); }
.prep input { width: auto; }
.spell-text, .feature-text { white-space: pre-line; font-size: 0.82rem; margin: 0.25rem 0 0.5rem; }

.feature { border-bottom: 1px solid rgba(37, 48, 58, 0.6); padding: 0.3rem 0; }
.feature summary { cursor: pointer; font-size: 0.88rem; }
.feature p { margin: 0.3rem 0; }

.coins { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 0.4rem; max-width: none; align-items: end; }
.coins label { display: grid; gap: 0.2rem; text-align: center; }
.coins small { color: var(--text-muted); font-size: 0.68rem; }
.coins input { text-align: center; min-width: 0; padding-left: 0.2rem; padding-right: 0.2rem; }
.coins button { grid-column: 1 / -1; }
.details-form { display: grid; gap: 0.5rem; max-width: none; }
.details-form label { display: grid; gap: 0.25rem; font-size: 0.82rem; color: var(--text-muted); }
.details-form textarea { resize: vertical; }
.danger-zone { margin-top: 0.8rem; font-size: 0.82rem; }
.danger-zone summary { cursor: pointer; color: var(--text-muted); }
.danger-zone button { margin-top: 0.5rem; }

@media (max-width: 1200px) {
  .sheet-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .sheet-grid .col:last-child { grid-column: 1 / -1; grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 760px) {
  .sheet-grid, .sheet-grid .col:last-child { grid-template-columns: 1fr; }
  .sheet-head { gap: 0.8rem; }
  .portrait { width: 68px; height: 68px; font-size: 1.1rem; }
  .ident h1 { font-size: 1.5rem; }
  .head-actions { width: 100%; }
  .head-actions button { flex: 1; min-height: 40px; }
  .stat-strip { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .stat b { font-size: 1.1rem; }
  .hp-controls { grid-template-columns: 1fr 1fr; }
  .hp-controls input { grid-column: 1 / -1; }
  .hp-controls button { min-height: 42px; }
  .slot-row { grid-template-columns: 1fr auto auto auto; }
  .slot-row .pips { grid-column: 1 / -1; grid-row: 2; }
  .coins { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
</style>
