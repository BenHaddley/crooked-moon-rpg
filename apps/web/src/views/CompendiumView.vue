<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import { PageFlip } from "page-flip";
import type { CompendiumEntry, CompendiumType } from "@crooked-moon/schema";
import { itemIconUrl } from "@crooked-moon/schema";
import { api, ApiError } from "../api/client.js";
import { publicAssetUrl } from "../api/urls.js";

const props = defineProps<{ initialType?: string; initialSlug?: string }>();
const router = useRouter();
// Playtest 2-aware taxonomy - replaces the old ruleset's Species/Classes/
// Backgrounds/Traits/Feats/Spells/Monsters tabs (see docs/playtest2-
// migration.md), none of which are confirmed Playtest 2 concepts and most
// of which are BLOCKED_ON_CHARACTERS_BOOKLET/BLOCKED_ON_REF_BOOK. Grouped
// for the sidebar; "item" (Equipment) stays here as a real future category
// even though it's empty right now - it's disabled automatically below via
// the existing counts.get(type.id) check, same as any other 0-entry type.
const TYPES: { id: CompendiumType; label: string; icon: string; group: string }[] = [
  { id: "rule", label: "Rules", icon: "❧", group: "Rules" },
  { id: "expertise", label: "Expertises", icon: "✦", group: "Rules" },
  { id: "condition", label: "Conditions", icon: "☩", group: "Rules" },
  { id: "maneuver", label: "Maneuvers", icon: "⚔", group: "Rules" },
  { id: "reaction", label: "Reactions", icon: "⚡", group: "Rules" },
  { id: "species", label: "Species", icon: "♜", group: "Characters" },
  { id: "class", label: "Classes", icon: "⚔", group: "Characters" },
  { id: "background", label: "Backgrounds", icon: "⌂", group: "Characters" },
  { id: "trait", label: "Traits", icon: "✥", group: "Characters" },
  { id: "feat", label: "Feats", icon: "✧", group: "Characters" },
  { id: "spell", label: "Spells", icon: "☀", group: "Characters" },
  { id: "item", label: "Equipment", icon: "◇", group: "Equipment" },
  { id: "monster", label: "Creatures", icon: "☠", group: "Ref Book" },
  { id: "encounter", label: "Encounters", icon: "⚄", group: "Ref Book" },
];
const entries=ref<CompendiumEntry[]>([]), loading=ref(true), loadError=ref<string|null>(null), activeType=ref<CompendiumType|"all">("all"), search=ref(""), selectedId=ref<string|null>(null);
const bookEl=ref<HTMLElement|null>(null), currentPage=ref(0), bookmarks=ref<string[]>([]);
// page-flip (the drag-to-turn-pages library below) preventDefault()s
// pointerdown on everything inside the book to arm its own drag gesture -
// that also suppresses the browser's native "focus this input on
// mousedown" behavior, even though clickEventForward still lets the
// eventual click reach it. An explicit focus() on click reclaims it.
const searchInputEl=ref<HTMLInputElement|null>(null);
let book: PageFlip|null=null;

const counts=computed(()=>{const map=new Map<string,number>();for(const e of entries.value)map.set(e.type,(map.get(e.type)??0)+1);return map;});
const filtered=computed(()=>entries.value.filter(e=>(activeType.value==="all"||e.type===activeType.value)&&e.name.toLowerCase().includes(search.value.trim().toLowerCase())).sort((a,b)=>a.name.localeCompare(b.name)));
const selected=computed(()=>entries.value.find(e=>e.id===selectedId.value)??filtered.value[0]??null);
const selectedType=computed(()=>TYPES.find(t=>t.id===selected.value?.type));
const entryArt=(entry:CompendiumEntry|null|undefined)=>entry?.type==="item"?publicAssetUrl(itemIconUrl(entry)):null;
const description=(entry:CompendiumEntry|null)=>{if(!entry)return "";const d=entry.data as Record<string,unknown>;const value=d.description??d.summary??d.effect??d.strategy;return typeof value==="string"?value:"Open this entry to read its complete Crooked Moon rules.";};
const titleize=(value:string)=>value.replace(/([a-z])([A-Z])/g,"$1 $2").replace(/[_-]/g," ").replace(/\b\w/g,c=>c.toUpperCase());
const concise=(value:unknown)=>typeof value==="string"||typeof value==="number"?String(value):Array.isArray(value)?`${value.length} entries`:"Recorded in the full entry";

interface ArticleSection { title:string; body?:string; rows?:{label:string;value:string}[] }
function sectionsFor(entry: CompendiumEntry): ArticleSection[] {
  const data=entry.data as Record<string,unknown>;const sections:ArticleSection[]=[];
  if(description(entry))sections.push({title:"Description",body:description(entry)});
  for(const [key,value] of Object.entries(data)){
    if(["description","summary","effect","icon"].includes(key)||value==null)continue;
    if(key==="properties"&&typeof value==="object"&&!Array.isArray(value)){sections.push({title:"Properties",rows:Object.entries(value as Record<string,unknown>).map(([label,v])=>({label:titleize(label),value:concise(v)}))});continue;}
    if(Array.isArray(value)){
      const primitiveItems:string[]=[];
      for(const item of value){
        if(typeof item==="object"&&item){const record=item as Record<string,unknown>;sections.push({title:String(record.name??record.title??titleize(key)),body:String(record.description??record.effect??""),rows:Object.entries(record).filter(([k,v])=>!["name","title","description","effect"].includes(k)&&(typeof v==="string"||typeof v==="number")).map(([label,v])=>({label:titleize(label),value:String(v)}))});}
        else primitiveItems.push(String(item));
      }
      // A field like attackCharacteristics: ["agility","strength"] is one
      // fact, not two - combine primitive array entries into a single
      // section instead of one per value (which could even land on
      // different flipbook pages, making each look like the only value).
      if(primitiveItems.length)sections.push({title:titleize(key),body:primitiveItems.join(", ")});
      continue;
    }
    if(typeof value==="string"||typeof value==="number")sections.push({title:titleize(key),body:String(value)});
  }
  if(entry.grants.length)sections.push({title:"Grants",rows:entry.grants.map(g=>({label:titleize(g.kind),value:Object.values(g.params).join(", ")}))});
  if(entry.choices.length)sections.push({title:"Choices",rows:entry.choices.map(c=>({label:titleize(c.kind),value:`Choose ${c.count}: ${Array.isArray(c.options)?c.options.join(", "):c.options}`}))});
  return sections;
}
function paginate(sections: ArticleSection[]) { const pages:ArticleSection[][]=[];let page:ArticleSection[]=[];let weight=0;for(const section of sections){const next=(section.body?.length??0)+(section.rows?.length??0)*120+210;if(page.length&&weight+next>1500){pages.push(page);page=[];weight=0;}page.push(section);weight+=next;}if(page.length)pages.push(page);return pages.length?pages:[[]]; }
interface ContinuousPage { entry: CompendiumEntry; sections: ArticleSection[]; part: number; chapterStart: boolean }
const orderedEntries=computed(()=>[...entries.value].sort((a,b)=>TYPES.findIndex(t=>t.id===a.type)-TYPES.findIndex(t=>t.id===b.type)||a.name.localeCompare(b.name)));
const continuousPages=computed<ContinuousPage[]>(()=>{const pages:ContinuousPage[]=[];let previousType="";for(const entry of orderedEntries.value){const chapterStart=entry.type!==previousType;paginate(sectionsFor(entry)).forEach((sections,part)=>pages.push({entry,sections,part,chapterStart:chapterStart&&part===0}));previousType=entry.type;}return pages;});
const pageCount=computed(()=>2+continuousPages.value.length);
const isBookmarked=computed(()=>selected.value?bookmarks.value.includes(selected.value.id):false);
const visibleType=computed<CompendiumType|"all">(()=>continuousPages.value[currentPage.value-2]?.entry.type??activeType.value);
function pageForEntry(entryId:string){const index=continuousPages.value.findIndex(page=>page.entry.id===entryId);return index<0?0:index+2;}

function pageElements(){return bookEl.value?.querySelectorAll<HTMLElement>(":scope > .book-page, :scope .stf__block > .book-page")??[];}
function initBook(startPage=0){if(!bookEl.value)return;book=new PageFlip(bookEl.value,{width:560,height:720,size:"stretch",minWidth:300,maxWidth:650,minHeight:430,maxHeight:760,showCover:false,usePortrait:true,flippingTime:650,maxShadowOpacity:.42,mobileScrollSupport:true,clickEventForward:true});book.on("flip",event=>{currentPage.value=Number(event.data);});book.loadFromHTML(pageElements());if(startPage){const target=Math.min(startPage,pageCount.value-1);book.turnToPage(target);currentPage.value=target;}}
async function refreshBook(page=0){await nextTick();book?.updateFromHtml(pageElements());book?.turnToPage(Math.min(page,pageCount.value-1));}
async function selectEntry(entry:CompendiumEntry,openFull=false){selectedId.value=entry.id;await router.replace({name:"compendium-entry",params:{type:entry.type,slug:entry.slug}});if(openFull)book?.flip(pageForEntry(entry.id),"top");}
function chooseType(type:CompendiumType|"all"){activeType.value=type;if(type==="all"){void router.replace({name:"compendium"});book?.flip(0,"top");return;}const first=orderedEntries.value.find(entry=>entry.type===type);if(first){selectedId.value=first.id;void router.replace({name:"compendium-entry",params:{type:first.type,slug:first.slug}});book?.flip(pageForEntry(first.id),"top");}}
function next(){book?.flipNext("bottom");}function previous(){book?.flipPrev("bottom");}
function toggleBookmark(){if(!selected.value)return;bookmarks.value=isBookmarked.value?bookmarks.value.filter(id=>id!==selected.value!.id):[...bookmarks.value,selected.value.id];localStorage.setItem("crooked-moon-compendium-bookmarks",JSON.stringify(bookmarks.value));}
function onKey(event:KeyboardEvent){if(event.target instanceof HTMLInputElement)return;if(event.key==="ArrowRight")next();if(event.key==="ArrowLeft")previous();}

async function load(){
  loading.value=true;loadError.value=null;
  try{
    entries.value=await api.get<CompendiumEntry[]>("/compendium");
    const initial=entries.value.find(e=>e.type===props.initialType&&e.slug===props.initialSlug);
    selectedId.value=initial?.id??entries.value[0]?.id??null;
    activeType.value=(initial?.type??"all");
    try{bookmarks.value=JSON.parse(localStorage.getItem("crooked-moon-compendium-bookmarks")??"[]");}catch{bookmarks.value=[];}
    loading.value=false;
    await nextTick();
    initBook(initial?pageForEntry(initial.id):0);
  }catch(err){
    loadError.value=err instanceof ApiError?err.message:"Couldn't reach the server.";
    loading.value=false;
  }
}
onMounted(async()=>{await load();window.addEventListener("keydown",onKey);});
onBeforeUnmount(()=>{window.removeEventListener("keydown",onKey);book?.destroy();});
watch(filtered,value=>{if(value.length&&!value.some(e=>e.id===selectedId.value))selectedId.value=value[0].id;});
</script>

<template>
  <section class="grimoire-stage">
    <p v-if="loading" class="book-loading">Unfastening the compendium…</p>
    <div v-else-if="loadError" class="book-loading">
      <p>The compendium couldn't be loaded.</p>
      <p style="font-size: 0.85rem">{{ loadError }}</p>
      <button @click="load">Retry</button>
    </div>
    <div v-else-if="!entries.length" class="book-loading">
      <p>The compendium has no entries yet.</p>
      <p style="font-size: 0.85rem">Playtest 2 content is still being imported - see docs/playtest2-migration.md.</p>
    </div>
    <template v-else>
      <div class="bookmark-ribbons" aria-label="Saved entries"><button v-for="id in bookmarks.slice(0,5)" :key="id" :title="entries.find(e=>e.id===id)?.name" @click="entries.find(e=>e.id===id)&&selectEntry(entries.find(e=>e.id===id)!,true)">◆</button></div>
      <aside class="book-tabs" aria-label="Compendium categories">
        <button title="All entries" :class="{active:visibleType==='all'}" @click="chooseType('all')">☷<span>All</span></button>
        <button v-for="type in TYPES" :key="type.id" :title="`${type.label} (${counts.get(type.id)??0})`" :disabled="!counts.get(type.id)" :class="{active:visibleType===type.id}" @click="chooseType(type.id)">{{ type.icon }}<span>{{ type.label }}</span></button>
      </aside>
      <div class="book-frame">
        <span class="brass-corner corner-tl" aria-hidden="true" /><span class="brass-corner corner-tr" aria-hidden="true" />
        <span class="brass-corner corner-bl" aria-hidden="true" /><span class="brass-corner corner-br" aria-hidden="true" />
        <div ref="bookEl" class="page-flip-book">
          <article class="book-page index-page" data-density="soft">
            <div class="page-ornament">◆ ────── ♜ ────── ◆</div><h1>Compendium</h1><p class="book-subtitle">Rules, creatures, features, and equipment of Crooked Moon.</p>
            <label class="book-search"><span>⌕</span><input ref="searchInputEl" v-model="search" placeholder="Search the compendium…" @click="searchInputEl?.focus()" /></label>
            <div class="index-heading"><span>{{ activeType==='all'?'Featured Entries':TYPES.find(t=>t.id===activeType)?.label }}</span><small>{{ filtered.length }}</small></div>
            <div class="book-results"><button v-for="entry in filtered.slice(0,7)" :key="entry.id" :class="{selected:selected?.id===entry.id}" @click="selectEntry(entry)"><i><img v-if="entryArt(entry)" :src="entryArt(entry)!" :alt="`${entry.name} artwork`" /><template v-else>{{ TYPES.find(t=>t.id===entry.type)?.icon }}</template></i><span><b>{{ entry.name }}</b><small>{{ entry.type }}</small><em>{{ description(entry).slice(0,74) }}</em></span><strong>›</strong></button><p v-if="!filtered.length">No entry answers that name.</p></div>
            <footer>— 1 —</footer>
          </article>

          <article class="book-page preview-page" data-density="soft">
            <template v-if="selected"><div class="preview-emblem"><img v-if="entryArt(selected)" :src="entryArt(selected)!" :alt="`${selected.name} artwork`" /><span v-else>{{ selectedType?.icon }}</span></div><div class="entry-kicker">— {{ selected.type }} —</div><h2>{{ selected.name }}</h2><div class="ink-rule">❧</div><p class="drop-cap">{{ description(selected) }}</p><dl class="preview-facts"><template v-for="(value,key) in (selected.data as Record<string,unknown>)" :key="key"><template v-if="['string','number'].includes(typeof value)&&!['description','summary','effect','icon'].includes(String(key))"><dt>{{ titleize(String(key)) }}</dt><dd>{{ value }}</dd></template></template></dl><button class="bookmark-button" :aria-pressed="isBookmarked" @click="toggleBookmark">{{ isBookmarked?'◆ Bookmarked':'◇ Bookmark' }}</button><button class="read-entry" @click="selectEntry(selected,true)">Read Full Entry　›</button></template><footer>— 2 —</footer>
          </article>

          <article v-for="(page,pageIndex) in continuousPages" :key="`${page.entry.id}-${page.part}`" class="book-page article-page" data-density="soft">
            <div v-if="page.chapterStart" class="chapter-label">{{ TYPES.find(type=>type.id===page.entry.type)?.icon }} {{ TYPES.find(type=>type.id===page.entry.type)?.label }}</div>
            <header><img v-if="page.part===0&&entryArt(page.entry)" class="article-entry-art" :src="entryArt(page.entry)!" :alt="`${page.entry.name} artwork`" /><small>♜　{{ page.entry.type }} · Crooked Moon <template v-if="page.entry.sourcePage">· source p.{{ page.entry.sourcePage }}</template>　❧</small><h2 v-if="page.part===0">{{ page.entry.name }}</h2><h2 v-else>{{ page.entry.name }} <small>— {{ page.sections[0]?.title || 'Rules' }}</small></h2><div class="header-ornament">◆ ───────── ❦ ───────── ◆</div></header>
            <section v-for="(section,index) in page.sections" :key="`${section.title}-${index}`"><h3>{{ section.title }}</h3><p v-if="section.body">{{ section.body }}</p><table v-if="section.rows?.length"><tbody><tr v-for="row in section.rows" :key="row.label"><th>{{ row.label }}</th><td>{{ row.value }}</td></tr></tbody></table></section>
            <aside class="page-marginalia" aria-hidden="true">{{ pageIndex%3===0?'The crooked moon still watches.':pageIndex%3===1?'❧':'♜' }}</aside><span class="page-curl" aria-hidden="true" />
            <footer>— {{ pageIndex+3 }} —</footer>
          </article>
        </div>
        <div class="center-binding" aria-hidden="true" /><div class="page-block" aria-hidden="true" /><div class="book-clasp" aria-hidden="true"><span /></div>
        <button class="page-control previous" :disabled="currentPage===0" aria-label="Previous page" @click="previous">‹ <span>Previous</span></button><button class="page-control next" :disabled="currentPage>=pageCount-1" aria-label="Next page" @click="next"><span>Next</span> ›</button>
      </div>
      <p class="book-hint">Drag a page or use ← → to turn it</p>
    </template>
  </section>
</template>

<style scoped>
.grimoire-stage{--ink:#342214;--gold:#a36c1b;position:relative;min-height:calc(100vh - 58px);padding:1.25rem 5.5rem 1.5rem;overflow:hidden;background:radial-gradient(ellipse at 50% 42%,#18262d 0,#081116 72%);font-family:Georgia,"Times New Roman",serif}.book-frame{position:relative;width:min(1420px,calc(100vw - 10rem));height:clamp(610px,calc(100vh - 120px),820px);margin:auto;padding:18px 20px 34px;border:10px solid #170d08;border-radius:24px 36px 30px 23px;background:radial-gradient(circle at 20% 30%,#ffffff08 0 1px,transparent 2px),repeating-linear-gradient(112deg,#2f1c11 0 4px,#25150d 5px 8px,#362116 9px 12px);box-shadow:0 28px 55px #000d,inset 0 0 0 3px #755329,inset 0 0 25px #000}.book-frame:before{content:"";position:absolute;inset:8px;border:2px solid #84622e;border-radius:17px 28px 22px 16px;box-shadow:inset 0 0 0 1px #17100b;pointer-events:none}.page-flip-book{position:relative;z-index:3;margin:auto}.book-page{box-sizing:border-box;height:100%;padding:38px 44px 34px;color:var(--ink);overflow:hidden;background-color:#d7ba83;background-image:radial-gradient(ellipse at 12% 16%,#8d5d221f,transparent 18%),radial-gradient(circle at 78% 61%,#59380f14 0 2px,transparent 4px),radial-gradient(circle at 22% 80%,#6d471512 0 1px,transparent 3px),repeating-linear-gradient(12deg,#fff0 0 5px,#6c461608 6px,#fff0 7px 12px),linear-gradient(90deg,#81571e38,transparent 8%,transparent 91%,#68431945),linear-gradient(#edd6aa,#dabd87 56%,#c9a66d);border:1px solid #8d6939;clip-path:polygon(.35% .15%,99.65% 0,99.9% 98.8%,98.8% 99.65%,1.1% 99.85%,0 98.7%);box-shadow:inset 0 0 38px #68431660}.book-page:before{content:"";position:absolute;inset:0;opacity:.18;pointer-events:none;background:radial-gradient(circle at 20% 35%,transparent 0 70%,#55340f 100%)}.book-page:after{content:"";position:absolute;inset:18px;border:1px solid #68461f85;box-shadow:inset 0 0 0 2px #e7ca9050;pointer-events:none}.book-page footer{position:absolute;bottom:15px;left:0;right:0;text-align:center;font-size:.88rem}.page-block{position:absolute;z-index:2;left:25px;right:25px;bottom:10px;height:34px;border-radius:0 0 8px 10px;background:repeating-linear-gradient(177deg,#b58f57 0 2px,#e0c18a 3px,#806039 4px,#cda66e 5px 7px);box-shadow:0 7px 8px #0009,inset 12px 0 #74502d66,inset -14px 0 #50351d70}.center-binding{position:absolute;z-index:12;top:20px;bottom:35px;left:50%;width:42px;transform:translateX(-50%);pointer-events:none;background:linear-gradient(90deg,transparent,#4a2b1450 18%,#1a0d0790 48%,#1b0e0795 52%,#b88b4540 75%,transparent);filter:blur(2px);mix-blend-mode:multiply}.book-clasp{position:absolute;z-index:8;right:-51px;top:42%;width:66px;height:105px;border:3px solid #725326;border-radius:7px 18px 18px 7px;background:linear-gradient(90deg,#25160d,#4b321d 55%,#17100b);box-shadow:0 8px 14px #000b,inset 0 0 0 2px #17100b}.book-clasp span{position:absolute;right:12px;top:37px;width:25px;height:28px;border:3px double #b0873e;border-radius:50%;background:#24170e}.brass-corner{position:absolute;z-index:15;width:58px;height:58px;pointer-events:none;background:linear-gradient(135deg,#c39949,#513516 58%,transparent 60%);clip-path:polygon(0 0,100% 0,30% 30%,0 100%)}.corner-tl{left:-4px;top:-4px}.corner-tr{right:-4px;top:-4px;transform:rotate(90deg)}.corner-br{right:-4px;bottom:-4px;transform:rotate(180deg)}.corner-bl{left:-4px;bottom:-4px;transform:rotate(270deg)}.page-ornament{text-align:center;color:#6d481f;font-size:.9rem}.index-page h1{text-align:center;text-transform:uppercase;letter-spacing:.05em;font-size:3rem;margin:.35rem 0 0}.book-subtitle{text-align:center;font-size:1.05rem;margin:.15rem 0 1.25rem}.book-search{position:relative;display:flex;align-items:center;border:1px solid #65451e;padding:.7rem .9rem;background:#ead0a580;box-shadow:inset 0 0 8px #7d522329}.book-search:before,.book-search:after{content:"◆";position:absolute;color:#795522;font-size:.55rem}.book-search:before{left:-5px}.book-search:after{right:-5px}.book-search input{border:0;background:transparent;color:var(--ink);font:1rem Georgia;box-shadow:none}.book-search input::placeholder{color:#705d44}.index-heading{display:flex;justify-content:space-between;margin:1.15rem 0 .35rem;padding:.45rem;border-block:1px solid #765329;text-transform:uppercase;font-size:.95rem}.book-results{display:grid}.book-results button{display:grid;grid-template-columns:44px 1fr 16px;gap:.7rem;align-items:center;padding:.62rem .55rem;border:0;border-bottom:1px dotted #6d481f80;background:transparent;color:var(--ink);text-align:left}.book-results button:hover,.book-results button.selected{background:linear-gradient(90deg,#a9712535,transparent);box-shadow:inset 3px 0 #976316}.book-results i{width:40px;height:40px;border:1px solid #80571f;border-radius:50%;display:grid;place-items:center;font-size:1.1rem;font-style:normal}.book-results b,.book-results small,.book-results em{display:block}.book-results b{font-size:1.03rem}.book-results small{text-transform:uppercase;font-size:.68rem;color:#745123}.book-results em{font-size:.82rem;font-style:normal;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.preview-page{text-align:center}.preview-emblem{width:142px;height:142px;margin:0 auto 1rem;border:4px double #7d5724;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle,#30251b,#0d1112);box-shadow:0 0 0 8px #9b74332f}.preview-emblem span{color:#d19b38;font-size:3.3rem}.entry-kicker{text-transform:uppercase;color:#6e4b1e;font-size:.9rem;letter-spacing:.08em}.preview-page h2{font-size:2.85rem;margin:.28rem}.ink-rule{color:#805a25;font-size:1.35rem}.drop-cap{text-align:left;line-height:1.55;font-size:1rem}.drop-cap:first-letter{float:left;font-size:3.8rem;line-height:.8;margin:.12rem .3rem 0 0;color:#724711}.preview-facts{display:grid;grid-template-columns:1fr 1fr;text-align:left;border-block:1px solid #795527;padding:.65rem;font-size:.88rem}.preview-facts dt{text-transform:uppercase;font-size:.74rem;color:#6d4b22}.preview-facts dd{margin:0;text-align:right}.read-entry{position:absolute;bottom:47px;left:15%;width:70%;padding:.92rem;background:linear-gradient(#ba8330,#8e5816);color:#251506;border:4px double #56370e;clip-path:polygon(5% 0,95% 0,100% 50%,95% 100%,5% 100%,0 50%);box-shadow:0 4px 0 #69421380;font:bold 1.08rem Georgia}.bookmark-button{border:0;background:transparent;color:#704913;font:italic .9rem Georgia}.article-page header{text-align:center;border-bottom:1px solid #765329;margin-bottom:.8rem}.article-page header>small{text-transform:uppercase;letter-spacing:.08em}.article-page h2{font-size:2.2rem;margin:.3rem}.article-page h2 small{font-size:.8rem}.article-page section{margin:.8rem 0}.article-page h3{margin:.4rem 0;color:#573817;text-transform:uppercase;font-size:1.05rem;border-bottom:1px solid #79572a66}.article-page p{white-space:pre-line;line-height:1.5;font-size:.92rem;margin:.35rem 0}.article-page table{font-size:.82rem}.article-page th,.article-page td{border-color:#78552c66;color:var(--ink);padding:.35rem}.book-tabs{position:absolute;z-index:20;left:max(6px,calc(50% - 735px));top:58px;display:grid;gap:3px}.book-tabs button{position:relative;width:105px;height:47px;display:flex;gap:.5rem;align-items:center;padding-left:.8rem;border:1px solid #65431c;border-radius:5px 0 0 8px;background:linear-gradient(96deg,#987044,#c39a5f 70%,#8a6032);clip-path:polygon(3% 2%,100% 0,96% 47%,100% 100%,2% 97%,0 54%);color:#2d1b0e;font:1rem Georgia;transform:translateX(-48px) rotate(-.3deg);transition:.2s;box-shadow:0 3px 5px #0007}.book-tabs button:nth-child(even){transform:translateX(-45px) rotate(.5deg)}.book-tabs button:hover,.book-tabs button.active{transform:translateX(-10px);background:linear-gradient(90deg,#b7863e,#dfbd77)}.book-tabs button:disabled{opacity:.4}.book-tabs span{font-size:.75rem}.bookmark-ribbons{position:absolute;z-index:21;top:2px;left:50%;display:flex;gap:7px}.bookmark-ribbons button{width:30px;height:64px;border:0;background:linear-gradient(90deg,#56231e,#884038,#4d201c);color:#d8b66e;clip-path:polygon(0 0,100% 0,100% 100%,50% 78%,0 100%)}.page-control{position:absolute;z-index:30;top:46%;border:1px solid #8d6c38;background:#17110bd9;color:#d8a64c;padding:.8rem .55rem;font:1rem Georgia;opacity:.2;transition:.2s}.book-frame:hover .page-control{opacity:.75}.page-control:hover{opacity:1!important;transform:scale(1.05)}.page-control.previous{left:13px}.page-control.next{right:13px}.page-control:disabled{opacity:0!important}.book-hint{text-align:center;color:#758087;font:italic .78rem Georgia;margin:.5rem}.book-loading{text-align:center;color:#cfa154}.page-flip-book :deep(.stf__parent){margin:auto!important}.page-flip-book :deep(.stf__block){filter:drop-shadow(0 5px 3px #0007)}@media(max-width:800px){.grimoire-stage{padding:.7rem 2.4rem}.book-frame{width:calc(100vw - 5rem);height:calc(100vh - 105px);min-height:530px;padding:9px 10px 27px;border-width:7px}.book-page{padding:28px 25px}.book-tabs{left:0;top:38px}.book-tabs button{width:61px;height:42px;transform:translateX(-40px)}.book-tabs span,.page-control span{display:none}.preview-emblem{width:95px;height:95px}.index-page h1{font-size:2rem}.book-clasp{display:none}.page-block{height:25px}.drop-cap{font-size:.9rem}}
.chapter-label{text-align:center;margin:-.4rem 0 .45rem;padding:.35rem;border-block:1px solid #765329;color:#684415;text-transform:uppercase;letter-spacing:.14em;font-size:.78rem}
.book-page{clip-path:none;border-radius:2px 4px 5px 3px}.page-flip-book :deep(.stf__block){filter:none}
.article-page{background-image:radial-gradient(circle at 10% 12%,#74451320 0 2px,transparent 3px),radial-gradient(circle at 87% 82%,#6d3e1719 0 1px,transparent 3px),radial-gradient(ellipse at 72% 18%,#8a542014,transparent 17%),repeating-linear-gradient(8deg,transparent 0 9px,#6d441108 10px,transparent 11px 17px),linear-gradient(90deg,#70441442,transparent 9%,transparent 91%,#623b174c),linear-gradient(#efd9ae,#dcbf89 55%,#c9a36b)}
.article-page header{position:relative;padding-bottom:.4rem;border-bottom:0}.article-page header:after{content:"";display:block;height:1px;margin-top:.35rem;background:linear-gradient(90deg,transparent,#704b20 16%,#704b20 84%,transparent)}.article-page header>small{font-size:.74rem;color:#735028}.article-page h2{font-size:2.45rem;line-height:1.05}.article-page h2 small{display:block;margin-top:.28rem;font-size:.82rem;font-weight:400;text-transform:uppercase;letter-spacing:.08em;color:#79562b}.header-ornament{margin-top:.35rem;color:#80602e;font-size:.65rem}.article-page section{position:relative;margin:1rem 0 1.15rem;padding:0 .25rem}.article-page section+section:before{content:"❧";display:block;margin:-.25rem 0 .45rem;text-align:center;color:#856331;font-size:.72rem}.article-page h3{font-size:1.18rem;letter-spacing:.035em;border-bottom:1px solid #79572a88}.article-page p{font-size:1.03rem;line-height:1.58}.article-page table{overflow:hidden;border:1px solid #6f4b2470;font-size:.92rem;box-shadow:inset 0 0 10px #74502118}.article-page tr:nth-child(odd){background:#9d6d2920}.article-page tr:nth-child(even){background:#f0d8aa24}.article-page th{width:38%;color:#533516;font-weight:700;text-transform:uppercase;letter-spacing:.025em;background:#8a5d2020}.article-page th,.article-page td{padding:.5rem .55rem;border-bottom:1px solid #74502458}.page-marginalia{position:absolute;right:27px;bottom:48px;max-width:130px;color:#714a2370;font:italic .72rem Georgia;transform:rotate(-4deg);text-align:right}.page-curl{position:absolute;right:0;bottom:0;width:42px;height:42px;background:linear-gradient(135deg,transparent 48%,#ac824b 50%,#ead09d 72%,#68431c 100%);filter:drop-shadow(-3px -2px 3px #4d2d1645);clip-path:polygon(100% 0,100% 100%,0 100%)}
.center-binding{width:58px;background:linear-gradient(90deg,transparent,#a77a3730 13%,#4c2b1760 27%,#160b069e 48%,#160b06a4 52%,#5f3b1c68 73%,#c59a5138 87%,transparent);box-shadow:-11px 0 10px -12px #f2d7a0,11px 0 10px -12px #f2d7a0;filter:blur(2.5px)}
.page-control{top:auto;bottom:26px;width:42px;height:42px;padding:0;border:0;border-radius:0;background:linear-gradient(135deg,transparent 45%,#9a713d 47%,#21140c 100%);font:bold 1.5rem Georgia;opacity:.3}.book-frame:hover .page-control{opacity:.7}.page-control.previous{left:22px;transform:scaleX(-1)}.page-control.next{right:22px}.page-control span{display:none}.page-control:hover{opacity:1!important;transform:scale(1.12)}.page-control.previous:hover{transform:scaleX(-1) scale(1.12)}
.book-tabs button{box-shadow:0 4px 6px #0008,inset 0 1px #e2bd7a55;background-image:radial-gradient(circle at 15% 35%,#fff2 0 1px,transparent 2px),linear-gradient(96deg,#765033,#c39a5f 70%,#684322)}.book-tabs button:nth-child(3n){width:111px}.book-tabs button:nth-child(4n){width:99px}.book-tabs button.active{transform:translateX(1px) rotate(-.2deg);box-shadow:0 5px 8px #0009,inset 4px 0 #c89338}.book-tabs button:nth-child(even).active{transform:translateX(1px) rotate(.35deg)}
.book-clasp{border-color:#3e2d19;background:linear-gradient(90deg,#1b100a,#75542c 18%,#b18b49 24%,#493019 38%,#8d6938 52%,#21150d 70%);box-shadow:0 9px 15px #000c,inset 0 0 0 2px #b58b453d}.book-clasp:before,.book-clasp:after{content:"";position:absolute;left:-10px;width:23px;height:15px;border:2px solid #8f6b37;background:#2b1b10;box-shadow:0 2px 4px #000}.book-clasp:before{top:13px}.book-clasp:after{bottom:13px}.book-clasp span{background:radial-gradient(circle,#c0964d 0 18%,#3b2817 22% 45%,#a37b3d 48% 55%,#22160e 58%);box-shadow:0 3px 5px #0009}
.page-control.previous{background:linear-gradient(225deg,transparent 45%,#9a713d 47%,#21140c 100%);transform:none}.page-control.previous:hover{transform:scale(1.12)}
.book-results i img{width:34px;height:34px;object-fit:contain;image-rendering:pixelated;filter:drop-shadow(0 2px 1px #0008)}
.preview-emblem img{width:96px;height:96px;object-fit:contain;image-rendering:pixelated;filter:drop-shadow(0 5px 3px #000b)}
.article-entry-art{display:block;width:68px;height:68px;margin:0 auto .25rem;object-fit:contain;image-rendering:pixelated;filter:drop-shadow(0 4px 2px #0008)}
@media(max-width:800px){.preview-emblem img{width:68px;height:68px}.article-entry-art{width:52px;height:52px}}
</style>
