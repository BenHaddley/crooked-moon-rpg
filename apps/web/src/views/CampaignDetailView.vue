<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import type { CampaignAuditEvent, CampaignPresenceMember, CampaignSessionStatus, CampaignWithRole, CampaignVisibility, CampaignMemberWithUser, CharacterSheet, Quest, JournalEntry, Scene } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";
import { backendAssetUrl } from "../api/urls.js";
import { CampaignPresenceSocket } from "../api/campaignPresenceSocket.js";
import { useAuthStore } from "../stores/auth.js";
import QuestList from "../components/QuestList.vue";
import JournalList from "../components/JournalList.vue";
import NpcList from "../components/NpcList.vue";

const props = defineProps<{ id: string }>();
const auth = useAuthStore();

// Campaign shell rendering must not depend on every secondary resource
// succeeding (see docs/ - the "Gathering the party..." infinite-hang bug):
// the campaign itself is the one load that blocks the page, since nothing
// meaningful can render without it. Everything else (members, party,
// scenes) loads independently with its own loading/error state, so one
// failing request degrades just its own section instead of blanking the
// whole route.
const campaign = ref<CampaignWithRole | null>(null);
const campaignLoading = ref(true);
const campaignError = ref<string | null>(null);

const members = ref<CampaignMemberWithUser[]>([]);
const membersLoading = ref(true);
const membersError = ref<string | null>(null);

const party = ref<CharacterSheet[]>([]);
const partyLoading = ref(true);
const partyError = ref<string | null>(null);

const scenes = ref<Scene[]>([]);
const scenesLoading = ref(true);
const scenesError = ref<string | null>(null);

// Only feed the "Recent activity" strip and the "Current quest" note below
// - the actual Quests/Journal tabs (QuestList.vue/JournalList.vue) fetch
// their own copies independently, so a failure here never blocks those.
const quests = ref<Quest[]>([]), journal = ref<JournalEntry[]>([]);
const auditEvents = ref<CampaignAuditEvent[]>([]);
const undoingEventId = ref<string | null>(null);
const presence = ref<CampaignPresenceMember[]>([]);
const sessionBusy = ref(false), inviteEmail = ref(""), inviteRole = ref<"player" | "observer">("player"), inviteError = ref<string | null>(null);
// Every OTHER character the logged-in user owns - offered as "bring an
// existing character" whether they have none in THIS campaign yet (a
// choice between creating new or reusing one) or already do (switching
// which one represents them here). Includes characters currently sitting
// in another campaign, not just fully unassigned ones - a player picking
// one back out of there is exactly the same PATCH as picking an unassigned
// one, just also freeing whichever slot it's leaving. Purely a secondary
// convenience feature - fails silently to an empty list rather than its
// own visible error state, matching how the UI already treats an empty
// list here (the relevant buttons just don't show).
const myOtherCharacters = ref<CharacterSheet[]>([]);
const showCharacterPicker = ref(false);
const assigningCharacterId = ref<string | null>(null);
let socket: CampaignPresenceSocket | null = null;

async function loadCampaign() {
  campaignLoading.value = true;
  campaignError.value = null;
  try {
    campaign.value = await api.get<CampaignWithRole>(`/campaigns/${props.id}`);
  } catch (err) {
    campaignError.value = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  } finally {
    campaignLoading.value = false;
  }
}

async function loadMembers() {
  membersLoading.value = true;
  membersError.value = null;
  try {
    members.value = await api.get<CampaignMemberWithUser[]>(`/campaigns/${props.id}/members`);
  } catch (err) {
    membersError.value = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  } finally {
    membersLoading.value = false;
  }
}

async function loadParty() {
  partyLoading.value = true;
  partyError.value = null;
  try {
    party.value = await api.get<CharacterSheet[]>(`/campaigns/${props.id}/characters`);
  } catch (err) {
    partyError.value = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  } finally {
    partyLoading.value = false;
  }
}

async function loadScenes() {
  scenesLoading.value = true;
  scenesError.value = null;
  try {
    scenes.value = await api.get<Scene[]>(`/campaigns/${props.id}/scenes`);
    // The scene a GM is about to start the session in - defaults to
    // wherever the session already points, or the most recently created
    // scene, but stays a real (changeable) choice rather than always
    // silently picking "whatever's last."
    if (startSceneId.value === null || !scenes.value.some((s) => s.id === startSceneId.value)) {
      startSceneId.value = campaign.value?.currentSceneId ?? scenes.value.at(-1)?.id ?? null;
    }
  } catch (err) {
    scenesError.value = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  } finally {
    scenesLoading.value = false;
  }
}

async function loadActivityFeed() {
  try {
    [quests.value, journal.value] = await Promise.all([
      api.get<Quest[]>(`/campaigns/${props.id}/quests`),
      api.get<JournalEntry[]>(`/campaigns/${props.id}/journal`),
    ]);
  } catch {
    // Secondary, decorative feed - leave it empty rather than surfacing a
    // dedicated error state for it.
  }
}

async function loadAudit() {
  if (campaign.value?.role !== "gm") return;
  try { auditEvents.value = await api.get<CampaignAuditEvent[]>(`/campaigns/${props.id}/audit`); }
  catch { auditEvents.value = []; }
}

async function undoAudit(event: CampaignAuditEvent) {
  undoingEventId.value = event.id;
  try { await api.post(`/campaigns/${props.id}/audit/${event.id}/undo`, {}); await loadAudit(); }
  finally { undoingEventId.value = null; }
}

async function loadMyOtherCharacters() {
  try {
    const mine = await api.get<CharacterSheet[]>("/characters");
    const currentId = characterFor(auth.user?.id ?? "")?.id;
    myOtherCharacters.value = mine.filter((c) => c.id !== currentId);
  } catch {
    myOtherCharacters.value = [];
  }
}

async function load() {
  await loadCampaign();
  if (!campaign.value) return;
  void loadMembers();
  void loadParty();
  void loadScenes();
  void loadActivityFeed();
  void loadAudit();
  void loadMyOtherCharacters();
}

// Assigning a character to this campaign is a straight PATCH; switching
// away from whichever character currently represents the user here is the
// same action plus freeing that old one first, so both "Use Existing" (no
// character yet) and "Switch Character" (already have one) share this.
async function assignExistingCharacter(characterId: string) {
  assigningCharacterId.value = characterId;
  try {
    const current = characterFor(auth.user?.id ?? "");
    if (current && current.id !== characterId) {
      await api.patch(`/characters/${current.id}`, { campaignId: null });
    }
    await api.patch(`/characters/${characterId}`, { campaignId: props.id });
    showCharacterPicker.value = false;
    await Promise.all([loadParty(), loadMyOtherCharacters()]);
  } finally {
    assigningCharacterId.value = null;
  }
}
onMounted(async () => {
  await load();
  socket = new CampaignPresenceSocket(props.id);
  socket.onPresence((value) => presence.value = value);
  // The session PATCH route has no other way to reach a client already
  // sitting on this page - without this, "Started/Live/Paused" and the
  // scene it points at stay frozen at whatever they were on page load
  // until a manual refresh, even while the GM is actively starting/
  // pausing the session right now.
  socket.onSessionUpdate((update) => { if (campaign.value) Object.assign(campaign.value, update); });
});
onBeforeUnmount(() => socket?.close());

const latestScene = computed(() => scenes.value.find(s => s.id === campaign.value?.currentSceneId) ?? scenes.value.at(-1) ?? null);
// What the hero's primary "Open Map"/"Resume Session" button targets -
// same as latestScene, kept as its own name so the fallback-to-scene-
// selection logic at the call site reads clearly on its own.
const heroMapScene = computed(() => latestScene.value);
const gm = computed(() => members.value.find(m => m.role === "gm"));
const onlineIds = computed(() => new Set(presence.value.map(m => m.userId)));
const players = computed(() => members.value.filter(m => m.role === "player"));
const readyCount = computed(() => presence.value.filter(m => m.role === "player" && m.ready).length);
const activeQuest = computed(() => quests.value.find(q => q.status === "active"));
const activity = computed(() => [
  ...journal.value.map(e => ({ id: `j${e.id}`, at: e.createdAt, icon: "▤", text: `Journal entry added: ${e.title}` })),
  ...quests.value.map(q => ({ id: `q${q.id}`, at: q.updatedAt, icon: "⚑", text: `Quest ${q.status}: ${q.title}` })),
  ...members.value.map(m => ({ id: `m${m.userId}`, at: m.joinedAt, icon: "♟", text: `${m.displayName} joined the campaign` })),
].sort((a,b) => b.at.localeCompare(a.at)).slice(0, 6));
const mine = computed(() => presence.value.find(m => m.userId === auth.user?.id));
const characterFor = (userId: string) => party.value.find(c => c.ownerUserId === userId);
const onlineMember = (userId: string) => presence.value.find(m => m.userId === userId);
// "class.fighter" -> "Fighter"; multiclass characters list every class.
const slugLabel = (id: string) => (id.split(".").pop() ?? id).split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
const className = (c: CharacterSheet) =>
  c.classLevels.length ? c.classLevels.map((cl) => `${slugLabel(cl.classId)} ${cl.levels}`).join(" / ") : "No class";
const dateTime = (value: string | null) => value ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value)) : "Not started";
const shortTime = (value: string) => new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(value));

// GM-picked starting scene for the next "Start Session" - kept as its own
// ref (defaulted in load()) rather than always reusing whatever scene
// happens to be last, so choosing one is a real, visible control.
const startSceneId = ref<string | null>(null);
const startScene = computed(() => scenes.value.find(s => s.id === startSceneId.value) ?? null);

async function setSession(status: CampaignSessionStatus) {
  sessionBusy.value = true;
  try {
    campaign.value = await api.patch<CampaignWithRole>(`/campaigns/${props.id}/session`, {
      status,
      currentSceneId: status === "offline" ? campaign.value?.currentSceneId ?? null : startSceneId.value,
    });
  } finally {
    sessionBusy.value = false;
  }
}
function toggleReady() { socket?.setReady(!mine.value?.ready); }

// "⚙ Campaign Settings" used to just anchor down to #members - the only
// setting that actually existed anywhere was buried inside the invite
// form. This gives it something real: visibility (private/public/public
// with a password) plus name/description.
const showSettings = ref(false);
const settingsName = ref("");
const settingsDescription = ref("");
const settingsVisibility = ref<CampaignVisibility>("private");
const settingsPassword = ref("");
const settingsBusy = ref(false);
const settingsError = ref<string | null>(null);
function openSettings() {
  if (!campaign.value) return;
  settingsName.value = campaign.value.name;
  settingsDescription.value = campaign.value.description ?? "";
  settingsVisibility.value = campaign.value.visibility;
  settingsPassword.value = "";
  settingsError.value = null;
  showSettings.value = true;
}
async function saveSettings() {
  settingsBusy.value = true;
  settingsError.value = null;
  try {
    campaign.value = await api.patch<CampaignWithRole>(`/campaigns/${props.id}`, {
      name: settingsName.value.trim(),
      description: settingsDescription.value.trim() || null,
      visibility: settingsVisibility.value,
      // Blank means "leave the existing password as-is" (only relevant if
      // it was already public_password) - the input is never pre-filled
      // with the real password, so an empty field can't mean "clear it."
      joinPassword: settingsPassword.value || undefined,
    });
    showSettings.value = false;
  } catch (err) {
    settingsError.value = err instanceof ApiError ? err.message : "Something went wrong";
  } finally {
    settingsBusy.value = false;
  }
}
async function handleInvite() {
  inviteError.value = null;
  try { await api.post(`/campaigns/${props.id}/members`, { email: inviteEmail.value, role: inviteRole.value }); inviteEmail.value = ""; await loadMembers(); }
  catch (error) { inviteError.value = error instanceof ApiError ? error.message : "Something went wrong"; }
}
</script>

<template>
  <p v-if="campaignLoading" class="muted campaign-loading">Gathering the party…</p>
  <div v-else-if="campaignError" class="card campaign-load-error">
    <h2>This campaign couldn't be loaded</h2>
    <p class="muted">{{ campaignError }}</p>
    <button @click="loadCampaign">Retry</button>
  </div>
  <main v-else-if="campaign" class="campaign-dashboard">
    <div class="campaign-crumb"><RouterLink :to="{ name: 'campaigns' }">Campaigns</RouterLink><span>›</span>{{ campaign.name }}</div>
    <div class="campaign-columns">
      <div class="campaign-primary">
        <section class="campaign-hero">
          <div class="campaign-sigil">🐦‍⬛</div>
          <div class="campaign-intro">
            <div class="campaign-title-row"><h1>{{ campaign.name }}</h1><span class="role-chip">{{ campaign.role }}</span><span v-if="gm">{{ gm.displayName }}</span></div>
            <p>{{ campaign.description || "A company gathered beneath the crooked moon, poised at the edge of another story." }}</p>
            <div class="campaign-facts">
              <span><b>⌘ Campaign Code</b>{{ campaign.id.slice(0, 8).toUpperCase() }}</span><span><b>▣ Created</b>{{ dateTime(campaign.createdAt) }}</span>
              <span><b>♙ Lobby</b><em class="status-live">{{ onlineIds.size }} / {{ members.length }} ONLINE</em></span>
              <span><b>♣ Session</b><em :class="`status-${campaign.sessionStatus}`">{{ campaign.sessionStatus === "offline" ? "NOT STARTED" : campaign.sessionStatus.toUpperCase() }}</em></span>
            </div>
          </div>
          <div class="hero-actions">
            <a href="#members" class="button-link">♙ Invite Player</a>
            <button v-if="campaign.role === 'gm'" type="button" class="button-link" @click="openSettings">⚙ Campaign Settings</button>
            <!-- The one "go play" action - always present regardless of
                 session state, never hidden behind a tab or a menu. Goes
                 to the live/last scene when one exists, otherwise to scene
                 selection (GameLobbyView) rather than a dead link. -->
            <RouterLink
              :to="heroMapScene ? { name: 'game', params: { id: heroMapScene.id } } : { name: 'game-lobby', params: { campaignId: campaign.id } }"
              class="gold-button hero-primary-action"
            >{{ campaign.sessionStatus === "live" ? "▶ Resume Session" : "▧ Open Map" }}</RouterLink>
          </div>
        </section>

        <!-- The lobby → ready → starting → live → paused → ended flow, made
             explicit rather than a single "Start/Resume Session" button
             buried in the hero next to unrelated actions. GM and player see
             different framings of the same state. -->
        <section class="session-control card" :class="`session-${campaign.sessionStatus}`">
          <template v-if="campaign.role === 'gm'">
            <template v-if="campaign.sessionStatus === 'offline'">
              <h2>Session Ready</h2>
              <div class="session-control-row"><span>Players</span><strong>{{ readyCount }} / {{ players.length }} Ready</strong></div>
              <label class="session-scene-picker">
                Starting Scene
                <select v-model="startSceneId" :disabled="scenesLoading">
                  <option v-if="scenesLoading" :value="null" disabled>Loading scenes…</option>
                  <option v-else-if="!scenes.length" :value="null" disabled>No scenes yet</option>
                  <option v-for="s in scenes" :key="s.id" :value="s.id">{{ s.name }}</option>
                </select>
                <span v-if="scenesError" class="section-load-state error" style="text-align: left; padding: 0.4rem">⚠ Scenes couldn't be loaded. <button @click="loadScenes">Retry</button></span>
              </label>
              <button class="gold-button session-start-button" :disabled="sessionBusy || !startSceneId" @click="setSession('live')">▶ Start Session</button>
            </template>
            <template v-else>
              <h2>Session <em :class="`status-${campaign.sessionStatus}`">● {{ campaign.sessionStatus.toUpperCase() }}</em></h2>
              <p class="session-scene-line">Scene: <strong>{{ latestScene?.name ?? "No scene selected" }}</strong></p>
              <p class="muted">{{ onlineIds.size }} connected</p>
              <div class="session-control-actions">
                <RouterLink v-if="latestScene" :to="{ name: 'game', params: { id: latestScene.id } }" class="button-link">▧ Open VTT</RouterLink>
                <button :disabled="sessionBusy || campaign.sessionStatus !== 'live'" @click="setSession('paused')">Ⅱ Pause</button>
                <button class="danger" :disabled="sessionBusy" @click="setSession('offline')">■ End Session</button>
              </div>
            </template>
          </template>
          <template v-else>
            <template v-if="campaign.sessionStatus === 'offline'">
              <h2>Waiting for GM to Start</h2>
              <p class="muted">{{ readyCount }} / {{ players.length }} players ready</p>
            </template>
            <template v-else>
              <h2>Session <em :class="`status-${campaign.sessionStatus}`">● {{ campaign.sessionStatus.toUpperCase() }}</em></h2>
              <p class="session-scene-line">Scene: <strong>{{ latestScene?.name ?? "No scene selected" }}</strong></p>
              <RouterLink v-if="latestScene" :to="{ name: 'game', params: { id: latestScene.id } }" class="button-link">▧ Open VTT</RouterLink>
            </template>
          </template>
        </section>

        <section class="lobby-panel">
          <h2>♙ Party <small>({{ readyCount }} / {{ players.length }} ready)</small></h2>
          <p v-if="membersLoading" class="section-load-state">Loading party…</p>
          <div v-else-if="membersError" class="section-load-state error">
            <p>⚠ Party couldn't be loaded.</p>
            <button @click="loadMembers">Retry</button>
          </div>
          <template v-else>
            <p v-if="partyError" class="section-load-state error" style="margin-bottom: 0.8rem">
              ⚠ Characters couldn't be loaded - showing members only.
              <button @click="loadParty">Retry</button>
            </p>
            <div class="party-roster">
              <article v-for="member in players" :key="member.userId" class="adventurer-card" :class="{ online: onlineIds.has(member.userId), ready: onlineMember(member.userId)?.ready }">
              <template v-if="characterFor(member.userId)">
                <div class="portrait"><img v-if="characterFor(member.userId)!.image" :src="backendAssetUrl(characterFor(member.userId)!.image!)!" alt="" /><span v-else>{{ characterFor(member.userId)!.name.slice(0,2).toUpperCase() }}</span></div>
                <div class="character-heading"><h3>{{ characterFor(member.userId)!.name }}</h3></div>
                <p class="connection-line"><i :class="onlineIds.has(member.userId) ? 'dot-online' : 'dot-offline'" /> {{ member.displayName }} · {{ onlineIds.has(member.userId) ? "Connected" : "Offline" }}</p>
                <p>{{ className(characterFor(member.userId)!) }}</p>
                <div class="character-stats"><span><small>Level</small><b>{{ characterFor(member.userId)!.computed.level }}</b></span><span><small>HP</small><b>{{ characterFor(member.userId)!.currentHp }}/{{ characterFor(member.userId)!.maxHp }}<template v-if="characterFor(member.userId)!.temporaryHp"> +{{ characterFor(member.userId)!.temporaryHp }}</template></b></span><span><small>AC</small><b>{{ characterFor(member.userId)!.computed.armorClass }}</b></span><span title="Passive Perception"><small>Passive Perc.</small><b>{{ characterFor(member.userId)!.computed.passivePerception }}</b></span></div>
                <div class="card-actions"><RouterLink :to="{ name:'character-sheet', params:{ id:characterFor(member.userId)!.id } }">View Sheet</RouterLink><RouterLink v-if="latestScene" :to="{ name:'game', params:{ id:latestScene.id } }">Open in VTT</RouterLink></div>
                <button v-if="member.userId === auth.user?.id && myOtherCharacters.length" type="button" class="choose-character switch-character" @click="showCharacterPicker = true">Switch Character</button>
                <button
                  v-if="member.userId === auth.user?.id"
                  type="button"
                  class="ready-card-toggle"
                  :class="{ ready: mine?.ready }"
                  @click="toggleReady"
                >{{ mine?.ready ? "✓ READY" : "Mark Ready" }}</button>
                <div v-else class="ready-card-status" :class="{ ready: onlineMember(member.userId)?.ready }">
                  {{ onlineMember(member.userId)?.ready ? "✓ READY" : onlineIds.has(member.userId) ? "Not Ready" : "Offline" }}
                </div>
              </template>
              <template v-else>
                <div class="empty-portrait">♙</div><h3>Open Slot</h3><p>{{ member.displayName }} has no campaign character selected.</p>
                <div v-if="member.userId === auth.user?.id" class="open-slot-actions">
                  <RouterLink :to="{ name:'character-create', query:{ campaignId:campaign.id } }" class="choose-character">Create New</RouterLink>
                  <button v-if="myOtherCharacters.length" type="button" class="choose-character" @click="showCharacterPicker = true">Use Existing</button>
                </div>
              </template>
            </article>
            </div>
          </template>
        </section>

        <details class="campaign-tabs-collapse">
          <summary>More: Activity, Quests, Journal, NPCs, Members, Map, Compendium</summary>
          <nav class="campaign-tabs"><a href="#activity">Activity</a><a href="#quests">Quests</a><a href="#journal">Journal</a><a href="#npcs">NPCs</a><a href="#members">Members</a><RouterLink :to="{ name:'game-lobby', params:{ campaignId:campaign.id } }">Map</RouterLink><RouterLink :to="{ name:'compendium' }">Compendium</RouterLink></nav>
          <section id="activity" class="activity-panel"><h2>Recent activity</h2><template v-if="campaign.role==='gm'&&auditEvents.length"><div v-for="event in auditEvents.slice(0,12)" :key="event.id" class="activity-row audit-row"><span>↶</span><b>{{ event.summary }} <small>by {{ event.actorName }}</small></b><time>{{ shortTime(event.createdAt) }} <button v-if="event.undoable&&!event.undoneAt" :disabled="undoingEventId===event.id" @click="undoAudit(event)">Undo</button><em v-else-if="event.undoneAt">Undone</em></time></div></template><p v-if="!activity.length&&!auditEvents.length" class="muted">The campaign is quiet—for now.</p><div v-for="item in activity" :key="item.id" class="activity-row"><span>{{ item.icon }}</span><b>{{ item.text }}</b><time>{{ shortTime(item.at) }}</time></div></section>
        </details>
      </div>

      <aside class="campaign-sidebar">
        <section class="side-panel">
          <h2>♟ Session Presence <small>{{ onlineIds.size }}</small></h2>
          <div v-for="member in members" :key="member.userId" class="presence-row" :class="{ 'presence-gm': member.role === 'gm' }">
            <span class="member-avatar" :class="{ 'gm-avatar': member.role === 'gm' }">{{ member.displayName[0]?.toUpperCase() }}</span>
            <span>
              <b>{{ member.displayName }} <em v-if="member.role === 'gm'" class="gm-badge">👑 GM</em></b>
              <small>{{ onlineIds.has(member.userId) ? 'Connected · In Campaign Lobby' : 'Offline' }}</small>
            </span>
            <i :class="onlineIds.has(member.userId) ? 'dot-online' : 'dot-offline'" />
          </div>
          <a href="#members" class="manage-link">♙ Manage Members</a>
        </section>
        <section class="side-panel session-panel"><h2>♜ Session</h2><dl><dt>Lobby</dt><dd class="status-live">{{ onlineIds.size }} / {{ members.length }} online</dd><dt>Session</dt><dd :class="`status-${campaign.sessionStatus}`">{{ campaign.sessionStatus === "offline" ? "Not started" : campaign.sessionStatus }}</dd><dt>Started</dt><dd>{{ dateTime(campaign.sessionStartedAt) }}</dd><dt>Current Scene</dt><dd>{{ latestScene?.name || 'No scene selected' }}</dd><dt>Party Ready</dt><dd>{{ readyCount }} / {{ players.length }}</dd></dl></section>
        <section class="side-panel notes-panel"><h2>Campaign Notes</h2><p v-if="activeQuest"><b>Current quest: {{ activeQuest.title }}</b><br />{{ activeQuest.description }}</p><p v-else class="flavour">The land is broken.<br />The crooked moon still watches.<br />Trust no shadow.</p></section>
      </aside>
    </div>

    <details class="campaign-tools-collapse">
      <summary>Quests, Journal, NPCs &amp; Members</summary>
      <div class="campaign-tools"><section id="quests"><QuestList :campaign-id="campaign.id" :is-gm="campaign.role==='gm'" /></section><section id="journal"><JournalList :campaign-id="campaign.id" :is-gm="campaign.role==='gm'" /></section><section id="npcs"><NpcList :campaign-id="campaign.id" :is-gm="campaign.role==='gm'" /></section><section id="members" class="card"><h2>Members</h2><div class="member-list"><span v-for="member in members" :key="member.userId">{{ member.displayName }} <small>{{ member.role }}</small></span></div><form v-if="campaign.role==='gm'" class="invite-form" @submit.prevent="handleInvite"><label>Add an existing player by email<input v-model="inviteEmail" type="email" required placeholder="friend@example.com" /></label><label>Role<select v-model="inviteRole"><option value="player">Player</option><option value="observer">Observer</option></select></label><button>Add Member</button><p v-if="inviteError" class="error-text">{{ inviteError }}</p></form></section></div>
    </details>
  </main>

  <div v-if="showCharacterPicker" class="modal-backdrop" @click.self="showCharacterPicker = false">
    <div class="modal">
      <h3 style="margin-top: 0">{{ characterFor(auth.user?.id ?? "") ? "Switch Character" : "Use an Existing Character" }}</h3>
      <p class="muted" style="font-size: 0.8rem">Pick which of your characters plays in this campaign.</p>
      <div style="display: flex; flex-direction: column; gap: 0.5rem; margin: 0.8rem 0">
        <button
          v-for="c in myOtherCharacters"
          :key="c.id"
          type="button"
          class="secondary"
          style="text-align: left; display: flex; justify-content: space-between; align-items: center"
          :disabled="assigningCharacterId === c.id"
          @click="assignExistingCharacter(c.id)"
        >
          <span>{{ c.name }}</span>
          <span class="muted" style="text-align: right">
            {{ className(c) }}
            <template v-if="c.campaignId"><br /><small>Currently in another campaign</small></template>
          </span>
        </button>
      </div>
      <div class="modal-actions">
        <button type="button" class="secondary" @click="showCharacterPicker = false">Cancel</button>
      </div>
    </div>
  </div>

  <div v-if="showSettings" class="modal-backdrop" @click.self="showSettings = false">
    <div class="modal campaign-create-modal">
      <h2>Campaign Settings</h2>
      <form @submit.prevent="saveSettings">
        <label>Campaign name<input v-model="settingsName" required /></label>
        <label>Description<textarea v-model="settingsDescription" rows="4" /></label>
        <label>
          Visibility
          <select v-model="settingsVisibility">
            <option value="private">Private - only joinable with the code/link</option>
            <option value="public">Public - listed for anyone to find and join</option>
            <option value="public_password">Public with a password</option>
          </select>
        </label>
        <p class="muted" style="font-size: 0.75rem">A private campaign is still joinable by anyone who has its code or link - visibility only controls whether it's listed in Discover.</p>
        <label v-if="settingsVisibility === 'public_password'">
          {{ campaign?.visibility === "public_password" ? "New join password (leave blank to keep the current one)" : "Join password" }}
          <input v-model="settingsPassword" type="password" :placeholder="campaign?.visibility === 'public_password' ? 'Unchanged' : ''" />
        </label>
        <p v-if="settingsError" class="error-text">{{ settingsError }}</p>
        <div class="modal-actions">
          <button type="submit" :disabled="settingsBusy">Save Settings</button>
          <button type="button" class="secondary" @click="showSettings = false">Cancel</button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.campaign-load-error{max-width:480px;margin:3rem auto;padding:1.5rem;text-align:center}
.section-load-state{padding:1.2rem;text-align:center;color:#9ba2a4;border:1px dashed #303b43;border-radius:6px}
.section-load-state.error{color:#df6158;border-color:#7b342f}
.campaign-dashboard{max-width:1500px;margin:auto;padding:1rem 1.25rem 4rem;color:#ddd5c7}.campaign-crumb{display:flex;gap:.6rem;color:#73808a;font-size:.82rem;margin-bottom:.8rem}.campaign-columns{display:grid;grid-template-columns:minmax(0,1fr) 350px;gap:1.2rem}.campaign-hero,.lobby-panel,.side-panel,.activity-panel{border:1px solid #303b43;background:linear-gradient(135deg,#0f1920,#070e13);box-shadow:0 12px 30px #0004}.campaign-hero{min-height:190px;padding:1.5rem;display:grid;grid-template-columns:110px 1fr 220px;gap:1.4rem;align-items:center;background:radial-gradient(circle at 65% 40%,#c1892717,transparent 38%),linear-gradient(135deg,#111c23,#071016)}.campaign-sigil,.portrait,.empty-portrait{border:1px solid #654d27;border-radius:50%;display:grid;place-items:center;color:#ce962c;background:#0a1116}.campaign-sigil{width:100px;height:100px;font-size:3rem}.campaign-title-row{display:flex;align-items:center;gap:.8rem}.campaign-title-row h1{font-size:2.2rem;margin:0;color:#f0e9df}.campaign-intro>p{color:#9ba2a4}.role-chip,.ready-chip,.waiting-chip{padding:.2rem .55rem;border-radius:5px;text-transform:uppercase;font-size:.65rem}.role-chip{color:#dda331;border:1px solid #6b5122}.ready-chip{background:#123a25;color:#64cf72}.waiting-chip{background:#242b30;color:#aeb4b6}.campaign-facts{display:flex;margin-top:1.8rem}.campaign-facts span{display:flex;flex-direction:column;padding:0 1.1rem;border-left:1px solid #28343b}.campaign-facts span:first-child{padding-left:0;border:0}.campaign-facts b{font-size:.67rem;color:#8e989d;font-weight:400}.campaign-facts em{text-transform:uppercase;font-style:normal}.hero-actions{display:grid;gap:.55rem}.gold-button,.button-link{min-height:39px;display:grid;place-items:center;text-align:center;border:1px solid #34414a;border-radius:4px;background:#101920;color:#e7dfd3}.gold-button{background:linear-gradient(#dba23b,#ba7f20);border-color:#dba23b;color:#191208;font-weight:700}.lobby-panel{margin-top:1rem;padding:1rem}.lobby-panel h2,.side-panel h2,.activity-panel h2{margin:0 0 1rem;color:#d79a2f;text-transform:uppercase;font-size:.8rem}.party-roster{display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:.8rem}.adventurer-card{min-height:300px;padding:1rem;border:1px solid #344149;background:linear-gradient(150deg,#111c23,#081116)}.adventurer-card.online{border-top-color:#c78d29}.adventurer-card.ready{border-color:#3f7d4a;box-shadow:0 0 0 1px rgba(100,207,114,.25)}.connection-line{display:flex;align-items:center;gap:.4rem;clear:both}.portrait,.empty-portrait{width:78px;height:78px;overflow:hidden;float:left;margin:0 1rem .6rem 0}.portrait img{width:100%;height:100%;object-fit:cover}.character-heading{display:flex;justify-content:space-between}.character-heading h3,.adventurer-card h3{margin:.2rem 0}.adventurer-card p{color:#939da1;font-size:.78rem}.dot-online,.dot-offline{display:inline-block;width:8px;height:8px;border-radius:50%;background:#43ad52}.dot-offline{background:#677178}.character-stats{clear:both;display:grid;grid-template-columns:repeat(4,1fr);border-block:1px solid #27333a;margin:1rem 0}.character-stats span{text-align:center;padding:.65rem .2rem;border-right:1px solid #27333a}.character-stats small,.character-stats b{display:block}.card-actions{display:flex;gap:.5rem}.card-actions a,.choose-character{flex:1;border:1px solid #37444b;padding:.55rem;text-align:center;font-size:.72rem}.choose-character{display:block;clear:both;margin-top:2rem;color:#dca035}.open-slot-actions{display:flex;clear:both;gap:.5rem;margin-top:2rem}.open-slot-actions .choose-character{flex:1;margin-top:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;background:transparent;font-size:.72rem;font-weight:400;padding:.55rem}.switch-character{width:100%;background:transparent;font-size:.72rem;font-weight:400;margin-top:.5rem}.ready-toggle{margin-top:1rem}.campaign-tabs{display:flex;margin-top:1rem;border-bottom:1px solid #303b43;background:#0c151b}.campaign-tabs a{padding:1rem;color:#939da3}.campaign-tabs a:first-child{color:#dfa331;border-bottom:2px solid #dfa331}.activity-panel,.side-panel{padding:1rem;margin-top:.8rem}.activity-row{display:grid;grid-template-columns:28px 1fr auto;padding:.7rem;border-bottom:1px solid #243038;font-size:.82rem}.activity-row time{color:#66737a}.campaign-sidebar{display:grid;align-content:start;gap:.2rem}.presence-row{display:grid;grid-template-columns:38px 1fr auto 10px;align-items:center;gap:.6rem;margin:.8rem 0}.member-avatar{width:36px;height:36px;border-radius:50%;display:grid;place-items:center;background:#1c2931;border:1px solid #49565d}.presence-row small{display:block;color:#78858b}.presence-row em{font-size:.62rem;color:#d59a30}.manage-link{display:block;text-align:center;border-top:1px solid #2a353d;margin:1rem -1rem -1rem;padding:.8rem}.session-panel dl{display:grid;grid-template-columns:1fr 1.3fr;gap:.8rem;font-size:.78rem}.session-panel dt{color:#829097}.session-panel dd{margin:0}.status-live{color:#55c768!important}.status-paused{color:#dfa33a!important}.status-offline{color:#7f898e!important}.session-actions{display:flex;gap:.5rem;border-top:1px solid #29353c;padding-top:.8rem}.session-actions button{flex:1}.session-actions .danger{border-color:#7b342f;color:#df6158}.flavour{font-style:italic;line-height:2;color:#8f9697}.campaign-tools{display:grid;gap:1rem;margin-top:1rem}.member-list,.invite-form{display:flex;gap:.7rem;flex-wrap:wrap}.member-list span{border:1px solid #344047;padding:.5rem}.member-list small{color:#d39a32}.invite-form{align-items:end;margin-top:1rem}.invite-form label{flex:1}@media(max-width:1050px){.campaign-columns{grid-template-columns:1fr}.campaign-sidebar{grid-template-columns:repeat(2,1fr)}.campaign-hero{grid-template-columns:80px 1fr}.campaign-sigil{width:72px;height:72px}.hero-actions{grid-column:1/-1;grid-template-columns:repeat(4,1fr)}}@media(max-width:720px){.campaign-hero{display:block}.campaign-facts,.party-roster,.campaign-sidebar{display:grid;grid-template-columns:1fr}.hero-actions{display:grid}.campaign-tabs{overflow:auto}.invite-form{display:block}}

/* Lobby → Ready → Starting → Live → Paused → Ended, made visually explicit. */
.session-control{margin-top:1rem;padding:1.2rem 1.4rem}
.session-control h2{margin:0 0 .7rem;color:#e9e2d6;font-size:1.15rem;font-weight:500;text-transform:none}
.session-control h2 em{font-style:normal;font-size:.8rem;padding:.15rem .5rem;border-radius:4px;background:rgba(255,255,255,.05);margin-left:.4rem}
.session-control h2 em.status-live{background:rgba(85,199,104,.15)}
.session-control h2 em.status-paused{background:rgba(223,163,58,.15)}
.session-control-row{display:flex;justify-content:space-between;align-items:center;padding:.5rem 0;border-bottom:1px solid #263139;margin-bottom:.7rem;font-size:.85rem;color:#aab2b8}
.session-control-row strong{color:#e9e2d6}
.session-scene-picker{display:flex;flex-direction:column;gap:.3rem;font-size:.75rem;color:#8e989d;margin-bottom:.9rem}
.session-scene-picker select{padding:.5rem}
.session-start-button{width:100%;font-size:.95rem}
.session-scene-line{margin:0 0 .2rem}
.session-control-actions{display:flex;gap:.5rem;margin-top:.8rem;flex-wrap:wrap}
.session-control-actions .button-link{flex:1;min-width:120px}
.session-control-actions button{flex:1;min-width:110px}
.session-control-actions .danger{border-color:#7b342f;color:#df6158;background:transparent}

/* Ready state lives on the card itself now, not a separate button below
   the whole roster - the current user's own card gets a real toggle,
   everyone else's card shows a read-only status in the same spot. */
.ready-card-toggle,.ready-card-status{display:block;width:100%;margin-top:.8rem;padding:.55rem;text-align:center;font-size:.72rem;font-weight:600;letter-spacing:.04em;border-radius:4px;border:1px solid #37444b;background:transparent;color:#aab2b8}
.ready-card-toggle:hover{border-color:#5a6870}
.ready-card-toggle.ready,.ready-card-status.ready{border-color:#3f7d4a;background:rgba(85,199,104,.12);color:#7be08d}

.gm-avatar{border-color:#dba23b!important;box-shadow:0 0 0 2px rgba(219,162,59,.25)}
.gm-badge{font-size:.6rem;color:#191208;background:linear-gradient(#e3b25a,#ba7f20);padding:.08rem .4rem;border-radius:3px;letter-spacing:.03em}
.presence-gm .member-avatar{border-color:#dba23b}

.campaign-tabs-collapse,.campaign-tools-collapse{margin-top:1rem}
.campaign-tabs-collapse summary,.campaign-tools-collapse summary{cursor:pointer;padding:.6rem .9rem;border:1px solid #303b43;border-radius:5px;background:linear-gradient(135deg,#0f1920,#070e13);color:#9aa4ab;font-size:.78rem;list-style:none}
.campaign-tabs-collapse summary::-webkit-details-marker,.campaign-tools-collapse summary::-webkit-details-marker{display:none}
.campaign-tabs-collapse summary::before,.campaign-tools-collapse summary::before{content:"▸ ";color:#d79a2f}
.campaign-tabs-collapse[open] summary::before,.campaign-tools-collapse[open] summary::before{content:"▾ "}
.campaign-tabs-collapse[open] summary,.campaign-tools-collapse[open] summary{border-radius:5px 5px 0 0;border-bottom:0}
.audit-row small{display:block;color:#78858b;font-weight:400}.audit-row time{display:flex;align-items:center;justify-content:flex-end;gap:.45rem}.audit-row button{padding:.2rem .45rem;font-size:.68rem}.audit-row em{color:#7f898e;font-size:.68rem}
</style>
