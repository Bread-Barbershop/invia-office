#!/usr/bin/env python3
"""site/assets/pickle.webp 에서 PWA 아이콘(192·512·apple-touch 180)을 만든다.

    python3 scripts/build-icons.py

원본이 159×160 사진이라 얼굴이 잘 보이는 정사각 영역만 잘라(책상 위 피클)
LANCZOS 로 키우고 약하게 언샤프를 건다. 모서리를 깎지 않고 꽉 채우는 이유는
Android 는 maskable 아이콘을, iOS 는 apple-touch-icon 을 각자 둥글게 잘라
쓰기 때문이다(모서리를 미리 깎으면 이중으로 깎여 여백이 남는다).
"""
from PIL import Image, ImageFilter

SRC = 'site/assets/pickle.webp'
CROP = (0, 5, 159, 164)  # 정사각 (159×159) — 얼굴·화분·책상

src = Image.open(SRC).convert('RGB').crop(CROP)


def icon(size):
    im = src.resize((size, size), Image.LANCZOS)
    if size > 200:
        im = im.filter(ImageFilter.UnsharpMask(radius=2.0, percent=45, threshold=2))
    return im


icon(192).save('site/assets/icon-192.png', optimize=True)
icon(512).save('site/assets/icon-512.png', optimize=True)
icon(180).save('site/assets/apple-touch-icon.png', optimize=True)
print('wrote site/assets/icon-192.png, icon-512.png, apple-touch-icon.png')
