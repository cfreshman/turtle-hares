CREATE TABLE `table_metadata` (
  `id` text PRIMARY KEY NOT NULL,
  `revision` integer NOT NULL,
  `op` text NOT NULL,
  `box` text NOT NULL,
  `iv` text NOT NULL,
  `updated` integer NOT NULL,
  `writer` text NOT NULL
);
