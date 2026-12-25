# Duelo em Casa

Laser tag para dois, com a câmera do celular. Cada um pega o seu, a casa vira a arena e só vale acertar a pessoa de verdade.

- O detector de pessoas roda no próprio celular. **A imagem da câmera nunca sai do aparelho**; ao servidor só chegam jogadas ("atirei", "acertei na cabeça").
- O dano depende da arma e de onde pegou. Dois pentes de reserva, um kit de cura e itens flutuando pela casa.
- Cada um escolhe a arma principal e leva a pistola de reserva. Outras armas aparecem flutuando pela casa.
- Tem treino solo contra um drone, com todas as armas liberadas.
- Sozinho, dá para encarar **hordas de zumbis e baratas gigantes** dentro do próprio cômodo.

| Arma | Tiros | Cabeça / tronco / membro | Jeito |
| --- | --- | --- | --- |
| Pistola | 17 | 50 / 25 / 15 | A reserva de todo mundo |
| Submetralhadora | 30 | 22 / 13 / 8 | Rajada com o dedo no botão |
| Escopeta | 6 | 100 / 80 / 50 | Até 3 m; cai à metade até 5 m e a quase nada depois |
| Rifle | 5 | 100 / 75 / 45 | Luneta de 2,5× sobre a câmera |
| Revólver | 6 | 90 / 45 / 28 | Lento e pesado |

## Hordas

Antes de começar, a pessoa gira devagar no meio do cômodo. O celular estima a profundidade de cada imagem, acha o chão com a ajuda do giroscópio e monta um mapa em metros (tudo no aparelho). Esse mapa faz o cenário:

- os móveis escondem os monstros, param balas e guardam as marcas de tiro;
- zumbis saem de trás do sofá, de quinas e portas, ou brotam do chão livre; contornam o que é alto e sobem no que é baixo;
- baratas descem pelas paredes e saem debaixo dos móveis;
- o radar é a planta do cômodo. Só vem monstro de onde a câmera já passou.

| Inimigo | Estreia | Jeito |
| --- | --- | --- |
| Andarilho | 1 | Lento, vem em grupo |
| Barata gigante | 2 | Zigue-zague em bando, pula no rosto |
| Corredor | 3 | Rápido e frágil |
| Rastejante | 4 | Sem pernas, rente ao chão |
| Brutamontes | 5 | Chefe: aguenta muito e bate forte |
| Cuspidor | 6 | Cospe ácido de longe; dá para estourar a bola no ar |
| Barata-mãe | 10 | Chefe: solta filhotes |

Entre as hordas escolhe-se uma de três melhorias. A pistola tem munição sem fim. Se o celular não conseguir medir o cômodo, o jogo segue com os monstros saindo do chão.

## Rodar

```bash
npm ci
npm start     # http://localhost:3000
npm test
```

A câmera só abre em `https://` (ou em `localhost`).

## Hospedar

Num servidor Ubuntu/Debian com [Caddy](https://caddyserver.com) e Node 22+:

```bash
curl -fsSL https://raw.githubusercontent.com/jqueirozs/jogo-aprova-a-pessoa/main/deploy/instalar.sh | bash
```

Sem mais nada, o endereço fica `duelo.<ip>.sslip.io`, com HTTPS. Para usar um domínio seu, aponte um registro A para o servidor e passe `DOMINIO`:

```bash
curl -fsSL https://raw.githubusercontent.com/jqueirozs/jogo-aprova-a-pessoa/main/deploy/instalar.sh | DOMINIO=duelo.exemplo.com bash
```

Rodar de novo atualiza o jogo. As salas ficam na memória: reiniciar o serviço encerra as partidas em andamento.

## Onde está o quê

| Arquivo | O que é |
| --- | --- |
| `src/logic.js` | As regras. Funções puras, usadas pelo servidor e pelo treino. |
| `src/horde.js` | As regras das hordas: ondas, caminhos, ataques, melhorias. |
| `server.js` | Arquivos, salas e WebSocket. |
| `public/app.js` | Telas e controles. |
| `public/scene.js` | O 3D: animações, itens, drone. |
| `public/guns.js` | Os modelos das armas. |
| `public/vision*.js`, `public/hit.js` | Câmera, detector e onde o tiro pegou. |
| `public/room.js`, `public/depth*.js` | O mapa do cômodo e quem o mede. |
| `public/horde-*.js`, `public/monsters.js` | A horda na tela: regras das armas, cenário, monstros. |
| `scripts/bake-monsters.py` | Esculpe o zumbi e a barata (`zombie.bin` e `roach.bin`). |
| `scripts/bake-hands.py` | Gera as mãos (`hands.bin` e `fore.bin`). |

## De terceiros

[MediaPipe Tasks](https://github.com/google-ai-edge/mediapipe) e seus modelos EfficientDet-Lite0 e Pose Landmarker (Apache 2.0), [Depth Anything V2 Small](https://github.com/DepthAnything/Depth-Anything-V2) (Apache 2.0) rodando no [ONNX Runtime Web](https://github.com/microsoft/onnxruntime) (MIT), [three.js](https://threejs.org) (MIT), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) e a fonte [Barlow](https://github.com/jpt/barlow) (OFL 1.1).
