CREATE TABLE `launch_scores` (
	`id` text PRIMARY KEY NOT NULL,
	`workspace_id` text NOT NULL,
	`launch_id` text NOT NULL,
	`report` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`workspace_id`) REFERENCES `workspaces`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`launch_id`) REFERENCES `launches`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `launch_scores_launch_idx` ON `launch_scores` (`launch_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `launch_scores_workspace_idx` ON `launch_scores` (`workspace_id`);