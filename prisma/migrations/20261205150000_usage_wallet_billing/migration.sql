CREATE TABLE `UsageWallet` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `trialSecondsRemaining` INTEGER NOT NULL DEFAULT 0,
    `purchasedSeconds` INTEGER NOT NULL DEFAULT 0,
    `activeSessionId` VARCHAR(191) NULL,
    `trialGrantedAt` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `UsageWallet_userId_key`(`userId`),
    UNIQUE INDEX `UsageWallet_activeSessionId_key`(`activeSessionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `UsageBillingSession` (
    `id` VARCHAR(191) NOT NULL,
    `avatarSessionId` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `mode` ENUM('IMAGE_ANIMATION', 'VOICE_CHANGER', 'COMBINED') NOT NULL,
    `status` ENUM('ACTIVE', 'COMPLETED', 'INTERRUPTED', 'INSUFFICIENT_FUNDS') NOT NULL,
    `voiceProcessing` BOOLEAN NOT NULL DEFAULT false,
    `animationProcessing` BOOLEAN NOT NULL DEFAULT false,
    `startedAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `heartbeatAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `endedAt` DATETIME(3) NULL,
    `billedSeconds` INTEGER NOT NULL DEFAULT 0,
    `remainderMs` INTEGER NOT NULL DEFAULT 0,

    UNIQUE INDEX `UsageBillingSession_avatarSessionId_key`(`avatarSessionId`),
    INDEX `UsageBillingSession_userId_status_idx`(`userId`, `status`),
    INDEX `UsageBillingSession_status_heartbeatAt_idx`(`status`, `heartbeatAt`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `UsageLedgerEntry` (
    `id` VARCHAR(191) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `billingSessionId` VARCHAR(191) NULL,
    `kind` ENUM('TRIAL_GRANT', 'PURCHASE', 'USAGE') NOT NULL,
    `bucket` ENUM('TRIAL', 'PURCHASED') NOT NULL,
    `seconds` INTEGER NOT NULL,
    `balanceAfter` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `UsageLedgerEntry_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `UsageLedgerEntry_billingSessionId_idx`(`billingSessionId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `UsageWallet`
    ADD CONSTRAINT `UsageWallet_userId_fkey`
    FOREIGN KEY (`userId`) REFERENCES `User`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `UsageBillingSession`
    ADD CONSTRAINT `UsageBillingSession_avatarSessionId_fkey`
    FOREIGN KEY (`avatarSessionId`) REFERENCES `AvatarSession`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT `UsageBillingSession_userId_fkey`
    FOREIGN KEY (`userId`) REFERENCES `User`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `UsageLedgerEntry`
    ADD CONSTRAINT `UsageLedgerEntry_userId_fkey`
    FOREIGN KEY (`userId`) REFERENCES `User`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE,
    ADD CONSTRAINT `UsageLedgerEntry_billingSessionId_fkey`
    FOREIGN KEY (`billingSessionId`) REFERENCES `UsageBillingSession`(`id`)
    ON DELETE SET NULL ON UPDATE CASCADE;
