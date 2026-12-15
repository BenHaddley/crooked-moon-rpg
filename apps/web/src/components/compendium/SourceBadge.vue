<script setup lang="ts">
import { SOURCE_LABELS, type Source } from "./compendium.js";

defineProps<{ source: Source; page?: number | null }>();
</script>

<template>
  <span class="source-badge" :class="source" :title="page ? `Source page ${page}` : undefined">
    {{ SOURCE_LABELS[source] }}<template v-if="page"> · p.{{ page }}</template>
  </span>
</template>

<style scoped>
.source-badge {
  display: inline-block;
  padding: 0.08rem 0.45rem;
  border: 1px solid #3b4650;
  border-radius: 3px;
  color: #9aa4ab;
  font-size: 0.62rem;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  white-space: nowrap;
  vertical-align: middle;
}
.source-badge.crooked-moon { border-color: #6e3d58; color: #d99ac0; background: #3a1b2c55; }
</style>
