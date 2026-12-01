#!/usr/bin/env python3
"""site/assets/invia-symbol.png 에서 PWA 아이콘(192·512·apple-touch 180)을 만든다.

    python3 scripts/build-icons.py

원본은 INVIA 공식 심벌(invia.co.kr 의 3D 로고, 200×200 투명 PNG)이다.
아이콘은 브랜드 배경(크림 #fbf8ee) 위에 심벌을 가운데 58% 크기로 놓는다.
  · Android maskable 은 가운데 80% 원만 보이므로 심벌을 그 안에 둔다.
  · iOS apple-touch-icon 은 투명을 검정으로 채우므로 크림 배경을 미리 깐다.
  · 모서리를 미리 깎지 않는다(운영체제가 한 번 더 깎아 이중으로 깎이기 때문).
"""
from PIL import Image

SRC = 'site/assets/invia-symbol.png'
BG = (251, 248, 238)  # --bg 크림
RATIO = 0.58          # 캔버스 대비 심벌 크기 (maskable 안전 영역 안)

symbol = Image.open(SRC).convert('RGBA')


def icon(size):
    canvas = Image.new('RGB', (size, size), BG)
    side = max(1, round(size * RATIO))
    mark = symbol.resize((side, side), Image.LANCZOS)
    offset = ((size - side) // 2, (size - side) // 2)
    canvas.paste(mark, offset, mark)
    return canvas


icon(192).save('site/assets/icon-192.png', optimize=True)
icon(512).save('site/assets/icon-512.png', optimize=True)
icon(180).save('site/assets/apple-touch-icon.png', optimize=True)
print('wrote site/assets/icon-192.png, icon-512.png, apple-touch-icon.png')
