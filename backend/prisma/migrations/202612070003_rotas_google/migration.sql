-- AlterTable
ALTER TABLE `Animal` ADD COLUMN `especie` ENUM('CAO', 'GATO', 'OUTRO') NULL;

-- CreateTable
CREATE TABLE `UsoGoogleMaps` (
    `mes` CHAR(7) NOT NULL,
    `servico` VARCHAR(16) NOT NULL,
    `total` INTEGER NOT NULL,

    PRIMARY KEY (`mes`, `servico`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
