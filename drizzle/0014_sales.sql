CREATE TABLE `prospects` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`launch_id` text,
	`name` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`link` text DEFAULT '' NOT NULL,
	`channel` text DEFAULT 'email' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`research` text NOT NULL,
	`subject` text DEFAULT '' NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`follow_ups` text DEFAULT '[]' NOT NULL,
	`stage` text DEFAULT 'draft' NOT NULL,
	`sent_at` integer,
	`last_sent_at` integer,
	`follow_ups_sent` integer DEFAULT 0 NOT NULL,
	`next_follow_up_at` integer,
	`gmail_thread_id` text,
	`gmail_message_id` text,
	`replied_at` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`launch_id`) REFERENCES `launches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `prospects_workspace_stage_idx` ON `prospects` (`workspace_id`,`stage`);--> statement-breakpoint
CREATE INDEX `prospects_follow_up_idx` ON `prospects` (`workspace_id`,`next_follow_up_at`);--> statement-breakpoint
ALTER TABLE `launches` ADD `sales_searches` text;