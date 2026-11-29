CREATE TABLE `media` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`launch_id` text NOT NULL,
	`group_id` text NOT NULL,
	`size` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`mime` text NOT NULL,
	`data` text NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`postiz_id` text,
	`postiz_path` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`launch_id`) REFERENCES `launches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `media_launch_idx` ON `media` (`launch_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `media_group_idx` ON `media` (`group_id`);