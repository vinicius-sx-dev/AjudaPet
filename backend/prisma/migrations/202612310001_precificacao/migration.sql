ALTER TABLE `Animal` ADD COLUMN `perfilPreco` JSON NULL,
    ADD COLUMN `precoCombinado` DECIMAL(12, 2) NULL;

ALTER TABLE `Atendimento` ADD COLUMN `dadosPreco` JSON NULL;

CREATE TABLE `ConfiguracaoPrecificacao` (
    `id` INTEGER NOT NULL,
    `dados` JSON NOT NULL,
    `updatedAt` DATETIME(3) NOT NULL,
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
