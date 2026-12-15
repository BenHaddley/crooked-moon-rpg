<script setup lang="ts">
import { computed } from "vue";
import { entryRoute, lookup, titleize } from "./compendium.js";

// Link to another compendium entry by type + slug (or full "<type>.<slug>" id).
// Falls back to plain text when the entry isn't in the compendium.
const props = defineProps<{ type: string; slug: string; label?: string }>();
const target = computed(() => lookup(props.type, props.slug));
const text = computed(() => props.label ?? target.value?.name ?? titleize(props.slug.replace(/^[a-z]+\./, "")));
</script>

<template>
  <RouterLink v-if="target" :to="entryRoute(target)" class="cx-link">{{ text }}</RouterLink>
  <span v-else>{{ text }}</span>
</template>
