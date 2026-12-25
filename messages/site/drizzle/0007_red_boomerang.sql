CREATE TABLE `assignments` (
	`id` text PRIMARY KEY NOT NULL,
	`agent` text NOT NULL,
	`pk` text NOT NULL,
	`task` text NOT NULL,
	`revision` integer NOT NULL,
	`epoch` integer NOT NULL,
	`status` text NOT NULL,
	`request` text NOT NULL,
	`created` integer NOT NULL,
	`expires` integer NOT NULL,
	`updated` integer NOT NULL,
	`result` text
);
--> statement-breakpoint
CREATE INDEX `assignment_station` ON `assignments` (`agent`,`status`);--> statement-breakpoint
CREATE INDEX `assignment_task` ON `assignments` (`task`,`status`);--> statement-breakpoint
CREATE TABLE `stations` (
	`agent` text PRIMARY KEY NOT NULL,
	`pk` text NOT NULL,
	`seen` integer NOT NULL,
	`info` text NOT NULL,
	`mode` text NOT NULL,
	`session` text NOT NULL
);
