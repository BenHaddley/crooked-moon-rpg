<script setup lang="ts">
import { ref, onMounted, nextTick, watch, computed } from "vue";
import { splitJournalBody, type CheckLogEntry, type JournalCheck, type JournalEntry, type JournalVisibility } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";
import JournalCheckBuilder from "./JournalCheckBuilder.vue";
import RichText from "./compendium/RichText.js";

// canRoll: the journal is open at the table (GameView), so its inline
// [[...]] checks are buttons that roll. Elsewhere they render as chips.
// checkLogRevision: bumped by the table on every check roll, so the
// discovery log refetches while the tab is open.
// sceneName: the scene open at the table. An entry titled
// "Scene notes · <scene name>" belongs to that scene: it is shown first,
// expanded, while other scenes' notes stay out of the way. Without a scene
// (the campaign page) every scene note is listed, collapsed.
const props = defineProps<{ campaignId: string; isGm: boolean; canRoll?: boolean; checkLogRevision?: number; sceneName?: string }>();
const emit = defineEmits<{ "roll-check": [payload: { entryId: string; check: JournalCheck }] }>();

const SCENE_NOTE_PREFIX = "Scene notes · ";
const isSceneNote = (entry: JournalEntry) => entry.title.startsWith(SCENE_NOTE_PREFIX);
const isCurrentSceneNote = (entry: JournalEntry) => !!props.sceneName && entry.title === SCENE_NOTE_PREFIX + props.sceneName;
const sceneNoteOrder = (title: string) => title.replace(SCENE_NOTE_PREFIX, "").replace(/^(\d+)\.(\d+)/, (_, a: string, b: string) => `${a.padStart(3, "0")}.${b.padStart(3, "0")}`);
const shownEntries = computed(() => {
  const plain = entries.value.filter((e) => !isSceneNote(e));
  if (props.sceneName) return [...entries.value.filter(isCurrentSceneNote), ...plain];
  const notes = entries.value.filter(isSceneNote).sort((a, b) => sceneNoteOrder(a.title).localeCompare(sceneNoteOrder(b.title)));
  return [...plain, ...notes];
});

const entries = ref<JournalEntry[]>([]);
const loading = ref(true);
const loadError = ref<string | null>(null);
const creating = ref(false);
const title = ref("");
const body = ref("");
const visibility = ref<JournalVisibility>("all");
const editingId = ref<string | null>(null);
const editTitle = ref("");
const editBody = ref("");
const editVisibility = ref<JournalVisibility>("all");
const saving = ref(false);
const saveError = ref<string | null>(null);
const builderFor = ref<"create" | "edit" | null>(null);
const createTextarea = ref<HTMLTextAreaElement | null>(null);
const editTextarea = ref<HTMLTextAreaElement | null>(null);

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    entries.value = await api.get<JournalEntry[]>(`/campaigns/${props.campaignId}/journal`);
  } catch (err) {
    loadError.value = err instanceof ApiError ? err.message : "Couldn't reach the server.";
  } finally {
    loading.value = false;
  }
}
onMounted(load);

// Discoveries: every roll against a map or journal check, newest first -
// what each character found (or failed to), so clues survive between
// sessions. Outcome texts appear for your own rolls and party results.
const checkLog = ref<CheckLogEntry[]>([]);
const showAllDiscoveries = ref(false);
async function loadCheckLog() {
  checkLog.value = await api.get<CheckLogEntry[]>(`/campaigns/${props.campaignId}/check-log`).catch(() => checkLog.value);
}
onMounted(loadCheckLog);
watch(() => props.checkLogRevision, () => void loadCheckLog());
// A group check's individual rolls add nothing once the party result is in.
const discoveries = computed(() => {
  const settled = new Set(checkLog.value.filter((e) => e.partyResult).map((e) => e.checkId));
  return checkLog.value.filter((e) => e.partyResult || !settled.has(e.checkId));
});
const shownDiscoveries = computed(() => (showAllDiscoveries.value ? discoveries.value : discoveries.value.slice(0, 6)));
function discoveryTime(iso: string): string {
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return sameDay ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString([], { month: "short", day: "numeric" });
}

async function handleCreate() {
  await api.post(`/campaigns/${props.campaignId}/journal`, {
    title: title.value,
    body: body.value,
    visibility: visibility.value,
  });
  title.value = "";
  body.value = "";
  visibility.value = "all";
  creating.value = false;
  builderFor.value = null;
  await load();
}

function startEdit(entry: JournalEntry) {
  editingId.value = entry.id;
  editTitle.value = entry.title;
  editBody.value = entry.body;
  editVisibility.value = entry.visibility;
  saveError.value = null;
  builderFor.value = null;
}

async function saveEdit() {
  if (!editingId.value) return;
  saving.value = true;
  saveError.value = null;
  try {
    await api.patch(`/campaigns/${props.campaignId}/journal/${editingId.value}`, {
      title: editTitle.value,
      body: editBody.value,
      visibility: editVisibility.value,
    });
    editingId.value = null;
    builderFor.value = null;
    await load();
  } catch (err) {
    saveError.value = err instanceof ApiError ? err.message : "Couldn't save the entry.";
  } finally {
    saving.value = false;
  }
}

// Drop a built [[...]] check at the textarea's cursor, on its own line.
async function insertCheck(snippet: string) {
  const target = builderFor.value === "edit" ? editBody : body;
  const el = builderFor.value === "edit" ? editTextarea.value : createTextarea.value;
  const at = el?.selectionStart ?? target.value.length;
  const before = target.value.slice(0, at);
  const after = target.value.slice(at);
  const lead = before && !before.endsWith("\n") ? "\n" : "";
  const trail = after && !after.startsWith("\n") ? "\n" : "";
  target.value = `${before}${lead}${snippet}${trail}${after}`;
  builderFor.value = null;
  await nextTick();
  el?.focus();
}

function checkTitle(check: JournalCheck): string {
  if (!props.isGm) return props.canRoll ? `Roll ${check.label}` : "Open the scene map to roll";
  const lines = [`${check.label}${check.dc ? ` · DC ${check.dc}` : ""}`];
  if (check.successText) lines.push(`Success: ${check.successText}`);
  if (check.failureText) lines.push(`Failure: ${check.failureText}`);
  if (check.failureCondition) lines.push(`On failure: ${check.failureCondition}${check.failureConditionRounds ? ` (${check.failureConditionRounds} rounds)` : ""}`);
  return lines.join("\n");
}

function rollName(check: JournalCheck): string {
  const abbr = check.ability.slice(0, 3).toUpperCase();
  if (check.savingThrow) return `${abbr} save`;
  if (check.skill) return check.skill.split("-").map((w) => (w === "of" ? w : w[0]!.toUpperCase() + w.slice(1))).join(" ");
  return `${abbr} check`;
}
</script>

<template>
  <div class="card">
    <div style="display: flex; align-items: center; justify-content: space-between">
      <h3 style="margin: 0">Journal</h3>
      <button v-if="isGm" class="secondary" @click="creating = !creating; builderFor = null">{{ creating ? "Cancel" : "+ Add" }}</button>
    </div>

    <form v-if="creating" @submit.prevent="handleCreate" style="margin-top: 0.75rem">
      <label>
        Title
        <input v-model="title" type="text" required />
      </label>
      <label>
        Entry
        <textarea ref="createTextarea" v-model="body" rows="5" required />
      </label>
      <button v-if="builderFor !== 'create'" type="button" class="secondary journal-add-check" @click="builderFor = 'create'">🎲 + Check</button>
      <JournalCheckBuilder v-else @insert="insertCheck" @cancel="builderFor = null" />
      <label>
        Visibility
        <select v-model="visibility">
          <option value="all">Everyone</option>
          <option value="gm_only">GM only</option>
        </select>
      </label>
      <button type="submit">Add Entry</button>
    </form>

    <section v-if="discoveries.length" class="journal-discoveries" aria-label="Discoveries">
      <h4>Discoveries</h4>
      <ul>
        <li v-for="entry in shownDiscoveries" :key="entry.id" :class="entry.success === true ? 'is-success' : entry.success === false ? 'is-failure' : ''">
          <div class="discovery-head">
            <span class="discovery-mark" aria-hidden="true">{{ entry.success === true ? "✓" : entry.success === false ? "✗" : "•" }}</span>
            <strong>{{ entry.label }}</strong>
            <span class="muted">· {{ entry.partyResult ? "the party" : entry.tokenName }}<template v-if="entry.helpedBy"> (helped by {{ entry.helpedBy }})</template></span>
            <span class="discovery-time muted">{{ discoveryTime(entry.at) }}<template v-if="entry.sceneName"> · {{ entry.sceneName }}</template></span>
          </div>
          <p v-if="entry.outcomeText" class="discovery-text">{{ entry.outcomeText }}</p>
          <p v-if="entry.conditionApplied" class="discovery-text muted">{{ entry.tokenName }} became {{ entry.conditionApplied }}.</p>
        </li>
      </ul>
      <button v-if="discoveries.length > 6" type="button" class="secondary journal-edit" @click="showAllDiscoveries = !showAllDiscoveries">
        {{ showAllDiscoveries ? "Show fewer" : `Show all ${discoveries.length}` }}
      </button>
    </section>

    <p v-if="loading" class="muted">Loading journal…</p>
    <p v-else-if="loadError" class="error-text">⚠ {{ loadError }} <button class="secondary" @click="load">Retry</button></p>
    <p v-else-if="shownEntries.length === 0" class="muted">No journal entries yet.</p>
    <div v-for="entry in shownEntries" :key="entry.id" class="journal-entry" :class="{ 'is-scene-note': isSceneNote(entry) }">
      <form v-if="editingId === entry.id" @submit.prevent="saveEdit">
        <label>Title <input v-model="editTitle" type="text" required /></label>
        <label>Entry <textarea :ref="(el) => { editTextarea = el as HTMLTextAreaElement | null; }" v-model="editBody" rows="8" required /></label>
        <button v-if="builderFor !== 'edit'" type="button" class="secondary journal-add-check" @click="builderFor = 'edit'">🎲 + Check</button>
        <JournalCheckBuilder v-else @insert="insertCheck" @cancel="builderFor = null" />
        <label>
          Visibility
          <select v-model="editVisibility">
            <option value="all">Everyone</option>
            <option value="gm_only">GM only</option>
          </select>
        </label>
        <p v-if="saveError" class="error-text">{{ saveError }}</p>
        <div style="display: flex; gap: 0.4rem; justify-content: flex-end">
          <button type="button" class="secondary" @click="editingId = null; builderFor = null">Cancel</button>
          <button type="submit" :disabled="saving">{{ saving ? "Saving…" : "Save" }}</button>
        </div>
      </form>
      <template v-else>
        <div style="display: flex; align-items: center; gap: 0.5rem">
          <strong>{{ entry.title }}</strong>
          <span v-if="entry.visibility === 'gm_only'" class="badge">GM only</span>
          <button v-if="isGm" type="button" class="secondary journal-edit" @click="startEdit(entry)">Edit</button>
        </div>
        <details v-if="isSceneNote(entry)" class="scene-note" :open="isCurrentSceneNote(entry)">
          <summary>{{ isCurrentSceneNote(entry) ? "This scene" : "Read" }}</summary>
          <RichText :text="entry.body" class="scene-note-body" />
        </details>
        <p v-else class="journal-body">
          <template v-for="(part, i) in splitJournalBody(entry.body)" :key="i">
            <template v-if="part.type === 'text'">{{ part.text }}</template>
            <button
              v-else
              type="button"
              class="journal-check"
              :class="{ 'is-static': !canRoll }"
              :disabled="!canRoll"
              :title="checkTitle(part.check)"
              @click="emit('roll-check', { entryId: entry.id, check: part.check })"
            >
              <span class="journal-check-die" aria-hidden="true">🎲</span>
              <span class="journal-check-label">{{ part.check.label }}</span>
              <span v-if="part.check.label !== rollName(part.check)" class="journal-check-roll">{{ rollName(part.check) }}</span>
              <span v-if="isGm && part.check.dc" class="journal-check-dc">DC {{ part.check.dc }}</span>
            </button>
          </template>
        </p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.journal-entry { margin-top: 1rem; padding-top: .75rem; border-top: 1px solid var(--border); }
.journal-body { white-space: pre-line; }
.scene-note summary { cursor: pointer; font-size: .78rem; color: var(--text-muted); margin: .25rem 0; }
.scene-note-body { font-size: .9rem; line-height: 1.5; }
.scene-note-body :deep(h2) { font-size: .95rem; margin: 1rem 0 .3rem; color: var(--accent); }
.is-scene-note:first-of-type { border-top-color: var(--accent); }
.journal-edit { margin-left: auto; padding: .2rem .55rem; font-size: .75rem; }
.journal-add-check { align-self: flex-start; padding: .3rem .7rem; font-size: .8rem; margin-bottom: .5rem; }
.journal-check {
  display: inline-flex; align-items: center; gap: .35rem; vertical-align: baseline;
  margin: .1rem .1rem; padding: .2rem .55rem; border-radius: 999px; white-space: nowrap; max-width: 100%;
  font: inherit; font-size: .88rem; line-height: 1.3; cursor: pointer;
  color: #f1d28d; background: color-mix(in srgb, var(--accent) 14%, transparent); border: 1px solid color-mix(in srgb, var(--accent) 60%, transparent);
}
.journal-check:hover:not(:disabled) { background: color-mix(in srgb, var(--accent) 26%, transparent); }
.journal-check.is-static { cursor: default; opacity: .85; }
.journal-check-label { overflow: hidden; text-overflow: ellipsis; font-weight: 600; }
.journal-check-roll, .journal-check-dc { font-size: .75rem; color: var(--text-muted); }
.journal-check-dc { color: var(--accent); }
.journal-discoveries { margin-top: .75rem; padding: .6rem .7rem; border: 1px solid var(--border); border-radius: 6px; background: rgba(5, 10, 14, .45); }
.journal-discoveries h4 { margin: 0 0 .4rem; font-size: .72rem; letter-spacing: .08em; text-transform: uppercase; color: var(--text-muted); }
.journal-discoveries ul { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: .45rem; }
.journal-discoveries li { font-size: .84rem; }
.discovery-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: .3rem; }
.discovery-mark { width: 1em; text-align: center; color: var(--accent); }
.is-success .discovery-mark { color: #7fc08a; }
.is-failure .discovery-mark { color: #d16060; }
.discovery-time { margin-left: auto; font-size: .72rem; }
.discovery-text { margin: .15rem 0 0 1.3rem; white-space: pre-line; }
.journal-discoveries .journal-edit { margin-top: .5rem; }
</style>
