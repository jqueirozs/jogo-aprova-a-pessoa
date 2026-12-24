# Duelo em Casa

Laser tag para dois, com a câmera do celular. Cada um pega o seu, a casa vira a arena e só vale acertar a pessoa de verdade.

- O detector de pessoas roda no próprio celular. **A imagem da câmera nunca sai do aparelho**; ao servidor só chegam jogadas ("atirei", "acertei na cabeça").
- Cabeça tira 50, tronco 25, braço ou perna 15. Pente de 17, dois reservas, um kit de cura e itens flutuando pela casa.
- Tem treino solo contra um drone.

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
| `public/scene.js` | Arma, mãos e itens em 3D. |
| `public/vision*.js`, `public/hit.js` | Câmera, detector e onde o tiro pegou. |
| `scripts/bake-hands.py` | Gera `public/models/hands.bin`. |

## De terceiros

[MediaPipe Tasks](https://github.com/google-ai-edge/mediapipe) e seus modelos EfficientDet-Lite0 e Pose Landmarker (Apache 2.0), [three.js](https://threejs.org) (MIT), [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator) (MIT) e a fonte [Barlow](https://github.com/jpt/barlow) (OFL 1.1).
