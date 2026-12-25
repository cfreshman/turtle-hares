ALTER TABLE `workspace` ADD `kind` text DEFAULT 'card' NOT NULL;--> statement-breakpoint
ALTER TABLE `workspace` ADD `parent` text;--> statement-breakpoint
ALTER TABLE `workspace` ADD `plan` text;--> statement-breakpoint
ALTER TABLE `workspace` ADD `archived` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspace` ADD `writer` text;--> statement-breakpoint
ALTER TABLE `workspace` ADD `holder` text;--> statement-breakpoint
ALTER TABLE `workspace` ADD `machine` text;--> statement-breakpoint
ALTER TABLE `workspace` ADD `claimed` text;--> statement-breakpoint
ALTER TABLE `workspace` ADD `held_at` integer;--> statement-breakpoint
ALTER TABLE `workspace` ADD `epoch` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `workspace` ADD `claim_op` text;--> statement-breakpoint
ALTER TABLE `workspace` ADD `changed_by` text;--> statement-breakpoint
CREATE INDEX `task_parent` ON `workspace` (`parent`);--> statement-breakpoint
CREATE INDEX `task_plan` ON `workspace` (`plan`);--> statement-breakpoint
CREATE INDEX `task_machine` ON `workspace` (`machine`);