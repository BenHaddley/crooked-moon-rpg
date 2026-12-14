<script setup lang="ts">
import { ref, onMounted } from "vue";
import type { CompendiumEntry } from "@crooked-moon/schema";
import { api } from "../api/client.js";

const props = defineProps<{ type: string; slug: string }>();

const entry = ref<CompendiumEntry | null>(null);
const loading = ref(true);

onMounted(async () => {
  entry.value = await api.get<CompendiumEntry>(`/compendium/${props.type}/${props.slug}`);
  loading.value = false;
});
</script>

<template>
  <p v-if="loading" class="muted">Loading…</p>
  <template v-else-if="entry">
    <RouterLink :to="{ name: 'compendium' }" class="muted">← Compendium</RouterLink>
    <h1>
      {{ entry.name }}
      <span class="badge" style="vertical-align: middle">{{ entry.type }}</span>
    </h1>
    <p class="muted" v-if="entry.sourcePage">Source p.{{ entry.sourcePage }}</p>

    <div class="card" v-if="(entry.data as any).description">
      <p style="white-space: pre-line">{{ (entry.data as any).description }}</p>
    </div>

    <div class="card" v-if="(entry.data as any).properties">
      <table>
        <tbody>
          <tr v-for="(value, key) in (entry.data as any).properties" :key="key">
            <th>{{ key }}</th>
            <td>{{ value }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="card" v-if="(entry.data as any).hitDie">
      <strong>Hit Die:</strong> d{{ (entry.data as any).hitDie }}
    </div>

    <div class="card" v-if="(entry.data as any).features?.length">
      <h3>Features</h3>
      <div v-for="f in (entry.data as any).features" :key="f.name" style="margin-bottom: 0.75rem">
        <strong>{{ f.name }}</strong> — {{ f.description }}
      </div>
    </div>

    <div class="card" v-if="(entry.data as any).progression?.length">
      <h3>Class Progression</h3>
      <table>
        <thead>
          <tr>
            <th>CL</th>
            <th>PB</th>
            <th>Features</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in (entry.data as any).progression" :key="row.level">
            <td>{{ row.level }}</td>
            <td>+{{ row.pb }}</td>
            <td>{{ row.features }}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="card" v-for="path in (entry.data as any).paths ?? []" :key="path.name">
      <h3>{{ path.name }}</h3>
      <p class="muted">{{ path.description }}</p>
      <div v-for="f in path.features" :key="f.name" style="margin-top: 0.5rem">
        <strong>CL {{ f.level }} — {{ f.name }}</strong>
        <p style="margin: 0.2rem 0 0">{{ f.description }}</p>
      </div>
    </div>

    <div v-if="entry.grants.length || entry.choices.length" class="card">
      <h3>Grants &amp; Choices</h3>
      <ul>
        <li v-for="(g, i) in entry.grants" :key="'g' + i">
          <span class="badge">grant</span> {{ g.kind }} — {{ JSON.stringify(g.params) }}
        </li>
        <li v-for="(c, i) in entry.choices" :key="'c' + i">
          <span class="badge">choice</span> {{ c.kind }} (choose {{ c.count }} of {{ Array.isArray(c.options) ? c.options.join(", ") : c.options }})
        </li>
      </ul>
    </div>
  </template>
</template>
