<script setup lang="ts">
import { computed, nextTick, onMounted, reactive, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import type { AlphaCharacteristics, CampaignWithRole, CharacterSheet, CompendiumEntry } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";
import { apiUrl, backendAssetUrl } from "../api/urls.js";

// Real Crow Creation (see wiki/alpha/Character-and-Inventory.md and
// docs/characters-book-roadmap.md Tier 1): roll (or pick) a Background,
// which fixes one characteristic to 2 and sets starting Stamina; the
// remaining two characteristics are the player's choice of "1 and 0" or
// "-1 and 2", assigned however they like (Characters Book, Crow Creation
// step 2). Species and class don't exist in Playtest 2 - CONFIRMED absent,
// not unconfirmed - see docs/playtest2-migration.md's Species/class row.
//
// Background expertises are persisted server-side. Starting traits remain
// informational until the trait-tree ledger is implemented.
const route = useRoute();
const router = useRouter();
const campaignId = typeof route.query.campaignId === "string" ? route.query.campaignId : null;
const replacementOfferId = typeof route.query.replacementOfferId === "string" ? route.query.replacementOfferId : null;
const replacementBackgroundIds = new Set(typeof route.query.replacementBackgrounds === "string" ? route.query.replacementBackgrounds.split(",").filter(Boolean) : []);
const campaign = ref<CampaignWithRole | null>(null);
if (campaignId) api.get<CampaignWithRole>(`/campaigns/${campaignId}`).then((value) => (campaign.value = value)).catch(() => {});

type Score = "strength" | "agility" | "mind";
const SCORE_NAMES: Score[] = ["strength", "agility", "mind"];
const SCORE_LABEL: Record<Score, string> = { strength: "Strength", agility: "Agility", mind: "Mind" };

// A single authoritative draft object - every step and the preview read
// from this, nothing recomputes its own copy of creation state.
const draft = reactive({
  name: "",
  image: null as string | null,
  backgroundSlug: null as string | null,
  backgroundCharacteristic: null as Score | null,
  remainingScheme: "1-0" as "1-0" | "-1-2",
  remainingHighStat: null as Score | null,
});

const backgrounds = ref<CompendiumEntry[]>([]);
const backgroundsError = ref<string | null>(null);
onMounted(async () => {
  try {
    backgrounds.value = await api.get<CompendiumEntry[]>("/compendium?type=background");
  } catch {
    backgroundsError.value = "Couldn't load Backgrounds.";
  }
});

const selectedBackground = computed(() => backgrounds.value.find((b) => b.slug === draft.backgroundSlug) ?? null);

interface BackgroundData {
  characteristic: Score | Score[] | "any";
  startingStamina: number;
  startingTrait: { tree: string; name: string };
  startingExpertises: { name: string; uses: number }[];
  startingEquipment: { label: string; itemId: string | null }[];
}
function backgroundData(bg: CompendiumEntry): BackgroundData {
  return bg.data as unknown as BackgroundData;
}
function characteristicSummary(bg: CompendiumEntry): string {
  const c = backgroundData(bg).characteristic;
  if (c === "any") return "Any +2";
  return (Array.isArray(c) ? c : [c]).map((s) => `${SCORE_LABEL[s]} +2`).join(" or ");
}

const characteristicOptions = computed<Score[]>(() => {
  if (!selectedBackground.value) return [];
  const c = backgroundData(selectedBackground.value).characteristic;
  if (c === "any") return SCORE_NAMES;
  return Array.isArray(c) ? c : [c];
});

watch(() => draft.backgroundSlug, () => {
  draft.backgroundCharacteristic = characteristicOptions.value.length === 1 ? characteristicOptions.value[0] : null;
  draft.remainingHighStat = null;
});
watch(() => draft.backgroundCharacteristic, () => {
  draft.remainingHighStat = null;
});

const remainingStats = computed<Score[]>(() => SCORE_NAMES.filter((s) => s !== draft.backgroundCharacteristic));

const characteristics = computed<AlphaCharacteristics>(() => {
  const result: AlphaCharacteristics = { strength: 0, agility: 0, mind: 0 };
  if (!draft.backgroundCharacteristic) return result;
  result[draft.backgroundCharacteristic] = 2;
  if (!draft.remainingHighStat) return result;
  const [high, low] = draft.remainingScheme === "1-0" ? [1, 0] : [2, -1];
  const other = remainingStats.value.find((s) => s !== draft.remainingHighStat)!;
  result[draft.remainingHighStat] = high;
  result[other] = low;
  return result;
});

const maxStamina = computed(() => (selectedBackground.value ? backgroundData(selectedBackground.value).startingStamina : 0));

// Briefly flashes a preview value gold when a choice changes it - purely
// cosmetic feedback, no effect on the underlying draft/computed state.
const flashing = reactive<Record<string, boolean>>({});
function flash(key: string) {
  flashing[key] = false;
  requestAnimationFrame(() => {
    flashing[key] = true;
    window.setTimeout(() => (flashing[key] = false), 900);
  });
}
watch(() => characteristics.value.strength, (v, old) => old !== undefined && v !== old && flash("strength"));
watch(() => characteristics.value.agility, (v, old) => old !== undefined && v !== old && flash("agility"));
watch(() => characteristics.value.mind, (v, old) => old !== undefined && v !== old && flash("mind"));
watch(maxStamina, (v, old) => old !== undefined && v !== old && flash("stamina"));

const justRolled = ref(false);
function rollBackground() {
  const row = 1 + Math.floor(Math.random() * 6);
  const col = 1 + Math.floor(Math.random() * 6);
  const match = backgrounds.value.find((b) => {
    const d = b.data as { rollRow: number; rollCol: number };
    return d.rollRow === row && d.rollCol === col;
  });
  if (!match) return;
  draft.backgroundSlug = match.slug;
  justRolled.value = false;
  nextTick(() => {
    justRolled.value = true;
    document.getElementById(`bg-card-${match.slug}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    window.setTimeout(() => (justRolled.value = false), 1200);
  });
}

const backgroundSearch = ref("");
const filteredBackgrounds = computed(() => {
  const q = backgroundSearch.value.trim().toLowerCase();
  const offered = replacementOfferId ? backgrounds.value.filter((background) => replacementBackgroundIds.has(background.slug)) : backgrounds.value;
  if (!q) return offered;
  return offered.filter((b) => b.name.toLowerCase().includes(q));
});

function initials(value: string): string {
  return value.split(/\s+/).filter(Boolean).map((part) => part[0]).join("").slice(0, 2).toUpperCase() || "?";
}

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
function removePortrait() {
  draft.image = null;
}

// --- Steps ---
type StepId = "identity" | "background" | "characteristics" | "traits" | "equipment" | "review";
const STEPS: { id: StepId; number: string; label: string }[] = [
  { id: "identity", number: "01", label: "Identity" },
  { id: "background", number: "02", label: "Background" },
  { id: "characteristics", number: "03", label: "Characteristics" },
  { id: "traits", number: "04", label: "Traits & Expertises" },
  { id: "equipment", number: "05", label: "Equipment" },
  { id: "review", number: "06", label: "Review" },
];
const stepIndex = ref(0);
const step = computed(() => STEPS[stepIndex.value]);
const maxUnlockedIndex = ref(0);
watch(stepIndex, (i) => { if (i > maxUnlockedIndex.value) maxUnlockedIndex.value = i; });

const stepValid: Record<StepId, () => boolean> = {
  identity: () => !!draft.name.trim(),
  background: () => !!selectedBackground.value && !!draft.backgroundCharacteristic,
  characteristics: () => !!draft.remainingHighStat,
  traits: () => true,
  equipment: () => true,
  review: () => canSubmit.value,
};
const canAdvance = computed(() => stepValid[step.value.id]());

function goToStep(i: number) {
  if (i <= maxUnlockedIndex.value) stepIndex.value = i;
}
function goNext() {
  if (!canAdvance.value) return;
  if (stepIndex.value < STEPS.length - 1) stepIndex.value++;
  else void handleSubmit();
}
function goBack() {
  if (stepIndex.value > 0) stepIndex.value--;
}

const error = ref<string | null>(null);
const submitting = ref(false);
const canSubmit = computed(
  () => !!draft.name.trim() && !!selectedBackground.value && !!draft.backgroundCharacteristic && !!draft.remainingHighStat && !submitting.value,
);

async function handleSubmit() {
  if (!canSubmit.value) return;
  error.value = null;
  submitting.value = true;
  try {
    const character = await api.post<CharacterSheet>("/characters", {
      name: draft.name.trim(),
      campaignId,
      image: draft.image,
      backgroundId: selectedBackground.value!.slug,
      characteristics: characteristics.value,
      maxStamina: maxStamina.value,
      replacementOfferId: replacementOfferId ?? undefined,
    });
    router.push({ name: "character-sheet", params: { id: character.id } });
  } catch (err) {
    error.value = err instanceof ApiError ? err.message : "Something went wrong";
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
        <p>Build your next Crow.<template v-if="campaignId"> For {{ campaign?.name ?? "…" }}.</template></p>
      </div>
      <div class="creator-step-badge">Step {{ stepIndex + 1 }} of {{ STEPS.length }}</div>
    </header>

    <div class="creator-workspace-3col">
      <nav class="creator-steps" aria-label="Creation steps">
        <button
          v-for="(s, i) in STEPS"
          :key="s.id"
          type="button"
          class="creator-step-item"
          :class="{ current: i === stepIndex, done: i < stepIndex, locked: i > maxUnlockedIndex }"
          :disabled="i > maxUnlockedIndex"
          @click="goToStep(i)"
        >
          <span class="step-marker">{{ i < stepIndex ? "✓" : s.number }}</span>
          <span>{{ s.label }}</span>
        </button>
      </nav>

      <main class="creator-step-content">
        <!-- 01 Identity -->
        <section v-if="step.id === 'identity'" class="step-panel">
          <h2>Who are you?</h2>
          <p class="muted step-intro">Every crow needs a name - and a face, if you have one to give it.</p>

          <label class="field">Character Name<input v-model="draft.name" maxlength="80" placeholder="Name your Crow" autofocus /></label>

          <div class="portrait-row">
            <div class="portrait-upload" :class="{ 'has-image': !!draft.image }" :style="portraitUrl ? { backgroundImage: `url(${portraitUrl})` } : {}" @click="portraitInput?.click()">
              <span v-if="!draft.image">{{ initials(draft.name || "Unnamed Crow") }}</span>
              <input ref="portraitInput" type="file" accept="image/jpeg,image/png,image/webp" :disabled="imageUploading" style="display: none" @change="handleImageUpload" />
            </div>
            <div class="portrait-actions">
              <button type="button" class="secondary" :disabled="imageUploading" @click="portraitInput?.click()">{{ imageUploading ? "Uploading…" : "Upload Portrait" }}</button>
              <button v-if="draft.image" type="button" class="link-btn" @click="removePortrait">Remove Portrait</button>
              <p v-if="imageUploadError" class="error-text">{{ imageUploadError }}</p>
            </div>
          </div>
        </section>

        <!-- 02 Background -->
        <section v-else-if="step.id === 'background'" class="step-panel">
          <h2>Where did you come from?</h2>
          <p class="muted step-intro">Every crow came from somewhere. Roll 2d6, or choose the life you left behind.</p>
          <p v-if="replacementOfferId" class="muted step-note">The server rolled these Backgrounds using your dead Crow's earned Advancement bonuses. Choose one result.</p>
          <p v-if="backgroundsError" class="error-text">{{ backgroundsError }}</p>

          <div class="background-controls">
            <button v-if="!replacementOfferId" type="button" class="secondary" @click="rollBackground">🎲 Roll 2d6</button>
            <input v-model="backgroundSearch" class="bg-search" type="text" placeholder="Search backgrounds…" />
          </div>

          <div class="bg-card-grid">
            <button
              v-for="bg in filteredBackgrounds"
              :id="`bg-card-${bg.slug}`"
              :key="bg.slug"
              type="button"
              class="bg-card"
              :class="{ selected: draft.backgroundSlug === bg.slug, 'just-rolled': draft.backgroundSlug === bg.slug && justRolled }"
              @click="draft.backgroundSlug = bg.slug"
            >
              <h4>{{ bg.name }}</h4>
              <div class="bg-card-facts">
                <span>{{ characteristicSummary(bg) }}</span>
                <span>Stamina {{ backgroundData(bg).startingStamina }}</span>
              </div>
              <p class="bg-card-trait">{{ backgroundData(bg).startingTrait.tree }}: {{ backgroundData(bg).startingTrait.name }}</p>
              <p class="bg-card-sub">{{ backgroundData(bg).startingExpertises.length }} expertise grants · {{ backgroundData(bg).startingEquipment.length }} starting items</p>
            </button>
          </div>

          <template v-if="selectedBackground && characteristicOptions.length > 1">
            <h3 class="sub-heading">Set to 2</h3>
            <div class="choice-row">
              <button
                v-for="opt in characteristicOptions"
                :key="opt"
                type="button"
                class="choice-btn"
                :class="{ active: draft.backgroundCharacteristic === opt }"
                @click="draft.backgroundCharacteristic = opt"
              >{{ SCORE_LABEL[opt] }}</button>
            </div>
          </template>
        </section>

        <!-- 03 Characteristics -->
        <section v-else-if="step.id === 'characteristics'" class="step-panel">
          <h2>What are you capable of?</h2>
          <p class="muted step-intro">{{ selectedBackground?.name }} fixes {{ draft.backgroundCharacteristic ? SCORE_LABEL[draft.backgroundCharacteristic] : "one characteristic" }} at +2. The rest is your choice of a 1 and a 0, or a -1 and a 2, assigned however you like.</p>

          <h3 class="sub-heading">Remaining characteristics</h3>
          <div class="choice-row">
            <button type="button" class="choice-btn" :class="{ active: draft.remainingScheme === '1-0' }" @click="draft.remainingScheme = '1-0'; draft.remainingHighStat = null">1 and 0</button>
            <button type="button" class="choice-btn" :class="{ active: draft.remainingScheme === '-1-2' }" @click="draft.remainingScheme = '-1-2'; draft.remainingHighStat = null">-1 and 2</button>
          </div>
          <p class="muted" style="font-size: 0.85rem; margin: 0.6rem 0 0.3rem">
            Which of {{ remainingStats.map((s) => SCORE_LABEL[s]).join(" / ") }} gets the higher value ({{ draft.remainingScheme === "1-0" ? "1" : "2" }})?
          </p>
          <div class="choice-row">
            <button
              v-for="stat in remainingStats"
              :key="stat"
              type="button"
              class="choice-btn"
              :class="{ active: draft.remainingHighStat === stat }"
              @click="draft.remainingHighStat = stat"
            >{{ SCORE_LABEL[stat] }}</button>
          </div>

          <div class="result-grid">
            <div v-for="s in SCORE_NAMES" :key="s" class="result-cell">
              <small>{{ SCORE_LABEL[s] }}</small>
              <b>{{ characteristics[s] >= 0 ? "+" : "" }}{{ characteristics[s] }}</b>
            </div>
          </div>
        </section>

        <!-- 04 Traits & Expertises -->
        <section v-else-if="step.id === 'traits'" class="step-panel">
          <h2>What have you learned?</h2>
          <p class="muted step-intro">{{ selectedBackground?.name }}'s starting trait and expertise grants.</p>
          <template v-if="selectedBackground">
            <h3 class="sub-heading">Starting Trait</h3>
            <p>{{ backgroundData(selectedBackground).startingTrait.tree }}: <strong>{{ backgroundData(selectedBackground).startingTrait.name }}</strong></p>
            <h3 class="sub-heading">Expertise Uses</h3>
            <ul class="plain-list">
              <li v-for="e in backgroundData(selectedBackground).startingExpertises" :key="e.name">{{ e.name }} ({{ e.uses }})</li>
            </ul>
            <p class="muted step-note">These expertise uses will be recorded on your character sheet and recharge on rest. The starting trait remains informational until the trait-tree ledger is built.</p>
          </template>
        </section>

        <!-- 05 Equipment -->
        <section v-else-if="step.id === 'equipment'" class="step-panel">
          <h2>What are you carrying?</h2>
          <p class="muted step-intro">Every crow starts with an empty coin purse, a knife, a rope, six rations, and 3d6 gc - plus whatever {{ selectedBackground?.name ?? "your background" }} provides.</p>
          <template v-if="selectedBackground">
            <ul class="plain-list">
              <li>Knife</li>
              <li>Rope</li>
              <li>6 Rations</li>
              <li>3d6 gc (rolled when your character is created)</li>
              <li v-for="e in backgroundData(selectedBackground).startingEquipment" :key="e.label">{{ e.label }}</li>
            </ul>
            <p class="muted step-note">This is applied to your inventory automatically when you create the character.</p>
          </template>
        </section>

        <!-- 06 Review -->
        <section v-else class="step-panel">
          <h2>Review your Crow</h2>
          <p class="muted step-intro">Check everything before you bring {{ draft.name || "your Crow" }} into the world.</p>

          <dl class="review-grid">
            <div><dt>Name</dt><dd>{{ draft.name || "—" }}</dd></div>
            <div><dt>Background</dt><dd>{{ selectedBackground?.name ?? "—" }}</dd></div>
            <div><dt>Strength</dt><dd>{{ characteristics.strength >= 0 ? "+" : "" }}{{ characteristics.strength }}</dd></div>
            <div><dt>Agility</dt><dd>{{ characteristics.agility >= 0 ? "+" : "" }}{{ characteristics.agility }}</dd></div>
            <div><dt>Mind</dt><dd>{{ characteristics.mind >= 0 ? "+" : "" }}{{ characteristics.mind }}</dd></div>
            <div><dt>Stamina</dt><dd>{{ maxStamina }}</dd></div>
            <div><dt>Speed</dt><dd>5</dd></div>
            <div v-if="selectedBackground"><dt>Starting Trait</dt><dd>{{ backgroundData(selectedBackground).startingTrait.name }}</dd></div>
          </dl>

          <template v-if="selectedBackground">
            <h3 class="sub-heading">Equipment</h3>
            <ul class="plain-list">
              <li>Knife, Rope, 6 Rations, 3d6 gc</li>
              <li v-for="e in backgroundData(selectedBackground).startingEquipment" :key="e.label">{{ e.label }}</li>
            </ul>
          </template>

          <p v-if="error" class="error-text">{{ error }}</p>
        </section>
      </main>

      <aside class="creator-preview-panel">
        <h3>✦ Character Preview</h3>
        <div class="creator-preview-portrait" :class="{ 'has-image': !!draft.image }" :style="portraitUrl ? { backgroundImage: `url(${portraitUrl})` } : {}">
          {{ draft.image ? "" : initials(draft.name || "Unnamed Crow") }}
        </div>
        <h2>{{ draft.name || "Unnamed Crow" }}</h2>
        <p class="muted preview-background">{{ selectedBackground?.name ?? "—" }}</p>
        <div class="preview-divider" />
        <div class="creator-preview-scores">
          <span v-for="s in SCORE_NAMES" :key="s" :class="{ flash: flashing[s] }">
            <small>{{ s.slice(0, 3).toUpperCase() }}</small><b>{{ characteristics[s] >= 0 ? "+" : "" }}{{ characteristics[s] }}</b>
          </span>
        </div>
        <dl class="preview-facts">
          <div><dt>Stamina</dt><dd :class="{ flash: flashing.stamina }">{{ maxStamina || "—" }}</dd></div>
          <div><dt>Speed</dt><dd>5</dd></div>
          <div><dt>Campaign</dt><dd>{{ campaign?.name ?? "Unassigned" }}</dd></div>
        </dl>
        <template v-if="selectedBackground">
          <div class="preview-divider" />
          <dl class="preview-facts">
            <div><dt>Trait</dt><dd>{{ backgroundData(selectedBackground).startingTrait.name }}</dd></div>
          </dl>
          <h4 class="preview-subheading">Expertises</h4>
          <p class="preview-list">{{ backgroundData(selectedBackground).startingExpertises.map((e) => `${e.name} ×${e.uses}`).join(", ") }}</p>
          <h4 class="preview-subheading">Starting Equipment</h4>
          <p class="preview-list">Knife, Rope, Rations, {{ backgroundData(selectedBackground).startingEquipment.map((e) => e.label).join(", ") }}</p>
        </template>
      </aside>
    </div>

    <footer class="creator-sticky-footer">
      <button class="secondary" @click="router.back()">Cancel</button>
      <div class="footer-nav">
        <button v-if="stepIndex > 0" class="secondary" @click="goBack">← Back</button>
        <button :disabled="!canAdvance || submitting" @click="goNext">
          {{ stepIndex === STEPS.length - 1 ? (submitting ? "Creating…" : "Create Crow") : "Continue →" }}
        </button>
      </div>
    </footer>
  </section>
</template>

<style scoped>
.creator-page { max-width: 1400px; margin: 0 auto; padding: 1.5rem 1.5rem 5.5rem; }
.creator-header { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 1.2rem; }
.creator-header p { color: var(--text-muted); margin: 0.2rem 0 0; }
.creator-step-badge { color: var(--text-muted); font-size: 0.85rem; letter-spacing: 0.03em; }

.creator-workspace-3col { display: grid; grid-template-columns: 200px minmax(0, 1fr) 300px; gap: 1.5rem; align-items: start; }

.creator-steps { display: flex; flex-direction: column; gap: 0.2rem; position: sticky; top: 1rem; }
.creator-step-item {
  display: flex; align-items: center; gap: 0.6rem; text-align: left; background: none; border: none;
  color: var(--text-muted); padding: 0.55rem 0.5rem; border-radius: 6px; cursor: pointer; font-size: 0.9rem;
}
.creator-step-item:not(:disabled):hover { background: var(--bg-elevated); }
.creator-step-item.current { color: var(--accent); background: var(--bg-elevated); font-weight: 600; }
.creator-step-item.done { color: var(--text); }
.creator-step-item.locked { opacity: 0.4; cursor: not-allowed; }
.step-marker { display: inline-flex; align-items: center; justify-content: center; width: 1.6rem; height: 1.6rem; border-radius: 50%; border: 1px solid var(--border); font-size: 0.72rem; flex-shrink: 0; }
.creator-step-item.current .step-marker { border-color: var(--accent); color: var(--accent); }
.creator-step-item.done .step-marker { border-color: var(--success); color: var(--success); }

.creator-step-content { min-width: 0; }
.step-panel { display: grid; gap: 0.6rem; }
.step-panel h2 { margin: 0; }
.step-intro { margin: 0 0 0.4rem; }
.step-note { font-size: 0.8rem; margin-top: 0.3rem; }
.sub-heading { margin: 0.6rem 0 0.1rem; font-size: 0.95rem; }

.field { display: grid; gap: 0.35rem; max-width: 420px; }

.portrait-row { display: flex; gap: 1.2rem; align-items: center; margin-top: 0.4rem; }
.portrait-upload, .creator-preview-portrait {
  width: 88px; height: 88px; border-radius: 50%; background: radial-gradient(circle, #24170e, #0a1116);
  border: 1px solid #654d27; display: grid; place-items: center; position: relative; flex-shrink: 0;
  background-size: cover; background-position: center; font-size: 1.4rem; color: var(--accent); cursor: pointer;
}
.portrait-actions { display: grid; gap: 0.4rem; align-items: start; }
.link-btn { background: none; border: none; color: var(--text-muted); text-decoration: underline; cursor: pointer; padding: 0; font-size: 0.85rem; text-align: left; width: fit-content; }

.background-controls { display: flex; gap: 0.5rem; align-items: center; }
.bg-search { flex: 1; max-width: 320px; }

.bg-card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 0.6rem; max-height: 480px; overflow-y: auto; padding: 0.15rem; }
.bg-card {
  text-align: left; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: 8px;
  padding: 0.65rem 0.75rem; cursor: pointer; display: grid; gap: 0.3rem; color: var(--text);
}
.bg-card:hover { border-color: var(--accent-hover); }
.bg-card.selected { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
.bg-card.just-rolled { animation: card-pulse 1.2s ease-out; }
@keyframes card-pulse { 0% { box-shadow: 0 0 0 4px var(--accent); } 100% { box-shadow: 0 0 0 1px var(--accent); } }
.bg-card h4 { margin: 0; font-size: 0.95rem; }
.bg-card-facts { display: flex; justify-content: space-between; font-size: 0.78rem; color: var(--text-muted); }
.bg-card-trait { margin: 0; font-size: 0.8rem; }
.bg-card-sub { margin: 0; font-size: 0.74rem; color: var(--text-muted); }

.choice-row { display: flex; gap: 0.4rem; flex-wrap: wrap; }
.choice-btn { padding: 0.35rem 0.7rem; border-radius: 6px; border: 1px solid var(--border); background: transparent; color: var(--text); cursor: pointer; font-size: 0.85rem; }
.choice-btn.active { border-color: var(--accent); color: var(--accent); }

.result-grid { display: flex; gap: 1rem; margin-top: 0.6rem; }
.result-cell { display: grid; gap: 0.15rem; text-align: center; background: var(--bg-elevated); border: 1px solid var(--border); border-radius: 6px; padding: 0.5rem 0.9rem; }
.result-cell small { color: var(--text-muted); font-size: 0.7rem; }
.result-cell b { font-size: 1.1rem; }

.plain-list { margin: 0.2rem 0; padding-left: 1.2rem; font-size: 0.9rem; }
.review-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.4rem 1.5rem; }
.review-grid div { display: flex; justify-content: space-between; border-bottom: 1px dashed var(--border); padding: 0.25rem 0; }
.review-grid dt { color: var(--text-muted); }

.creator-preview-panel { border: 1px solid var(--border); border-radius: 8px; padding: 1.2rem; text-align: center; background: var(--bg-elevated); position: sticky; top: 1rem; }
.creator-preview-panel h2 { margin: 0.3rem 0; }
.preview-background { margin: -0.3rem 0 0.4rem; }
.creator-preview-portrait { width: 96px; height: 96px; margin: 0 auto 0.6rem; cursor: default; }
.preview-divider { height: 1px; background: var(--border); margin: 0.8rem 0; }
.creator-preview-scores { display: flex; justify-content: space-around; margin-bottom: 0.8rem; }
.creator-preview-scores span { display: grid; gap: 0.15rem; border-radius: 6px; transition: background-color 0.3s, box-shadow 0.3s; padding: 0.15rem 0.3rem; }
.creator-preview-scores span.flash, .preview-facts dd.flash { background: color-mix(in srgb, var(--accent) 25%, transparent); box-shadow: 0 0 0 1px var(--accent); }
.preview-facts { display: grid; gap: 0.4rem; text-align: left; font-size: 0.85rem; }
.preview-facts div { display: flex; justify-content: space-between; }
.preview-facts dt { color: var(--text-muted); }
.preview-facts dd { border-radius: 4px; transition: background-color 0.3s, box-shadow 0.3s; }
.preview-subheading { margin: 0.6rem 0 0.15rem; font-size: 0.78rem; color: var(--text-muted); text-align: left; text-transform: uppercase; letter-spacing: 0.04em; }
.preview-list { margin: 0; font-size: 0.82rem; text-align: left; }

.creator-sticky-footer {
  position: sticky; bottom: 0; left: 0; right: 0; margin-top: 1.5rem;
  background: var(--bg-elevated); border-top: 1px solid var(--border); border-radius: 8px;
  padding: 0.8rem 1.2rem; display: flex; justify-content: space-between; align-items: center;
}
.footer-nav { display: flex; gap: 0.6rem; }

@media (max-width: 900px) {
  .creator-workspace-3col { grid-template-columns: 1fr; }
  .creator-steps { position: static; order: 1; flex-direction: row; overflow-x: auto; gap: 0.3rem; }
  .creator-step-item { flex-direction: column; gap: 0.25rem; font-size: 0.72rem; flex-shrink: 0; text-align: center; }
  .creator-step-content { order: 2; }
  .creator-preview-panel { order: 3; position: static; }
}
</style>
