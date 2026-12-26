import React, { useState } from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { Campo } from '../src/ui';
import { Cadastro } from '../src/formularios';
import { PendenciasMapa } from '../src/rotas';
import { dinheiro, mascaraCep, mascaraData, mascaraDataHora, mascaraDinheiro, mascaraTelefone, mascaraUf, telefoneCompleto, telefoneEditavel, valorEditavel } from '../src/formatos';

// Digita tecla por tecla, como no aparelho.
const digitar = (texto, mascara) => [...texto].reduce((atual, tecla) => mascara(atual + tecla, atual), '');
const apagar = (texto, mascara, vezes) => { for (let i = 0; i < vezes; i++) texto = mascara(texto.slice(0, -1), texto); return texto; };

test('telefone mostra DDD entre parênteses e completa o 55 ao salvar', () => {
  expect(digitar('44', mascaraTelefone)).toBe('(44');
  expect(digitar('4433334444', mascaraTelefone)).toBe('(44) 3333-4444');
  expect(digitar('449999988887', mascaraTelefone)).toBe('(44) 99999-8888');
  expect(digitar('55999998888', mascaraTelefone)).toBe('(55) 99999-8888');
  expect(mascaraTelefone('+55 44 99999-8888')).toBe('(44) 99999-8888');
  expect(mascaraTelefone('5544999998888')).toBe('(44) 99999-8888');
  expect(digitar('+5544999998888', mascaraTelefone)).toBe('(44) 99999-8888');
  expect(digitar('+351912345678', mascaraTelefone)).toBe('+351912345678');
  expect(apagar('(44) 99999-8888', mascaraTelefone, 11)).toBe('');
  expect(telefoneCompleto('(44) 99999-8888')).toBe('5544999998888');
  expect(telefoneCompleto('+351912345678')).toBe('351912345678');
  for (const errado of ['', '(44) 9999', '99999-8888', '(04) 99999-8888']) expect(() => telefoneCompleto(errado)).toThrow(/DDD/);
});

test('telefone já salvo volta igual depois de editar, mesmo fora do padrão', () => {
  for (const salvo of ['5544999998888', '554433334444', '351912345678', '55999998888', '14155550123']) {
    expect(telefoneCompleto(telefoneEditavel(salvo))).toBe(salvo);
  }
});

test('dinheiro: 60 continua sendo sessenta reais e milhar é separado', () => {
  expect(digitar('60', mascaraDinheiro)).toBe('60');
  expect(digitar('1250,5', mascaraDinheiro)).toBe('1.250,5');
  expect(digitar('60.5', mascaraDinheiro)).toBe('60,5');
  expect(digitar('12,345', mascaraDinheiro)).toBe('12,34');
  expect(digitar('007', mascaraDinheiro)).toBe('7');
  expect(mascaraDinheiro('60.50', '')).toBe('60,50');
  expect(apagar('1.250', mascaraDinheiro, 1)).toBe('125');
  expect(apagar('1.250,00', mascaraDinheiro, 3)).toBe('1.250');
  expect(valorEditavel('1250.00')).toBe('1.250,00');
  const casos = [['60', '60.00'], ['1.250,5', '1250.50'], ['1.250', '1250.00'], ['1.234.567,89', '1234567.89'], ['60.50', '60.50'], ['0,3', '0.30']];
  for (const [entrada, api] of casos) expect(dinheiro(entrada)).toBe(api);
  for (const errado of ['', ',', '1,234']) expect(() => dinheiro(errado)).toThrow();
});

test('data, hora, CEP e UF aceitam só os dígitos ou o texto colado', () => {
  expect(digitar('25122026', mascaraData)).toBe('25/12/2026');
  expect(mascaraData('2026-12-25')).toBe('25/12/2026');
  expect(digitar('251220260830', mascaraDataHora)).toBe('25/12/2026 08:30');
  expect(apagar('25/12/2026 08:30', mascaraDataHora, 12)).toBe('');
  expect(digitar('87200123', mascaraCep)).toBe('87200-123');
  expect(digitar('p1r', mascaraUf)).toBe('PR');
});

test('Campo aplica a máscara e o cadastro envia o número completo', async () => {
  const Livre = () => { const [v, m] = useState(''); return <Campo rotulo="Valor" value={v} onChangeText={m} mascara={mascaraDinheiro} />; };
  const campo = render(<Livre />);
  fireEvent.changeText(campo.getByLabelText('Valor'), '1250');
  expect(campo.getByLabelText('Valor').props.value).toBe('1.250');

  const app = { atualizar: jest.fn(), requisitar: jest.fn(async () => ({ id: 1 })) };
  const tela = render(<Cadastro app={app} tipo="cliente" aoSalvar={jest.fn()} />);
  fireEvent.changeText(tela.getByLabelText('Nome completo'), 'Ana Teste');
  fireEvent.changeText(tela.getByLabelText('Endereço de retirada'), 'Rua Fictícia, 1');
  fireEvent.changeText(tela.getByLabelText('WhatsApp com DDD'), '4490000');
  fireEvent.press(tela.getByText('Salvar cadastro'));
  await tela.findByText(/Informe o WhatsApp com DDD/);
  expect(app.requisitar).not.toHaveBeenCalled();
  fireEvent.changeText(tela.getByLabelText('WhatsApp com DDD'), '44900000000');
  fireEvent.press(tela.getByText('Salvar cadastro'));
  await waitFor(() => expect(app.requisitar).toHaveBeenCalledWith('/clientes', expect.objectContaining({ dados: expect.objectContaining({ telefone: '5544900000000' }) })));
});

test('a tela de rota diz qual configuração do Google Maps falta', () => {
  const tela = render(<PendenciasMapa preparar={{ configurado: false }} noAplicativo={false} />);
  expect(tela.getByText(/GOOGLE_MAPS_API_KEY/)).toBeTruthy();
  tela.rerender(<PendenciasMapa preparar={{ configurado: true, navegacao: false }} noAplicativo={false} />);
  expect(tela.getByText(/MAPS_NATIVE_NAVIGATION_ENABLED no servidor e instalar uma versão/)).toBeTruthy();
  tela.rerender(<PendenciasMapa preparar={{ configurado: true, navegacao: true }} noAplicativo />);
  expect(tela.toJSON()).toBeNull();
});
