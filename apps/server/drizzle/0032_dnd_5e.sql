-- D&D 5e (2024) for The Crooked Moon: remove the previous ruleset's tables
-- and columns. Existing characters and their dependent rows are deleted
-- (they can't be converted); campaigns, scenes, tokens and assets are kept.
-- The compendium is reseeded afterwards by `pnpm seed:rules`.
DROP TABLE IF EXISTS `inventory_item_upgrades`;--> statement-breakpoint
DROP TABLE IF EXISTS `crafting_projects`;--> statement-breakpoint
DROP TABLE IF EXISTS `character_crafting_materials`;--> statement-breakpoint
DROP TABLE IF EXISTS `companions`;--> statement-breakpoint
DROP TABLE IF EXISTS `village_npc_connections`;--> statement-breakpoint
DROP TABLE IF EXISTS `village_events`;--> statement-breakpoint
DROP TABLE IF EXISTS `village_institutions`;--> statement-breakpoint
DROP TABLE IF EXISTS `villages`;--> statement-breakpoint
DROP TABLE IF EXISTS `character_traits`;--> statement-breakpoint
DROP TABLE IF EXISTS `replacement_background_offers`;--> statement-breakpoint
DROP TABLE IF EXISTS `character_expertises`;--> statement-breakpoint
DROP TABLE IF EXISTS `character_advancements`;--> statement-breakpoint
DROP TABLE IF EXISTS `character_xp_ledger`;--> statement-breakpoint
UPDATE `tokens` SET `character_id` = NULL WHERE `character_id` IS NOT NULL;--> statement-breakpoint
DELETE FROM `character_conditions`;--> statement-breakpoint
DELETE FROM `character_class_levels`;--> statement-breakpoint
DROP TABLE `character_inventory_items`;--> statement-breakpoint
DROP TABLE `characters`;--> statement-breakpoint
CREATE TABLE `characters` (
	`id` text PRIMARY KEY NOT NULL,
	`owner_user_id` text NOT NULL,
	`campaign_id` text,
	`name` text NOT NULL,
	`image` text,
	`species_id` text,
	`background_id` text,
	`str` integer DEFAULT 10 NOT NULL,
	`dex` integer DEFAULT 10 NOT NULL,
	`con` integer DEFAULT 10 NOT NULL,
	`int` integer DEFAULT 10 NOT NULL,
	`wis` integer DEFAULT 10 NOT NULL,
	`cha` integer DEFAULT 10 NOT NULL,
	`current_hp` integer DEFAULT 0 NOT NULL,
	`max_hp` integer DEFAULT 0 NOT NULL,
	`temporary_hp` integer DEFAULT 0 NOT NULL,
	`armor_class_override` integer,
	`heroic_inspiration` integer DEFAULT false NOT NULL,
	`death_save_successes` integer DEFAULT 0 NOT NULL,
	`death_save_failures` integer DEFAULT 0 NOT NULL,
	`exhaustion` integer DEFAULT 0 NOT NULL,
	`hit_dice_used` text DEFAULT '{}' NOT NULL,
	`experience_points` integer DEFAULT 0 NOT NULL,
	`currency_cp` integer DEFAULT 0 NOT NULL,
	`currency_sp` integer DEFAULT 0 NOT NULL,
	`currency_ep` integer DEFAULT 0 NOT NULL,
	`currency_gp` integer DEFAULT 0 NOT NULL,
	`currency_pp` integer DEFAULT 0 NOT NULL,
	`skill_proficiencies` text DEFAULT '[]' NOT NULL,
	`skill_expertises` text DEFAULT '[]' NOT NULL,
	`saving_throw_proficiencies` text DEFAULT '[]' NOT NULL,
	`language_proficiencies` text DEFAULT '[]' NOT NULL,
	`tool_proficiencies` text DEFAULT '[]' NOT NULL,
	`weapon_proficiencies` text DEFAULT '[]' NOT NULL,
	`armor_training` text DEFAULT '[]' NOT NULL,
	`feats` text DEFAULT '[]' NOT NULL,
	`known_spells` text DEFAULT '[]' NOT NULL,
	`prepared_spells` text DEFAULT '[]' NOT NULL,
	`spell_slots_remaining` text DEFAULT '{}' NOT NULL,
	`creation_choices` text DEFAULT '{}' NOT NULL,
	`alignment` text,
	`notes` text DEFAULT '' NOT NULL,
	`lifecycle_status` text DEFAULT 'active' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`owner_user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`campaign_id`) REFERENCES `campaigns`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
CREATE TABLE `character_inventory_items` (
	`id` text PRIMARY KEY NOT NULL,
	`item_id` text,
	`character_id` text NOT NULL,
	`label` text NOT NULL,
	`quantity` integer DEFAULT 1 NOT NULL,
	`equipped` integer DEFAULT false NOT NULL,
	`attuned` integer DEFAULT false NOT NULL,
	`charges` integer,
	`max_charges` integer,
	`weight` real DEFAULT 0 NOT NULL,
	`ac_bonus` integer DEFAULT 0 NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE no action
);--> statement-breakpoint
ALTER TABLE `character_class_levels` ADD `position` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `scene_dropped_items` DROP COLUMN `bulk`;--> statement-breakpoint
ALTER TABLE `scene_dropped_items` ADD `weight` real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `tokens` ADD `monster_id` text;--> statement-breakpoint
ALTER TABLE `tokens` ADD `current_hp` integer;--> statement-breakpoint
ALTER TABLE `tokens` ADD `max_hp` integer;--> statement-breakpoint
ALTER TABLE `tokens` ADD `armor_class` integer;--> statement-breakpoint
DELETE FROM `compendium_entries` WHERE `type` IN ('trait', 'expertise', 'maneuver', 'reaction', 'encounter');
