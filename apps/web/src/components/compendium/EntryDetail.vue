<script setup lang="ts">
import { computed } from "vue";
import type { CompendiumEntry } from "@crooked-moon/schema";
import { itemIconUrl } from "@crooked-moon/schema";
import { publicAssetUrl } from "../../api/urls.js";
import RichText from "./RichText.js";
import EntryLink from "./EntryLink.vue";
import FeatureList from "./FeatureList.vue";
import SourceBadge from "./SourceBadge.vue";
import MonsterStatBlock from "./MonsterStatBlock.vue";
import ClassDetail from "./ClassDetail.vue";
import {
  abilityLabel, attunementLabel, backgroundData, conditionData, featData, formatCost, formatWeight, itemData,
  rarityLabel, ruleData, sourceOf, speciesData, spellClasses, spellData, spellLevelLabel, subclassData, summaryOf,
  titleize, typeInfo,
} from "./compendium.js";

// Full, type-aware rendering of one compendium entry. Used by the
// compendium browser's detail pane and by CompendiumEntryView.
const props = defineProps<{ entry: CompendiumEntry }>();
const e = computed(() => props.entry);
const type = computed(() => typeInfo(e.value.type));
const source = computed(() => sourceOf(e.value));
const summary = computed(() => summaryOf(e.value));

const spell = computed(() => (e.value.type === "spell" ? spellData(e.value) : null));
const item = computed(() => (e.value.type === "item" ? itemData(e.value) : null));
const feat = computed(() => (e.value.type === "feat" ? featData(e.value) : null));
const species = computed(() => (e.value.type === "species" ? speciesData(e.value) : null));
const background = computed(() => (e.value.type === "background" ? backgroundData(e.value) : null));
const subclass = computed(() => (e.value.type === "subclass" ? subclassData(e.value) : null));
const condition = computed(() => (e.value.type === "condition" ? conditionData(e.value) : null));
const rule = computed(() => (e.value.type === "rule" ? ruleData(e.value) : null));

const kicker = computed(() => {
  const d = e.value.data as Record<string, unknown>;
  if (spell.value) {
    const s = spell.value;
    const school = titleize(s.school ?? "");
    return s.level === 0 ? `${school} cantrip` : `${spellLevelLabel(s.level)} ${school}`;
  }
  if (item.value) return [titleize(item.value.category ?? "item"), item.value.rarity ? rarityLabel(item.value.rarity) : null].filter(Boolean).join(" · ");
  if (feat.value) return `${titleize(feat.value.category ?? "")} feat`;
  if (subclass.value) return `${titleize(subclass.value.class)} subclass`;
  if (rule.value) return `Rule · ${titleize(rule.value.category ?? "")}`;
  if (e.value.type === "monster") return `CR ${d.challengeRating ?? "?"}`;
  return type.value?.singular ?? e.value.type;
});

const itemIcon = computed(() => (e.value.type === "item" ? publicAssetUrl(itemIconUrl(e.value)) : null));

const components = computed(() => {
  const c = spell.value?.components;
  if (!c) return "—";
  const parts = [c.verbal && "V", c.somatic && "S", c.material && "M"].filter(Boolean).join(", ");
  return c.material ? `${parts} (${c.material})` : parts || "None";
});
const spellClassList = computed(() => (e.value.type === "spell" ? spellClasses(e.value) : []));
const subclassSpellLevels = computed(() =>
  Object.entries(subclass.value?.spells ?? {}).sort((a, b) => Number(a[0]) - Number(b[0])),
);

const speciesSpeed = computed(() => {
  const s = species.value;
  if (!s) return "";
  const other = Object.entries(s.otherSpeeds ?? {}).map(([k, v]) => `${k} ${v} ft.`);
  return [`${s.speed} ft.`, ...other].join(", ");
});

const optionLabel = (kind: string, option: string) => (kind === "feat" ? option : titleize(option));
const grantText = (params: Record<string, unknown>) =>
  Object.values(params).filter((v) => typeof v === "string" || typeof v === "number").map((v) => titleize(String(v))).join(", ");
const choiceNote = (params: Record<string, unknown>) => {
  const notes: string[] = [];
  if (params.deferred) notes.push("chosen during play");
  if (typeof params.note === "string") notes.push(params.note);
  if (typeof params.trait === "string") notes.push(`from ${params.trait}`);
  if (Array.isArray(params.recommended)) notes.push(`suggested: ${params.recommended.map((v) => titleize(String(v))).join(", ")}`);
  return notes.join("; ");
};
const showFeatDescription = computed(() => {
  const f = feat.value;
  return !!f?.description && f.description !== summary.value && !(f.benefits ?? []).some((b) => b.text === f.description);
});
</script>

<template>
  <article class="cx-entry">
    <header class="cx-head">
      <img v-if="itemIcon" class="cx-icon" :src="itemIcon" :alt="''" />
      <span v-else class="cx-glyph" aria-hidden="true">{{ type?.icon }}</span>
      <div class="cx-title">
        <small class="cx-kicker">{{ kicker }}</small>
        <h2>{{ e.name }}</h2>
        <SourceBadge :source="source" :page="e.sourcePage" />
      </div>
    </header>
    <p v-if="summary && e.type !== 'condition'" class="cx-summary">{{ summary }}</p>

    <!-- Monster -->
    <MonsterStatBlock v-if="e.type === 'monster'" :entry="e" />

    <!-- Class -->
    <ClassDetail v-else-if="e.type === 'class'" :entry="e" />

    <!-- Spell -->
    <template v-else-if="spell">
      <dl class="facts">
        <div><dt>Casting Time</dt><dd>{{ spell.castingTime }}<span v-if="spell.ritual" class="tag">Ritual</span></dd></div>
        <div><dt>Range</dt><dd>{{ spell.range }}</dd></div>
        <div><dt>Components</dt><dd>{{ components }}</dd></div>
        <div><dt>Duration</dt><dd>{{ spell.duration }}<span v-if="spell.concentration" class="tag">Concentration</span></dd></div>
        <div v-if="spell.attackRoll"><dt>Attack</dt><dd>{{ titleize(spell.attackRoll) }} spell attack</dd></div>
        <div v-if="spell.savingThrow"><dt>Save</dt><dd>{{ abilityLabel(spell.savingThrow) }}</dd></div>
        <div v-if="spell.damage"><dt>Damage</dt><dd>{{ spell.damage.dice }} {{ (spell.damage.types ?? []).map(titleize).join(" or ") }}</dd></div>
        <div class="span">
          <dt>Classes</dt>
          <dd>
            <template v-for="(c, i) in spellClassList" :key="c.cls"><template v-if="i">, </template><EntryLink type="class" :slug="c.cls" /><span v-if="c.added" class="added" title="Added by the Crooked Moon spell lists">✶</span></template>
            <template v-if="!spellClassList.length">—</template>
          </dd>
        </div>
      </dl>
      <p v-if="spellClassList.some((c) => c.added)" class="muted footnote">✶ added to that class's list by the <EntryLink type="rule" slug="crooked-moon-spell-lists" label="Crooked Moon spell lists" />.</p>
      <RichText class="block" :text="spell.description" :self-id="e.id" />
      <section v-if="spell.higherLevels" class="block">
        <h3>{{ spell.level === 0 ? "Cantrip Upgrade" : "Using a Higher-Level Spell Slot" }}</h3>
        <RichText :text="spell.higherLevels" :self-id="e.id" />
      </section>
    </template>

    <!-- Subclass -->
    <template v-else-if="subclass">
      <dl class="facts">
        <div><dt>Class</dt><dd><EntryLink type="class" :slug="subclass.class" /></dd></div>
      </dl>
      <section v-if="subclassSpellLevels.length" class="block">
        <h3>Subclass Spells</h3>
        <table class="compact">
          <thead><tr><th>Class Level</th><th>Spells</th></tr></thead>
          <tbody>
            <tr v-for="[lvl, slugs] in subclassSpellLevels" :key="lvl">
              <td>{{ lvl }}</td>
              <td>
                <template v-for="(s, i) in slugs" :key="s"><template v-if="i">, </template><EntryLink type="spell" :slug="s" /></template>
              </td>
            </tr>
          </tbody>
        </table>
      </section>
      <section class="block">
        <h3>Features</h3>
        <FeatureList :features="subclass.features ?? []" by-level :self-id="e.id" />
      </section>
    </template>

    <!-- Species -->
    <template v-else-if="species">
      <dl class="facts">
        <div><dt>Creature Type</dt><dd>{{ species.creatureType }}</dd></div>
        <div><dt>Size</dt><dd>{{ (species.size ?? []).join(" or ") }}</dd></div>
        <div><dt>Speed</dt><dd>{{ speciesSpeed }}</dd></div>
        <div v-if="species.darkvision"><dt>Darkvision</dt><dd>{{ species.darkvision }} ft.</dd></div>
        <div v-if="species.spellcastingAbility?.length">
          <dt>Spellcasting Ability</dt><dd>{{ species.spellcastingAbility.map(abilityLabel).join(", ") }} (your choice)</dd>
        </div>
      </dl>
      <section class="block">
        <h3>Traits</h3>
        <FeatureList :features="species.traits ?? []" :self-id="e.id" />
      </section>
      <section v-if="species.spells?.length" class="block">
        <h3>Species Spells</h3>
        <table class="compact">
          <thead><tr><th>Character Level</th><th>Spell</th></tr></thead>
          <tbody>
            <tr v-for="s in species.spells" :key="s.spell"><td>{{ s.level }}</td><td><EntryLink type="spell" :slug="s.spell" /></td></tr>
          </tbody>
        </table>
      </section>
    </template>

    <!-- Background -->
    <template v-else-if="background">
      <dl class="facts">
        <div><dt>Ability Scores</dt><dd>{{ background.abilityScores?.length ? background.abilityScores.map(abilityLabel).join(", ") : "None listed" }}</dd></div>
        <div>
          <dt>Origin Feat</dt>
          <dd><EntryLink v-if="background.feat" type="feat" :slug="background.feat" :label="background.featDetail" /><template v-else>None</template></dd>
        </div>
        <div><dt>Skills</dt><dd>{{ background.skillProficiencies?.length ? background.skillProficiencies.map(titleize).join(", ") : "See choices" }}</dd></div>
        <div><dt>Tool</dt><dd>{{ background.toolProficiency ?? "None" }}</dd></div>
        <div class="span"><dt>Equipment</dt><dd>{{ background.equipment }}</dd></div>
      </dl>
      <section v-if="background.features?.length" class="block">
        <h3>Features</h3>
        <FeatureList :features="background.features" :self-id="e.id" />
      </section>
    </template>

    <!-- Feat -->
    <template v-else-if="feat">
      <dl class="facts">
        <div><dt>Category</dt><dd>{{ titleize(feat.category ?? "") }}</dd></div>
        <div><dt>Prerequisite</dt><dd>{{ feat.prerequisite ?? "None" }}</dd></div>
        <div><dt>Repeatable</dt><dd>{{ feat.repeatable ? "Yes" : "No" }}</dd></div>
      </dl>
      <RichText v-if="showFeatDescription" class="block" :text="feat.description" :self-id="e.id" />
      <section v-if="feat.benefits?.length" class="block">
        <h3>{{ feat.category === "dark-bargain" ? "Bargain" : "Benefits" }}</h3>
        <FeatureList :features="feat.benefits" :self-id="e.id" />
      </section>
    </template>

    <!-- Item -->
    <template v-else-if="item">
      <dl class="facts">
        <div><dt>Category</dt><dd>{{ titleize(item.category ?? "") }}</dd></div>
        <div v-if="item.rarity"><dt>Rarity</dt><dd>{{ rarityLabel(item.rarity) }}</dd></div>
        <div v-if="attunementLabel(item.attunement)" class="span"><dt>Attunement</dt><dd>{{ attunementLabel(item.attunement) }}</dd></div>
        <div><dt>Cost</dt><dd>{{ formatCost(item.costGp) }}</dd></div>
        <div><dt>Weight</dt><dd>{{ formatWeight(item.weightLb) }}</dd></div>
        <div v-if="item.charges" class="span">
          <dt>Charges</dt><dd>{{ item.charges.max }}<template v-if="item.charges.recharge"> (regains {{ item.charges.recharge }})</template></dd>
        </div>
      </dl>
      <section v-if="item.weapon" class="block">
        <h3>Weapon</h3>
        <dl class="facts">
          <div><dt>Type</dt><dd>{{ titleize(item.weapon.category) }} {{ item.weapon.type }}</dd></div>
          <div>
            <dt>Damage</dt>
            <dd>{{ item.weapon.damage }} {{ titleize(item.weapon.damageType ?? "") }}<template v-if="item.weapon.versatile"> ({{ item.weapon.versatile }} two-handed)</template></dd>
          </div>
          <div v-if="item.weapon.range"><dt>Range</dt><dd>{{ item.weapon.range }}</dd></div>
          <div><dt>Properties</dt><dd>{{ item.weapon.properties?.length ? item.weapon.properties.map(titleize).join(", ") : "—" }}</dd></div>
          <div v-if="item.weapon.mastery"><dt>Mastery</dt><dd>{{ titleize(item.weapon.mastery) }}</dd></div>
        </dl>
      </section>
      <section v-if="item.armor" class="block">
        <h3>{{ item.armor.category === "shield" ? "Shield" : "Armor" }}</h3>
        <dl class="facts">
          <div><dt>Category</dt><dd>{{ titleize(item.armor.category) }}</dd></div>
          <div>
            <dt>Armor Class</dt>
            <dd>
              <template v-if="item.armor.category === 'shield'">+{{ item.armor.baseAc }}</template>
              <template v-else>{{ item.armor.baseAc }}<template v-if="item.armor.dexCap !== 0"> + Dex modifier<template v-if="item.armor.dexCap"> (max {{ item.armor.dexCap }})</template></template></template>
            </dd>
          </div>
          <div v-if="item.armor.strength"><dt>Strength</dt><dd>{{ item.armor.strength }}</dd></div>
          <div><dt>Stealth</dt><dd>{{ item.armor.stealthDisadvantage ? "Disadvantage" : "—" }}</dd></div>
        </dl>
      </section>
      <RichText v-if="item.description && item.description !== summary" class="block" :text="item.description" :self-id="e.id" />
    </template>

    <!-- Condition -->
    <template v-else-if="condition">
      <p v-if="summary" class="cx-summary">{{ summary }}</p>
      <ul class="effects">
        <li v-for="(fx, i) in condition.effects ?? []" :key="i"><RichText :text="fx" tag="span" :self-id="e.id" /></li>
      </ul>
    </template>

    <!-- Rule -->
    <template v-else-if="rule">
      <RichText class="block" :text="rule.text" :self-id="e.id" />
      <section v-if="rule.lists" class="block">
        <h3>Spell List Additions</h3>
        <div class="lists">
          <div v-for="(slugs, cls) in rule.lists" :key="cls" class="list-col">
            <h4><EntryLink type="class" :slug="String(cls)" /></h4>
            <ul>
              <li v-for="s in slugs" :key="s"><EntryLink type="spell" :slug="s" /></li>
            </ul>
          </div>
        </div>
      </section>
    </template>

    <section v-if="(e.grants.length || e.choices.length) && e.type !== 'class'" class="block">
      <h3>Proficiencies &amp; Choices</h3>
      <ul class="grants">
        <li v-for="(g, i) in e.grants" :key="'g' + i">
          <strong>{{ titleize(g.kind) }}:</strong> {{ grantText(g.params ?? {}) }}
        </li>
        <li v-for="(c, i) in e.choices" :key="'c' + i">
          <strong>{{ titleize(c.kind) }}:</strong>
          choose {{ c.count }}
          <template v-if="c.options === 'any'">(any)</template>
          <template v-else>
            from
            <template v-for="(o, j) in c.options" :key="o"><template v-if="j">, </template><EntryLink v-if="c.kind === 'feat'" type="feat" :slug="o" /><template v-else>{{ optionLabel(c.kind, o) }}</template></template>
          </template>
          <span v-if="choiceNote(c.params ?? {})" class="muted"> — {{ choiceNote(c.params ?? {}) }}</span>
        </li>
      </ul>
    </section>
  </article>
</template>

<style>
/* Shared (unscoped but namespaced) styles for the compendium detail
   components: RichText renders outside any scope id. */
.cx-entry { color: #d9d2c6; line-height: 1.55; font-size: 0.93rem; }
.cx-entry .cx-head { display: flex; align-items: center; gap: 0.9rem; }
.cx-entry .cx-glyph, .cx-entry .cx-icon {
  flex: none; display: flex; align-items: center; justify-content: center;
  width: 58px; height: 58px; border: 1px solid #8f6a31; border-radius: 50%;
  background: radial-gradient(circle, #26353d, #0a1116); color: #daa849; font-size: 1.6rem;
}
.cx-entry .cx-icon { object-fit: contain; padding: 8px; image-rendering: pixelated; }
.cx-entry .cx-title { min-width: 0; }
.cx-entry .cx-kicker { display: block; color: #ba8736; font-size: 0.7rem; letter-spacing: 0.08em; text-transform: uppercase; }
.cx-entry h2 { margin: 0.1rem 0 0.3rem; color: #ece3d6; font-size: 1.65rem; font-weight: 500; line-height: 1.15; overflow-wrap: anywhere; }
.cx-entry .cx-summary { margin: 0.9rem 0; color: #a9b0b5; font-style: italic; }
.cx-entry h3 {
  margin: 1.2rem 0 0.5rem; padding-bottom: 0.2rem; border-bottom: 1px solid #3a3226;
  color: #d2a04b; font-size: 0.82rem; text-transform: uppercase; letter-spacing: 0.08em;
}
.cx-entry .block { margin-top: 0.9rem; }
.cx-entry .facts {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 0.45rem 1rem; margin: 0.8rem 0 0;
  padding: 0.75rem 0.9rem; border: 1px solid #2c363e; border-radius: 5px; background: #0a1116;
}
.cx-entry .facts .span { grid-column: 1 / -1; }
.cx-entry .facts dt { color: #89939a; font-size: 0.66rem; text-transform: uppercase; letter-spacing: 0.07em; }
.cx-entry .facts dd { margin: 0.05rem 0 0; color: #e2dbd0; }
.cx-entry .tag {
  display: inline-block; margin-left: 0.4rem; padding: 0 0.35rem; border: 1px solid #6a5330; border-radius: 3px;
  color: #d9a64b; font-size: 0.65rem; text-transform: uppercase; letter-spacing: 0.05em; vertical-align: middle;
}
.cx-entry .added { color: #d99ac0; margin-left: 0.1rem; }
.cx-entry .footnote { font-size: 0.75rem; margin: 0.35rem 0 0; }
.cx-entry .cx-link { color: #e0ad50; text-decoration: none; border-bottom: 1px dotted #e0ad5088; }
.cx-entry .cx-link:hover { color: #f2c46c; border-bottom-style: solid; }
.cx-entry .rich-text p { margin: 0 0 0.6rem; }
.cx-entry .rich-text p:last-child { margin-bottom: 0; }
.cx-entry .rich-text strong { color: #eee5d7; }
.cx-entry .rich-text ul, .cx-entry .rich-text ol { margin: 0.3rem 0 0.7rem; padding-left: 1.3rem; }
.cx-entry .rich-text li { margin: 0.2rem 0; }
.cx-entry .rich-text .rt-heading { margin: 1rem 0 0.4rem; color: #e3b65f; font-size: 1rem; }
.cx-entry .rt-quote { margin: 0.6rem 0; padding: 0.6rem 0.9rem; border-left: 3px solid #6a5330; background: #ffffff06; }
.cx-entry .rt-table-wrap, .cx-entry .table-scroll { overflow-x: auto; margin: 0.4rem 0 0.8rem; -webkit-overflow-scrolling: touch; }
.cx-entry .rt-table, .cx-entry table.compact { width: auto; min-width: 60%; border: 1px solid #2c363e; }
.cx-entry .rt-table caption { caption-side: top; text-align: left; padding: 0 0 0.3rem; color: #d2a04b; font-size: 0.78rem; font-weight: 600; }
.cx-entry .rt-table th, .cx-entry .rt-table td, .cx-entry table.compact th, .cx-entry table.compact td { padding: 0.3rem 0.55rem; font-size: 0.82rem; vertical-align: top; }
.cx-entry .rt-table tbody tr:nth-child(even), .cx-entry table.compact tbody tr:nth-child(even) { background: #ffffff05; }
.cx-entry .effects { margin: 0.6rem 0 0; padding-left: 1.2rem; }
.cx-entry .effects li { margin: 0.35rem 0; }
.cx-entry .grants { margin: 0; padding-left: 1.2rem; }
.cx-entry .grants li { margin: 0.25rem 0; }
.cx-entry .link-cards { list-style: none; margin: 0; padding: 0; display: grid; gap: 0.5rem; }
.cx-entry .link-cards li { padding: 0.55rem 0.7rem; border: 1px solid #2c363e; border-radius: 5px; background: #0a1116; }
.cx-entry .link-cards p { margin: 0.25rem 0 0; font-size: 0.82rem; }
.cx-entry .link-cards .source-badge { margin-left: 0.4rem; }
.cx-entry .lists { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 0.4rem 1rem; }
.cx-entry .lists h4 { margin: 0.4rem 0 0.2rem; font-size: 0.9rem; }
.cx-entry .lists ul { margin: 0; padding-left: 1.1rem; font-size: 0.85rem; }
@media (max-width: 560px) {
  .cx-entry h2 { font-size: 1.35rem; }
  .cx-entry .facts { grid-template-columns: 1fr 1fr; }
}
</style>
