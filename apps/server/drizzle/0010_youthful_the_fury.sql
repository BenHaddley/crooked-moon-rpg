ALTER TABLE `campaigns` ADD `session_status` text DEFAULT 'offline' NOT NULL;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `session_started_at` text;--> statement-breakpoint
ALTER TABLE `campaigns` ADD `current_scene_id` text;