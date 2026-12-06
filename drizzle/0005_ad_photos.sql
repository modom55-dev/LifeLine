CREATE TABLE `adPhotos` (
	`id` int AUTO_INCREMENT NOT NULL,
	`adId` int NOT NULL,
	`position` int NOT NULL,
	`data` mediumblob NOT NULL,
	`createdAt` datetime(3) NOT NULL,
	CONSTRAINT `adPhotos_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `adPhotos` ADD CONSTRAINT `adPhotos_adId_wantAds_id_fk` FOREIGN KEY (`adId`) REFERENCES `wantAds`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `adPhotos_ad_idx` ON `adPhotos` (`adId`);