# Duelo em Casa

Laser tag para dois, com a câmera do celular. Cada um pega o seu, a casa vira a arena e só vale acertar a pessoa de verdade.

- O detector de pessoas roda no próprio celular. **A imagem da câmera nunca sai do aparelho**; ao servidor só chegam jogadas ("atirei", "acertei na cabeça").
- O dano depende da arma e de onde pegou. Dois pentes de reserva, um kit de cura e itens flutuando pela casa.
- Cada um escolhe a arma principal e leva a pistola de reserva. Outras armas aparecem flutuando pela casa.
- Tem treino solo contra um drone, com todas as armas liberadas.

| Arma | Tiros | Cabeça / tronco / membro | Jeito |
| --- | --- | --- | --- |
| Pistola | 17 | 50 / 25 / 15 | A reserva de todo mundo |
| Submetralhadora | 30 | 22 / 13 / 8 | Rajada com o dedo no botão |
| Escopeta | 6 | 100 / 80 / 50 | Até 3 m; cai à metade até 5 m e a quase nada depois |
| Rifle | 5 | 100 / 75 / 45 | Luneta de 2,5× sobre a câmera |
| Revólver | 6 | 90 / 45 / 28 | Lento e pesado |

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
| `server.js` | Arquivos, salas e WebSocket. |
| `public/app.js` | Telas e controles. |
| `public/scene.js` | O 3D: animações, itens, drone. |
| `public/guns.js` | Os modelos das armas. |
| `public/vision*.js`, `public/hit.js` | Câmera, detector e onde o tiro pegou. |
| `scripts/bake-hands.py` | Gera as mãos (`hands.bin` e `fore.bin`). |

## De terceiros

[MediaPipe Tasks](https://github.com/google-ai-edge/mediapipe) e seus modelos EfficientDet-Lite0 e Pose Landmarker (Apache 2.0), [three.js](https://threejs.org) (MIT), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) e a fonte [Barlow](https://github.com/jpt/barlow) (OFL 1.1).
