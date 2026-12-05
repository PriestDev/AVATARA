-- Add independent studio processing modes and private voice sample tracking.
ALTER TABLE `AvatarSession`
    ADD COLUMN `voiceProvider` VARCHAR(60) NULL,
    ADD COLUMN `animationWorkerSessionId` VARCHAR(191) NULL,
    ADD COLUMN `mode` ENUM('IMAGE_ANIMATION', 'VOICE_CLONING', 'COMBINED_AVATAR') NOT NULL DEFAULT 'COMBINED_AVATAR',
    ADD COLUMN `configuration` JSON NULL,
    MODIFY `characterId` VARCHAR(191) NULL;

ALTER TABLE `AvatarSession`
    DROP FOREIGN KEY `AvatarSession_characterId_fkey`;

ALTER TABLE `AvatarSession`
    ADD CONSTRAINT `AvatarSession_characterId_setnull_fkey`
    FOREIGN KEY (`characterId`) REFERENCES `Character`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `VoiceConversionSession`
    ADD COLUMN `status` VARCHAR(30) NOT NULL DEFAULT 'CONNECTING',
    ADD COLUMN `configuration` JSON NULL,
    ADD COLUMN `transcriptionLatencyMs` INTEGER NULL,
    ADD COLUMN `generationLatencyMs` INTEGER NULL,
    ADD COLUMN `endToEndLatencyMs` INTEGER NULL;

UPDATE `VoiceConversionSession`
SET `status` = CASE WHEN `endedAt` IS NULL THEN 'CONNECTING' ELSE 'ENDED' END;

ALTER TABLE `UploadedAsset`
    MODIFY `fileUrl` VARCHAR(1024) NULL;

ALTER TABLE `Voice`
    ADD COLUMN `sampleAssetId` VARCHAR(191) NULL,
    ADD COLUMN `language` VARCHAR(16) NOT NULL DEFAULT 'en',
    ADD UNIQUE INDEX `Voice_sampleAssetId_key`(`sampleAssetId`);

ALTER TABLE `Character`
    ADD COLUMN `defaultVoiceId` VARCHAR(191) NULL,
    ADD INDEX `Character_defaultVoiceId_idx`(`defaultVoiceId`);

ALTER TABLE `Character`
    ADD CONSTRAINT `Character_defaultVoiceId_fkey`
    FOREIGN KEY (`defaultVoiceId`) REFERENCES `Voice`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `Voice`
    ADD CONSTRAINT `Voice_sampleAssetId_fkey`
    FOREIGN KEY (`sampleAssetId`) REFERENCES `UploadedAsset`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE;
