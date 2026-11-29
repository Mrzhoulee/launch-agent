ALTER TABLE `workspaces` ADD `plan` text DEFAULT 'free' NOT NULL;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `plan_status` text;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `plan_renews_at` integer;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `stripe_customer_id` text;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `stripe_subscription_id` text;--> statement-breakpoint
CREATE TABLE `usage` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`month` text NOT NULL,
	`claude_actions` integer DEFAULT 0 NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `usage_workspace_idx` ON `usage` (`workspace_id`,`month`);