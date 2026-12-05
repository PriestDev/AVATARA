CREATE TABLE `UsageTopUp` (
    `id` VARCHAR(191) NOT NULL,
    `reference` VARCHAR(80) NOT NULL,
    `userId` VARCHAR(191) NOT NULL,
    `provider` ENUM('PAYSTACK', 'NOWPAYMENTS') NOT NULL,
    `status` ENUM('PENDING', 'COMPLETED', 'FAILED', 'EXPIRED') NOT NULL DEFAULT 'PENDING',
    `packId` VARCHAR(32) NOT NULL,
    `usdCents` INTEGER NOT NULL,
    `purchasedSeconds` INTEGER NOT NULL,
    `amountNgnKobo` INTEGER NULL,
    `exchangeRate` DECIMAL(18, 8) NULL,
    `providerTransactionId` VARCHAR(191) NULL,
    `checkoutUrl` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `completedAt` DATETIME(3) NULL,

    UNIQUE INDEX `UsageTopUp_reference_key`(`reference`),
    UNIQUE INDEX `UsageTopUp_providerTransactionId_key`(`providerTransactionId`),
    INDEX `UsageTopUp_userId_createdAt_idx`(`userId`, `createdAt`),
    INDEX `UsageTopUp_provider_status_idx`(`provider`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `UsageTopUp`
    ADD CONSTRAINT `UsageTopUp_userId_fkey`
    FOREIGN KEY (`userId`) REFERENCES `User`(`id`)
    ON DELETE CASCADE ON UPDATE CASCADE;
