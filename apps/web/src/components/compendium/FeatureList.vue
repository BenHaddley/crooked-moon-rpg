<script setup lang="ts">
import { computed } from "vue";
import RichText from "./RichText.js";
import type { Feature } from "./compendium.js";

// Named feature blocks ({ name, level?, levels?, text }), optionally grouped
// under "Level N" headings.
const props = defineProps<{ features: Feature[]; byLevel?: boolean; selfId?: string; levelLabel?: string }>();

const firstLevel = (f: Feature) => f.level ?? f.levels?.[0] ?? 0;
const groups = computed(() => {
  if (!props.byLevel) return [{ level: null as number | null, features: props.features }];
  const map = new Map<number, Feature[]>();
  for (const f of [...props.features].sort((a, b) => firstLevel(a) - firstLevel(b))) {
    const lvl = firstLevel(f);
    map.set(lvl, [...(map.get(lvl) ?? []), f]);
  }
  return [...map.entries()].map(([level, features]) => ({ level: level as number | null, features }));
});
const extraLevels = (f: Feature) => (f.levels && f.levels.length > 1 ? f.levels.join(", ") : null);
</script>

<template>
  <div class="feature-list">
    <section v-for="group in groups" :key="group.level ?? 'all'" class="feature-group">
      <h4 v-if="group.level !== null && group.level > 0" class="feature-level">{{ levelLabel ?? "Level" }} {{ group.level }}</h4>
      <article v-for="(f, i) in group.features" :key="f.name + i" class="feature">
        <h5>
          {{ f.name }}
          <small v-if="extraLevels(f)">(levels {{ extraLevels(f) }})</small>
        </h5>
        <RichText :text="f.text" :self-id="selfId" />
      </article>
    </section>
  </div>
</template>

<style scoped>
.feature-group + .feature-group { margin-top: 0.6rem; }
.feature-level {
  margin: 0.9rem 0 0.35rem;
  padding-bottom: 0.2rem;
  border-bottom: 1px solid #3a3226;
  color: var(--accent);
  font-size: 0.78rem;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
.feature { margin: 0.55rem 0 0.8rem; }
.feature h5 { margin: 0 0 0.2rem; color: #ece3d6; font-size: 0.98rem; }
.feature h5 small { color: var(--text-muted); font-weight: 400; font-size: 0.75rem; }
</style>
