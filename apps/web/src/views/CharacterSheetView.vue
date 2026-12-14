<script setup lang="ts">
import { ref, onMounted, computed } from "vue";
import { useRouter } from "vue-router";
import type { AdvancementState, CharacterSheet, CompendiumEntry, CraftingProject, InventoryItem, ReplacementBackgroundOffer } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";

const props = defineProps<{ id: string }>();
const router = useRouter();

const character = ref<CharacterSheet | null>(null);
const species = ref<CompendiumEntry | null>(null);
const classes = ref<CompendiumEntry[]>([]);
const loading = ref(true);
const loadError = ref<string | null>(null);
const saving = ref(false);
const advancement = ref<AdvancementState | null>(null);
const progressionError = ref<string | null>(null);
const xpAmount = ref(0);
const xpReason = ref("Recovered treasure");
const expertiseCatalog = ref<{ name: string; category: "general" | "spellcasting" | "weapon" }[]>([]);
const expertiseChoice = ref("");
const expertiseUses = ref(1);
const retirementBenefit = ref<"best_steward_ever" | "crow_daddy" | "generous_benefactor" | "master_mentor" | "work_with_my_hands">("best_steward_ever");
const ownedTraits = ref<{ id: string; traitId: string; source: string; trait: CompendiumEntry }[]>([]);
const traitCatalog = ref<CompendiumEntry[]>([]);
const selectedTraitTree = ref("");
const crafting = ref<{ materials: { materialId: string; quantity: number }[]; projects: CraftingProject[] }>({ materials: [], projects: [] });
const upgradeRecipes = ref<CompendiumEntry[]>([]), inventory = ref<InventoryItem[]>([]), selectedRecipeId = ref(""), selectedTargetItemId = ref<string | null>(null), craftingSource = ref<"personal" | "institution">("personal"), craftingRush = ref(false);

const editableStamina = ref(0);
const editableFavor = ref(0);
const newConditionName = ref("");

const SCORE_NAMES = ["strength", "agility", "mind"] as const;

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    const c = await api.get<CharacterSheet>(`/characters/${props.id}`);
    character.value = c;
    advancement.value = await api.get<AdvancementState>(`/characters/${props.id}/advancement`);
    expertiseCatalog.value = await api.get<typeof expertiseCatalog.value>("/expertises");
    [ownedTraits.value, traitCatalog.value] = await Promise.all([
      api.get<typeof ownedTraits.value>(`/characters/${props.id}/traits`),
      api.get<CompendiumEntry[]>("/compendium?type=trait"),
    ]);
    [crafting.value, inventory.value] = await Promise.all([api.get<{ materials: { materialId: string; quantity: number }[]; projects: CraftingProject[] }>(`/characters/${props.id}/crafting`), api.get<InventoryItem[]>(`/characters/${props.id}/inventory`)]);
    const items = await api.get<CompendiumEntry[]>("/compendium?type=item");
    upgradeRecipes.value = items.filter(entry => entry.data.category === "upgrade"); selectedRecipeId.value ||= upgradeRecipes.value[0]?.id ?? "";
    selectedTraitTree.value ||= String((ownedTraits.value[0]?.trait?.data as Record<string, unknown> | undefined)?.tree ?? "");
    expertiseChoice.value ||= expertiseCatalog.value[0]?.name ?? "";
    editableStamina.value = c.currentStamina;
    editableFavor.value = c.favor;

    // Species/class are unconfirmed as Playtest 2 concepts (see docs/
    // playtest2-migration.md), and neither exists in the compendium for a
    // legacy character's stale classId - look them up only when present,
    // and never let one missing/404 entry take down the whole sheet.
    species.value = c.speciesId ? await api.get<CompendiumEntry>(`/compendium/species/${c.speciesId}`).catch(() => null) : null;
    classes.value = (
      await Promise.all(c.classLevels.map((cl) => api.get<CompendiumEntry>(`/compendium/class/${cl.classId}`).catch(() => null)))
    ).filter((entry): entry is CompendiumEntry => entry !== null);
  } catch (err) {
    loadError.value = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  } finally {
    loading.value = false;
  }
}

onMounted(load);

const classSummary = computed(() =>
  character.value?.classLevels
    .map((cl) => `${classes.value.find((c) => c.slug === cl.classId)?.name ?? cl.classId} ${cl.levels}`)
    .join(" / "),
);

async function saveResources() {
  if (!character.value) return;
  saving.value = true;
  try {
    character.value = await api.patch<CharacterSheet>(`/characters/${character.value.id}`, {
      currentStamina: editableStamina.value,
      favor: editableFavor.value,
    });
  } finally {
    saving.value = false;
  }
}

async function addCondition() {
  if (!character.value || !newConditionName.value.trim()) return;
  const id = character.value.id;
  await api.post(`/characters/${id}/conditions`, { name: newConditionName.value });
  newConditionName.value = "";
  character.value = await api.get<CharacterSheet>(`/characters/${id}`);
}

async function removeCondition(conditionId: string) {
  if (!character.value) return;
  const id = character.value.id;
  await api.delete(`/characters/${id}/conditions/${conditionId}`);
  character.value = await api.get<CharacterSheet>(`/characters/${id}`);
}

async function refreshProgression() {
  if (!character.value) return;
  character.value = await api.get<CharacterSheet>(`/characters/${character.value.id}`);
  advancement.value = await api.get<AdvancementState>(`/characters/${character.value.id}/advancement`);
}

async function awardXp() {
  if (!character.value || xpAmount.value < 1) return;
  progressionError.value = null;
  try {
    await api.post(`/characters/${character.value.id}/xp`, { amount: xpAmount.value, reason: xpReason.value });
    xpAmount.value = 0;
    await refreshProgression();
  } catch (err) { progressionError.value = err instanceof ApiError ? err.message : "XP could not be awarded."; }
}
async function grantReplacementCatchup(){if(!character.value)return;progressionError.value=null;try{const result=await api.post<{character:CharacterSheet;startingXp:number;equipmentGc:number}>(`/characters/${character.value.id}/replacement-catchup`,{});character.value=result.character;await refreshProgression();}catch(err){progressionError.value=err instanceof ApiError?err.message:"Catch-up could not be granted.";}}

async function completeRest() {
  if (!character.value) return;
  progressionError.value = null;
  try { await api.post(`/characters/${character.value.id}/rest`, {}); await refreshProgression(); }
  catch (err) { progressionError.value = err instanceof ApiError ? err.message : "The rest could not be completed."; }
}

async function claim(track: "expertise_stamina" | "characteristic", threshold: number, choice: string) {
  if (!character.value) return;
  progressionError.value = null;
  try { await api.post(`/characters/${character.value.id}/advancement/claim`, { track, threshold, choice }); await refreshProgression(); }
  catch (err) { progressionError.value = err instanceof ApiError ? err.message : "The advancement could not be claimed."; }
}

async function allocateExpertise() {
  if (!character.value || !expertiseChoice.value) return;
  progressionError.value = null;
  try {
    advancement.value = await api.post<AdvancementState>(`/characters/${character.value.id}/expertises`, { name: expertiseChoice.value, uses: expertiseUses.value });
  } catch (err) { progressionError.value = err instanceof ApiError ? err.message : "The expertise could not be allocated."; }
}

async function spendExpertise(expertiseId: string) {
  if (!character.value) return;
  progressionError.value = null;
  try {
    await api.post(`/characters/${character.value.id}/expertises/${expertiseId}/spend`, { uses: 1 });
    await refreshProgression();
  } catch (err) { progressionError.value = err instanceof ApiError ? err.message : "The expertise use could not be spent."; }
}

async function retireCharacter() {
  if (!character.value || !window.confirm("Retirement is permanent. Retire this character into the village?")) return;
  progressionError.value = null;
  try { character.value = await api.post<CharacterSheet>(`/characters/${character.value.id}/retire`, { benefit: retirementBenefit.value }); }
  catch (err) { progressionError.value = err instanceof ApiError ? err.message : "The character could not retire."; }
}
async function createReplacement() {
  if (!character.value) return;
  progressionError.value = null;
  try {
    const offer = await api.post<ReplacementBackgroundOffer>(`/characters/${character.value.id}/replacement-offer`, {});
    await router.push({ name: "character-create", query: { campaignId: offer.campaignId ?? undefined, replacementOfferId: offer.id, replacementBackgrounds: offer.backgroundIds.join(",") } });
  } catch (err) { progressionError.value = err instanceof ApiError ? err.message : "Replacement Backgrounds could not be rolled."; }
}
async function startCraftingProject() { if (!character.value || !selectedRecipeId.value) return; await api.post(`/characters/${character.value.id}/crafting/projects`, { recipeId:selectedRecipeId.value,targetInventoryItemId:selectedTargetItemId.value,source:craftingSource.value,rush:craftingRush.value }); crafting.value=await api.get(`/characters/${character.value.id}/crafting`); }
async function rollCrafting(project: CraftingProject) { if (!character.value) return; await api.post(`/characters/${character.value.id}/crafting/projects/${project.id}/roll`,{}); crafting.value=await api.get(`/characters/${character.value.id}/crafting`); }
const recipeName=(id:string)=>upgradeRecipes.value.find(recipe=>recipe.id===id)?.name??id;
const itemName=(id:string|null)=>id?inventory.value.find(item=>item.id===id)?.label??"Unknown item":"New item";
const traitTrees = computed(() => [...new Set(traitCatalog.value.map((entry) => String((entry.data as Record<string, unknown>).tree)))].sort());
const visibleTraits = computed(() => traitCatalog.value.filter((entry) => (entry.data as Record<string, unknown>).tree === selectedTraitTree.value).sort((a, b) => Number((a.data as Record<string, unknown>).tier) - Number((b.data as Record<string, unknown>).tier)));
async function buyTrait(traitId: string) {
  if (!character.value) return;
  progressionError.value = null;
  try { await api.post(`/characters/${character.value.id}/traits`, { traitId }); await load(); }
  catch (err) { progressionError.value = err instanceof ApiError ? err.message : "The trait could not be purchased."; }
}
</script>

<template>
  <p v-if="loading" class="muted">Loading…</p>
  <div v-else-if="loadError" class="card">
    <h2>This character couldn't be loaded</h2>
    <p class="muted">{{ loadError }}</p>
    <button @click="load">Retry</button>
  </div>
  <template v-else-if="character">
    <span v-if="character.rulesetVersion === 'legacy'" class="legacy-badge" title="Created before the Playtest 2 migration - characteristics/Stamina below are placeholder defaults, not real values">Legacy · Needs Playtest 2 migration</span>
    <h1>{{ character.name }}</h1>
    <p v-if="character.lifecycleStatus === 'dead'" class="progression-error"><strong>DEAD</strong> — every Backpack wound slot was filled. This character can no longer act. <button type="button" @click="createReplacement">Roll Replacement Backgrounds</button></p>
    <p v-else-if="character.lifecycleStatus === 'retired'" class="muted"><strong>RETIRED</strong> — now part of the village · {{ character.retirementBenefit?.replaceAll('_', ' ') }}</p>
    <p class="muted">
      <span v-if="species">{{ species.name }}</span>
      <span v-if="classSummary"> · {{ classSummary }}</span>
    </p>

    <div class="stat-grid">
      <div class="stat-box">
        <div class="label">Stamina</div>
        <div class="value">{{ character.currentStamina }}/{{ character.maxStamina }}</div>
      </div>
      <div class="stat-box">
        <div class="label">Favor</div>
        <div class="value">{{ character.favor }}</div>
      </div>
      <div class="stat-box">
        <div class="label">Gold</div>
        <div class="value">{{ character.currentGc }} gc</div>
      </div>
    </div>

    <div class="card">
      <h3>Characteristics</h3>
      <div class="score-grid">
        <div class="stat-box" v-for="score in SCORE_NAMES" :key="score">
          <div class="label">{{ score.slice(0, 3).toUpperCase() }}</div>
          <div class="value">{{ character[score] >= 0 ? "+" : "" }}{{ character[score] }}</div>
        </div>
      </div>
    </div>

    <div class="card advancement-card">
      <h3>Advancement</h3>
      <div class="xp-grid">
        <div><span>Unspent XP</span><strong>{{ character.unspentXp }}</strong></div>
        <div><span>Total XP</span><strong>{{ character.totalXp }}</strong></div>
        <div><span>Awaiting Rest</span><strong>{{ character.pendingXp }}</strong></div>
      </div>
      <p v-if="character.pendingXp" class="muted">Recovered XP becomes available when this rest finishes.</p>
      <section class="expertise-ledger">
        <div class="section-heading"><h4>Expertises</h4><span class="muted">Uses refresh on rest</span></div>
        <p v-if="!advancement?.expertises.length" class="muted">No expertises recorded.</p>
        <div v-for="expertise in advancement?.expertises" :key="expertise.id" class="expertise-row">
          <div><strong>{{ expertise.name }}</strong><small>{{ expertise.category }}</small></div>
          <span>{{ expertise.currentUses }} / {{ expertise.maxUses }}</span>
          <button type="button" :disabled="expertise.currentUses < 1" @click="spendExpertise(expertise.id)">Spend</button>
        </div>
        <form v-if="advancement?.unallocatedExpertiseUses" class="expertise-allocation" @submit.prevent="allocateExpertise">
          <b>{{ advancement.unallocatedExpertiseUses }} unallocated</b>
          <select v-model="expertiseChoice">
            <optgroup v-for="category in ['general', 'spellcasting', 'weapon']" :key="category" :label="category">
              <option v-for="option in expertiseCatalog.filter((item) => item.category === category)" :key="option.name" :value="option.name">{{ option.name }}</option>
            </optgroup>
          </select>
          <input v-model.number="expertiseUses" type="number" min="1" :max="advancement.unallocatedExpertiseUses" />
          <button type="submit">Allocate</button>
        </form>
      </section>
      <button type="button" @click="completeRest">Complete Rest</button>
      <p v-if="progressionError" class="progression-error">{{ progressionError }}</p>

      <template v-if="advancement?.availableExpertiseStaminaThresholds.length">
        <h4>Expertise & Stamina rewards</h4>
        <div v-for="threshold in advancement.availableExpertiseStaminaThresholds" :key="`es-${threshold}`" class="reward-row">
          <b>{{ threshold.toLocaleString() }} TXP</b>
          <button @click="claim('expertise_stamina', threshold, 'expertise_3')">+3 expertise uses</button>
          <button @click="claim('expertise_stamina', threshold, 'stamina_2')">+2 Stamina</button>
          <button @click="claim('expertise_stamina', threshold, 'mixed')">+1 use / +1 Stamina</button>
        </div>
      </template>
      <template v-if="advancement?.availableCharacteristicThresholds.length">
        <h4>Characteristic rewards</h4>
        <div v-for="threshold in advancement.availableCharacteristicThresholds" :key="`char-${threshold}`" class="reward-row">
          <b>{{ threshold.toLocaleString() }} TXP</b>
          <button v-for="score in SCORE_NAMES" :key="score" :disabled="character[score] >= 4" @click="claim('characteristic', threshold, score)">+1 {{ score }}</button>
        </div>
      </template>
      <p v-if="advancement && !advancement.availableExpertiseStaminaThresholds.length && !advancement.availableCharacteristicThresholds.length" class="muted">
        Next reward at {{ Math.min(advancement.nextExpertiseStaminaThreshold ?? Infinity, advancement.nextCharacteristicThreshold ?? Infinity).toLocaleString() }} TXP.
      </p>

      <details>
        <summary>GM: award recovered XP</summary>
        <form class="xp-award" @submit.prevent="awardXp">
          <input v-model.number="xpAmount" type="number" min="1" placeholder="XP" />
          <input v-model="xpReason" maxlength="180" placeholder="Reason" />
          <button type="submit">Add to pending XP</button>
        </form>
      </details>
      <details v-if="character.totalXp < 5000"><summary>GM: replacement catch-up</summary><p class="muted">Optionally set this Crow to the party's lowest TXP and grant half that amount as equipment-only gc.</p><button type="button" @click="grantReplacementCatchup">Grant Catch-up</button></details>
      <details v-if="character.lifecycleStatus === 'active' && character.totalXp >= 60000">
        <summary>Retire into the village</summary>
        <p class="muted">A Crow with at least 60,000 TXP may retire permanently and choose a lasting village benefit.</p>
        <select v-model="retirementBenefit">
          <option value="best_steward_ever">Best Steward Ever</option><option value="crow_daddy">Crow Daddy</option><option value="generous_benefactor">Generous Benefactor</option><option value="master_mentor">Master Mentor</option><option value="work_with_my_hands">Work With My Hands</option>
        </select>
        <button type="button" @click="retireCharacter">Retire Character</button>
      </details>
    </div>

    <div class="card trait-ledger">
      <h3>Traits</h3>
      <select v-model="selectedTraitTree"><option v-for="tree in traitTrees" :key="tree" :value="tree">{{ tree }}</option></select>
      <div class="trait-grid">
        <article v-for="trait in visibleTraits" :key="trait.id" class="stat-box" :class="{ owned: ownedTraits.some((entry) => entry.traitId === trait.id) }">
          <small>Tier {{ (trait.data as any).tier }} · {{ Number((trait.data as any).xpCost).toLocaleString() }} XP</small>
          <strong>{{ trait.name }}</strong>
          <p>{{ (trait.data as any).effect }}</p>
          <button v-if="!ownedTraits.some((entry) => entry.traitId === trait.id)" type="button" @click="buyTrait(trait.id)">Buy</button>
          <span v-else class="badge">Owned</span>
        </article>
      </div>
    </div>

    <div class="card crafting-ledger">
      <h3>Crafting &amp; Upgrades</h3>
      <div class="crafting-materials"><span v-for="material in crafting.materials" :key="material.materialId"><b>{{ material.quantity }}</b> {{ material.materialId.replace('item.material-','').replaceAll('-',' ') }}</span><span v-if="!crafting.materials.length" class="muted">No crafting materials recorded.</span></div>
      <form class="crafting-start" @submit.prevent="startCraftingProject"><select v-model="selectedRecipeId"><option v-for="recipe in upgradeRecipes" :key="recipe.id" :value="recipe.id">{{ recipe.name }} · goal {{ recipe.data.craftingGoal }}</option></select><select v-model="selectedTargetItemId"><option :value="null">No target item</option><option v-for="item in inventory" :key="item.id" :value="item.id">{{ item.label }} ({{ item.slot }})</option></select><select v-model="craftingSource"><option value="personal">Craft personally</option><option value="institution">Village artisan</option></select><label><input v-model="craftingRush" type="checkbox" /> Rush job</label><button>Start Project</button></form>
      <div class="crafting-projects"><article v-for="project in crafting.projects" :key="project.id"><div><b>{{ recipeName(project.recipeId) }}</b><small>{{ itemName(project.targetInventoryItemId) }} · {{ project.source }}</small></div><progress :value="project.progress" :max="project.goal"/><span>{{ project.progress }} / {{ project.goal }}</span><button v-if="project.status==='active'" @click="rollCrafting(project)">Craft</button><strong v-else>{{ project.status }}</strong></article></div>
    </div>

    <div class="card">
      <h3>Conditions</h3>
      <p v-if="character.conditions.length === 0" class="muted">None.</p>
      <div v-else style="display: flex; flex-wrap: wrap; gap: 0.4rem; margin-bottom: 0.75rem">
        <span v-for="condition in character.conditions" :key="condition.id" class="badge">
          {{ condition.name }}
          <button
            class="link"
            style="background: none; border: none; color: inherit; cursor: pointer; padding: 0 0 0 0.3rem; font: inherit"
            @click="removeCondition(condition.id)"
          >
            ×
          </button>
        </span>
      </div>
      <form @submit.prevent="addCondition" style="flex-direction: row; gap: 0.5rem; max-width: none">
        <input v-model="newConditionName" type="text" placeholder="e.g. Wounded, Prone…" style="max-width: 220px" />
        <button type="submit">Add</button>
      </form>
    </div>

    <div class="card">
      <h3>Track resources</h3>
      <form @submit.prevent="saveResources">
        <label>
          Current Stamina
          <input v-model.number="editableStamina" type="number" min="0" />
        </label>
        <label>
          Favor
          <input v-model.number="editableFavor" type="number" min="0" />
        </label>
        <button type="submit" :disabled="saving">Save</button>
      </form>
    </div>

    <div class="card" v-if="species">
      <h3>{{ species.name }}</h3>
      <p style="white-space: pre-line">{{ (species.data as any).description }}</p>
      <div v-for="feature in (species.data as any).features ?? []" :key="feature.name" style="margin-top: 0.75rem">
        <strong>{{ feature.name }}</strong> — {{ feature.description }}
      </div>
    </div>

    <div class="card" v-for="classEntry in classes" :key="classEntry.id">
      <h3>{{ classEntry.name }}</h3>
      <p style="white-space: pre-line">{{ (classEntry.data as any).description }}</p>
    </div>
  </template>
</template>

<style scoped>
.crafting-materials{display:flex;gap:.45rem;flex-wrap:wrap}.crafting-materials span{padding:.35rem .5rem;border:1px solid #34414a;text-transform:capitalize;font-size:.75rem}.crafting-start{display:grid;grid-template-columns:2fr 1.2fr 1fr auto auto;gap:.5rem;max-width:none;margin:1rem 0}.crafting-projects article{display:grid;grid-template-columns:minmax(180px,1.5fr) 1fr auto auto;gap:.6rem;align-items:center;padding:.55rem;border-top:1px solid #2c3941}.crafting-projects small{display:block;color:#89959b}@media(max-width:800px){.crafting-start,.crafting-projects article{grid-template-columns:1fr}}
.xp-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:.5rem;margin:.75rem 0}.xp-grid div{padding:.75rem;border:1px solid #34414a;background:#0b141a}.xp-grid span,.xp-grid strong{display:block}.xp-grid span{color:#8d999f;font-size:.72rem;text-transform:uppercase}.xp-grid strong{color:#dca13a;font-size:1.45rem}.reward-row{display:flex;gap:.45rem;align-items:center;flex-wrap:wrap;padding:.6rem 0;border-top:1px solid #2c3941}.reward-row b{min-width:90px}.reward-row button{font-size:.75rem}.progression-error{color:#df7067}.xp-award{display:grid;grid-template-columns:110px 1fr auto;gap:.5rem;max-width:none;margin-top:.6rem}@media(max-width:700px){.xp-grid{grid-template-columns:1fr}.xp-award{grid-template-columns:1fr}}
</style>
