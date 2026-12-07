-- AlterTable
ALTER TABLE `BlocoHorario` ADD COLUMN `automatico` BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE `RecorrenciaAtendimento` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `animalId` INTEGER NOT NULL,
    `diasSemana` JSON NOT NULL,
    `horaInicio` CHAR(5) NOT NULL,
    `horaFim` CHAR(5) NOT NULL,
    `inicioLocal` CHAR(10) NOT NULL,
    `fimLocal` CHAR(10) NULL,
    `estado` ENUM('ATIVA', 'PAUSADA', 'ENCERRADA') NOT NULL DEFAULT 'ATIVA',
    `versao` INTEGER NOT NULL DEFAULT 1,
    `valorPrevisto` DECIMAL(12, 2) NOT NULL,
    `modalidadeRetirada` ENUM('PETSHOP', 'PROPRIETARIO') NOT NULL,
    `modalidadeDevolucao` ENUM('PETSHOP', 'PROPRIETARIO') NOT NULL,
    `observacoes` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `RecorrenciaAtendimento_estado_id_idx`(`estado`, `id`),
    INDEX `RecorrenciaAtendimento_animalId_idx`(`animalId`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `ServicoRecorrencia` (
    `recorrenciaId` INTEGER NOT NULL,
    `servicoId` INTEGER NOT NULL,

    INDEX `ServicoRecorrencia_servicoId_idx`(`servicoId`),
    PRIMARY KEY (`recorrenciaId`, `servicoId`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- CreateTable
CREATE TABLE `OcorrenciaRecorrencia` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `recorrenciaId` INTEGER NOT NULL,
    `dataOriginal` CHAR(10) NOT NULL,
    `estado` ENUM('PENDENTE', 'GERADA', 'IGNORADA', 'CONFLITO') NOT NULL,
    `atendimentoId` INTEGER NULL,
    `excecao` BOOLEAN NOT NULL DEFAULT false,
    `motivo` VARCHAR(191) NULL,
    `versaoSerie` INTEGER NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `OcorrenciaRecorrencia_atendimentoId_key`(`atendimentoId`),
    INDEX `OcorrenciaRecorrencia_dataOriginal_estado_idx`(`dataOriginal`, `estado`),
    UNIQUE INDEX `OcorrenciaRecorrencia_recorrenciaId_dataOriginal_key`(`recorrenciaId`, `dataOriginal`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `RecorrenciaAtendimento` ADD CONSTRAINT `RecorrenciaAtendimento_animalId_fkey` FOREIGN KEY (`animalId`) REFERENCES `Animal`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServicoRecorrencia` ADD CONSTRAINT `ServicoRecorrencia_recorrenciaId_fkey` FOREIGN KEY (`recorrenciaId`) REFERENCES `RecorrenciaAtendimento`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `ServicoRecorrencia` ADD CONSTRAINT `ServicoRecorrencia_servicoId_fkey` FOREIGN KEY (`servicoId`) REFERENCES `Servico`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `OcorrenciaRecorrencia` ADD CONSTRAINT `OcorrenciaRecorrencia_recorrenciaId_fkey` FOREIGN KEY (`recorrenciaId`) REFERENCES `RecorrenciaAtendimento`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `OcorrenciaRecorrencia` ADD CONSTRAINT `OcorrenciaRecorrencia_atendimentoId_fkey` FOREIGN KEY (`atendimentoId`) REFERENCES `Atendimento`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
