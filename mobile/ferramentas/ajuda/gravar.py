"""Grava os vídeos e imagens da aba Ajuda a partir do app real. Uso: gravar.py [assunto ...]. Veja docs/AJUDA.md."""
import io, re, subprocess, sys, urllib.request
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

RAIZ = Path(__file__).resolve().parents[2]
SAIDA = RAIZ / 'assets/ajuda'
FONTE = str(RAIZ / 'node_modules/@expo-google-fonts/gabarito/600SemiBold/Gabarito_600SemiBold.ttf')
APP, REINICIAR = 'http://127.0.0.1:4557/', 'http://127.0.0.1:4566/'
L, A, FPS, FAIXA = 720, 1280, 30, 150
VISOR = (360, (A - FAIXA) // 2)
MAGENTA, TINTA = (184, 31, 96), (25, 22, 25)
suave = lambda t: t * t * (3 - 2 * t)


class Gravacao:
    def __init__(self, pagina, nome):
        self.p, self.nome, self.dedo, self.quadros = pagina, nome, (560, 1180), 0
        self.capa = None
        self.legenda('')
        self.ff = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{L}x{A}', '-r', str(FPS), '-i', '-',
            '-c:v', 'libx264', '-preset', 'slow', '-crf', '25', '-pix_fmt', 'yuv420p', '-tune', 'animation', '-movflags', '+faststart', str(SAIDA / f'{nome}.mp4')], stdin=subprocess.PIPE)
        self.tela = self.foto()

    def foto(self):
        return np.asarray(Image.open(io.BytesIO(self.p.screenshot(type='jpeg', quality=95))).convert('RGB'))

    def legenda(self, texto):
        faixa = Image.new('RGB', (L, FAIXA), TINTA)
        d, f = ImageDraw.Draw(faixa), ImageFont.truetype(FONTE, 40)
        linhas, atual = [], ''
        for palavra in texto.split():
            tentativa = (atual + ' ' + palavra).strip()
            if d.textlength(tentativa, f) > L - 72:
                linhas.append(atual); atual = palavra
            else:
                atual = tentativa
        linhas.append(atual)
        assert len(linhas) <= 2, texto
        for i, linha in enumerate(linhas):
            d.text((36, FAIXA / 2 + (i - (len(linhas) - 1) / 2) * 48), linha, font=f, fill='white', anchor='lm')
        self.faixa = np.asarray(faixa)

    def emitir(self, tela, dedo=None, toque=0.0, vezes=1):
        quadro = np.vstack([self.faixa, tela[:A - FAIXA]])
        if dedo:
            x, y = dedo[0], dedo[1] + FAIXA
            camada = Image.fromarray(quadro)
            sobre = Image.new('RGBA', (180, 180))
            d = ImageDraw.Draw(sobre)
            r = 32 - 7 * toque
            if toque: d.ellipse([90 - 34 - 34 * toque] * 2 + [90 + 34 + 34 * toque] * 2, outline=MAGENTA + (int(190 * (1 - toque * .6)),), width=6)
            d.ellipse([90 - r] * 2 + [90 + r] * 2, fill=TINTA + (105,), outline=(255, 255, 255, 235), width=5)
            camada.paste(sobre, (int(x) - 90, int(y) - 90), sobre)
            quadro = np.asarray(camada)
        for _ in range(vezes): self.ff.stdin.write(quadro.tobytes())
        self.quadros += vezes
        self.ultimo = quadro

    def espera(self, s): self.emitir(self.tela, self.dedo, vezes=round(s * FPS))

    def capa_aqui(self):
        self.capa = np.vstack([self.faixa, self.tela[:A - FAIXA]])

    def dizer(self, texto, s=1.3):
        self.legenda(texto); self.espera(s)

    def trocar(self, nova, n=7):
        velha = self.tela.astype(np.float32)
        for i in range(1, n + 1):
            t = suave(i / n)
            self.emitir((velha * (1 - t) + nova * t).astype(np.uint8), self.dedo)
        self.tela = nova

    def ir(self, destino):
        x0, y0 = self.dedo
        n = max(10, min(20, int(np.hypot(destino[0] - x0, destino[1] - y0) / 45)))
        for i in range(1, n + 1):
            t = suave(i / n)
            self.emitir(self.tela, (x0 + (destino[0] - x0) * t, y0 + (destino[1] - y0) * t))
        self.dedo = destino

    def centro(self, alvo):
        c = alvo.bounding_box()
        return ((c['x'] + c['width'] / 2) * 2, (c['y'] + c['height'] / 2) * 2)

    def mostrar(self, alvo, topo=90, base=450):
        alvo.wait_for()
        c = alvo.bounding_box()
        y = c['y'] + c['height'] / 2
        if topo <= y <= base: return
        total, antes = y - (topo + base) / 2, 0
        for i in range(1, 19):
            passo = suave(i / 18) * total - antes
            antes += passo
            alvo.evaluate('''(el, d) => { let p = el.parentElement;
              while (p && !(p.scrollHeight > p.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
              p?.scrollBy(0, d); }''', passo)
            self.tela = self.foto(); self.emitir(self.tela, self.dedo)
        self.espera(.2)

    def tocar(self, alvo, depois=.8, carregar=700):
        self.mostrar(alvo); self.ir(self.centro(alvo))
        for t in (.3, .7, 1, .7, .3): self.emitir(self.tela, self.dedo, t)
        alvo.click(); self.p.wait_for_timeout(carregar)
        self.trocar(self.foto()); self.espera(depois)

    def digitar(self, campo, texto, depois=.5):
        self.tocar(campo, .1, 150)
        campo.fill('')
        for i in range(1, len(texto) + 1):
            campo.press_sequentially(texto[i - 1]); self.tela = self.foto(); self.emitir(self.tela, self.dedo, vezes=3)
        self.p.wait_for_timeout(650); self.trocar(self.foto(), 5); self.espera(depois)

    def arrastar(self, alvo, destino):
        self.ir(self.centro(alvo)); m = self.p.mouse
        x0, y0 = self.dedo
        m.move(x0 / 2, y0 / 2); m.down(); self.p.wait_for_timeout(420); self.trocar(self.foto(), 9)
        x1, y1 = destino() if callable(destino) else destino
        for i in range(1, 46):
            t = suave(i / 45); self.dedo = (x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)
            m.move(self.dedo[0] / 2, self.dedo[1] / 2); self.tela = self.foto(); self.emitir(self.tela, self.dedo, .5)
        self.p.wait_for_timeout(200); self.tela = self.foto(); self.espera(1.4)
        m.up(); self.p.wait_for_timeout(900); self.trocar(self.foto()); self.espera(.4)

    def cartela(self, texto, s=2.2):
        antes = self.tela
        im = Image.new('RGB', (L, A - FAIXA), (251, 234, 241)); d = ImageDraw.Draw(im); f = ImageFont.truetype(FONTE, 52)
        for i, linha in enumerate(texto.split('\n')): d.text((L / 2, 480 + i * 66), linha, font=f, fill=TINTA, anchor='mm')
        dedo, self.dedo = self.dedo, None
        self.trocar(np.asarray(im)); self.espera(s); self.trocar(self.foto() if self.p else antes); self.dedo = dedo

    def fim(self, s=1.6):
        self.espera(s); self.ff.stdin.close(); self.ff.wait()
        Image.fromarray(self.capa if self.capa is not None else self.ultimo).save(SAIDA / f'{self.nome}.jpg', quality=82)
        return round(self.quadros / FPS)


def roteiros(p):
    B = lambda nome, exato=False: p.get_by_role('button', name=nome, exact=exato).first
    T = lambda nome: p.get_by_role('tab', name=nome)
    C = lambda nome: p.get_by_label(nome, exact=True)

    def abrir_aba(nome): T(nome).click(); p.wait_for_timeout(900)

    def agendar(g):
        g.dizer('Ache um horário livre e toque em Agendar'); g.tocar(p.get_by_role('button', name='Agendar em horário livre, 12:00 – 24:00'))
        g.dizer('Busque pelo tutor ou pelo pet', .8); g.digitar(C('Buscar cliente ou animal'), 'Mel'); g.tocar(B('Ana Beatriz Souza')); g.tocar(B('Mel', True), .4)
        g.dizer('Digite só os números: 1300 vira 13:00', .8); g.digitar(C('Início'), '1300'); g.capa_aqui()
        g.dizer('Escolha os serviços e o valor', .6); g.tocar(B('Banho', True), .2); g.digitar(C('Valor previsto (R$)'), '60')
        g.dizer('Diga quem leva e quem devolve', .5); g.mostrar(B('Salvar atendimento'), 90, 460); g.espera(1.2)
        g.dizer('Salve e pronto', .3); g.tocar(B('Salvar atendimento'), .2, 1300); g.mostrar(p.get_by_text('13:00 – 14:00').locator('visible=true').first, 90, 300); g.espera(.6)

    def mover(g):
        g.legenda('Segure Arrastar até o cartão levantar'); g.mostrar(B('Editar ou mover Thor'), 90, 300)
        g.dizer('Segure Arrastar até o cartão levantar')
        alca = p.get_by_label('Arrastar animal').nth(2)
        g.legenda('Leve até o novo horário')
        g.arrastar(alca, lambda: (180, g.centro(p.get_by_text('11:00 – 12:00').locator('visible=true').first)[1] + 40))
        g.dizer('Solto no lugar certo, já está salvo', .4); g.capa_aqui(); g.mostrar(p.get_by_text('11:00 – 12:00').locator('visible=true').first, 90, 160); g.espera(1.2)
        g.dizer('Se preferir, toque em Editar e escolha na lista', 1); g.tocar(B('Editar ou mover Thor'), 1.4)

    def entregar(g):
        g.dizer('O pet está com você? Confirme a retirada'); g.tocar(B('Confirmar retirada'), 1)
        g.dizer('Na entrega, confirme a devolução', 1); g.tocar(B('Confirmar devolução'), .6)
        g.dizer('Informe quanto o tutor pagou agora', .7); g.digitar(C('Pagamento recebido (R$)'), '50')
        g.dizer('Confira quanto ele fica devendo', 1.8); g.capa_aqui()
        g.dizer('Confirme a entrega', .4); g.tocar(B('Confirmar entrega e registrar valores'), .8, 1400); g.dizer('Pronto: o pet aparece em Entregues', .3); g.tocar(B('Entregues,'), 1.4)

    def rota(g):
        g.dizer('Toque em Buscar para ver as retiradas'); g.tocar(B('Buscar pets'), .5)
        g.tocar(B('09:00 – 10:30'), .6)
        g.dizer('Cada parada é uma casa', .4); g.mostrar(p.get_by_text('Fernanda Oliveira').locator('visible=true').first, 90, 380); g.espera(1)
        g.dizer('Escolha de onde você sai', .3); g.tocar(B('Petshop', True), .3); g.tocar(B('Iniciar rota'), 1.2, 1500)
        g.dizer('Confira a ordem e confirme', .8); g.capa_aqui(); g.tocar(B('Confirmar rota'), 1, 1700)
        g.dizer('Abra o trajeto no Google Maps', .4); g.tocar(B('Abrir este trecho no Google Maps'), .1); g.cartela('Você dirige com\no Google Maps')
        g.dizer('Chegou? Volte e registre', .4); g.tocar(B('Cheguei em Ana'), .5, 1300)
        g.dizer('Confirme cada pet, um por um', .4); g.tocar(B('Confirmar retirada de Bidu'), 1, 1300)
        g.dizer('Um não veio? Continue com pendências', .8); g.tocar(B('Continuar com pendências'), .8, 1300)
        g.dizer('A próxima parada já aparece', .2); g.mostrar(B('Cheguei em Fernanda')); g.espera(.8)

    def cobrar(g):
        g.dizer('Quem deve aparece com o valor em aberto'); g.tocar(B('Realizar cobrança'), .6)
        g.dizer('Leia a mensagem antes de enviar', 1.6); g.capa_aqui(); g.dizer('Abra no WhatsApp', .3); g.tocar(B('Abrir no WhatsApp'), .1, 1200)
        g.cartela('Você envia a mensagem\npelo WhatsApp')
        g.dizer('Na volta, diga se enviou', 1); g.tocar(B('Sim, confirmei o envio'), .6, 1300)
        g.dizer('A cobrança fica no histórico do tutor', .4); g.tocar(B('Abrir perfil de Ana'), 1)

    def pagamento(g):
        g.dizer('Abra o perfil do tutor'); g.tocar(B('Abrir perfil de Ana'), .6)
        g.dizer('Desça até Registrar pagamento', .4); g.tocar(B('Registrar pagamento'), .4)
        g.dizer('Informe o valor recebido', .5); g.digitar(C('Valor (R$)'), '30')
        g.dizer('Confirme e o saldo baixa na hora', .4); g.capa_aqui(); g.tocar(B('Registrar pagamento'), .3, 1500)
        g.mostrar(p.get_by_text('Pagamentos em dia').locator('visible=true').first, 150, 300); g.espera(1)

    return {'agendar': ('Agenda', agendar), 'mover': ('Agenda', mover), 'entregar': ('Operacional', entregar), 'rota': ('Operacional', rota),
            'cobrar': ('Clientes', cobrar), 'pagamento': ('Clientes', pagamento)}, abrir_aba, B, C


def imagens(p, abrir_aba, B, C):
    def salvar(nome, y, altura):
        p.screenshot(path=str(SAIDA / f'{nome}.jpg'), type='jpeg', quality=88, clip={'x': 0, 'y': y, 'width': 360, 'height': altura})
    p.set_viewport_size({'width': 360, 'height': 740}); p.wait_for_timeout(500)
    abrir_aba('Agenda'); topo = p.get_by_role('tablist').bounding_box(); salvar('abas', 740 - 71, 71)
    abrir_aba('Operacional'); salvar('cores', 126, 150)
    B('Confirmar retirada').click(); p.wait_for_timeout(1200); B('Confirmar devolução').click(); p.wait_for_timeout(900)
    C('Pagamento recebido (R$)').fill('50,00'); p.wait_for_timeout(500); p.evaluate('document.activeElement.blur()'); p.wait_for_timeout(200); salvar('devendo', 68, 320)
    B('Confirmar entrega e registrar valores').click(); p.wait_for_timeout(1500); B('Fechar o dia').click(); p.wait_for_timeout(1200)
    alvo = p.get_by_text('Serviços entregues').locator('visible=true').first; alvo.scroll_into_view_if_needed()
    alvo.evaluate('''el => { let p = el.parentElement; while (p && !(p.scrollHeight > p.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(p).overflowY))) p = p.parentElement;
      p.scrollBy(0, el.getBoundingClientRect().top - 90); }'''); p.wait_for_timeout(300); salvar('fechar', 70, 350)
    B('Voltar').click(); abrir_aba('Gestão'); B('Horários fixos').click(); p.wait_for_timeout(700); B('Novo horário fixo').click(); p.wait_for_timeout(900)
    B('Ana Beatriz Souza').click(); p.wait_for_timeout(700); B('Bidu', True).click(); B('Ter', True).click(); B('Qui', True).click(); p.wait_for_timeout(300); salvar('fixos', 60, 300)


pedidos = sys.argv[1:]
with sync_playwright() as pw:
    nav = pw.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--disable-web-security', '--no-sandbox'])
    p = nav.new_context(viewport={'width': VISOR[0], 'height': VISOR[1]}, device_scale_factor=2).new_page()
    p.add_init_script('''window.open = () => null; addEventListener('DOMContentLoaded', () => {
      const s = document.createElement('style'); s.textContent = '*{user-select:none}input{user-select:text}'; document.head.append(s); })''')
    p.goto(APP); C = lambda n: p.get_by_label(n, exact=True)
    C('Identificador').fill('loja'); C('Senha').fill('senha-ficticia-da-ajuda'); p.get_by_role('button', name='Entrar', exact=True).click(); p.get_by_role('tab', name='Agenda').wait_for()
    lista, abrir_aba, B, C = roteiros(p)
    duracoes = {}
    for nome, (aba, roteiro) in lista.items():
        if pedidos and nome not in pedidos: continue
        urllib.request.urlopen(REINICIAR).read(); p.goto(APP); p.get_by_role('tab', name='Agenda').wait_for(); abrir_aba(aba)
        g = Gravacao(p, nome); roteiro(g); duracoes[nome] = g.fim(); print(nome, duracoes[nome], 's', flush=True)
    if not pedidos or 'imagens' in pedidos:
        urllib.request.urlopen(REINICIAR).read(); p.goto(APP); p.get_by_role('tab', name='Agenda').wait_for(); imagens(p, abrir_aba, B, C)
    nav.close()

conteudo = RAIZ / 'src/ajudaConteudo.ts'
texto = conteudo.read_text()
for nome, s in duracoes.items():
    texto = re.sub(rf"({nome}\.jpg'\), segundos: )\d+", rf'\g<1>{s}', texto)
conteudo.write_text(texto)
