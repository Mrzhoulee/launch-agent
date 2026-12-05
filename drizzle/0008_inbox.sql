CREATE TABLE `inbox_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`launch_id` text,
	`source` text NOT NULL,
	`external_id` text NOT NULL,
	`from_name` text DEFAULT '' NOT NULL,
	`from_address` text DEFAULT '' NOT NULL,
	`subject` text DEFAULT '' NOT NULL,
	`body` text NOT NULL,
	`received_at` integer NOT NULL,
	`status` text DEFAULT 'new' NOT NULL,
	`reply` text DEFAULT '' NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`meta` text NOT NULL,
	`replied_at` integer,
	`replied_by` text,
	`error` text,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`launch_id`) REFERENCES `launches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inbox_messages_source_idx` ON `inbox_messages` (`workspace_id`,`source`,`external_id`);--> statement-breakpoint
CREATE INDEX `inbox_messages_status_idx` ON `inbox_messages` (`workspace_id`,`status`,`received_at`);--> statement-breakpoint
CREATE TABLE `inbox_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`source` text NOT NULL,
	`cursor` text,
	`auto_reply` integer DEFAULT false NOT NULL,
	`last_checked_at` integer,
	`last_error` text,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `inbox_sources_workspace_idx` ON `inbox_sources` (`workspace_id`);