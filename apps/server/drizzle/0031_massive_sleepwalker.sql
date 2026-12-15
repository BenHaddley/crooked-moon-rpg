ALTER TABLE `character_class_levels` ADD `subclass_id` text;--> statement-breakpoint
ALTER TABLE `characters` ADD `str` integer;--> statement-breakpoint
ALTER TABLE `characters` ADD `dex` integer;--> statement-breakpoint
ALTER TABLE `characters` ADD `con` integer;--> statement-breakpoint
ALTER TABLE `characters` ADD `int` integer;--> statement-breakpoint
ALTER TABLE `characters` ADD `wis` integer;--> statement-breakpoint
ALTER TABLE `characters` ADD `cha` integer;--> statement-breakpoint
ALTER TABLE `characters` ADD `current_hp` integer;--> statement-breakpoint
ALTER TABLE `characters` ADD `max_hp` integer;--> statement-breakpoint
ALTER TABLE `characters` ADD `temporary_hp` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `armor_class_override` integer;--> statement-breakpoint
ALTER TABLE `characters` ADD `inspiration` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `death_save_successes` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `death_save_failures` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `hit_dice_used` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `currency_cp` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `currency_sp` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `currency_ep` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `currency_gp` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `currency_pp` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `skill_proficiencies` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `skill_expertises` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `language_proficiencies` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `tool_proficiencies` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `weapon_proficiencies` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `armor_proficiencies` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `known_spells` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `prepared_spells` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `spell_slots_remaining` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `characters` ADD `alignment` text;--> statement-breakpoint
ALTER TABLE `characters` ADD `deity` text;
