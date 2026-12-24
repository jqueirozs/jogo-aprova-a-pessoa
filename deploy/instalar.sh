#!/usr/bin/env bash
# Instala ou atualiza o Duelo em Casa num servidor Ubuntu/Debian com Caddy.
# Pode rodar quantas vezes quiser. Só cria o que é dele: a pasta, o serviço
# "duelo-em-casa" e um bloco próprio no Caddyfile. Os outros sites não mudam.
#
#   DOMINIO  endereço do jogo (padrão: duelo.<ip-público>.sslip.io, sem mexer em DNS)
#   PORTA    porta interna (padrão 4330, só em 127.0.0.1)
set -euo pipefail

# Tudo numa função: em `curl | bash`, nada roda antes de o arquivo chegar inteiro.
main() {
REPO="${REPO:-https://github.com/jqueirozs/jogo-aprova-a-pessoa.git}"
PASTA="${PASTA:-$HOME/duelo-em-casa}"
CADDYFILE="${CADDYFILE:-/etc/caddy/Caddyfile}"
UNIDADE="${UNIDADE:-/etc/systemd/system/duelo-em-casa.service}"

diz() { printf '\n== %s\n' "$*"; }
morre() { printf '\nERRO: %s\n' "$*" >&2; exit 1; }

for c in git curl caddy; do command -v "$c" >/dev/null || morre "falta o programa '$c' neste servidor."; done
sudo test -f "$CADDYFILE" || morre "não achei $CADDYFILE."

NODE=""
for n in /opt/node24/bin/node "$(command -v node || true)"; do
  [ -x "$n" ] && [ "$("$n" -p 'Number(process.versions.node.split(".")[0]) >= 22')" = true ] && { NODE="$n"; break; }
done
[ -n "$NODE" ] || morre "preciso do Node 22 ou mais novo."

# Ao atualizar, vale o domínio e a porta da instalação anterior.
antes() { sudo test -f "$UNIDADE" && sudo sed -n "s#^Environment=$1##p" "$UNIDADE" || true; }
DOMINIO="${DOMINIO:-$(antes PUBLIC_URL=https://)}"
PORTA="${PORTA:-$(antes PORT=)}"
PORTA="${PORTA:-4330}"
if [ -z "$DOMINIO" ]; then
  IP="$(curl -4fsS --max-time 10 https://api.ipify.org)" || morre "não descobri o IP público; rode com DOMINIO=..."
  DOMINIO="duelo.${IP//./-}.sslip.io"
fi
[[ "$DOMINIO" =~ ^[a-z0-9.-]+$ ]] || morre "domínio inválido: $DOMINIO"

if ! systemctl is-active --quiet duelo-em-casa && curl -s --max-time 2 -o /dev/null "http://127.0.0.1:$PORTA/"; then
  morre "a porta $PORTA já é de outro programa; rode com PORTA=outra."
fi

diz "Baixando o jogo em $PASTA"
if [ -d "$PASTA/.git" ]; then git -C "$PASTA" pull --ff-only --quiet
else git clone --depth 1 --quiet "$REPO" "$PASTA"; fi
cd "$PASTA"
PATH="$(dirname "$NODE"):$PATH" npm ci --omit=dev --no-audit --no-fund --silent

diz "Ligando o serviço"
sudo tee "$UNIDADE" >/dev/null <<UNIT
[Unit]
Description=Duelo em Casa (so em 127.0.0.1:$PORTA; publico pelo Caddy)
After=network.target

[Service]
User=$(id -un)
WorkingDirectory=$PASTA
Environment=HOST=127.0.0.1
Environment=PORT=$PORTA
Environment=PUBLIC_URL=https://$DOMINIO
ExecStart=$NODE server.js
Restart=always
RestartSec=2
MemoryMax=400M
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict

[Install]
WantedBy=multi-user.target
UNIT
sudo systemctl daemon-reload
sudo systemctl enable --quiet duelo-em-casa
sudo systemctl restart duelo-em-casa
for _ in $(seq 20); do curl -fs --max-time 2 "http://127.0.0.1:$PORTA/healthz" >/dev/null && break; sleep 0.5; done
curl -fs --max-time 2 "http://127.0.0.1:$PORTA/healthz" >/dev/null || morre "o jogo não ligou. Veja: sudo journalctl -u duelo-em-casa -n 30"

diz "Publicando em https://$DOMINIO"
NOVO="$(mktemp)"; trap 'rm -f "$NOVO"' EXIT
# Tira só o nosso bloco antigo (entre as marcas) e põe o atual no fim.
sudo sed '/^# >>> duelo-em-casa$/,/^# <<< duelo-em-casa$/d' "$CADDYFILE" > "$NOVO"
cat >> "$NOVO" <<SITE
# >>> duelo-em-casa
$DOMINIO {
	reverse_proxy 127.0.0.1:$PORTA
}
# <<< duelo-em-casa
SITE
if ! sudo cmp -s "$NOVO" "$CADDYFILE"; then
  COPIA="$CADDYFILE.antes-do-duelo.$(date +%Y%m%d%H%M%S)"
  sudo cp -p "$CADDYFILE" "$COPIA"
  sudo tee "$CADDYFILE" < "$NOVO" >/dev/null
  if ! sudo caddy validate --adapter caddyfile --config "$CADDYFILE" >/dev/null 2>&1 || ! sudo systemctl reload caddy; then
    sudo cp -p "$COPIA" "$CADDYFILE"
    sudo systemctl reload caddy || true
    morre "o Caddy recusou a mudança; voltei tudo como estava."
  fi
fi

for _ in $(seq 30); do
  if curl -fs --max-time 5 "https://$DOMINIO/healthz" >/dev/null; then
    diz "Pronto! Abra no celular: https://$DOMINIO"
    exit 0
  fi
  sleep 2
done
diz "O jogo está ligado, mas https://$DOMINIO ainda não respondeu."
echo "Espere uns minutos pelo certificado. Se não abrir, confira o DNS e as portas 80/443."
}

main </dev/null
