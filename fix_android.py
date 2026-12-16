from PIL import Image, ImageDraw
import os, re

res = 'android/app/src/main/res'
src = Image.open('icon-only.png').convert('RGB')

for d, s in {'mdpi': 48, 'hdpi': 72, 'xhdpi': 96, 'xxhdpi': 144, 'xxxhdpi': 192}.items():
    folder = f'{res}/mipmap-{d}'
    os.makedirs(folder, exist_ok=True)
    big = src.resize((s * 4, s * 4), Image.LANCZOS).convert('RGBA')
    m1 = Image.new('L', (s * 4, s * 4), 0)
    ImageDraw.Draw(m1).rounded_rectangle([0, 0, s * 4 - 1, s * 4 - 1], radius=int(s * 0.8), fill=255)
    a = big.copy()
    a.putalpha(m1)
    a.resize((s, s), Image.LANCZOS).save(f'{folder}/ic_launcher.png')
    m2 = Image.new('L', (s * 4, s * 4), 0)
    ImageDraw.Draw(m2).ellipse([0, 0, s * 4 - 1, s * 4 - 1], fill=255)
    b = big.copy()
    b.putalpha(m2)
    b.resize((s, s), Image.LANCZOS).save(f'{folder}/ic_launcher_round.png')

os.makedirs(f'{res}/mipmap-xxxhdpi', exist_ok=True)
src.resize((432, 432), Image.LANCZOS).save(f'{res}/mipmap-xxxhdpi/spider_fg.png')

xml = '''<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@android:color/black"/>
    <foreground android:drawable="@mipmap/spider_fg"/>
</adaptive-icon>
'''
os.makedirs(f'{res}/mipmap-anydpi-v26', exist_ok=True)
for n in ('ic_launcher', 'ic_launcher_round'):
    open(f'{res}/mipmap-anydpi-v26/{n}.xml', 'w').write(xml)

p = f'{res}/values/styles.xml'
t = open(p).read()
m = re.search(r'<style name="AppTheme\.NoActionBarLaunch"[^>]*>.*?</style>', t, re.S)
if m and 'Theme.SplashScreen' in m.group(0):
    new = ('<style name="AppTheme.NoActionBarLaunch" parent="Theme.SplashScreen">\n'
           '        <item name="android:background">@android:color/black</item>\n'
           '        <item name="windowSplashScreenBackground">@android:color/black</item>\n'
           '        <item name="windowSplashScreenAnimatedIcon">@android:color/transparent</item>\n'
           '        <item name="postSplashScreenTheme">@style/AppTheme.NoActionBar</item>\n'
           '    </style>')
    t = t.replace(m.group(0), new)
elif m:
    t = t.replace(m.group(0), m.group(0).replace('@drawable/splash', '@android:color/black'))
open(p, 'w').write(t)
# Mic ki permission (aapas mein baat ke liye)
mp = 'android/app/src/main/AndroidManifest.xml'
mt = open(mp).read()
add = ''
for perm in ('android.permission.RECORD_AUDIO', 'android.permission.MODIFY_AUDIO_SETTINGS'):
    if perm not in mt:
        add += '    <uses-permission android:name="' + perm + '" />\n'
if add:
    mt = mt.replace('</manifest>', add + '</manifest>')
open(mp, 'w').write(mt)
print('ok')
