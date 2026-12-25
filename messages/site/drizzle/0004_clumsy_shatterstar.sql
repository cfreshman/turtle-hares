CREATE TABLE `board_agents` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`proof` text NOT NULL,
	`expires` integer NOT NULL,
	`wrapped` text NOT NULL,
	`iv` text NOT NULL,
	`auth` text,
	`linked` integer,
	`used` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `board_agents_proof_unique` ON `board_agents` (`proof`);--> statement-breakpoint
CREATE UNIQUE INDEX `board_agents_auth_unique` ON `board_agents` (`auth`);--> statement-breakpoint
CREATE TABLE `workspace` (
	`id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	`op` text NOT NULL,
	`box` text NOT NULL,
	`iv` text NOT NULL,
	`updated` integer NOT NULL
);
