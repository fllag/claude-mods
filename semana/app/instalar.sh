#!/bin/bash
# Monta o Canteiro.app, o app do mod semana, e instala em ~/Applications.
# Rode de novo depois de atualizar o mod para o app pegar o painel novo.
#
#   ./instalar.sh            # instala em ~/Applications
#   DESTINO=/Applications ./instalar.sh
set -euo pipefail

AQUI="$(cd "$(dirname "$0")" && pwd)"
MOD="$(dirname "$AQUI")"
DESTINO="${DESTINO:-$HOME/Applications}"
VERSAO="$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$MOD/.claude-plugin/plugin.json" | head -1)"

NODE="$(command -v node || true)"
for c in /opt/homebrew/bin/node /usr/local/bin/node; do
  [ -z "$NODE" ] && [ -x "$c" ] && NODE="$c"
done
if [ -z "$NODE" ]; then
  echo "Precisa do Node.js 22.13 ou mais novo. Instale com: brew install node" >&2
  exit 1
fi
if ! command -v swiftc >/dev/null; then
  echo "Precisa das ferramentas de linha de comando do Xcode. Instale com: xcode-select --install" >&2
  exit 1
fi

OBRA="$(mktemp -d)"
trap 'rm -rf "$OBRA"' EXIT
APP="$OBRA/Canteiro.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/web"

echo "1/4 Painel e dados do mod"
NODE_NO_WARNINGS=1 "$NODE" "$AQUI/gerar.mjs" "$MOD/hooks" "$APP/Contents/Resources/web"
cp "$AQUI/web/index.html" "$AQUI/web/app.js" "$APP/Contents/Resources/web/"
cp "$AQUI/buscar.mjs" "$APP/Contents/Resources/"

echo "2/4 App"
swiftc -O -swift-version 5 -target "$(uname -m)-apple-macos14.0" \
  -o "$APP/Contents/MacOS/Canteiro" "$AQUI/Canteiro.swift"

echo "3/4 Ícone"
swiftc -swift-version 5 -o "$OBRA/icone" "$AQUI/icone.swift"
"$OBRA/icone" "$AQUI/hospedin.png" "$OBRA/icone.png"
mkdir "$OBRA/Canteiro.iconset"
for t in 16 32 128 256 512; do
  sips -z $t $t "$OBRA/icone.png" --out "$OBRA/Canteiro.iconset/icon_${t}x${t}.png" >/dev/null
  sips -z $((t * 2)) $((t * 2)) "$OBRA/icone.png" --out "$OBRA/Canteiro.iconset/icon_${t}x${t}@2x.png" >/dev/null
done
iconutil -c icns "$OBRA/Canteiro.iconset" -o "$APP/Contents/Resources/Canteiro.icns"

# O identificador ficou o da época em que o app se chamava Semana: trocar faria
# quem atualiza perder as agendas escolhidas e a posição da janela.
ID=com.hospedin.semana
cat > "$APP/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Canteiro</string>
  <key>CFBundleDisplayName</key><string>Canteiro</string>
  <key>CFBundleIdentifier</key><string>${ID}</string>
  <key>CFBundleExecutable</key><string>Canteiro</string>
  <key>CFBundleIconFile</key><string>Canteiro</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${VERSAO}</string>
  <key>CFBundleVersion</key><string>${VERSAO}</string>
  <key>CFBundleDevelopmentRegion</key><string>pt-BR</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSCalendarsFullAccessUsageDescription</key><string>O Canteiro lê as reuniões da semana para mostrar no painel. Nada sai do seu Mac.</string>
  <key>NSCalendarsUsageDescription</key><string>O Canteiro lê as reuniões da semana para mostrar no painel. Nada sai do seu Mac.</string>
  <key>NSHumanReadableCopyright</key><string>Hospedin. App do mod semana ${VERSAO}.</string>
</dict>
</plist>
PLIST

codesign --force --deep --sign - "$APP" >/dev/null 2>&1

echo "4/4 Instalando em $DESTINO"
mkdir -p "$DESTINO"
if pgrep -xq Canteiro || pgrep -xq Semana; then
  osascript -e "quit app id \"$ID\"" >/dev/null 2>&1 || true
  sleep 1
fi
rm -rf "$DESTINO/Canteiro.app"
# Tira o app com o nome antigo, se for este mesmo app.
ANTIGO="$DESTINO/Semana.app"
if [ "$(plutil -extract CFBundleIdentifier raw -o - "$ANTIGO/Contents/Info.plist" 2>/dev/null)" = "$ID" ]; then
  rm -rf "$ANTIGO"
  echo "O app agora se chama Canteiro. Se o Semana estava no Dock, tire o ícone antigo e fixe o novo."
fi
cp -R "$APP" "$DESTINO/"

echo "Pronto: $DESTINO/Canteiro.app (versão $VERSAO)"
