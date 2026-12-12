CREATE TABLE `referrals` (
	`id` text PRIMARY KEY NOT NULL,
	`referrer_workspace_id` text NOT NULL,
	`referred_workspace_id` text NOT NULL,
	`joined_at` integer NOT NULL,
	`launched_at` integer,
	`paid_at` integer,
	`reward` text,
	FOREIGN KEY (`referrer_workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`referred_workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `referrals_referred_workspace_id_unique` ON `referrals` (`referred_workspace_id`);--> statement-breakpoint
CREATE INDEX `referrals_referrer_idx` ON `referrals` (`referrer_workspace_id`);--> statement-breakpoint
ALTER TABLE `usage` ADD `bonus_used` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `referral_code` text;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `referred_by` text;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `bonus_actions` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `bonus_earned` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `free_months_pending` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspaces` ADD `shared_on_x_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `workspaces_referral_code_unique` ON `workspaces` (`referral_code`);