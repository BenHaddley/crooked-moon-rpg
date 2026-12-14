CREATE TABLE `villages` (`campaign_id` text PRIMARY KEY NOT NULL REFERENCES `campaigns`(`id`), `prosperity` integer DEFAULT 0 NOT NULL, `day` integer DEFAULT 1 NOT NULL);
--> statement-breakpoint
CREATE TABLE `village_institutions` (`campaign_id` text NOT NULL REFERENCES `campaigns`(`id`), `name` text NOT NULL, `level` integer DEFAULT 0 NOT NULL, PRIMARY KEY(`campaign_id`,`name`));
--> statement-breakpoint
CREATE TABLE `village_events` (`id` text PRIMARY KEY NOT NULL, `campaign_id` text NOT NULL REFERENCES `campaigns`(`id`), `roll` integer NOT NULL, `title` text NOT NULL, `description` text NOT NULL, `created_at` text NOT NULL);
--> statement-breakpoint
CREATE TABLE `village_npc_connections` (`id` text PRIMARY KEY NOT NULL, `campaign_id` text NOT NULL REFERENCES `campaigns`(`id`), `character_id` text NOT NULL REFERENCES `characters`(`id`), `npc_id` text REFERENCES `npcs`(`id`), `connection_type` text NOT NULL, `notes` text);
