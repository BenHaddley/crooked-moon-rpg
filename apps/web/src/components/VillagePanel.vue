<script setup lang="ts">
import { onMounted, ref } from "vue";
import type { CharacterSheet, Companion, Npc, Village } from "@crooked-moon/schema";
import { api } from "../api/client.js";

const props = defineProps<{ campaignId: string; isGm: boolean; party: CharacterSheet[] }>();
const village = ref<Village | null>(null), npcs = ref<Npc[]>([]), busy = ref(false), error = ref<string | null>(null);
const companions = ref<Companion[]>([]), companionKind = ref<"pet"|"hireling"|"vehicle">("pet"), companionName = ref(""), companionOwner = ref(""), companionPower = ref(0), companionStamina = ref(0), companionSlots = ref(0);
const selectedCharacterId = ref(""), selectedNpcId = ref(""), connectionType = ref(""), connectionNotes = ref("");
async function load() { try { [village.value, npcs.value, companions.value] = await Promise.all([api.get<Village>(`/campaigns/${props.campaignId}/village`), api.get<Npc[]>(`/campaigns/${props.campaignId}/npcs`),api.get<Companion[]>(`/campaigns/${props.campaignId}/companions`)]); } catch { error.value = "The village could not be loaded."; } }
async function updateVillage(data: { prosperity?: number; day?: number }) { busy.value = true; try { village.value = await api.patch<Village>(`/campaigns/${props.campaignId}/village`, data); } finally { busy.value = false; } }
async function setInstitution(name: string, level: number) { busy.value = true; try { village.value = await api.put<Village>(`/campaigns/${props.campaignId}/village/institutions/${encodeURIComponent(name)}`, { level }); } finally { busy.value = false; } }
async function rollEvent() { busy.value = true; try { await api.post(`/campaigns/${props.campaignId}/village/events/roll`, {}); await load(); } finally { busy.value = false; } }
async function addConnection() { if (!selectedCharacterId.value || !connectionType.value.trim()) return; busy.value = true; try { await api.post(`/campaigns/${props.campaignId}/village/connections`, { characterId: selectedCharacterId.value, npcId: selectedNpcId.value || null, connectionType: connectionType.value.trim(), notes: connectionNotes.value.trim() || null }); connectionType.value = ""; connectionNotes.value = ""; await load(); } finally { busy.value = false; } }
const characterName = (id: string) => props.party.find(c => c.id === id)?.name ?? "Unknown character";
const npcName = (id: string | null) => id ? npcs.value.find(n => n.id === id)?.name ?? "Unknown NPC" : "Unnamed village NPC";
async function addCompanion(){if(!companionName.value.trim())return;busy.value=true;try{await api.post(`/campaigns/${props.campaignId}/companions`,{ownerCharacterId:companionOwner.value||null,kind:companionKind.value,name:companionName.value.trim(),power:companionPower.value,maxStamina:companionStamina.value,slots:companionSlots.value,data:{}});companionName.value="";await load();}finally{busy.value=false;}}
onMounted(load);
</script>

<template>
  <section id="village" class="card village-panel">
    <header><div><small>HOME SETTLEMENT</small><h2>Village</h2></div><div v-if="village" class="village-cycle"><b>Day {{ village.day }}</b><span>Cycle {{ Math.floor((village.day - 1) / 10) + 1 }}</span></div></header>
    <p v-if="error" class="error-text">{{ error }} <button @click="load">Retry</button></p>
    <template v-else-if="village">
      <div class="village-economy"><span><small>Prosperity</small><b>{{ village.prosperity }}</b></span><span><small>Merchant sale rate</small><b>{{ village.salePercentage }}%</b></span><label v-if="isGm">Adjust prosperity<input type="number" min="-10" max="10" :value="village.prosperity" @change="updateVillage({ prosperity: Number(($event.target as HTMLInputElement).value) })" /></label><label v-if="isGm">Village day<input type="number" min="1" :value="village.day" @change="updateVillage({ day: Number(($event.target as HTMLInputElement).value) })" /></label></div>
      <h3>Institutions</h3>
      <div class="village-institutions"><article v-for="institution in village.institutions" :key="institution.name" :class="{ founded: institution.level > 0 }"><b>{{ institution.name }}</b><span>{{ institution.level ? `Level ${institution.level}` : "Not founded" }}</span><select v-if="isGm" :value="institution.level" :disabled="busy" @change="setInstitution(institution.name, Number(($event.target as HTMLSelectElement).value))"><option v-for="level in 5" :key="level - 1" :value="level - 1">{{ level - 1 === 0 ? "Not founded" : `Level ${level - 1}` }}</option></select></article></div>
      <div class="village-events"><div class="village-section-heading"><h3>Village Events</h3><button v-if="isGm" :disabled="busy" @click="rollEvent">⚄ Roll d10 + Prosperity</button></div><p v-if="!village.events.length" class="muted">No village event has been recorded.</p><article v-for="event in village.events.slice(0, 6)" :key="event.id"><b>{{ event.roll }} — {{ event.title }}</b><span>{{ event.description }}</span></article></div>
      <div class="village-connections"><h3>NPC Connections</h3><p v-if="!village.connections.length" class="muted">No character has a village connection yet.</p><article v-for="connection in village.connections" :key="connection.id"><b>{{ characterName(connection.characterId) }} · {{ connection.connectionType }}</b><span>{{ npcName(connection.npcId) }}<template v-if="connection.notes"> — {{ connection.notes }}</template></span></article><form v-if="isGm" @submit.prevent="addConnection"><select v-model="selectedCharacterId" required><option value="">Character…</option><option v-for="character in party" :key="character.id" :value="character.id">{{ character.name }}</option></select><select v-model="selectedNpcId"><option value="">Unnamed village NPC</option><option v-for="npc in npcs" :key="npc.id" :value="npc.id">{{ npc.name }}</option></select><input v-model="connectionType" required placeholder="Connection (mentor, family, rival…)" /><input v-model="connectionNotes" placeholder="Notes" /><button :disabled="busy">Add Connection</button></form></div>
      <div class="village-companions">
        <h3>Pets, Hirelings &amp; Vehicles</h3>
        <p v-if="!companions.length" class="muted">No companions or vehicles are attached to this campaign.</p>
        <article v-for="companion in companions" :key="companion.id"><b>{{ companion.name }}</b><span>{{ companion.kind }} · Power {{ companion.power }} · Stamina {{ companion.currentStamina }}/{{ companion.maxStamina }} · {{ companion.slots }} slots<template v-if="companion.dailyCostGc"> · {{ companion.dailyCostGc }} gc/day</template></span><small>{{ companion.ownerCharacterId ? characterName(companion.ownerCharacterId) : 'Party asset' }}</small></article>
        <form v-if="isGm" @submit.prevent="addCompanion"><select v-model="companionKind"><option value="pet">Pet</option><option value="hireling">Hireling</option><option value="vehicle">Vehicle</option></select><input v-model="companionName" required placeholder="Name"/><select v-model="companionOwner"><option value="">Party asset</option><option v-for="character in party" :key="character.id" :value="character.id">{{ character.name }}</option></select><input v-model.number="companionPower" type="number" min="0" max="10" placeholder="Power"/><input v-model.number="companionStamina" type="number" min="0" placeholder="Stamina"/><input v-model.number="companionSlots" type="number" min="0" placeholder="Slots"/><button :disabled="busy">Add</button></form>
      </div>
    </template>
    <p v-else class="muted">Opening the village ledger…</p>
  </section>
</template>
