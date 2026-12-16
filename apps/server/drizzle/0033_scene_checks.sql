CREATE TABLE `scene_checks` (
	`id` text PRIMARY KEY NOT NULL,
	`scene_id` text NOT NULL,
	`x` real NOT NULL,
	`y` real NOT NULL,
	`label` text NOT NULL,
	`prompt` text DEFAULT '' NOT NULL,
	`ability` text NOT NULL,
	`skill` text,
	`saving_throw` integer DEFAULT false NOT NULL,
	`dc` integer NOT NULL,
	`success_text` text DEFAULT '' NOT NULL,
	`failure_text` text DEFAULT '' NOT NULL,
	`failure_condition` text,
	`failure_condition_rounds` integer,
	`hidden` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`scene_id`) REFERENCES `scenes`(`id`) ON UPDATE no action ON DELETE no action
);
