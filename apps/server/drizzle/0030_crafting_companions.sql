CREATE TABLE `companions` (`id` text PRIMARY KEY NOT NULL,`campaign_id` text NOT NULL REFERENCES `campaigns`(`id`),`owner_character_id` text REFERENCES `characters`(`id`),`kind` text NOT NULL,`name` text NOT NULL,`definition_id` text,`power` integer DEFAULT 0 NOT NULL,`current_stamina` integer DEFAULT 0 NOT NULL,`max_stamina` integer DEFAULT 0 NOT NULL,`slots` integer DEFAULT 0 NOT NULL,`daily_cost_gc` integer DEFAULT 0 NOT NULL,`status` text DEFAULT 'active' NOT NULL,`data` text DEFAULT '{}' NOT NULL);
--> statement-breakpoint
CREATE TABLE `character_crafting_materials` (`character_id` text NOT NULL REFERENCES `characters`(`id`),`material_id` text NOT NULL,`quantity` integer DEFAULT 0 NOT NULL,PRIMARY KEY(`character_id`,`material_id`));
--> statement-breakpoint
CREATE TABLE `crafting_projects` (`id` text PRIMARY KEY NOT NULL,`campaign_id` text REFERENCES `campaigns`(`id`),`character_id` text NOT NULL REFERENCES `characters`(`id`),`recipe_id` text NOT NULL,`target_inventory_item_id` text REFERENCES `character_inventory_items`(`id`),`progress` integer DEFAULT 0 NOT NULL,`goal` integer NOT NULL,`status` text DEFAULT 'active' NOT NULL,`source` text NOT NULL,`rush` integer DEFAULT false NOT NULL,`created_at` text NOT NULL,`completed_at` text);
--> statement-breakpoint
CREATE TABLE `inventory_item_upgrades` (`id` text PRIMARY KEY NOT NULL,`inventory_item_id` text NOT NULL REFERENCES `character_inventory_items`(`id`),`upgrade_id` text NOT NULL,`applied_at` text NOT NULL);
--> statement-breakpoint
CREATE UNIQUE INDEX `inventory_item_upgrades_inventory_item_id_upgrade_id_unique` ON `inventory_item_upgrades` (`inventory_item_id`,`upgrade_id`);
--> statement-breakpoint
CREATE TRIGGER `inventory_item_enchantment_use_limit` BEFORE INSERT ON `inventory_item_upgrades`
WHEN json_extract((SELECT `data` FROM `compendium_entries` WHERE `id` = NEW.`upgrade_id`), '$.upgradeKind') LIKE '%enchantment%'
AND (
  COALESCE((SELECT SUM(CAST(json_extract(c.`data`, '$.expertiseUses') AS INTEGER)) FROM `inventory_item_upgrades` u JOIN `compendium_entries` c ON c.`id` = u.`upgrade_id` WHERE u.`inventory_item_id` = NEW.`inventory_item_id` AND json_extract(c.`data`, '$.upgradeKind') LIKE '%enchantment%'), 0)
  + CAST(json_extract((SELECT `data` FROM `compendium_entries` WHERE `id` = NEW.`upgrade_id`), '$.expertiseUses') AS INTEGER)
) > 4
BEGIN SELECT RAISE(ABORT, 'item enchantments exceed 4 expertise uses'); END;
