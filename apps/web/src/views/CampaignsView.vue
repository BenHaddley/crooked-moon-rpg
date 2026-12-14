<script setup lang="ts">
import { computed, onMounted, ref, watch } from "vue";
import type { CampaignWithRole, PublicCampaign, CampaignVisibility } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";
import { useRouter } from "vue-router";

const router = useRouter();
const campaigns = ref<CampaignWithRole[]>([]);
const loading = ref(true);
const creating = ref(false);
const name = ref("");
const description = ref("");
const createVisibility = ref<CampaignVisibility>("private");
const createPassword = ref("");
const error = ref<string | null>(null);
const search = ref("");
const selectedId = ref<string | null>(null);
async function load() { campaigns.value = await api.get<CampaignWithRole[]>("/campaigns"); selectedId.value ??= campaigns.value[0]?.id ?? null; loading.value = false; }
onMounted(load);
const filtered = computed(() => campaigns.value.filter((campaign) => `${campaign.name} ${campaign.description ?? ""}`.toLowerCase().includes(search.value.toLowerCase())));
const selected = computed(() => campaigns.value.find((campaign) => campaign.id === selectedId.value) ?? filtered.value[0] ?? null);
function initials(value: string) { return value.split(/\s+/).map((part) => part[0]).join("").slice(0,2).toUpperCase(); }
async function handleCreate() {
  error.value = null;
  try {
    const campaign = await api.post<CampaignWithRole>("/campaigns", {
      name: name.value,
      description: description.value || undefined,
      visibility: createVisibility.value,
      joinPassword: createVisibility.value === "public_password" ? createPassword.value : undefined,
    });
    name.value = "";
    description.value = "";
    createVisibility.value = "private";
    createPassword.value = "";
    creating.value = false;
    await load();
    selectedId.value = campaign.id;
  } catch (err) { error.value = err instanceof ApiError ? err.message : "Something went wrong"; }
}

// The "⌘ Campaign Code" shown on a campaign's own page is only useful if
// someone can actually use it to get in - this is that other half. The
// password field is always present (not conditionally revealed) since the
// client has no way to know in advance whether the code it resolves to
// needs one.
const joining = ref(false);
const joinCode = ref("");
const joinPassword = ref("");
const joinError = ref<string | null>(null);
const joinBusy = ref(false);
async function handleJoin() {
  joinError.value = null;
  joinBusy.value = true;
  try {
    const campaign = await api.post<CampaignWithRole>("/campaigns/join", { code: joinCode.value.trim(), password: joinPassword.value || undefined });
    joining.value = false;
    joinCode.value = "";
    joinPassword.value = "";
    router.push({ name: "campaign-detail", params: { id: campaign.id } });
  } catch (err) {
    joinError.value = err instanceof ApiError ? err.message : "Something went wrong";
  } finally {
    joinBusy.value = false;
  }
}

// Discover: campaigns a GM has opted into the public browse list (see
// Campaign Settings) that this user isn't a member of yet - a browsable
// list to join from, alongside the code-entry flow above for a GM who
// shared their code directly instead.
const view = ref<"mine" | "discover">("mine");
const publicCampaigns = ref<PublicCampaign[]>([]);
const publicLoading = ref(false);
const joiningPublicId = ref<string | null>(null);
const publicJoinError = ref<string | null>(null);
watch(view, async (value) => {
  if (value !== "discover" || publicCampaigns.value.length || publicLoading.value) return;
  publicLoading.value = true;
  try { publicCampaigns.value = await api.get<PublicCampaign[]>("/campaigns/public"); }
  finally { publicLoading.value = false; }
});
// A password-protected card asks for the password inline rather than
// failing blind - clicking Join on one just reveals a password field and
// a confirm button in place of the button itself.
const passwordPromptId = ref<string | null>(null);
const passwordPromptValue = ref("");
async function joinPublicCampaign(campaign: PublicCampaign) {
  if (campaign.requiresPassword && passwordPromptId.value !== campaign.id) {
    passwordPromptId.value = campaign.id;
    passwordPromptValue.value = "";
    publicJoinError.value = null;
    return;
  }
  publicJoinError.value = null;
  joiningPublicId.value = campaign.id;
  try {
    await api.post<CampaignWithRole>("/campaigns/join", { code: campaign.id.slice(0, 8), password: passwordPromptValue.value || undefined });
    router.push({ name: "campaign-detail", params: { id: campaign.id } });
  } catch (err) {
    publicJoinError.value = err instanceof ApiError ? err.message : "Something went wrong";
  } finally {
    joiningPublicId.value = null;
  }
}
</script>

<template>
  <section class="campaign-library fantasy-library">
    <header class="fantasy-library-header"><div><h1>Your Campaigns</h1><p>Return to an adventure or gather a new party.</p></div><div style="display: flex; gap: 0.6rem"><button class="secondary" @click="joining = true">⌘ Join Campaign</button><button class="new-character-button" @click="creating = true">＋ New Campaign</button></div></header>
    <div class="fantasy-library-controls">
      <div class="campaign-view-tabs">
        <button type="button" class="secondary" :class="{ active: view === 'mine' }" @click="view = 'mine'">Your Campaigns</button>
        <button type="button" class="secondary" :class="{ active: view === 'discover' }" @click="view = 'discover'">Discover Public Campaigns</button>
      </div>
      <label v-if="view === 'mine'" class="character-search"><span>⌕</span><input v-model="search" placeholder="Search campaigns…" /></label>
      <span class="library-total">{{ view === "mine" ? campaigns.length : publicCampaigns.length }} campaigns</span>
    </div>
    <p v-if="view === 'mine' && loading" class="muted">Loading campaigns…</p>
    <div v-else-if="view === 'mine'" class="campaign-library-body">
      <main class="campaign-grid">
        <RouterLink v-for="campaign in filtered" :key="campaign.id" class="campaign-library-card" :class="{ selected: selected?.id === campaign.id }" :to="{ name: 'campaign-detail', params: { id: campaign.id } }" @mouseenter="selectedId = campaign.id" @focus="selectedId = campaign.id">
          <div class="campaign-art"><span>{{ initials(campaign.name) }}</span><small>{{ campaign.role }}</small></div>
          <div class="campaign-card-copy"><span class="campaign-role">{{ campaign.role }}</span><h2>{{ campaign.name }}</h2><p>{{ campaign.description || "A Crooked Moon campaign waiting for its next chapter." }}</p><footer><span>Open Campaign</span><strong>›</strong></footer></div>
        </RouterLink>
        <div v-if="!filtered.length" class="character-empty card"><h2>No campaigns found</h2><p class="muted">Create a campaign or change your search.</p></div>
      </main>
      <aside v-if="selected" class="campaign-preview"><div class="campaign-preview-emblem">{{ initials(selected.name) }}</div><span class="campaign-role">{{ selected.role }}</span><h2>{{ selected.name }}</h2><p>{{ selected.description || "Your next session begins here." }}</p><div class="campaign-preview-rule" /><h3>Campaign Access</h3><p class="campaign-access">{{ selected.role === 'gm' ? 'Game Master controls, scenes, party management, and journal access.' : 'Player access to your character, party, scenes, and campaign journal.' }}</p><RouterLink :to="{ name: 'campaign-detail', params: { id: selected.id } }"><button class="preview-primary">Enter Campaign　›</button></RouterLink></aside>
    </div>
    <div v-else>
      <p v-if="publicLoading" class="muted">Loading public campaigns…</p>
      <template v-else>
        <p v-if="publicJoinError" class="error-text">{{ publicJoinError }}</p>
        <main class="campaign-grid">
          <div v-for="campaign in publicCampaigns" :key="campaign.id" class="campaign-library-card">
            <div class="campaign-art"><span>{{ initials(campaign.name) }}</span><small :class="`status-${campaign.sessionStatus}`">{{ campaign.sessionStatus }}</small></div>
            <div class="campaign-card-copy">
              <span class="campaign-role">GM {{ campaign.gmDisplayName }} · {{ campaign.playerCount }} player{{ campaign.playerCount === 1 ? "" : "s" }}<template v-if="campaign.requiresPassword"> · 🔒 Password required</template></span>
              <h2>{{ campaign.name }}</h2>
              <p>{{ campaign.description || "A Crooked Moon campaign open to new players." }}</p>
              <footer v-if="passwordPromptId === campaign.id" style="display: flex; gap: 0.4rem; width: 100%">
                <input v-model="passwordPromptValue" type="password" placeholder="Join password" autofocus style="flex: 1; font-size: 0.72rem" @keyup.enter="joinPublicCampaign(campaign)" />
                <button type="button" :disabled="joiningPublicId === campaign.id" @click="joinPublicCampaign(campaign)">Join</button>
              </footer>
              <footer v-else><button type="button" :disabled="joiningPublicId === campaign.id" @click="joinPublicCampaign(campaign)">Join Campaign</button></footer>
            </div>
          </div>
          <div v-if="!publicCampaigns.length" class="character-empty card"><h2>No public campaigns right now</h2><p class="muted">Ask a GM to mark their campaign public in Campaign Settings, or join with a code instead.</p></div>
        </main>
      </template>
    </div>
  </section>
  <div v-if="creating" class="modal-backdrop" @click.self="creating = false">
    <div class="modal campaign-create-modal">
      <h2>Begin a New Campaign</h2>
      <p class="muted">Name the story your party is about to tell.</p>
      <form @submit.prevent="handleCreate">
        <label>Campaign name<input v-model="name" required autofocus /></label>
        <label>Description<textarea v-model="description" rows="4" placeholder="A short invitation to the adventure…" /></label>
        <label>
          Visibility
          <select v-model="createVisibility">
            <option value="private">Private - only joinable with the code/link</option>
            <option value="public">Public - anyone can find and join</option>
            <option value="public_password">Public with a password</option>
          </select>
        </label>
        <label v-if="createVisibility === 'public_password'">Join password<input v-model="createPassword" type="password" required placeholder="Shared with anyone who should join" /></label>
        <p v-if="error" class="error-text">{{ error }}</p>
        <div class="modal-actions">
          <button type="submit">Create Campaign</button>
          <button type="button" class="secondary" @click="creating = false">Cancel</button>
        </div>
      </form>
    </div>
  </div>
  <div v-if="joining" class="modal-backdrop" @click.self="joining = false">
    <div class="modal campaign-create-modal">
      <h2>Join a Campaign</h2>
      <p class="muted">Enter the 8-character Campaign Code the GM shared with you.</p>
      <form @submit.prevent="handleJoin">
        <label>Campaign code<input v-model="joinCode" required autofocus maxlength="8" placeholder="EB2B0E4B" style="text-transform: uppercase; letter-spacing: 0.1em" /></label>
        <label>Password (only if the GM set one)<input v-model="joinPassword" type="password" placeholder="Leave blank if none" /></label>
        <p v-if="joinError" class="error-text">{{ joinError }}</p>
        <div class="modal-actions">
          <button type="submit" :disabled="joinBusy || joinCode.trim().length !== 8">Join Campaign</button>
          <button type="button" class="secondary" @click="joining = false">Cancel</button>
        </div>
      </form>
    </div>
  </div>
</template>
