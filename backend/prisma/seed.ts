import bcrypt from 'bcrypt';
import { codigoDaFalha, db } from '../src/db.ts';

const { ADMIN_LOGIN, ADMIN_PASSWORD } = process.env;
const redefinir = process.env.REDEFINIR_SENHA === '1';
try {
  if ((!redefinir && !ADMIN_LOGIN?.trim()) || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12 || Buffer.byteLength(ADMIN_PASSWORD) > 72) {
    throw new Error('Informe ADMIN_LOGIN e ADMIN_PASSWORD (mínimo de 12 caracteres e até 72 bytes).');
  }
  if (redefinir) {
    await db.administrador.update({ where: { id: 1 }, data: { senhaHash: await bcrypt.hash(ADMIN_PASSWORD, 12) } });
  } else await db.$transaction(async tx => {
    const existente = await tx.administrador.findUnique({ where: { id: 1 } });
    if (existente) return;
    await tx.administrador.create({
      data: { id: 1, login: ADMIN_LOGIN!.trim(), senhaHash: await bcrypt.hash(ADMIN_PASSWORD, 12) }
    });
    await tx.servico.createMany({
      data: ['Banho', 'Tosa', 'Tosa higiênica'].map(nome => ({ nome })),
      skipDuplicates: true
    });
  });
  console.log(redefinir ? 'Senha alterada.' : 'Inicialização concluída. Credenciais e catálogo existentes foram preservados.');
} catch (erro) {
  console.error(erro instanceof Error && erro.constructor === Error ? erro.message : codigoDaFalha(erro));
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
