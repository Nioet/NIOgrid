#!/bin/zsh
# Installiert das NIOgrid-Panel für Adobe Illustrator (macOS).
# Erneut ausführen, um eine neue Version zu übernehmen.
set -e

SRC="$(cd "$(dirname "$0")" && pwd)"
EXT="$HOME/Library/Application Support/Adobe/CEP/extensions"
DEST="$EXT/NIOgrid"

# Alte Version unter dem früheren Namen entfernen
if [ -d "$EXT/Herzraster" ]; then
  rm -rf "$EXT/Herzraster"
  echo "Alte Version „Herzraster“ entfernt."
fi

mkdir -p "$DEST"
rsync -a --delete \
  --exclude '.git' --exclude '.gitignore' --exclude 'install.sh' --exclude 'ANLEITUNG.md' --exclude 'HANDOFF.md' --exclude '.DS_Store' \
  "$SRC/" "$DEST/"

# Unsignierte Panels erlauben (Illustrator 2027 nutzt CSXS 12)
for v in 11 12 13; do
  defaults write com.adobe.CSXS.$v PlayerDebugMode 1
done

echo "Installiert nach: $DEST"
echo "Jetzt Illustrator neu starten, dann: Fenster → Erweiterungen → NIOgrid"
