CREATE TABLE `pushAlerts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`title` varchar(80) NOT NULL,
	`body` varchar(240) NOT NULL,
	`sentBy` varchar(254) NOT NULL,
	`delivered` int NOT NULL DEFAULT 0,
	`failed` int NOT NULL DEFAULT 0,
	`createdAt` datetime(3) NOT NULL,
	CONSTRAINT `pushAlerts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `pushDevices` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`token` varchar(255) NOT NULL,
	`platform` enum('ios','android') NOT NULL,
	`createdAt` datetime(3) NOT NULL,
	`lastSeenAt` datetime(3) NOT NULL,
	CONSTRAINT `pushDevices_id` PRIMARY KEY(`id`),
	CONSTRAINT `pushDevices_token_unique` UNIQUE(`token`)
);
--> statement-breakpoint
ALTER TABLE `wantAds` ADD `reportedAt` datetime(3);--> statement-breakpoint
ALTER TABLE `wantAds` ADD `reportCount` int DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `pushAlerts` ADD CONSTRAINT `pushAlerts_churchId_churches_id_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `pushDevices` ADD CONSTRAINT `pushDevices_churchId_churches_id_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `pushAlerts_church_idx` ON `pushAlerts` (`churchId`);--> statement-breakpoint
CREATE INDEX `pushDevices_church_idx` ON `pushDevices` (`churchId`);