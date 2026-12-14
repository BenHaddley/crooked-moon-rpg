import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
const root=resolve(import.meta.dirname,"../../../../");
const slug=s=>s.toLowerCase().replace(/[’']/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const armorEnchants=`Banishing|5000|3|Both|10 undead parts|250
Climbing|7500|4|Suit|20 plant parts|375
Dancing|5000|3|Shield|10 angel parts|250
Deep|3000|2|Suit|10 blood creature parts|150
Demon’s Head|1000|1|Shield|5 demon parts|50
Feather|1000|1|Suit|5 plant parts|50
Flying|7500|4|Shield|20 angel parts|375
Glow|1000|1|Both|5 undead parts|50
Heavy|500|1|Suit|5 undead parts|25
Luring|1000|1|Both|5 angel parts|50
Passthrough|7500|4|Suit|20 blood creature parts|375
Revenge|10000|4|Suit|20 demon parts|500
Silent|1000|1|Suit|5 undead parts|50
Slick|1000|1|Suit|5 blood creature parts|50
Speedy|5000|3|Suit|10 angel parts|250
Spell-Storing|1000|1|Both|5 plant parts|50
Sustaining|5000|3|Suit|10 plant parts|250
Telepathic Node|2000|2|Suit|5 angel parts|100
Victory|5000|3|Suit|10 demon parts|250
Waterwalking|500|1|Suit|5 blood creature parts|25`;
const weaponEnchants=`Absorbing|500|1|5 plant parts|25
Dancing|5000|3|10 angel parts|250
Defending|1000|1|10 undead parts|50
Exploding|2000|2|5 blood creature parts|100
Flaming|5000|3|10 demon parts|250
Frosty|4000|2|10 demon parts|200
Gashing|10000|4|20 demon parts|500
Hewing|7500|4|20 angel parts|375
Hungry|5000|3|10 undead parts|250
Impact|1000|1|5 undead parts|50
Infinity|5000|3|10 angel parts|250
Lightning|2000|2|5 angel parts|100
Poisoning|2000|2|5 blood creature parts|100
Raging|1000|1|5 demon parts|50
Returning|7500|4|20 plant parts|375
Slaying|1000|1|5 matching creature parts|50
Sworn Foe|2000|2|5 undead parts|100
Teleporting|10000|4|20 angel parts|500
Vicious|500|1|5 undead parts|25
Weakening|7500|4|20 plant parts|375`;
const parse=(text,kind,page)=>text.split("\n").map(line=>{const [name,price,uses,armorOrMaterials,materialsOrGoal,maybeGoal]=line.split("|");const armor=kind==="armor enchantment"?armorOrMaterials:null;const materials=armor?materialsOrGoal:armorOrMaterials;const goal=Number(armor?maybeGoal:materialsOrGoal);return {id:`item.${slug(`${kind}-${name}`)}`,type:"item",slug:slug(`${kind}-${name}`),name:`${name} ${kind.replace("enchantment","Enchantment")}`,sourcePage:page,wikiPageRef:"alpha/Character-and-Inventory.md",grants:[],choices:[],data:{category:"upgrade",upgradeKind:kind,name,priceGc:Number(price),expertise:"Enchanting",expertiseUses:Number(uses),validFor:armor??(name==="Infinity"?"Bow":name==="Hewing"||name==="Returning"?"Non-bow weapon":"Weapon"),materials,craftingGoal:goal}}});
const armorMaterials=[
 ["Bloodhide","Light",4,500,1,"10 blood creature parts",25],["Undead Bone","Light",8,2500,2,"10 undead parts",125],["Demon Hide","Light",12,5000,3,"10 demon parts",250],["Angel Hide","Light",16,10000,4,"10 angel parts",500],["Elemental Essence","Light",20,15000,4,"10 elemental parts",750],
 ["Steel","Medium",4,625,1,"5 treated iron bars",30],["Archmage Obsidian","Medium",8,3125,2,"5 archmage obsidian bars",155],["Necromancer Silver","Medium",12,6250,3,"5 necromancer silver bars",310],["Star Diamond","Medium",16,12500,4,"5 star diamond bars",625],["Elemental Essence","Medium",20,18750,4,"10 elemental parts",935],
 ["Steel","Heavy",4,750,1,"10 treated iron bars",35],["Archmage Obsidian","Heavy",8,3750,2,"10 archmage obsidian bars",185],["Necromancer Silver","Heavy",12,7500,3,"10 necromancer silver bars",375],["Star Diamond","Heavy",16,15000,4,"10 star diamond bars",750],["Elemental Essence","Heavy",20,22500,4,"10 elemental parts",1125],
 ["Steel","Shield",2,375,1,"3 treated iron bars",15],["Archmage Obsidian","Shield",4,1875,2,"3 archmage obsidian bars",95],["Necromancer Silver","Shield",6,3750,3,"3 necromancer silver bars",185],["Star Diamond","Shield",8,7500,4,"3 star diamond bars",375],["Elemental Essence","Shield",10,11250,4,"5 elemental parts",560]
].map(([name,armor,bonus,price,uses,materials,goal])=>({id:`item.${slug(`armor-material-${armor}-${name}`)}`,type:"item",slug:slug(`armor-material-${armor}-${name}`),name:`${name} ${armor} Armor Upgrade`,sourcePage:33,wikiPageRef:"alpha/Character-and-Inventory.md",grants:[],choices:[],data:{category:"upgrade",upgradeKind:"armor material",name,validFor:armor,adBonus:bonus,priceGc:price,expertise:"Blacksmithing",expertiseUses:uses,materials,craftingGoal:goal}}));
const weaponMaterials=[
 ["Steel","Metal",1,1,0,500,1,"3 treated iron bars",30],["Archmage Obsidian","Metal",1,2,0,2500,2,"3 archmage obsidian bars",155],["Necromancer Silver","Metal",1,3,0,5000,3,"3 necromancer silver bars",310],["Star Diamond","Metal",1,4,0,10000,4,"3 star diamond bars",625],["Elemental Essence","Metal",2,5,0,15000,4,"5 elemental parts",935],
 ["Yew","Bow",0,0,1,375,1,"1 yew log",15],["Archmage Willow","Bow",0,0,2,1875,2,"1 archmage willow log",95],["Necromancer Deathtree","Bow",0,0,3,3750,3,"1 necromancer deathtree log",185],["Starwood","Bow",0,0,4,7500,4,"1 starwood log",375],["Elemental Tree","Bow",0,0,5,11250,4,"5 elemental parts",560]
].map(([name,valid,t2,t3,range,price,uses,materials,goal])=>({id:`item.${slug(`weapon-material-${valid}-${name}`)}`,type:"item",slug:slug(`weapon-material-${valid}-${name}`),name:`${name} ${valid} Weapon Upgrade`,sourcePage:39,wikiPageRef:"alpha/Character-and-Inventory.md",grants:[],choices:[],data:{category:"upgrade",upgradeKind:"weapon material",name,validFor:valid,tier2DamageBonus:t2,tier3DamageBonus:t3,rangeBonus:range,priceGc:price,expertise:"Blacksmithing",expertiseUses:uses,materials,craftingGoal:goal}}));
const entries=[...armorMaterials,...weaponMaterials,...parse(armorEnchants,"armor enchantment",36),...parse(weaponEnchants,"weapon enchantment",41)];
writeFileSync(resolve(root,"rules/playtest2/upgrades.json"),JSON.stringify(entries,null,2)+"\n");console.log(`Wrote ${entries.length} upgrade recipes`);
