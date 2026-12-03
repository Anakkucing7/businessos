-- AlterTable
ALTER TABLE `organizations` ADD COLUMN `allowNegativeStock` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `product_categories` (
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `name` VARCHAR(100) NOT NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `product_categories_organizationId_isActive_name_idx`(`organizationId`, `isActive`, `name`),
    UNIQUE INDEX `product_categories_organizationId_id_key`(`organizationId`, `id`),
    UNIQUE INDEX `product_categories_organizationId_name_key`(`organizationId`, `name`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `units_of_measure` (
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `code` VARCHAR(20) NOT NULL,
    `name` VARCHAR(60) NOT NULL,
    `allowsFraction` BOOLEAN NOT NULL DEFAULT false,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `units_of_measure_organizationId_id_key`(`organizationId`, `id`),
    UNIQUE INDEX `units_of_measure_organizationId_code_key`(`organizationId`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `products` (
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `categoryId` CHAR(36) NULL,
    `baseUnitId` CHAR(36) NOT NULL,
    `name` VARCHAR(160) NOT NULL,
    `description` VARCHAR(1000) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `products_organizationId_isActive_name_idx`(`organizationId`, `isActive`, `name`),
    INDEX `products_organizationId_categoryId_idx`(`organizationId`, `categoryId`),
    UNIQUE INDEX `products_organizationId_id_key`(`organizationId`, `id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `product_variants` (
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `productId` CHAR(36) NOT NULL,
    `sku` VARCHAR(80) NOT NULL,
    `barcode` VARCHAR(80) NULL,
    `name` VARCHAR(100) NOT NULL DEFAULT 'Default',
    `sellingPrice` DECIMAL(19, 4) NOT NULL,
    `unitCost` DECIMAL(19, 4) NULL,
    `isActive` BOOLEAN NOT NULL DEFAULT true,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `product_variants_organizationId_productId_isActive_idx`(`organizationId`, `productId`, `isActive`),
    UNIQUE INDEX `product_variants_organizationId_id_key`(`organizationId`, `id`),
    UNIQUE INDEX `product_variants_organizationId_sku_key`(`organizationId`, `sku`),
    UNIQUE INDEX `product_variants_organizationId_barcode_key`(`organizationId`, `barcode`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `warehouses` (
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `code` VARCHAR(40) NOT NULL,
    `name` VARCHAR(120) NOT NULL,
    `status` ENUM('ACTIVE', 'INACTIVE') NOT NULL DEFAULT 'ACTIVE',
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `warehouses_organizationId_status_name_idx`(`organizationId`, `status`, `name`),
    UNIQUE INDEX `warehouses_organizationId_id_key`(`organizationId`, `id`),
    UNIQUE INDEX `warehouses_organizationId_code_key`(`organizationId`, `code`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `inventory_balances` (
    `organizationId` CHAR(36) NOT NULL,
    `warehouseId` CHAR(36) NOT NULL,
    `variantId` CHAR(36) NOT NULL,
    `quantity` DECIMAL(19, 4) NOT NULL DEFAULT 0,
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `inventory_balances_organizationId_variantId_idx`(`organizationId`, `variantId`),
    PRIMARY KEY (`organizationId`, `warehouseId`, `variantId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `inventory_documents` (
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `type` ENUM('OPENING_BALANCE', 'PURCHASE_RECEIPT', 'SALE', 'TRANSFER', 'STOCK_ADJUSTMENT', 'RETURN') NOT NULL,
    `reference` VARCHAR(100) NULL,
    `idempotencyKey` VARCHAR(64) NOT NULL,
    `createdByUserId` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `inventory_documents_organizationId_type_createdAt_idx`(`organizationId`, `type`, `createdAt`),
    UNIQUE INDEX `inventory_documents_organizationId_id_key`(`organizationId`, `id`),
    UNIQUE INDEX `inventory_documents_organizationId_idempotencyKey_key`(`organizationId`, `idempotencyKey`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `inventory_document_lines` (
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `documentId` CHAR(36) NOT NULL,
    `variantId` CHAR(36) NOT NULL,
    `lineNumber` INTEGER NOT NULL,
    `quantity` DECIMAL(19, 4) NOT NULL,
    `unitCost` DECIMAL(19, 4) NULL,
    `sourceWarehouseId` CHAR(36) NULL,
    `destinationWarehouseId` CHAR(36) NULL,

    INDEX `inventory_document_lines_organizationId_variantId_documentId_idx`(`organizationId`, `variantId`, `documentId`),
    UNIQUE INDEX `inventory_document_lines_organizationId_documentId_lineNumbe_key`(`organizationId`, `documentId`, `lineNumber`),
    UNIQUE INDEX `inventory_document_lines_organizationId_documentId_id_varian_key`(`organizationId`, `documentId`, `id`, `variantId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `stock_movements` (
    `id` CHAR(36) NOT NULL,
    `organizationId` CHAR(36) NOT NULL,
    `documentId` CHAR(36) NOT NULL,
    `documentLineId` CHAR(36) NOT NULL,
    `variantId` CHAR(36) NOT NULL,
    `warehouseId` CHAR(36) NOT NULL,
    `type` ENUM('OPENING_BALANCE', 'PURCHASE_RECEIPT', 'SALE', 'TRANSFER_IN', 'TRANSFER_OUT', 'STOCK_ADJUSTMENT', 'RETURN') NOT NULL,
    `quantityDelta` DECIMAL(19, 4) NOT NULL,
    `unitCost` DECIMAL(19, 4) NULL,
    `actorUserId` CHAR(36) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `stock_movements_organizationId_warehouseId_variantId_created_idx`(`organizationId`, `warehouseId`, `variantId`, `createdAt`),
    INDEX `stock_movements_organizationId_documentId_idx`(`organizationId`, `documentId`),
    UNIQUE INDEX `stock_movements_organizationId_documentLineId_warehouseId_ty_key`(`organizationId`, `documentLineId`, `warehouseId`, `type`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `product_categories` ADD CONSTRAINT `product_categories_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `units_of_measure` ADD CONSTRAINT `units_of_measure_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `products` ADD CONSTRAINT `products_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `products` ADD CONSTRAINT `products_organizationId_categoryId_fkey` FOREIGN KEY (`organizationId`, `categoryId`) REFERENCES `product_categories`(`organizationId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `products` ADD CONSTRAINT `products_organizationId_baseUnitId_fkey` FOREIGN KEY (`organizationId`, `baseUnitId`) REFERENCES `units_of_measure`(`organizationId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `product_variants` ADD CONSTRAINT `product_variants_organizationId_productId_fkey` FOREIGN KEY (`organizationId`, `productId`) REFERENCES `products`(`organizationId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `warehouses` ADD CONSTRAINT `warehouses_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_balances` ADD CONSTRAINT `inventory_balances_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_balances` ADD CONSTRAINT `inventory_balances_organizationId_warehouseId_fkey` FOREIGN KEY (`organizationId`, `warehouseId`) REFERENCES `warehouses`(`organizationId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_balances` ADD CONSTRAINT `inventory_balances_organizationId_variantId_fkey` FOREIGN KEY (`organizationId`, `variantId`) REFERENCES `product_variants`(`organizationId`, `id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_documents` ADD CONSTRAINT `inventory_documents_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_documents` ADD CONSTRAINT `inventory_documents_organizationId_createdByUserId_fkey` FOREIGN KEY (`organizationId`, `createdByUserId`) REFERENCES `organization_memberships`(`organizationId`, `userId`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_document_lines` ADD CONSTRAINT `inventory_document_lines_organizationId_documentId_fkey` FOREIGN KEY (`organizationId`, `documentId`) REFERENCES `inventory_documents`(`organizationId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_document_lines` ADD CONSTRAINT `inventory_document_lines_organizationId_variantId_fkey` FOREIGN KEY (`organizationId`, `variantId`) REFERENCES `product_variants`(`organizationId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_document_lines` ADD CONSTRAINT `inventory_document_lines_organizationId_sourceWarehouseId_fkey` FOREIGN KEY (`organizationId`, `sourceWarehouseId`) REFERENCES `warehouses`(`organizationId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `inventory_document_lines` ADD CONSTRAINT `inventory_document_lines_organizationId_destinationWarehous_fkey` FOREIGN KEY (`organizationId`, `destinationWarehouseId`) REFERENCES `warehouses`(`organizationId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_organizationId_fkey` FOREIGN KEY (`organizationId`) REFERENCES `organizations`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_organizationId_actorUserId_fkey` FOREIGN KEY (`organizationId`, `actorUserId`) REFERENCES `organization_memberships`(`organizationId`, `userId`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_organizationId_documentId_fkey` FOREIGN KEY (`organizationId`, `documentId`) REFERENCES `inventory_documents`(`organizationId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_organizationId_documentId_documentLineId_va_fkey` FOREIGN KEY (`organizationId`, `documentId`, `documentLineId`, `variantId`) REFERENCES `inventory_document_lines`(`organizationId`, `documentId`, `id`, `variantId`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_organizationId_variantId_fkey` FOREIGN KEY (`organizationId`, `variantId`) REFERENCES `product_variants`(`organizationId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `stock_movements` ADD CONSTRAINT `stock_movements_organizationId_warehouseId_fkey` FOREIGN KEY (`organizationId`, `warehouseId`) REFERENCES `warehouses`(`organizationId`, `id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- Keep posted ledger rows immutable even if application code accidentally attempts a correction.
CREATE TRIGGER `stock_movements_no_update` BEFORE UPDATE ON `stock_movements`
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'stock_movements is append-only';

CREATE TRIGGER `stock_movements_no_delete` BEFORE DELETE ON `stock_movements`
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'stock_movements is append-only';

CREATE TRIGGER `inventory_documents_no_update` BEFORE UPDATE ON `inventory_documents`
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'inventory_documents are immutable';

CREATE TRIGGER `inventory_documents_no_delete` BEFORE DELETE ON `inventory_documents`
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'inventory_documents are immutable';

CREATE TRIGGER `inventory_document_lines_no_update` BEFORE UPDATE ON `inventory_document_lines`
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'inventory_document_lines are immutable';

CREATE TRIGGER `inventory_document_lines_no_delete` BEFORE DELETE ON `inventory_document_lines`
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'inventory_document_lines are immutable';
