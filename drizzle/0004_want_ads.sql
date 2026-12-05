CREATE TABLE `wantAds` (
	`id` int AUTO_INCREMENT NOT NULL,
	`churchId` int NOT NULL,
	`category` enum('job','looking','sale','service') NOT NULL,
	`title` varchar(120) NOT NULL,
	`details` text NOT NULL,
	`price` varchar(40),
	`contactName` varchar(120) NOT NULL,
	`contactEmail` varchar(254),
	`contactPhone` varchar(40),
	`tithePledge` boolean NOT NULL DEFAULT false,
	`status` enum('pending','approved','removed') NOT NULL DEFAULT 'pending',
	`createdAt` datetime(3) NOT NULL,
	`approvedAt` datetime(3),
	`expiresAt` datetime(3),
	CONSTRAINT `wantAds_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `wantAds` ADD CONSTRAINT `wantAds_churchId_churches_id_fk` FOREIGN KEY (`churchId`) REFERENCES `churches`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `wantAds_church_status_idx` ON `wantAds` (`churchId`,`status`);