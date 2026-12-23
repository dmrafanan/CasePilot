CREATE TABLE `operation_state` (
	`tenant` text NOT NULL,
	`key` text NOT NULL,
	`body` text NOT NULL,
	`updated` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `operation_tenant_key` ON `operation_state` (`tenant`,`key`);